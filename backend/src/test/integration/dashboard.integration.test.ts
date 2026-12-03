import test, { describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { loginRateLimiter, registerRateLimiter } from '../../middleware/rateLimiter';
import {
  assertSafeTestDatabase,
  resetTestDatabase,
  startTestServer,
  apiRequest,
} from './integrationHelper';

describe('IT-DASH: Dashboard and Insights PostgreSQL Aggregation Integration', () => {
  let srv: Awaited<ReturnType<typeof startTestServer>>;
  let token = '';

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
      body: { name: 'Dash User', email: 'dash@example.com', password: 'Password@123' },
    });
    const login = await apiRequest(srv.baseUrl, 'POST', '/api/auth/login', {
      body: { email: 'dash@example.com', password: 'Password@123' },
    });
    token = login.body.token;
  });

  test('IT-DASH-001: Empty DB state returns zero summary, empty categories, 6 zeroed months, and zero analytics', async () => {
    const sum = await apiRequest(srv.baseUrl, 'GET', '/api/dashboard/summary', { token });
    assert.equal(sum.status, 200);
    assert.deepEqual(sum.body, { totalIncome: 0, totalExpenses: 0, balance: 0 });

    const cats = await apiRequest(srv.baseUrl, 'GET', '/api/dashboard/categories', { token });
    assert.equal(cats.status, 200);
    assert.deepEqual(cats.body.categories, []);

    const monthly = await apiRequest(srv.baseUrl, 'GET', '/api/dashboard/monthly-summary', { token });
    assert.equal(monthly.status, 200);
    assert.equal(monthly.body.monthlySummary.length, 6);
    assert.ok(monthly.body.monthlySummary.every((m: any) => m.income === 0 && m.expenses === 0 && m.balance === 0));

    const analytics = await apiRequest(
      srv.baseUrl,
      'GET',
      '/api/dashboard/analytics?startDate=2026-10-01&endDate=2026-10-07',
      { token }
    );
    assert.equal(analytics.status, 200);
    assert.equal(analytics.body.summary.totalSpending, 0);
    assert.equal(analytics.body.summary.transactionCount, 0);
  });

  test('IT-DASH-002: Summary, category breakdown, and monthly summary reflect persisted DB records deterministically', async () => {
    const now = new Date();
    const currIso = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 5, 10, 0, 0)).toISOString();
    const currMonthKey = currIso.slice(0, 7);

    const seeds = [
      { title: 'Salary', amount: 80000, type: 'INCOME', category: 'Work & Salary', date: currIso },
      { title: 'Rent', amount: 22000, type: 'EXPENSE', category: 'Housing & Rent', date: currIso },
      { title: 'Swiggy', amount: 1500.5, type: 'EXPENSE', category: 'Food & Dining', date: currIso },
      { title: 'Zomato', amount: 499.5, type: 'EXPENSE', category: 'Food & Dining', date: currIso },
    ];

    for (const s of seeds) {
      assert.equal((await apiRequest(srv.baseUrl, 'POST', '/api/transactions', { token, body: s })).status, 201);
    }

    const sum = await apiRequest(srv.baseUrl, 'GET', '/api/dashboard/summary', { token });
    assert.deepEqual(sum.body, {
      totalIncome: 80000,
      totalExpenses: 24000,
      balance: 56000,
    });

    const cats = await apiRequest(srv.baseUrl, 'GET', '/api/dashboard/categories', { token });
    assert.deepEqual(cats.body.categories, [
      { category: 'Housing & Rent', total: 22000 },
      { category: 'Food & Dining', total: 2000 },
    ]);

    const monthly = await apiRequest(srv.baseUrl, 'GET', '/api/dashboard/monthly-summary', { token });
    const curr = monthly.body.monthlySummary.find((m: any) => m.month === currMonthKey);
    assert.equal(curr.income, 80000);
    assert.equal(curr.expenses, 24000);
    assert.equal(curr.balance, 56000);
  });

  test('IT-DASH-003: /api/dashboard/analytics computes date-filtered spending, previous period delta, timeSeries, and topMerchants', async () => {
    const txs = [
      { title: 'Previous Period Spend', amount: 1000, type: 'EXPENSE', category: 'Shopping', date: '2026-09-25T10:00:00.000Z' },
      { title: 'Bonus Income', amount: 50000, type: 'INCOME', category: 'Work & Salary', date: '2026-10-02T10:00:00.000Z' },
      { title: 'Starbucks', amount: 400, type: 'EXPENSE', category: 'Food & Dining', date: '2026-10-02T12:00:00.000Z' },
      { title: 'Starbucks', amount: 600, type: 'EXPENSE', category: 'Food & Dining', date: '2026-10-04T12:00:00.000Z' },
      { title: 'Uber', amount: 300, type: 'EXPENSE', category: 'Travel & Transport', date: '2026-10-05T12:00:00.000Z' },
    ];
    for (const t of txs) {
      await apiRequest(srv.baseUrl, 'POST', '/api/transactions', { token, body: t });
    }

    const res = await apiRequest(
      srv.baseUrl,
      'GET',
      '/api/dashboard/analytics?startDate=2026-10-01&endDate=2026-10-10',
      { token }
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.summary.totalSpending, 1300);
    assert.equal(res.body.summary.largestExpense, 600);
    assert.equal(res.body.summary.transactionCount, 3);
    assert.equal(res.body.prevSummary.totalSpending, 1000);
    assert.equal(res.body.topMerchants[0].title, 'Starbucks');
    assert.equal(res.body.topMerchants[0].total, 1000);
    assert.equal(res.body.topMerchants[0].count, 2);
  });
});

