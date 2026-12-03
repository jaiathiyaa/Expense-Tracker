import test, { describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../../lib/prisma';
import { loginRateLimiter, registerRateLimiter } from '../../middleware/rateLimiter';
import {
  assertSafeTestDatabase,
  resetTestDatabase,
  startTestServer,
  apiRequest,
} from './integrationHelper';

describe('IT-SEC-EXP: CSV Export & Security Integration', () => {
  let srv: Awaited<ReturnType<typeof startTestServer>>;
  let token = '';
  let userId = '';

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
    await resetTestDatabase();
    await apiRequest(srv.baseUrl, 'POST', '/api/auth/register', {
      body: { name: 'Sec User', email: 'sec@example.com', password: 'Password@123' },
    });
    const login = await apiRequest(srv.baseUrl, 'POST', '/api/auth/login', {
      body: { email: 'sec@example.com', password: 'Password@123' },
    });
    token = login.body.token;
    userId = login.body.user.id;
  });

  test('IT-EXP-001: GET /api/transactions/export generates RFC-4180 CSV with formula-injection neutralization from PostgreSQL', async () => {
    await apiRequest(srv.baseUrl, 'POST', '/api/transactions', {
      token,
      body: {
        title: '=CMD("calc")',
        amount: 350.5,
        type: 'EXPENSE',
        category: 'Food, Dining',
        description: 'Note "quoted"',
        date: '2026-10-25T10:00:00.000Z',
      },
    });

    const exp = await apiRequest(srv.baseUrl, 'GET', '/api/transactions/export', { token });
    assert.equal(exp.status, 200);
    assert.match(exp.headers.get('content-type') || '', /text\/csv/);
    assert.equal(exp.headers.get('content-disposition'), 'attachment; filename="transactions.csv"');

    const lines = exp.rawText.split('\r\n');
    assert.equal(lines[0], 'ID,Date,Title,Type,Category,Amount,Description');
    assert.ok(lines[1].includes(`"'=CMD(""calc"")"`));
    assert.ok(lines[1].includes(`"Food, Dining"`));
    assert.ok(lines[1].includes(`"350.50"`));
    assert.ok(lines[1].includes(`"Note ""quoted"""`));
  });

  test('IT-EXP-002: GET /api/transactions/export returns header-only CSV when user has 0 transactions', async () => {
    const exp = await apiRequest(srv.baseUrl, 'GET', '/api/transactions/export', { token });
    assert.equal(exp.status, 200);
    assert.equal(exp.rawText, 'ID,Date,Title,Type,Category,Amount,Description');
  });

  test('IT-SEC-001: Auth endpoints never return password hashes in API responses', async () => {
    const reg = await apiRequest(srv.baseUrl, 'POST', '/api/auth/register', {
      body: { name: 'NoLeak', email: 'noleak@example.com', password: 'Password@123' },
    });
    const login = await apiRequest(srv.baseUrl, 'POST', '/api/auth/login', {
      body: { email: 'noleak@example.com', password: 'Password@123' },
    });
    const me = await apiRequest(srv.baseUrl, 'GET', '/api/auth/me', { token: login.body.token });
    const byId = await apiRequest(srv.baseUrl, 'GET', `/api/users/${login.body.user.id}`, {
      token: login.body.token,
    });

    for (const payload of [reg.rawText, login.rawText, me.rawText, byId.rawText]) {
      assert.equal(payload.includes('password'), false);
      assert.equal(payload.includes('$2b$'), false);
    }
  });

  test('IT-SEC-002: All protected endpoints reject unauthenticated access with 401', async () => {
    const endpoints: Array<[string, string]> = [
      ['GET', '/api/auth/me'],
      ['PUT', '/api/auth/profile'],
      ['GET', '/api/transactions'],
      ['POST', '/api/transactions'],
      ['GET', '/api/transactions/export'],
      ['GET', '/api/dashboard/summary'],
      ['GET', '/api/dashboard/categories'],
      ['GET', '/api/dashboard/monthly-summary'],
      ['GET', '/api/dashboard/analytics'],
      ['POST', '/api/assistant/chat'],
      ['GET', `/api/users/${userId}`],
    ];

    for (const [method, path] of endpoints) {
      const res = await apiRequest(srv.baseUrl, method, path);
      assert.equal(res.status, 401, `Expected 401 for ${method} ${path}, got ${res.status}`);
    }
  });

  test('IT-SEC-003: SQL injection payloads in transaction fields are safely parameterized by Prisma', async () => {
    const sqliTitle = "Lunch'; DROP TABLE \"Transaction\"; --";
    const createRes = await apiRequest(srv.baseUrl, 'POST', '/api/transactions', {
      token,
      body: { title: sqliTitle, amount: 100, type: 'EXPENSE', category: "Food' OR '1'='1" },
    });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.body.title, sqliTitle);

    const count = await prisma.transaction.count({ where: { userId } });
    assert.equal(count, 1);
  });

  test('IT-SEC-004: Login rate limiter blocks excessive brute-force attempts with 429', async () => {
    loginRateLimiter.reset();
    for (let i = 0; i < 10; i++) {
      const res = await apiRequest(srv.baseUrl, 'POST', '/api/auth/login', {
        body: { email: 'sec@example.com', password: 'WrongPassword' },
      });
      assert.equal(res.status, 401);
    }

    const blocked = await apiRequest(srv.baseUrl, 'POST', '/api/auth/login', {
      body: { email: 'sec@example.com', password: 'WrongPassword' },
    });
    assert.equal(blocked.status, 429);
    assert.ok(blocked.headers.get('retry-after'));
  });
});

