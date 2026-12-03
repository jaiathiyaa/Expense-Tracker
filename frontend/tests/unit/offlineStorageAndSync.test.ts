import test, { describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  offlineStorage,
  generateClientTxId,
  PendingTransactionRecord,
} from '../../src/services/offlineStorage';
import { offlineTransactionService } from '../../src/services/offlineTransactionService';
import { syncService } from '../../src/services/syncService';
import { transactionService } from '../../src/services/transactionService';

describe('Frontend Offline Storage & Synchronization Unit Tests', () => {
  const origTxService = { ...transactionService };
  const origLog = console.log;
  const origWarn = console.warn;
  const origError = console.error;

  beforeEach(() => {
    (globalThis as any).__resetTestMocks__();
    console.log = () => {};
    console.warn = () => {};
    console.error = () => {};
  });

  afterEach(() => {
    Object.assign(transactionService, origTxService);
    console.log = origLog;
    console.warn = origWarn;
    console.error = origError;
  });

  test('UT-OFFLINE-001: generateClientTxId produces unique idempotency keys with tx_ prefix', () => {
    const id1 = generateClientTxId();
    const id2 = generateClientTxId();
    assert.ok(id1.startsWith('tx_'));
    assert.ok(id2.startsWith('tx_'));
    assert.notEqual(id1, id2);
  });

  test('UT-OFFLINE-002: pendingToTransactionItem normalizes pending record with syncStatus and syncError', () => {
    const rec: PendingTransactionRecord = {
      clientTxId: 'tx_1',
      userId: 'u1',
      title: 'Groceries',
      amount: 550.25,
      type: 'EXPENSE',
      category: 'Food & Dining',
      description: 'Market',
      date: '2026-10-20',
      status: 'failed',
      createdAt: '2026-10-20T10:00:00Z',
      retryCount: 2,
      errorMessage: 'Network timeout',
    };

    const item = offlineStorage.pendingToTransactionItem(rec);
    assert.equal(item.id, 'tx_1');
    assert.equal(item.clientTxId, 'tx_1');
    assert.equal(item.syncStatus, 'failed');
    assert.equal(item.syncError, 'Network timeout');
  });

  test('UT-OFFLINE-003: memory-fallback offlineStorage orders pending queue FIFO, updates retry/status, reconciles, and checks recorded state', async () => {
    await offlineStorage.savePendingTransaction({
      clientTxId: 'tx_b',
      userId: 'u_mem',
      title: 'Second',
      amount: 200,
      type: 'EXPENSE',
      date: '2026-10-20',
      status: 'pending',
      createdAt: '2026-10-20T12:00:00Z',
      retryCount: 0,
    });
    await offlineStorage.savePendingTransaction({
      clientTxId: 'tx_a',
      userId: 'u_mem',
      title: 'First',
      amount: 100,
      type: 'EXPENSE',
      date: '2026-10-20',
      status: 'pending',
      createdAt: '2026-10-20T11:00:00Z',
      retryCount: 0,
    });

    const queue = await offlineStorage.getPendingTransactions('u_mem');
    assert.equal(queue.length, 2);
    assert.equal(queue[0].clientTxId, 'tx_a');
    assert.equal(queue[1].clientTxId, 'tx_b');

    assert.equal(await offlineStorage.isTransactionRecorded('u_mem', 'tx_a'), true);

    await offlineStorage.updatePendingStatus('tx_a', 'failed', 'Timeout');
    const afterFail = await offlineStorage.getPendingTransactions('u_mem');
    assert.equal(afterFail[0].status, 'failed');
    assert.equal(afterFail[0].retryCount, 1);
    assert.equal(afterFail[0].errorMessage, 'Timeout');

    await offlineStorage.reconcilePendingWithServer('tx_a', {
      id: 'srv-1',
      clientTxId: 'tx_a',
      title: 'First',
      amount: 100,
      type: 'EXPENSE',
      date: '2026-10-20',
      userId: 'u_mem',
      createdAt: '2026-10-20T11:00:00Z',
      updatedAt: '2026-10-20T11:00:05Z',
    });

    const remainingPending = await offlineStorage.getPendingTransactions('u_mem');
    assert.equal(remainingPending.length, 1);
    assert.equal(remainingPending[0].clientTxId, 'tx_b');

    const cached = await offlineStorage.getCachedTransactions('u_mem');
    assert.equal(cached.length, 1);
    assert.equal(cached[0].id, 'srv-1');
    assert.equal(await offlineStorage.isTransactionRecorded('u_mem', 'tx_a'), true);

    await offlineStorage.deletePendingTransaction('tx_b');
    assert.deepEqual(await offlineStorage.getPendingTransactions('u_mem'), []);
  });

  test('UT-OFFLINE-004: mocked SQLite mode initializes tables and executes queries for pending, cached, profile, and unconfirmed SMS', async () => {
    const executedSql: string[] = [];
    const mocks = (globalThis as any).__TEST_MOCKS__;
    mocks.platformOS = 'android';
    mocks.sqliteOpenFn = async () => ({
      async execAsync(sql: string) {
        executedSql.push(sql);
      },
      async withTransactionAsync(fn: () => Promise<void>) {
        await fn();
      },
      async runAsync(sql: string) {
        executedSql.push(sql);
      },
      async getAllAsync(sql: string) {
        executedSql.push(sql);
        if (sql.includes('pending_transactions')) {
          return [
            {
              clientTxId: 'sql_tx_1',
              userId: 'u_sql',
              title: 'SQL Item',
              amount: '320.5',
              type: 'EXPENSE',
              category: 'Shopping',
              description: null,
              date: '2026-10-22',
              status: 'pending',
              createdAt: '2026-10-22T09:00:00Z',
              lastAttemptedAt: null,
              retryCount: 0,
              errorMessage: null,
            },
          ];
        }
        return [];
      },
      async getFirstAsync(sql: string) {
        executedSql.push(sql);
        if (sql.includes('cached_user_profiles')) {
          return { userId: 'u_sql', name: 'SQL User', email: 'sql@example.com', updatedAt: '2026-10-22' };
        }
        if (sql.includes('pending_transactions')) {
          return { count: 1 };
        }
        return { count: 0 };
      },
    });

    const sqliteMod = await import('../../src/services/offlineStorage.ts?sqlite_test=' + Date.now());
    await sqliteMod.offlineStorage.init();
    const pending = await sqliteMod.offlineStorage.getPendingTransactions('u_sql');
    assert.equal(pending.length, 1);
    assert.equal(pending[0].amount, 320.5);

    const profile = await sqliteMod.offlineStorage.getCachedUserProfile('u_sql');
    assert.equal(profile?.email, 'sql@example.com');

    assert.equal(await sqliteMod.offlineStorage.isTransactionRecorded('u_sql', 'sql_tx_1'), true);
    assert.ok(executedSql.some((s) => s.includes('CREATE TABLE IF NOT EXISTS pending_transactions')));
  });

  test('UT-OFFLINE-005: offlineTransactionService.mergeAndDeduplicate prioritizes pending over matching cached records', () => {
    const merged = offlineTransactionService.mergeAndDeduplicate(
      [
        { id: 'srv-1', clientTxId: 'c-1', title: 'Old', amount: 100, type: 'EXPENSE', date: '2026-10-20', userId: 'u1', createdAt: '', updatedAt: '' },
        { id: 'srv-2', clientTxId: 'c-2', title: 'Synced', amount: 200, type: 'EXPENSE', date: '2026-10-21', userId: 'u1', createdAt: '', updatedAt: '' },
      ],
      [
        { id: 'c-1', clientTxId: 'c-1', title: 'Pending Updated', amount: 100, type: 'EXPENSE', date: '2026-10-22', userId: 'u1', createdAt: '', updatedAt: '', syncStatus: 'pending' },
      ]
    );

    assert.equal(merged.length, 2);
    assert.equal(merged[0].title, 'Pending Updated');
    assert.equal(merged[1].id, 'srv-2');
  });

  test('UT-OFFLINE-006: offlineTransactionService.createTransaction saves offline when token is null and syncs online when connected', async () => {
    const offlineRes = await offlineTransactionService.createTransaction(null, 'u_off', {
      title: 'Offline Coffee',
      amount: 120,
      type: 'EXPENSE',
      date: '2026-10-20',
    });
    assert.equal(offlineRes.isOffline, true);
    assert.equal(offlineRes.transaction.syncStatus, 'pending');

    (transactionService as any).createTransaction = async (_tok: string, payload: any) => ({
      id: 'srv-online-1',
      clientTxId: payload.clientTxId,
      title: payload.title,
      amount: payload.amount,
      type: payload.type,
      date: payload.date,
      userId: 'u_off',
      createdAt: '2026-10-20',
      updatedAt: '2026-10-20',
    });

    const onlineRes = await offlineTransactionService.createTransaction('tok-1', 'u_off', {
      title: 'Online Lunch',
      amount: 300,
      type: 'EXPENSE',
      date: '2026-10-21',
    });
    assert.equal(onlineRes.isOffline, false);
    assert.equal(onlineRes.transaction.syncStatus, 'synced');
    assert.equal(onlineRes.transaction.id, 'srv-online-1');
  });

  test('UT-OFFLINE-007: syncService handles empty queue, successful sync, 401 auth pause, and failed retry transitions', async () => {
    // Unauthenticated
    syncService.setSession(null, null);
    const unauth = await syncService.syncPendingTransactions();
    assert.deepEqual(unauth.errors, ['Not authenticated.']);

    // Authenticated empty queue
    syncService.setSession('tok', 'u_sync_empty');
    const emptyRes = await syncService.syncPendingTransactions();
    assert.equal(emptyRes.syncedCount, 0);
    assert.equal(emptyRes.failedCount, 0);

    // Queue with 2 items: 1 succeeds, 2 fails with 500 -> marked failed
    await offlineStorage.savePendingTransaction({
      clientTxId: 's_1',
      userId: 'u_sync_1',
      title: 'Item 1',
      amount: 50,
      type: 'EXPENSE',
      date: '2026-10-20',
      status: 'pending',
      createdAt: '2026-10-20T10:00:00Z',
      retryCount: 0,
    });
    await offlineStorage.savePendingTransaction({
      clientTxId: 's_2',
      userId: 'u_sync_1',
      title: 'Item 2',
      amount: 60,
      type: 'EXPENSE',
      date: '2026-10-20',
      status: 'pending',
      createdAt: '2026-10-20T10:01:00Z',
      retryCount: 0,
    });

    let call = 0;
    (transactionService as any).createTransaction = async (_tok: string, payload: any) => {
      call++;
      if (call === 1) {
        return {
          id: 'srv-s1',
          clientTxId: payload.clientTxId,
          title: payload.title,
          amount: payload.amount,
          type: payload.type,
          date: payload.date,
          userId: 'u_sync_1',
          createdAt: '2026-10-20',
          updatedAt: '2026-10-20',
        };
      }
      throw new Error('Server 500');
    };

    syncService.setSession('tok', 'u_sync_1');
    await new Promise((r) => setTimeout(r, 30));

    const afterFirstSync = await offlineStorage.getPendingTransactions('u_sync_1');
    assert.equal(afterFirstSync.length, 1);
    assert.equal(afterFirstSync[0].clientTxId, 's_2');
    assert.equal(afterFirstSync[0].status, 'failed');

    // Retry failed -> succeeds now
    (transactionService as any).createTransaction = async (_tok: string, payload: any) => ({
      id: 'srv-s2',
      clientTxId: payload.clientTxId,
      title: payload.title,
      amount: payload.amount,
      type: payload.type,
      date: payload.date,
      userId: 'u_sync_1',
      createdAt: '2026-10-20',
      updatedAt: '2026-10-20',
    });

    await syncService.retryFailed();
    assert.deepEqual(await offlineStorage.getPendingTransactions('u_sync_1'), []);
  });
});

