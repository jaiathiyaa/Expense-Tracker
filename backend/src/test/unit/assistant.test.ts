import test, { describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../../lib/prisma';
import { AssistantContextService } from '../../services/assistantContextService';
import {
  roundToCents,
  sumAmounts,
  assistantQueryService,
} from '../../services/assistantQueryService';
import {
  AssistantLlmService,
  collectNumbersFromObject,
  verifyGroundedPhrasing,
} from '../../services/assistantLlmService';
import { assistantNlpService } from '../../services/assistantNlpService';
import {
  chatWithAssistant,
  resetAssistantContext,
} from '../../controllers/assistant.controller';
import { createMockReq, createMockRes } from './testHelpers';

describe('Backend AI Financial Assistant Unit Tests', () => {
  const origPrismaTx = { ...prisma.transaction };
  const origQueryService = { ...assistantQueryService };
  const origWarn = console.warn;
  const origError = console.error;
  const origLog = console.log;

  beforeEach(() => {
    console.warn = () => {};
    console.error = () => {};
    console.log = () => {};
  });

  afterEach(() => {
    Object.assign(prisma.transaction, origPrismaTx);
    Object.assign(assistantQueryService, origQueryService);
    console.warn = origWarn;
    console.error = origError;
    console.log = origLog;
  });

  describe('assistantContextService', () => {
    test('UT-AI-001: stores, retrieves, and clears user context, ignoring GREETING and UNKNOWN', () => {
      const ctxSvc = new AssistantContextService();
      ctxSvc.updateContext('u1', { intent: 'GREETING', datePreset: 'this_month' });
      assert.equal(ctxSvc.getContext('u1'), null);

      ctxSvc.updateContext('u1', { intent: 'UNKNOWN', datePreset: 'this_month' });
      assert.equal(ctxSvc.getContext('u1'), null);

      ctxSvc.updateContext('u1', {
        intent: 'CATEGORY_SPENDING',
        datePreset: 'last_month',
        category: 'Food & Dining',
      });
      const ctx = ctxSvc.getContext('u1');
      assert.ok(ctx);
      assert.equal(ctx?.lastIntent, 'CATEGORY_SPENDING');
      assert.equal(ctx?.lastCategory, 'Food & Dining');

      ctxSvc.clearContext('u1');
      assert.equal(ctxSvc.getContext('u1'), null);
    });

    test('UT-AI-002: expires stale context after TTL', () => {
      const ctxSvc = new AssistantContextService();
      ctxSvc.updateContext('u2', { intent: 'TOTAL_EXPENSE', datePreset: 'this_month' });
      assert.ok(ctxSvc.getContext('u2'));
      ctxSvc.expireContextForTesting('u2');
      assert.equal(ctxSvc.getContext('u2'), null);
    });
  });

  describe('assistantQueryService', () => {
    test('UT-AI-003: roundToCents and sumAmounts eliminate IEEE 754 floating-point drift', () => {
      assert.equal(roundToCents(1.005), 1.01);
      assert.equal(sumAmounts([0.1, 0.2]), 0.3);
      assert.equal(sumAmounts([19.99, 5.01, 10.0]), 35);
      assert.equal(sumAmounts([]), 0);
    });

    test('UT-AI-004: resolveDateRange deterministically resolves all presets', () => {
      const ref = new Date(Date.UTC(2026, 9, 14, 12, 0, 0)); // Oct 14, 2026 (Wednesday)
      const today = assistantQueryService.resolveDateRange('today', ref);
      assert.equal(today.label, 'today');
      assert.equal(today.start.toISOString().slice(0, 10), '2026-10-14');

      const yesterday = assistantQueryService.resolveDateRange('yesterday', ref);
      assert.equal(yesterday.label, 'yesterday');

      const thisMonth = assistantQueryService.resolveDateRange('this_month', ref);
      assert.equal(thisMonth.start.toISOString().slice(0, 10), '2026-10-01');
      assert.equal(thisMonth.end.toISOString().slice(0, 10), '2026-10-31');

      const lastMonth = assistantQueryService.resolveDateRange('last_month', ref);
      assert.equal(lastMonth.start.toISOString().slice(0, 10), '2026-09-01');
      assert.equal(lastMonth.end.toISOString().slice(0, 10), '2026-09-30');

      const thisYear = assistantQueryService.resolveDateRange('this_year', ref);
      assert.equal(thisYear.start.toISOString().slice(0, 10), '2026-01-01');
      assert.equal(thisYear.end.toISOString().slice(0, 10), '2026-12-31');

      const fallback = assistantQueryService.resolveDateRange('invalid_preset', ref);
      assert.equal(fallback.label, 'this month');
    });

    test('UT-AI-005: resolveSpecificMonth handles full/abbreviated months and rejects invalid names', () => {
      const ref = new Date(Date.UTC(2026, 5, 1));
      const jan = assistantQueryService.resolveSpecificMonth('january', ref);
      assert.ok(jan);
      assert.equal(jan?.label, 'January 2026');
      assert.equal(jan?.end.toISOString().slice(0, 10), '2026-01-31');

      const invalid = assistantQueryService.resolveSpecificMonth('smarch', ref);
      assert.equal(invalid, null);
    });

    test('UT-AI-006: getTotalExpenses, getTotalIncome, getTopCategories, and comparisons compute deterministic values from mocked Prisma', async () => {
      (prisma.transaction as any).aggregate = async ({ where }: any) => {
        if (where.type === 'EXPENSE') return { _sum: { amount: 4500.5 }, _count: { id: 4 } };
        return { _sum: { amount: 25000 }, _count: { id: 1 } };
      };

      const start = new Date('2026-10-01T00:00:00Z');
      const end = new Date('2026-10-31T23:59:59Z');
      const exp = await assistantQueryService.getTotalExpenses('u1', start, end);
      const inc = await assistantQueryService.getTotalIncome('u1', start, end);
      assert.deepEqual(exp, { total: 4500.5, count: 4 });
      assert.deepEqual(inc, { total: 25000, count: 1 });

      (prisma.transaction as any).findMany = async () => [
        { amount: 600, category: 'Food & Dining' },
        { amount: 400, category: 'Shopping' },
      ];
      const top = await assistantQueryService.getTopCategories('u1', start, end, 5);
      assert.equal(top.totalExpenses, 1000);
      assert.equal(top.categories[0].percentage, 60);
      assert.equal(top.categories[1].percentage, 40);

      // Monthly comparison INCREASED
      let call = 0;
      (prisma.transaction as any).aggregate = async () => {
        call++;
        return call === 1 ? { _sum: { amount: 1500 }, _count: { id: 2 } } : { _sum: { amount: 1000 }, _count: { id: 2 } };
      };
      const comp = await assistantQueryService.getMonthlyComparison('u1', new Date('2026-10-15T00:00:00Z'));
      assert.equal(comp.trend, 'INCREASED');
      assert.equal(comp.difference, 500);
      assert.equal(comp.percentageChange, 50);
    });
  });

  describe('assistantLlmService - Validation, Grounding & Mocked OpenAI', () => {
    test('UT-AI-007: validateStructuredIntent normalizes valid payloads and rejects unsupported intents', () => {
      const svc = new AssistantLlmService();
      assert.throws(() => svc.validateStructuredIntent(null), /not an object/);
      assert.throws(() => svc.validateStructuredIntent({ intent: 'DELETE_ALL' }), /Unsupported intent/);

      const normalized = svc.validateStructuredIntent({
        intent: 'CATEGORY_SPENDING',
        datePreset: 'unsupported_preset',
        specificMonth: '  MARCH ',
        category: 'swiggy',
        limit: 99,
      });

      assert.equal(normalized.intent, 'CATEGORY_SPENDING');
      assert.equal(normalized.datePreset, 'this_month');
      assert.equal(normalized.specificMonth, 'march');
      assert.equal(normalized.category, 'Food & Dining');
      assert.equal(normalized.limit, 20);
    });

    test('UT-AI-008: verifyGroundedPhrasing accepts verified figures and rejects hallucinated or missing numbers', () => {
      const summary = { numericTotal: 12500, transactionCount: 3 };
      const allowed = collectNumbersFromObject(summary);

      assert.equal(
        verifyGroundedPhrasing('You spent ₹12,500 across 3 transactions.', allowed, [12500]),
        true
      );
      assert.equal(
        verifyGroundedPhrasing('You spent ₹99,999 across 3 transactions.', allowed, [12500]),
        false
      );
      assert.equal(
        verifyGroundedPhrasing('You had 3 transactions.', allowed, [12500]),
        false
      );
      assert.equal(verifyGroundedPhrasing('', allowed, [12500]), false);
    });

    test('UT-AI-009: extractIntent and phraseGroundedAnswer use mocked OpenAI client and fall back safely on error', async () => {
      const svc = new AssistantLlmService();
      // Inject mocked OpenAI client directly
      (svc as any).getClient = () => ({
        model: 'gpt-4o-mini',
        client: {
          chat: {
            completions: {
              create: async () => ({
                choices: [
                  {
                    message: {
                      content: JSON.stringify({
                        intent: 'TOTAL_EXPENSE',
                        datePreset: 'last_month',
                        specificMonth: null,
                        category: null,
                        limit: null,
                      }),
                    },
                  },
                ],
              }),
            },
          },
        },
      });

      const extracted = await svc.extractIntent('How much did I spend last month?');
      assert.ok(extracted);
      assert.equal(extracted?.intent, 'TOTAL_EXPENSE');
      assert.equal(extracted?.datePreset, 'last_month');
      assert.equal(extracted?.source, 'llm');

      // Mock phrasing that hallucinates a number -> must fall back to deterministic template
      (svc as any).getClient = () => ({
        model: 'gpt-4o-mini',
        client: {
          chat: {
            completions: {
              create: async () => ({
                choices: [{ message: { content: 'You spent ₹88888 this month.' } }],
              }),
            },
          },
        },
      });

      const phrased = await svc.phraseGroundedAnswer({
        userQuestion: 'How much did I spend?',
        intent: 'TOTAL_EXPENSE',
        aggregateSummary: { numericTotal: 500 },
        criticalNumbers: [500],
        fallbackTemplate: 'Your total expenses amount to ₹500.00.',
      });

      assert.equal(phrased.phrasedByLlm, false);
      assert.equal(phrased.answer, 'Your total expenses amount to ₹500.00.');
    });
  });

  describe('assistantNlpService - Classification & Execution', () => {
    test('UT-AI-010: classifyIntent maps greetings, expenses, income, comparisons, and unknown queries', () => {
      assert.equal(assistantNlpService.classifyIntent('Hello there').intent, 'GREETING');
      assert.equal(assistantNlpService.classifyIntent('How much did I spend today?').intent, 'TOTAL_EXPENSE');
      assert.equal(assistantNlpService.classifyIntent('How much did I spend today?').datePreset, 'today');
      assert.equal(assistantNlpService.classifyIntent('How much salary did I receive this month?').intent, 'CATEGORY_SPENDING');
      assert.equal(assistantNlpService.classifyIntent('How much income did I receive this month?').intent, 'TOTAL_INCOME');
      assert.equal(assistantNlpService.classifyIntent('Compare this month with last month').intent, 'MONTHLY_COMPARISON');
      assert.equal(assistantNlpService.classifyIntent('Compare this week with last week').intent, 'WEEKLY_COMPARISON');
      assert.equal(assistantNlpService.classifyIntent('What is my biggest expense?').limit, 1);
      assert.equal(assistantNlpService.classifyIntent('Show my 5 largest expenses').limit, 5);
      assert.equal(assistantNlpService.classifyIntent('Which category accounts for most of my expenses?').intent, 'TOP_CATEGORIES');
      assert.equal(assistantNlpService.classifyIntent('What is my average daily spending?').intent, 'AVERAGE_DAILY');
      assert.equal(assistantNlpService.classifyIntent('Tell me a joke about cats').intent, 'UNKNOWN');
    });

    test('UT-AI-011: classifyIntent resolves follow-up queries using active conversation context', () => {
      const ctx = {
        lastIntent: 'TOTAL_EXPENSE' as const,
        lastDatePreset: 'this_month',
        updatedAt: Date.now(),
      };
      const followTime = assistantNlpService.classifyIntent('What about last month?', ctx);
      assert.equal(followTime.intent, 'TOTAL_EXPENSE');
      assert.equal(followTime.datePreset, 'last_month');

      const followCat = assistantNlpService.classifyIntent('Only food', ctx);
      assert.equal(followCat.intent, 'CATEGORY_SPENDING');
      assert.equal(followCat.category, 'Food & Dining');

      const noCtx = assistantNlpService.classifyIntent('What about last month?', null);
      assert.equal(noCtx.intent, 'UNKNOWN');
    });

    test('UT-AI-012: processQuery executes deterministic totals in regex fallback mode without network', async () => {
      assistantQueryService.getTotalExpenses = async () => ({ total: 2450, count: 5 });
      const res = await assistantNlpService.processQuery('user-test-1', 'How much did I spend this month?', {
        forceFallback: true,
        resetContext: true,
      });

      assert.equal(res.intent, 'TOTAL_EXPENSE');
      assert.equal(res.data.total, 2450);
      assert.equal(res.data.count, 5);
      assert.equal(res.meta?.source, 'regex_fallback');
      assert.match(res.answer, /2,450\.00/);
    });

    test('UT-AI-015: executeIntent formats deterministic responses for INCOME, CATEGORY, TOP_CATEGORIES, LARGEST, COMPARISONS, AVERAGE_DAILY, GREETING & UNKNOWN', async () => {
      assistantQueryService.getTotalIncome = async () => ({ total: 50000, count: 2 });
      const incRes = await assistantNlpService.executeIntent('u1', { intent: 'TOTAL_INCOME', datePreset: 'this_month' });
      assert.equal(incRes.intent, 'TOTAL_INCOME');
      assert.match(incRes.answer, /50,000\.00/);

      assistantQueryService.getCategorySpending = async () => ({
        category: 'Food & Dining',
        total: 1200,
        count: 3,
        transactions: [{ id: '1', title: 'Swiggy', amount: 400, date: new Date('2026-10-01') }],
      });
      const catRes = await assistantNlpService.executeIntent('u1', {
        intent: 'CATEGORY_SPENDING',
        datePreset: 'this_month',
        category: 'Food & Dining',
      });
      assert.equal(catRes.data.total, 1200);

      assistantQueryService.getTopCategories = async () => ({
        categories: [{ category: 'Food & Dining', total: 1200, count: 3, percentage: 60 }],
        totalExpenses: 2000,
      });
      const topRes = await assistantNlpService.executeIntent('u1', { intent: 'TOP_CATEGORIES', datePreset: 'this_month' });
      assert.equal(topRes.data.topCategory, 'Food & Dining');

      assistantQueryService.getLargestExpenses = async () => [
        { id: '1', title: 'Laptop', amount: 45000, category: 'Shopping', date: new Date('2026-10-01') },
      ];
      const singleMax = await assistantNlpService.executeIntent('u1', {
        intent: 'LARGEST_EXPENSES',
        datePreset: 'this_month',
        limit: 1,
      });
      assert.match(singleMax.answer, /Laptop/);

      const multiMax = await assistantNlpService.executeIntent('u1', {
        intent: 'LARGEST_EXPENSES',
        datePreset: 'this_month',
        limit: 5,
      });
      assert.match(multiMax.answer, /1\. Laptop/);

      assistantQueryService.getMonthlyComparison = async () => ({
        currentPeriodLabel: 'this month',
        currentTotal: 800,
        previousPeriodLabel: 'last month',
        previousTotal: 1000,
        difference: -200,
        percentageChange: -20,
        trend: 'DECREASED',
      });
      const mComp = await assistantNlpService.executeIntent('u1', { intent: 'MONTHLY_COMPARISON', datePreset: 'this_month' });
      assert.match(mComp.answer, /decreased/);

      assistantQueryService.getWeeklyComparison = async () => ({
        currentPeriodLabel: 'this week',
        currentTotal: 500,
        previousPeriodLabel: 'last week',
        previousTotal: 500,
        difference: 0,
        percentageChange: 0,
        trend: 'NO_CHANGE',
      });
      const wComp = await assistantNlpService.executeIntent('u1', { intent: 'WEEKLY_COMPARISON', datePreset: 'this_week' });
      assert.match(wComp.answer, /unchanged/);

      assistantQueryService.getAverageDailySpending = async () => ({ avgDaily: 150, total: 4500, days: 30 });
      const avgRes = await assistantNlpService.executeIntent('u1', { intent: 'AVERAGE_DAILY', datePreset: 'this_month' });
      assert.equal(avgRes.data.avgDaily, 150);

      const greetRes = await assistantNlpService.executeIntent('u1', { intent: 'GREETING', datePreset: 'this_month' });
      assert.equal(greetRes.intent, 'GREETING');

      const unkRes = await assistantNlpService.executeIntent('u1', { intent: 'UNKNOWN', datePreset: 'this_month' });
      assert.equal(unkRes.intent, 'UNKNOWN');
    });

    test('UT-AI-016: assistantQueryService covers getCategorySpending, getLargestExpenses, getWeeklyComparison, getAverageDailySpending & this_week/last_week presets', async () => {
      const ref = new Date(Date.UTC(2026, 9, 18, 12, 0, 0)); // Sunday
      const tw = assistantQueryService.resolveDateRange('this_week', ref);
      const lw = assistantQueryService.resolveDateRange('last_week', ref);
      assert.equal(tw.label, 'this week');
      assert.equal(lw.label, 'last week');

      (prisma.transaction as any).findMany = async () => [
        { id: '1', title: 'Swiggy', amount: 300, category: 'Food & Dining', date: new Date('2026-10-10') },
      ];
      const cat = await assistantQueryService.getCategorySpending('u1', 'Food\0', tw.start, tw.end);
      assert.equal(cat.total, 300);

      const largest = await assistantQueryService.getLargestExpenses('u1', tw.start, tw.end, 3);
      assert.equal(largest.length, 1);

      (prisma.transaction as any).aggregate = async () => ({ _sum: { amount: 700 }, _count: { id: 2 } });
      const wComp = await assistantQueryService.getWeeklyComparison('u1', ref);
      assert.equal(wComp.trend, 'NO_CHANGE');

      const avg = await assistantQueryService.getAverageDailySpending(
        'u1',
        new Date('2026-10-01T00:00:00Z'),
        new Date('2026-10-10T23:59:59Z')
      );
      assert.equal(avg.days, 10);
      assert.equal(avg.avgDaily, 70);
    });
  });

  describe('assistant.controller', () => {
    test('UT-AI-013: chatWithAssistant validates auth, message type, empty string, and 500-char limit', async () => {
      const { res: r1, state: s1 } = createMockRes();
      await chatWithAssistant(createMockReq({ body: { message: 'hi' } }), r1);
      assert.equal(s1.statusCode, 401);

      const { res: r2, state: s2 } = createMockRes();
      await chatWithAssistant(createMockReq({ user: { id: 'ctrl-u1' }, body: { message: 123 } }), r2);
      assert.equal(s2.statusCode, 400);

      const { res: r3, state: s3 } = createMockRes();
      await chatWithAssistant(createMockReq({ user: { id: 'ctrl-u1' }, body: { message: '   ' } }), r3);
      assert.equal(s3.statusCode, 400);

      const { res: r4, state: s4 } = createMockRes();
      await chatWithAssistant(createMockReq({ user: { id: 'ctrl-u1' }, body: { message: 'a'.repeat(501) } }), r4);
      assert.equal(s4.statusCode, 400);

      assistantQueryService.getTotalExpenses = async () => ({ total: 100, count: 1 });
      const { res: r5, state: s5 } = createMockRes();
      await chatWithAssistant(createMockReq({ user: { id: 'ctrl-u1' }, body: { message: 'Hello', resetContext: true } }), r5);
      assert.equal(s5.statusCode, 200);
      assert.equal(s5.body.intent, 'GREETING');
    });

    test('UT-AI-014: resetAssistantContext requires auth and returns success on authenticated call', async () => {
      const { res: r1, state: s1 } = createMockRes();
      await resetAssistantContext(createMockReq(), r1);
      assert.equal(s1.statusCode, 401);

      const { res: r2, state: s2 } = createMockRes();
      await resetAssistantContext(createMockReq({ user: { id: 'ctrl-u1' } }), r2);
      assert.equal(s2.statusCode, 200);
      assert.equal(s2.body.success, true);
    });
  });
});
