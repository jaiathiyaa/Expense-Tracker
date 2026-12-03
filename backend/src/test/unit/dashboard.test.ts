import test, { describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../../lib/prisma';
import {
  getAnalytics,
  getDashboardSummary,
  getCategoryBreakdown,
  getMonthlySummary,
} from '../../controllers/dashboard.controller';
import { createMockReq, createMockRes } from './testHelpers';

describe('Backend Dashboard & Analytics Unit Tests', () => {
  const origPrismaTx = { ...prisma.transaction };
  const origConsoleError = console.error;

  beforeEach(() => {
    console.error = () => {};
  });

  afterEach(() => {
    Object.assign(prisma.transaction, origPrismaTx);
    console.error = origConsoleError;
  });

  describe('getDashboardSummary', () => {
    test('UT-DASHBOARD-001: returns 401 when user is unauthenticated', async () => {
      const { res, state } = createMockRes();
      await getDashboardSummary(createMockReq(), res);
      assert.equal(state.statusCode, 401);
    });

    test('UT-DASHBOARD-002: calculates totalIncome, totalExpenses, and balance accurately', async () => {
      (prisma.transaction as any).aggregate = async ({ where }: any) => {
        if (where.type === 'INCOME') return { _sum: { amount: 75000.5 } };
        return { _sum: { amount: 23450.25 } };
      };

      const { res, state } = createMockRes();
      await getDashboardSummary(createMockReq({ user: { id: 'u1' } }), res);

      assert.equal(state.statusCode, 200);
      assert.deepEqual(state.body, {
        totalIncome: 75000.5,
        totalExpenses: 23450.25,
        balance: 51550.25,
      });
    });

    test('UT-DASHBOARD-003: handles empty dataset by returning zero totals and balance', async () => {
      (prisma.transaction as any).aggregate = async () => ({ _sum: { amount: null } });

      const { res, state } = createMockRes();
      await getDashboardSummary(createMockReq({ user: { id: 'u1' } }), res);

      assert.equal(state.statusCode, 200);
      assert.deepEqual(state.body, {
        totalIncome: 0,
        totalExpenses: 0,
        balance: 0,
      });
    });
  });

  describe('getCategoryBreakdown', () => {
    test('UT-DASHBOARD-004: aggregates expenses by category and converts amounts to numbers', async () => {
      (prisma.transaction as any).groupBy = async () => [
        { category: 'Food & Dining', _sum: { amount: '1250.75' } },
        { category: null, _sum: { amount: 300 } },
      ];

      const { res, state } = createMockRes();
      await getCategoryBreakdown(createMockReq({ user: { id: 'u1' } }), res);

      assert.equal(state.statusCode, 200);
      assert.deepEqual(state.body.categories, [
        { category: 'Food & Dining', total: 1250.75 },
        { category: null, total: 300 },
      ]);
    });
  });

  describe('getMonthlySummary', () => {
    test('UT-DASHBOARD-005: returns 6-month zero-padded summary with monthly income, expenses, and balance', async () => {
      const now = new Date();
      const currMonthDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 10));
      const currMonthKey = currMonthDate.toISOString().slice(0, 7);

      (prisma.transaction as any).findMany = async () => [
        { type: 'INCOME', amount: 50000, date: currMonthDate },
        { type: 'EXPENSE', amount: 1234.56, date: currMonthDate },
        { type: 'EXPENSE', amount: 765.44, date: currMonthDate },
      ];

      const { res, state } = createMockRes();
      await getMonthlySummary(createMockReq({ user: { id: 'u1' } }), res);

      assert.equal(state.statusCode, 200);
      assert.equal(state.body.monthlySummary.length, 6);
      const currEntry = state.body.monthlySummary.find((m: any) => m.month === currMonthKey);
      assert.ok(currEntry);
      assert.equal(currEntry.income, 50000);
      assert.equal(currEntry.expenses, 2000);
      assert.equal(currEntry.balance, 48000);
    });
  });

  describe('getAnalytics', () => {
    test('UT-DASHBOARD-006: rejects missing, malformed, or inverted date ranges with 400', async () => {
      const badQueries = [
        {},
        { startDate: '2026-10-01' },
        { startDate: 'invalid', endDate: '2026-10-10' },
        { startDate: '2026-10-20', endDate: '2026-10-01' },
      ];
      for (const query of badQueries) {
        const { res, state } = createMockRes();
        await getAnalytics(createMockReq({ user: { id: 'u1' }, query: query as any }), res);
        assert.equal(state.statusCode, 400);
      }
    });

    test('UT-DASHBOARD-007: computes daily analytics, category aggregation, topMerchants, and excludes INCOME from spending', async () => {
      let callIndex = 0;
      (prisma.transaction as any).findMany = async () => {
        callIndex++;
        if (callIndex === 1) {
          return [
            { id: '1', title: 'Swiggy', amount: 450, type: 'EXPENSE', category: 'Food & Dining', date: new Date('2026-10-01T10:00:00Z') },
            { id: '2', title: 'Swiggy', amount: 550, type: 'EXPENSE', category: 'Food & Dining', date: new Date('2026-10-02T10:00:00Z') },
            { id: '3', title: 'Salary', amount: 60000, type: 'INCOME', category: 'Salary', date: new Date('2026-10-02T10:00:00Z') },
            { id: '4', title: 'Uber', amount: 200, type: 'EXPENSE', category: null, date: new Date('2026-10-03T10:00:00Z') },
          ];
        }
        return [
          { amount: 800, type: 'EXPENSE', category: 'Food & Dining' },
          { amount: 1000, type: 'INCOME', category: 'Salary' },
        ];
      };

      const { res, state } = createMockRes();
      await getAnalytics(
        createMockReq({ user: { id: 'u1' }, query: { startDate: '2026-10-01', endDate: '2026-10-04' } }),
        res
      );

      assert.equal(state.statusCode, 200);
      assert.equal(state.body.period.granularity, 'day');
      assert.equal(state.body.summary.totalSpending, 1200);
      assert.equal(state.body.summary.largestExpense, 550);
      assert.equal(state.body.summary.transactionCount, 3);
      assert.equal(state.body.prevSummary.totalSpending, 800);
      assert.deepEqual(state.body.categories, [
        { category: 'Food & Dining', total: 1000 },
        { category: 'Other', total: 200 },
      ]);
      assert.equal(state.body.topMerchants[0].title, 'Swiggy');
      assert.equal(state.body.topMerchants[0].count, 2);
      assert.equal(state.body.topMerchants[0].total, 1000);
      assert.equal(state.body.timeSeries.length, 4);
    });

    test('UT-DASHBOARD-008: selects weekly granularity for 32-93 day ranges and monthly for >93 day ranges', async () => {
      (prisma.transaction as any).findMany = async () => [];

      const { res: rWeek, state: sWeek } = createMockRes();
      await getAnalytics(
        createMockReq({ user: { id: 'u1' }, query: { startDate: '2026-08-01', endDate: '2026-09-30' } }),
        rWeek
      );
      assert.equal(sWeek.statusCode, 200);
      assert.equal(sWeek.body.period.granularity, 'week');

      const { res: rMonth, state: sMonth } = createMockRes();
      await getAnalytics(
        createMockReq({ user: { id: 'u1' }, query: { startDate: '2026-01-01', endDate: '2026-12-31' } }),
        rMonth
      );
      assert.equal(sMonth.statusCode, 200);
      assert.equal(sMonth.body.period.granularity, 'month');
      assert.equal(sMonth.body.timeSeries.length, 12);
    });
  });
});

