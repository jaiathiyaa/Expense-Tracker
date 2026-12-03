import test, { describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../../lib/prisma';
import {
  createTransaction,
  updateTransactionById,
} from '../../controllers/transaction.controller';
import { getAnalytics } from '../../controllers/dashboard.controller';
import { createMockReq, createMockRes } from './testHelpers';

describe('Phase 18 Bug Fix Regression Suite (Backend Unit)', () => {
  const origTx = { ...prisma.transaction };

  beforeEach(() => {
    Object.assign(prisma.transaction, origTx);
  });

  afterEach(() => {
    Object.assign(prisma.transaction, origTx);
  });

  test('BUG-003-BE-UT-001: createTransaction and updateTransactionById reject invalid date strings with 400 instead of 500', async () => {
    const cReq = createMockReq({
      user: { id: 'u1' },
      body: { title: 'Coffee', amount: 120, type: 'EXPENSE', date: 'not-a-valid-date' },
    });
    const { res: cRes, state: cState } = createMockRes();
    await createTransaction(cReq, cRes);
    assert.equal(cState.statusCode, 400);
    assert.match(cState.body.error, /Invalid date/i);

    const uReq = createMockReq({
      user: { id: 'u1' },
      params: { id: 'tx1' },
      body: { title: 'Coffee', amount: 120, type: 'EXPENSE', date: 'invalid-date' },
    });
    const { res: uRes, state: uState } = createMockRes();
    await updateTransactionById(uReq, uRes);
    assert.equal(uState.statusCode, 400);
    assert.match(uState.body.error, /Invalid date/i);
  });

  test('BUG-001-BE-UT-001: updateTransactionById scopes Prisma updateMany strictly to authenticated userId and preserves ID', async () => {
    let capturedWhere: any = null;
    let capturedData: any = null;
    (prisma.transaction as any).updateMany = async (args: any) => {
      capturedWhere = args.where;
      capturedData = args.data;
      return { count: 1 };
    };
    (prisma.transaction as any).findFirst = async () => ({
      id: 'tx_123',
      title: 'Updated Salary',
      amount: 55000,
      type: 'INCOME',
      category: 'Salary',
      description: null,
      date: new Date('2026-12-03T10:00:00.000Z'),
      userId: 'user_owner',
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
      updatedAt: new Date('2026-12-03T10:05:00.000Z'),
    });

    const req = createMockReq({
      user: { id: 'user_owner' },
      params: { id: 'tx_123' },
      body: {
        title: '  Updated Salary ',
        amount: 55000,
        type: 'INCOME',
        category: 'Salary',
        description: '',
        date: '2026-12-03T10:00:00.000Z',
      },
    });
    const { res, state } = createMockRes();

    await updateTransactionById(req, res);
    assert.equal(state.statusCode, 200);
    assert.deepEqual(capturedWhere, { id: 'tx_123', userId: 'user_owner' });
    assert.equal(capturedData.description, null);
    assert.equal(capturedData.type, 'INCOME');
    assert.equal(state.body.id, 'tx_123');
    assert.equal(new Date(state.body.createdAt).toISOString(), '2026-12-01T00:00:00.000Z');
  });

  test('BUG-002-BE-UT-001: getAnalytics fixes calendarDays off-by-one and shifts buckets accurately when tzOffset is provided', async () => {
    // 2026-12-02T20:00:00.000Z === 2026-12-03 01:30 AM IST (tzOffset = -330)
    (prisma.transaction as any).findMany = async (args: any) => {
      if (args.select?.id) {
        return [
          {
            id: 'tx_ist_early',
            title: 'Midnight Snack',
            amount: 150,
            type: 'EXPENSE',
            category: 'Food & Dining',
            date: new Date('2026-12-02T20:00:00.000Z'),
          },
        ];
      }
      return [];
    };

    const req = createMockReq({
      user: { id: 'u1' },
      query: { startDate: '2026-12-01', endDate: '2026-12-03', tzOffset: '-330' },
    });
    const { res, state } = createMockRes();

    await getAnalytics(req, res);
    assert.equal(state.statusCode, 200);
    // Dec 1, Dec 2, Dec 3 => exact 3 calendar days (not 4)
    assert.equal(state.body.period.calendarDays, 3);
    assert.equal(state.body.summary.avgDailySpending, 50);

    const dec2 = state.body.timeSeries.find((p: any) => p.label === '2026-12-02');
    const dec3 = state.body.timeSeries.find((p: any) => p.label === '2026-12-03');
    assert.equal(dec2.total, 0);
    assert.equal(dec3.total, 150);
  });
});
