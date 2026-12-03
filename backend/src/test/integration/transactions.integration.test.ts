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

describe('IT-TX: Transaction API Lifecycle Integration', () => {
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
      body: { name: 'Tx Tester', email: 'tx@example.com', password: 'Password@123' },
    });
    const login = await apiRequest(srv.baseUrl, 'POST', '/api/auth/login', {
      body: { email: 'tx@example.com', password: 'Password@123' },
    });
    token = login.body.token;
    userId = login.body.user.id;
  });

  test('IT-TX-001: Full transaction lifecycle (create expense & income, get by ID, update, delete)', async () => {
    const exp = await apiRequest(srv.baseUrl, 'POST', '/api/transactions', {
      token,
      body: {
        title: 'Swiggy Dinner',
        amount: 425.75,
        type: 'EXPENSE',
        category: 'Food & Dining',
        date: '2026-10-15T18:30:00.000Z',
        description: 'Biryani',
      },
    });
    assert.equal(exp.status, 201);
    assert.equal(exp.body.type, 'EXPENSE');
    assert.equal(exp.body.amount, 425.75);

    const inc = await apiRequest(srv.baseUrl, 'POST', '/api/transactions', {
      token,
      body: {
        title: 'October Salary',
        amount: 65000,
        type: 'INCOME',
        category: 'Work & Salary',
        date: '2026-10-01T09:00:00.000Z',
      },
    });
    assert.equal(inc.status, 201);
    assert.equal(inc.body.type, 'INCOME');

    const fetched = await apiRequest(srv.baseUrl, 'GET', `/api/transactions/${exp.body.id}`, { token });
    assert.equal(fetched.status, 200);
    assert.equal(fetched.body.title, 'Swiggy Dinner');

    const updated = await apiRequest(srv.baseUrl, 'PUT', `/api/transactions/${exp.body.id}`, {
      token,
      body: {
        title: 'Swiggy Updated',
        amount: 450,
        type: 'EXPENSE',
        category: 'Food & Dining',
        date: '2026-10-15T19:00:00.000Z',
      },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.title, 'Swiggy Updated');
    assert.equal(updated.body.amount, 450);

    const del = await apiRequest(srv.baseUrl, 'DELETE', `/api/transactions/${exp.body.id}`, { token });
    assert.equal(del.status, 200);

    const afterDel = await apiRequest(srv.baseUrl, 'GET', `/api/transactions/${exp.body.id}`, { token });
    assert.equal(afterDel.status, 404);
  });

  test('IT-TX-002: Pagination and sorting over persisted PostgreSQL records', async () => {
    const amounts = [100, 300, 200, 500, 400];
    for (let i = 0; i < amounts.length; i++) {
      await apiRequest(srv.baseUrl, 'POST', '/api/transactions', {
        token,
        body: {
          title: `Tx ${i}`,
          amount: amounts[i],
          type: 'EXPENSE',
          date: `2026-10-0${i + 1}T10:00:00.000Z`,
        },
      });
    }

    const p1 = await apiRequest(srv.baseUrl, 'GET', '/api/transactions?page=1&limit=2&sortBy=amount&order=desc', { token });
    assert.equal(p1.status, 200);
    assert.equal(p1.body.data.length, 2);
    assert.equal(p1.body.data[0].amount, 500);
    assert.equal(p1.body.data[1].amount, 400);
    assert.deepEqual(p1.body.pagination, {
      total: 5,
      page: 1,
      limit: 2,
      totalPages: 3,
      hasNextPage: true,
      hasPrevPage: false,
    });
  });

  test('IT-TX-003: Date range & type filtering and delete by range', async () => {
    await apiRequest(srv.baseUrl, 'POST', '/api/transactions', {
      token,
      body: { title: 'Oct 5 Exp', amount: 150, type: 'EXPENSE', date: '2026-10-05T10:00:00.000Z' },
    });
    await apiRequest(srv.baseUrl, 'POST', '/api/transactions', {
      token,
      body: { title: 'Oct 15 Inc', amount: 2000, type: 'INCOME', date: '2026-10-15T10:00:00.000Z' },
    });
    await apiRequest(srv.baseUrl, 'POST', '/api/transactions', {
      token,
      body: { title: 'Oct 25 Exp', amount: 250, type: 'EXPENSE', date: '2026-10-25T10:00:00.000Z' },
    });

    const filtered = await apiRequest(
      srv.baseUrl,
      'GET',
      '/api/transactions?type=EXPENSE&startDate=2026-10-01&endDate=2026-10-20',
      { token }
    );
    assert.equal(filtered.status, 200);
    assert.equal(filtered.body.data.length, 1);
    assert.equal(filtered.body.data[0].title, 'Oct 5 Exp');

    const delRange = await apiRequest(srv.baseUrl, 'DELETE', '/api/transactions/range', {
      token,
      body: { startDate: '2026-10-01T00:00:00.000Z', endDate: '2026-10-20T23:59:59.999Z' },
    });
    assert.equal(delRange.status, 200);
    assert.equal(delRange.body.deletedCount, 2);
  });

  test('IT-TX-004: Rejects invalid amounts, types, titles, and date ranges', async () => {
    assert.equal(
      (await apiRequest(srv.baseUrl, 'POST', '/api/transactions', { token, body: { title: '', amount: 100, type: 'EXPENSE' } })).status,
      400
    );
    assert.equal(
      (await apiRequest(srv.baseUrl, 'POST', '/api/transactions', { token, body: { title: 'Bad', amount: -25, type: 'EXPENSE' } })).status,
      400
    );
    assert.equal(
      (await apiRequest(srv.baseUrl, 'POST', '/api/transactions', { token, body: { title: 'Bad', amount: 50, type: 'INVALID' } })).status,
      400
    );
    assert.equal(
      (await apiRequest(srv.baseUrl, 'GET', '/api/transactions?startDate=2026-10-20&endDate=2026-10-01', { token })).status,
      400
    );
  });

  test('IT-TX-005: Duplicate clientTxId prevents duplicate DB rows and returns original transaction', async () => {
    const first = await apiRequest(srv.baseUrl, 'POST', '/api/transactions', {
      token,
      body: { title: 'Metro Card', amount: 200, type: 'EXPENSE', clientTxId: 'idem_tx_001' },
    });
    assert.equal(first.status, 201);

    const retry = await apiRequest(srv.baseUrl, 'POST', '/api/transactions', {
      token,
      body: { title: 'Metro Card', amount: 200, type: 'EXPENSE', clientTxId: 'idem_tx_001' },
    });
    assert.equal(retry.status, 200);
    assert.equal(retry.body.id, first.body.id);

    const dbCount = await prisma.transaction.count({ where: { userId } });
    assert.equal(dbCount, 1);
  });

  test('IT-TX-006: API response schema matches Frontend TypeScript TransactionItem contract', async () => {
    const created = await apiRequest(srv.baseUrl, 'POST', '/api/transactions', {
      token,
      body: { title: 'Contract Check', amount: 120.5, type: 'EXPENSE', category: 'Food & Dining' },
    });
    const tx = created.body;
    assert.equal(typeof tx.id, 'string');
    assert.equal(typeof tx.title, 'string');
    assert.equal(typeof tx.amount, 'number');
    assert.ok(tx.type === 'INCOME' || tx.type === 'EXPENSE');
    assert.equal(typeof tx.date, 'string');
    assert.equal(typeof tx.userId, 'string');
    assert.equal(typeof tx.createdAt, 'string');
    assert.equal(typeof tx.updatedAt, 'string');
  });
});

