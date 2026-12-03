import test, { describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../../lib/prisma';
import {
  assertSafeTestDatabase,
  resetTestDatabase,
  startTestServer,
  apiRequest,
} from './integrationHelper';

describe('IT-DB: Environment and PostgreSQL Database Integration', () => {
  let srv: Awaited<ReturnType<typeof startTestServer>>;

  before(async () => {
    assertSafeTestDatabase();
    srv = await startTestServer();
  });

  after(async () => {
    await srv.close();
  });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  test('IT-DB-001: GET /api/health connects to real PostgreSQL test DB and returns 200 healthy', async () => {
    const res = await apiRequest(srv.baseUrl, 'GET', '/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'healthy');
    assert.equal(res.body.database, 'connected');
    assert.ok(typeof res.body.uptime === 'number');
  });

  test('IT-DB-002: Prisma migrations applied and CRUD works on User & Transaction tables', async () => {
    const user = await prisma.user.create({
      data: { name: 'DB Check', email: 'dbcheck@test.local', password: 'hashed_pw_value' },
    });
    const tx = await prisma.transaction.create({
      data: {
        title: 'Groceries',
        amount: 325.5,
        type: 'EXPENSE',
        category: 'Food & Dining',
        date: new Date('2026-11-01T10:00:00Z'),
        userId: user.id,
        clientTxId: 'db_crud_1',
      },
    });
    const found = await prisma.transaction.findUnique({ where: { id: tx.id } });
    assert.equal(found?.title, 'Groceries');
    assert.equal(found?.amount, 325.5);
  });

  test('IT-DB-003: PostgreSQL foreign key constraint rejects Transaction with nonexistent userId', async () => {
    await assert.rejects(
      () =>
        prisma.transaction.create({
          data: {
            title: 'Orphan',
            amount: 100,
            type: 'EXPENSE',
            date: new Date(),
            userId: 'nonexistent-user-id',
          },
        }),
      (err: any) => err?.code === 'P2003'
    );
  });

  test('IT-DB-004: PostgreSQL unique constraints reject duplicate email and duplicate (userId, clientTxId)', async () => {
    const user = await prisma.user.create({
      data: { name: 'Unique User', email: 'unique@test.local', password: 'pw' },
    });
    await assert.rejects(
      () => prisma.user.create({ data: { name: 'Dup', email: 'unique@test.local', password: 'pw' } }),
      (err: any) => err?.code === 'P2002'
    );

    await prisma.transaction.create({
      data: { title: 'T1', amount: 50, type: 'EXPENSE', date: new Date(), userId: user.id, clientTxId: 'idem_1' },
    });
    await assert.rejects(
      () =>
        prisma.transaction.create({
          data: { title: 'T2', amount: 50, type: 'EXPENSE', date: new Date(), userId: user.id, clientTxId: 'idem_1' },
        }),
      (err: any) => err?.code === 'P2002'
    );
  });

  test('IT-DB-005: Deleting User cascades and removes associated Transaction rows in PostgreSQL', async () => {
    const user = await prisma.user.create({
      data: { name: 'Cascade', email: 'cascade@test.local', password: 'pw' },
    });
    await prisma.transaction.create({
      data: { title: 'ToCascade', amount: 75, type: 'EXPENSE', date: new Date(), userId: user.id },
    });
    await prisma.user.delete({ where: { id: user.id } });
    const count = await prisma.transaction.count({ where: { userId: user.id } });
    assert.equal(count, 0);
  });

  test('IT-DB-006: Transactions persist across backend server restart', async () => {
    await apiRequest(srv.baseUrl, 'POST', '/api/auth/register', {
      body: { name: 'Restart User', email: 'restart@test.local', password: 'Password123!' },
    });
    const loginRes = await apiRequest(srv.baseUrl, 'POST', '/api/auth/login', {
      body: { email: 'restart@test.local', password: 'Password123!' },
    });
    const token = loginRes.body.token;
    const createRes = await apiRequest(srv.baseUrl, 'POST', '/api/transactions', {
      token,
      body: { title: 'Persisted Tx', amount: 999, type: 'EXPENSE', category: 'Shopping' },
    });
    assert.equal(createRes.status, 201);
    const txId = createRes.body.id;

    // Close server 1 and start server 2
    await srv.close();
    srv = await startTestServer();

    const getRes = await apiRequest(srv.baseUrl, 'GET', `/api/transactions/${txId}`, { token });
    assert.equal(getRes.status, 200);
    assert.equal(getRes.body.title, 'Persisted Tx');
    assert.equal(getRes.body.amount, 999);
  });

  test('IT-DB-007: Database failure on /api/health returns 503 without leaking connection strings', async () => {
    const origQueryRaw = prisma.$queryRaw;
    const origErr = console.error;
    console.error = () => {};
    (prisma as any).$queryRaw = async () => {
      throw new Error('FATAL: connection to postgresql://postgres:secret@127.0.0.1:55432 failed');
    };
    try {
      const res = await apiRequest(srv.baseUrl, 'GET', '/api/health');
      assert.equal(res.status, 503);
      assert.equal(res.body.status, 'unhealthy');
      assert.equal(res.body.database, 'disconnected');
      assert.equal(res.rawText.includes('postgresql://'), false);
    } finally {
      (prisma as any).$queryRaw = origQueryRaw;
      console.error = origErr;
    }
  });
});

