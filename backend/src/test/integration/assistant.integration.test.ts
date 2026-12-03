import test, { describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { assistantLlmService } from '../../services/assistantLlmService';
import { assistantContextService } from '../../services/assistantContextService';
import { loginRateLimiter, registerRateLimiter } from '../../middleware/rateLimiter';
import {
  assertSafeTestDatabase,
  resetTestDatabase,
  startTestServer,
  apiRequest,
} from './integrationHelper';

describe('IT-AI: AI Financial Assistant API + PostgreSQL Integration', () => {
  let srv: Awaited<ReturnType<typeof startTestServer>>;
  let tokenA = '';
  let userAId = '';
  let tokenB = '';
  const origExtractIntent = assistantLlmService.extractIntent.bind(assistantLlmService);
  const origPhrase = assistantLlmService.phraseGroundedAnswer.bind(assistantLlmService);
  const origApiKey = process.env.OPENAI_API_KEY;

  before(async () => {
    assertSafeTestDatabase();
    srv = await startTestServer();
  });

  after(async () => {
    await srv.close();
  });

  beforeEach(async () => {
    loginRateLimiter.reset();
    registerRateLimiter.reset();
    delete process.env.OPENAI_API_KEY;
    await resetTestDatabase();

    await apiRequest(srv.baseUrl, 'POST', '/api/auth/register', {
      body: { name: 'AI User A', email: 'aia@example.com', password: 'Password@123' },
    });
    const la = await apiRequest(srv.baseUrl, 'POST', '/api/auth/login', {
      body: { email: 'aia@example.com', password: 'Password@123' },
    });
    tokenA = la.body.token;
    userAId = la.body.user.id;

    await apiRequest(srv.baseUrl, 'POST', '/api/auth/register', {
      body: { name: 'AI User B', email: 'aib@example.com', password: 'Password@123' },
    });
    const lb = await apiRequest(srv.baseUrl, 'POST', '/api/auth/login', {
      body: { email: 'aib@example.com', password: 'Password@123' },
    });
    tokenB = lb.body.token;

    assistantContextService.clearContext(userAId);
  });

  afterEach(() => {
    (assistantLlmService as any).extractIntent = origExtractIntent;
    (assistantLlmService as any).phraseGroundedAnswer = origPhrase;
    if (origApiKey !== undefined) process.env.OPENAI_API_KEY = origApiKey;
    else delete process.env.OPENAI_API_KEY;
  });

  test('IT-AI-001: Rejects unauthenticated /api/assistant/chat and /api/assistant/reset with 401', async () => {
    assert.equal((await apiRequest(srv.baseUrl, 'POST', '/api/assistant/chat', { body: { message: 'hi' } })).status, 401);
    assert.equal((await apiRequest(srv.baseUrl, 'POST', '/api/assistant/reset')).status, 401);
  });

  test('IT-AI-002: Missing OpenAI key triggers deterministic regex fallback backed by real PostgreSQL totals', async () => {
    const nowIso = new Date().toISOString();
    await apiRequest(srv.baseUrl, 'POST', '/api/transactions', {
      token: tokenA,
      body: { title: 'Swiggy', amount: 650, type: 'EXPENSE', category: 'Food & Dining', date: nowIso },
    });
    await apiRequest(srv.baseUrl, 'POST', '/api/transactions', {
      token: tokenA,
      body: { title: 'Uber', amount: 350, type: 'EXPENSE', category: 'Travel & Transport', date: nowIso },
    });
    // User B data must never leak into User A's assistant totals
    await apiRequest(srv.baseUrl, 'POST', '/api/transactions', {
      token: tokenB,
      body: { title: 'User B Luxury', amount: 99000, type: 'EXPENSE', category: 'Shopping', date: nowIso },
    });

    const chat = await apiRequest(srv.baseUrl, 'POST', '/api/assistant/chat', {
      token: tokenA,
      body: { message: 'How much did I spend this month?' },
    });
    assert.equal(chat.status, 200);
    assert.equal(chat.body.intent, 'TOTAL_EXPENSE');
    assert.equal(chat.body.data.total, 1000);
    assert.equal(chat.body.data.count, 2);
    assert.equal(chat.body.meta.source, 'regex_fallback');
  });

  test('IT-AI-003: Mocked LLM intent extraction uses PostgreSQL totals and rejects hallucinated phrasing', async () => {
    const nowIso = new Date().toISOString();
    await apiRequest(srv.baseUrl, 'POST', '/api/transactions', {
      token: tokenA,
      body: { title: 'Dinner', amount: 1200, type: 'EXPENSE', category: 'Food & Dining', date: nowIso },
    });

    (assistantLlmService as any).extractIntent = async () => ({
      intent: 'CATEGORY_SPENDING',
      datePreset: 'this_month',
      category: 'Food & Dining',
      source: 'llm',
      modelUsed: 'mock-gpt-4o-mini',
    });

    // Simulate hallucinated LLM phrasing returning wrong number (99999)
    (assistantLlmService as any).getClient = () => ({
      model: 'mock-gpt-4o-mini',
      client: {
        chat: {
          completions: {
            create: async () => ({
              choices: [{ message: { content: 'You spent ₹99,999 on Food & Dining!' } }],
            }),
          },
        },
      },
    });

    const chat = await apiRequest(srv.baseUrl, 'POST', '/api/assistant/chat', {
      token: tokenA,
      body: { message: 'What did I spend on eating out?' },
    });

    assert.equal(chat.status, 200);
    assert.equal(chat.body.intent, 'CATEGORY_SPENDING');
    assert.equal(chat.body.data.total, 1200);
    assert.equal(chat.body.meta.source, 'llm');
    assert.equal(chat.body.meta.phrasedByLlm, false);
    assert.match(chat.body.answer, /1,200\.00/);
  });

  test('IT-AI-004: Conversation context persists across follow-up turns and clears on /api/assistant/reset', async () => {
    const nowIso = new Date().toISOString();
    await apiRequest(srv.baseUrl, 'POST', '/api/transactions', {
      token: tokenA,
      body: { title: 'Coffee', amount: 250, type: 'EXPENSE', category: 'Food & Dining', date: nowIso },
    });

    const t1 = await apiRequest(srv.baseUrl, 'POST', '/api/assistant/chat', {
      token: tokenA,
      body: { message: 'How much did I spend this month?' },
    });
    assert.equal(t1.status, 200);
    assert.equal(t1.body.intent, 'TOTAL_EXPENSE');

    const t2 = await apiRequest(srv.baseUrl, 'POST', '/api/assistant/chat', {
      token: tokenA,
      body: { message: 'Only food' },
    });
    assert.equal(t2.status, 200);
    assert.equal(t2.body.intent, 'CATEGORY_SPENDING');
    assert.equal(t2.body.data.total, 250);

    const reset = await apiRequest(srv.baseUrl, 'POST', '/api/assistant/reset', { token: tokenA });
    assert.equal(reset.status, 200);
    assert.equal(reset.body.success, true);

    const t3 = await apiRequest(srv.baseUrl, 'POST', '/api/assistant/chat', {
      token: tokenA,
      body: { message: 'What about last month?' },
    });
    assert.equal(t3.status, 200);
    assert.equal(t3.body.intent, 'UNKNOWN');
  });

  test('IT-AI-005: Rejects empty and >500-char assistant messages with 400', async () => {
    assert.equal(
      (await apiRequest(srv.baseUrl, 'POST', '/api/assistant/chat', { token: tokenA, body: { message: '   ' } })).status,
      400
    );
    assert.equal(
      (
        await apiRequest(srv.baseUrl, 'POST', '/api/assistant/chat', {
          token: tokenA,
          body: { message: 'x'.repeat(501) },
        })
      ).status,
      400
    );
  });
});

