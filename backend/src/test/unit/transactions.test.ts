import test, { describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../../lib/prisma';
import {
  getAllTransactions,
  getTransactionById,
  createTransaction,
  updateTransactionById,
  deleteTransactionById,
  deleteTransactionByRange,
  getTransactionsByDateRange,
  getTransactionsByType,
  exportTransactionsCsv,
} from '../../controllers/transaction.controller';
import { createMockReq, createMockRes } from './testHelpers';

describe('Backend Transaction Controller Unit Tests', () => {
  const origPrismaTx = { ...prisma.transaction };
  const origConsoleError = console.error;

  beforeEach(() => {
    console.error = () => {};
  });

  afterEach(() => {
    Object.assign(prisma.transaction, origPrismaTx);
    console.error = origConsoleError;
  });

  describe('createTransaction', () => {
    test('UT-TRANSACTION-001: rejects unauthenticated create request with 401', async () => {
      const { res, state } = createMockRes();
      await createTransaction(createMockReq({ body: { title: 'Lunch', amount: 100, type: 'EXPENSE' } }), res);
      assert.equal(state.statusCode, 401);
    });

    test('UT-TRANSACTION-002: rejects missing title, amount, or type with 400', async () => {
      const { res, state } = createMockRes();
      await createTransaction(createMockReq({ user: { id: 'u1' }, body: { title: '', amount: 100, type: 'EXPENSE' } }), res);
      assert.equal(state.statusCode, 400);
    });

    test('UT-TRANSACTION-003: rejects invalid transaction type with 400', async () => {
      const { res, state } = createMockRes();
      await createTransaction(createMockReq({ user: { id: 'u1' }, body: { title: 'Test', amount: 100, type: 'TRANSFER' } }), res);
      assert.equal(state.statusCode, 400);
      assert.match(state.body.error, /EXPENSE.*INCOME/);
    });

    test('UT-TRANSACTION-004: rejects zero, negative, and NaN amounts with 400', async () => {
      for (const badAmount of [0, -50, 'not-a-number']) {
        const { res, state } = createMockRes();
        await createTransaction(
          createMockReq({ user: { id: 'u1' }, body: { title: 'Coffee', amount: badAmount, type: 'EXPENSE' } }),
          res
        );
        assert.equal(state.statusCode, 400);
        assert.match(state.body.error, /positive number/);
      }
    });

    test('UT-TRANSACTION-005: returns existing transaction (200) on idempotent clientTxId match', async () => {
      const existing = { id: 'tx-1', title: 'Swiggy', amount: 250, clientTxId: 'client-123' };
      (prisma.transaction as any).findUnique = async ({ where }: any) => {
        assert.equal(where.userId_clientTxId.clientTxId, 'client-123');
        return existing;
      };

      const { res, state } = createMockRes();
      await createTransaction(
        createMockReq({
          user: { id: 'u1' },
          headers: { 'x-idempotency-key': '  client-123  ' },
          body: { title: 'Swiggy', amount: 250, type: 'EXPENSE' },
        }),
        res
      );

      assert.equal(state.statusCode, 200);
      assert.deepEqual(state.body, existing);
    });

    test('UT-TRANSACTION-006: handles P2002 race condition by returning existing record', async () => {
      const existing = { id: 'tx-race', title: 'Uber', amount: 180, clientTxId: 'race-1' };
      let calls = 0;
      (prisma.transaction as any).findUnique = async () => {
        calls++;
        return calls === 1 ? null : existing;
      };
      (prisma.transaction as any).create = async () => {
        const err: any = new Error('Unique constraint');
        err.code = 'P2002';
        throw err;
      };

      const { res, state } = createMockRes();
      await createTransaction(
        createMockReq({
          user: { id: 'u1' },
          body: { title: 'Uber', amount: 180, type: 'EXPENSE', clientTxId: 'race-1' },
        }),
        res
      );

      assert.equal(state.statusCode, 200);
      assert.deepEqual(state.body, existing);
    });

    test('UT-TRANSACTION-007: creates transaction with trimmed fields and decimal precision (201)', async () => {
      let savedData: any = null;
      (prisma.transaction as any).create = async ({ data }: any) => {
        savedData = data;
        return { id: 'tx-new', ...data };
      };

      const { res, state } = createMockRes();
      await createTransaction(
        createMockReq({
          user: { id: 'u1' },
          body: {
            title: '  Starbucks Coffee  ',
            description: '  Latte  ',
            amount: '349.75',
            category: '  Food & Dining ',
            type: 'EXPENSE',
            date: '2026-10-15T10:00:00.000Z',
          },
        }),
        res
      );

      assert.equal(state.statusCode, 201);
      assert.equal(savedData.title, 'Starbucks Coffee');
      assert.equal(savedData.description, 'Latte');
      assert.equal(savedData.category, 'Food & Dining');
      assert.equal(savedData.amount, 349.75);
    });
  });

  describe('getAllTransactions & getTransactionById', () => {
    test('UT-TRANSACTION-008: validates page, limit, order, sortBy, type, and date range bounds', async () => {
      const invalidQueries = [
        { page: '-1' },
        { limit: '101' },
        { order: 'random' },
        { sortBy: 'password' },
        { type: 'OTHER' },
        { startDate: '2026-10-01' },
        { startDate: 'bad-date', endDate: '2026-10-10' },
        { startDate: '2026-10-20', endDate: '2026-10-10' },
      ];

      for (const query of invalidQueries) {
        const { res, state } = createMockRes();
        await getAllTransactions(createMockReq({ user: { id: 'u1' }, query: query as any }), res);
        assert.equal(state.statusCode, 400, `Expected 400 for query ${JSON.stringify(query)}`);
      }
    });

    test('UT-TRANSACTION-009: returns paginated metadata accurately', async () => {
      (prisma.transaction as any).findMany = async () => [{ id: 't1' }, { id: 't2' }];
      (prisma.transaction as any).count = async () => 25;

      const { res, state } = createMockRes();
      await getAllTransactions(createMockReq({ user: { id: 'u1' }, query: { page: '2', limit: '10' } }), res);

      assert.equal(state.statusCode, 200);
      assert.equal(state.body.data.length, 2);
      assert.deepEqual(state.body.pagination, {
        total: 25,
        page: 2,
        limit: 10,
        totalPages: 3,
        hasNextPage: true,
        hasPrevPage: true,
      });
    });

    test('UT-TRANSACTION-010: getTransactionById returns 404 when missing and 200 when owned', async () => {
      (prisma.transaction as any).findFirst = async () => null;
      const { res: r1, state: s1 } = createMockRes();
      await getTransactionById(createMockReq({ user: { id: 'u1' }, params: { id: 'missing' } }), r1);
      assert.equal(s1.statusCode, 404);

      (prisma.transaction as any).findFirst = async () => ({ id: 't1', title: 'Rent' });
      const { res: r2, state: s2 } = createMockRes();
      await getTransactionById(createMockReq({ user: { id: 'u1' }, params: { id: 't1' } }), r2);
      assert.equal(s2.statusCode, 200);
      assert.equal(s2.body.title, 'Rent');
    });
  });

  describe('updateTransactionById & deleteTransaction', () => {
    test('UT-TRANSACTION-011: updateTransactionById returns 404 if not owned/found and 200 when updated', async () => {
      (prisma.transaction as any).updateMany = async () => ({ count: 0 });
      const { res: r1, state: s1 } = createMockRes();
      await updateTransactionById(
        createMockReq({
          user: { id: 'u1' },
          params: { id: 't99' },
          body: { title: 'Updated', amount: 150, type: 'EXPENSE' },
        }),
        r1
      );
      assert.equal(s1.statusCode, 404);

      (prisma.transaction as any).updateMany = async () => ({ count: 1 });
      (prisma.transaction as any).findFirst = async () => ({ id: 't1', title: 'Updated', amount: 150 });
      const { res: r2, state: s2 } = createMockRes();
      await updateTransactionById(
        createMockReq({
          user: { id: 'u1' },
          params: { id: 't1' },
          body: { title: ' Updated ', amount: 150, type: 'EXPENSE', date: '2026-10-15' },
        }),
        r2
      );
      assert.equal(s2.statusCode, 200);
      assert.equal(s2.body.title, 'Updated');
    });

    test('UT-TRANSACTION-012: deleteTransactionById returns 404 when missing and 200 on deletion', async () => {
      (prisma.transaction as any).deleteMany = async () => ({ count: 0 });
      const { res: r1, state: s1 } = createMockRes();
      await deleteTransactionById(createMockReq({ user: { id: 'u1' }, params: { id: 't99' } }), r1);
      assert.equal(s1.statusCode, 404);

      (prisma.transaction as any).deleteMany = async () => ({ count: 1 });
      const { res: r2, state: s2 } = createMockRes();
      await deleteTransactionById(createMockReq({ user: { id: 'u1' }, params: { id: 't1' } }), r2);
      assert.equal(s2.statusCode, 200);
    });

    test('UT-TRANSACTION-013: deleteTransactionByRange validates date order and returns deletedCount', async () => {
      const { res: r1, state: s1 } = createMockRes();
      await deleteTransactionByRange(
        createMockReq({ user: { id: 'u1' }, body: { startDate: '2026-10-20', endDate: '2026-10-01' } }),
        r1
      );
      assert.equal(s1.statusCode, 400);

      (prisma.transaction as any).deleteMany = async () => ({ count: 4 });
      const { res: r2, state: s2 } = createMockRes();
      await deleteTransactionByRange(
        createMockReq({ user: { id: 'u1' }, body: { startDate: '2026-10-01', endDate: '2026-10-20' } }),
        r2
      );
      assert.equal(s2.statusCode, 200);
      assert.equal(s2.body.deletedCount, 4);
    });

    test('UT-TRANSACTION-014: getTransactionsByDateRange and getTransactionsByType validate and return results', async () => {
      const { res: r1, state: s1 } = createMockRes();
      await getTransactionsByDateRange(createMockReq({ user: { id: 'u1' }, query: {} }), r1);
      assert.equal(s1.statusCode, 400);

      (prisma.transaction as any).findMany = async () => [{ id: 't1' }];
      const { res: r2, state: s2 } = createMockRes();
      await getTransactionsByType(createMockReq({ user: { id: 'u1' }, query: { type: 'INCOME' } }), r2);
      assert.equal(s2.statusCode, 200);
      assert.equal(s2.body.length, 1);
    });
  });

  describe('exportTransactionsCsv', () => {
    test('UT-EXPORT-001: exports headers, escapes quotes/commas/newlines, and blocks formula injection', async () => {
      (prisma.transaction as any).findMany = async () => [
        {
          id: 'id-1',
          date: new Date('2026-10-25T00:00:00Z'),
          title: '=SUM(A1:A2)',
          type: 'EXPENSE',
          category: 'Food, Dining',
          amount: 125.5,
          description: 'Note "quoted"\nline2',
        },
        {
          id: 'id-2',
          date: new Date('2026-10-26T00:00:00Z'),
          title: '  +cmd|calc',
          type: 'INCOME',
          category: null,
          amount: 5000,
          description: '@mention',
        },
      ];

      const { res, state } = createMockRes();
      await exportTransactionsCsv(createMockReq({ user: { id: 'u1' } }), res);

      assert.equal(state.statusCode, 200);
      assert.equal(state.headers['content-type'], 'text/csv; charset=utf-8');
      assert.equal(state.headers['content-disposition'], 'attachment; filename="transactions.csv"');

      const lines = state.sentBody.split('\r\n');
      assert.equal(lines[0], 'ID,Date,Title,Type,Category,Amount,Description');
      assert.ok(lines[1].includes(`"'=SUM(A1:A2)"`));
      assert.ok(lines[1].includes(`"Food, Dining"`));
      assert.ok(lines[1].includes(`125.50`));
      assert.ok(lines[1].includes(`"Note ""quoted""`));
      assert.ok(state.sentBody.includes(`"'  +cmd|calc"`));
      assert.ok(state.sentBody.includes(`"'@mention"`));
    });

    test('UT-EXPORT-002: empty transaction list exports header row only', async () => {
      (prisma.transaction as any).findMany = async () => [];
      const { res, state } = createMockRes();
      await exportTransactionsCsv(createMockReq({ user: { id: 'u1' } }), res);
      assert.equal(state.statusCode, 200);
      assert.equal(state.sentBody, 'ID,Date,Title,Type,Category,Amount,Description');
    });
  });
});

