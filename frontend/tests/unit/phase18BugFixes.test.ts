import test, { describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ApiError } from '../../src/api/types';
import { TransactionItem } from '../../src/services/dashboardService';
import { transactionService } from '../../src/services/transactionService';
import { offlineStorage } from '../../src/services/offlineStorage';
import { offlineTransactionService } from '../../src/services/offlineTransactionService';
import { syncService } from '../../src/services/syncService';
import { validateTransactionForm } from '../../src/utils/transactionValidation';
import {
  buildWeeklySpendingSeries,
  getLocalWeekBounds,
  toLocalDateKey,
} from '../../src/utils/spendingOverviewHelpers';
import {
  captureRecordingTimestamp,
  formatReadableTime,
  isValidDateTime,
  toIsoTimestamp,
  updateDatePreservingTime,
  updateTimePreservingDate,
} from '../../src/utils/dateTimeHelpers';
import {
  extractTimestamp,
  parseVoiceTranscript,
} from '../../src/services/voiceParserService';
import { voiceRecognitionService, Platform as VoicePlatform } from '../../src/services/voiceRecognitionService';
import { formatTransactionDate } from '../../src/utils/formatters';

const FRONTEND_ROOT = fs.existsSync(path.join(process.cwd(), 'src'))
  ? process.cwd()
  : path.join(process.cwd(), 'frontend');

describe('Phase 18 Bug Fix Regression Suite (Frontend Unit)', () => {
  const origTxService = { ...transactionService };
  const origFetch = globalThis.fetch;
  const origLog = console.log;
  const origWarn = console.warn;
  const origError = console.error;

  beforeEach(() => {
    (globalThis as any).__resetTestMocks__();
    console.log = () => {};
    console.warn = () => {};
    console.error = () => {};
    syncService.setSession(null, null);
  });

  afterEach(() => {
    Object.assign(transactionService, origTxService);
    globalThis.fetch = origFetch;
    console.log = origLog;
    console.warn = origWarn;
    console.error = origError;
  });

  // ─── BUG-001: TRANSACTION EDITING ────────────────────────────────────────────

  describe('BUG-001: Transaction Detail Modal Edit Flow & Data Integrity', () => {
    test('BUG-001-UT-001: Edit action is visible and wired in TransactionDetailModal and TransactionsScreen', () => {
      const modalSrc = fs.readFileSync(
        path.join(FRONTEND_ROOT, 'src/components/transactions/TransactionDetailModal.tsx'),
        'utf8'
      );
      const txScreenSrc = fs.readFileSync(
        path.join(FRONTEND_ROOT, 'src/screens/TransactionsScreen.tsx'),
        'utf8'
      );
      const navSrc = fs.readFileSync(
        path.join(FRONTEND_ROOT, 'src/navigation/MainTabNavigator.tsx'),
        'utf8'
      );

      assert.ok(modalSrc.includes('onEdit?: (transaction: TransactionItem) => void'));
      assert.ok(modalSrc.includes('Edit Transaction'));
      assert.ok(modalSrc.includes('Delete Transaction'));
      assert.ok(txScreenSrc.includes('onNavigateToEdit'));
      assert.ok(navSrc.includes("rootNavigation.navigate('AddTransaction', { editTransaction: tx })"));
    });

    test('BUG-001-UT-002: AddTransactionScreen prepopulates existing fields for edit mode including Date and Time', () => {
      const addEditSrc = fs.readFileSync(
        path.join(FRONTEND_ROOT, 'src/screens/AddTransactionScreen.tsx'),
        'utf8'
      );

      assert.ok(addEditSrc.includes('route.params?.editTransaction'));
      assert.ok(addEditSrc.includes('editTransaction?.title'));
      assert.ok(addEditSrc.includes('editTransaction?.amount'));
      assert.ok(addEditSrc.includes('editTransaction?.type'));
      assert.ok(addEditSrc.includes('editTransaction?.category'));
      assert.ok(addEditSrc.includes('parseInitialDate(editTransaction?.date)'));
      assert.ok(addEditSrc.includes('editTransaction?.description'));
      assert.ok(addEditSrc.includes('<DatePickerField'));
      assert.ok(addEditSrc.includes('<TimePickerField'));
      assert.ok(addEditSrc.includes('Edit Transaction'));
      assert.ok(addEditSrc.includes('Update Transaction'));
    });

    test('BUG-001-UT-003: Update preserves transaction ID and createdAt for both synced and offline pending items', async () => {
      const mocks = (globalThis as any).__TEST_MOCKS__;
      for (const cb of mocks.netInfoListeners) cb({ isConnected: true, isInternetReachable: true });

      const existingSynced: TransactionItem = {
        id: 'tx_srv_101',
        title: 'Old Coffee',
        amount: 120,
        type: 'EXPENSE',
        category: 'Food & Dining',
        description: 'Morning brew',
        date: '2026-12-03T10:00:00.000Z',
        userId: 'user_1',
        createdAt: '2026-12-03T09:00:00.000Z',
        updatedAt: '2026-12-03T09:00:00.000Z',
        syncStatus: 'synced',
      };

      let putCalledUrl = '';
      (transactionService as any).updateTransaction = async (_tok: string, id: string, payload: any) => {
        putCalledUrl = `/transactions/${id}`;
        return {
          ...existingSynced,
          ...payload,
          id,
          createdAt: existingSynced.createdAt,
          updatedAt: '2026-12-03T12:00:00.000Z',
        };
      };

      const res = await offlineTransactionService.updateTransaction('tok', 'user_1', existingSynced, {
        title: 'Updated Coffee',
        amount: 180,
        type: 'EXPENSE',
        category: 'Food & Dining',
        description: 'With croissant',
        date: '2026-12-03T11:30:00.000Z',
      });

      assert.equal(putCalledUrl, '/transactions/tx_srv_101');
      assert.equal(res.transaction.id, 'tx_srv_101');
      assert.equal(res.transaction.createdAt, '2026-12-03T09:00:00.000Z');
      assert.equal(res.transaction.title, 'Updated Coffee');
      assert.equal(res.transaction.amount, 180);

      // Offline pending item edit preserves clientTxId & createdAt
      for (const cb of mocks.netInfoListeners) cb({ isConnected: false, isInternetReachable: false });
      const createdOffline = await offlineTransactionService.createTransaction(null, 'user_1', {
        title: 'Pending Bus',
        amount: 40,
        type: 'EXPENSE',
        category: 'Travel & Transport',
        date: '2026-12-03T08:00:00.000Z',
      });

      const editedOffline = await offlineTransactionService.updateTransaction(
        null,
        'user_1',
        createdOffline.transaction,
        {
          title: 'Edited Metro Pass',
          amount: 100,
          type: 'EXPENSE',
          category: 'Travel & Transport',
          date: '2026-12-03T08:30:00.000Z',
        }
      );

      assert.equal(editedOffline.isOffline, true);
      assert.equal(editedOffline.transaction.id, createdOffline.transaction.id);
      assert.equal(editedOffline.transaction.clientTxId, createdOffline.transaction.clientTxId);
      assert.equal(editedOffline.transaction.createdAt, createdOffline.transaction.createdAt);
      const pendingQueue = await offlineStorage.getPendingTransactions('user_1');
      assert.equal(pendingQueue.length, 1);
      assert.equal(pendingQueue[0].title, 'Edited Metro Pass');
      assert.equal(pendingQueue[0].amount, 100);
    });

    test('BUG-001-UT-004: Successful update refreshes local cache and triggers sync/dashboard subscribers', async () => {
      const mocks = (globalThis as any).__TEST_MOCKS__;
      for (const cb of mocks.netInfoListeners) cb({ isConnected: true, isInternetReachable: true });

      const initial: TransactionItem = {
        id: 'tx_cache_1',
        title: 'Lunch',
        amount: 200,
        type: 'EXPENSE',
        category: 'Food & Dining',
        date: '2026-12-03T12:00:00.000Z',
        userId: 'u_refresh',
        createdAt: '2026-12-03T12:00:00.000Z',
        updatedAt: '2026-12-03T12:00:00.000Z',
      };
      await offlineStorage.cacheTransactions('u_refresh', [initial]);

      let notifyCount = 0;
      const unsub = syncService.subscribe(() => {
        notifyCount += 1;
      });
      const baselineNotifications = notifyCount;

      (transactionService as any).updateTransaction = async (_tok: string, id: string, payload: any) => ({
        ...initial,
        ...payload,
        id,
        updatedAt: '2026-12-03T13:00:00.000Z',
      });

      await offlineTransactionService.updateTransaction('tok', 'u_refresh', initial, {
        title: 'Dinner',
        amount: 450,
        type: 'EXPENSE',
        category: 'Food & Dining',
        date: initial.date,
      });

      assert.ok(notifyCount > baselineNotifications);
      const cached = await offlineStorage.getCachedTransactions('u_refresh');
      assert.equal(cached.length, 1);
      assert.equal(cached[0].title, 'Dinner');
      assert.equal(cached[0].amount, 450);
      unsub();
    });

    test('BUG-001-UT-005: Failed update surfaces meaningful ApiError and preserves existing cache state', async () => {
      const mocks = (globalThis as any).__TEST_MOCKS__;
      for (const cb of mocks.netInfoListeners) cb({ isConnected: true, isInternetReachable: true });

      const original: TransactionItem = {
        id: 'tx_fail_1',
        title: 'Original',
        amount: 300,
        type: 'EXPENSE',
        category: 'Shopping',
        date: '2026-12-03T12:00:00.000Z',
        userId: 'u_fail',
        createdAt: '2026-12-03T12:00:00.000Z',
        updatedAt: '2026-12-03T12:00:00.000Z',
      };
      await offlineStorage.cacheTransactions('u_fail', [original]);

      (transactionService as any).updateTransaction = async () => {
        throw new ApiError('Transaction not found or unauthorized.', 404);
      };

      await assert.rejects(
        () =>
          offlineTransactionService.updateTransaction('tok', 'u_fail', original, {
            title: 'Should Not Persist',
            amount: 999,
            type: 'EXPENSE',
          }),
        (err: any) => err instanceof ApiError && err.status === 404 && /unauthorized|not found/i.test(err.message)
      );

      // Existing cache untouched
      const cached = await offlineStorage.getCachedTransactions('u_fail');
      assert.equal(cached[0].title, 'Original');
      assert.equal(cached[0].amount, 300);

      // Synced transaction edited while offline fails cleanly
      for (const cb of mocks.netInfoListeners) cb({ isConnected: false, isInternetReachable: false });
      await assert.rejects(
        () =>
          offlineTransactionService.updateTransaction('tok', 'u_fail', original, {
            title: 'Offline Blocked',
            amount: 50,
            type: 'EXPENSE',
          }),
        (err: any) => err instanceof ApiError && /Internet connection is required/i.test(err.message)
      );
    });

    test('BUG-001-UT-006: Type conversion EXPENSE <-> INCOME updates weekly spending chart calculation accurately', async () => {
      const refThursday = new Date(2026, 11, 3, 14, 0, 0);
      const tx: TransactionItem = {
        id: 'tx_conv',
        title: 'Reclassified',
        amount: 500,
        type: 'EXPENSE',
        category: 'Other',
        date: refThursday.toISOString(),
        userId: 'u1',
        createdAt: '',
        updatedAt: '',
      };

      const asExpense = buildWeeklySpendingSeries([tx], refThursday);
      assert.equal(asExpense.totalWeekSpending, 500);
      assert.equal(asExpense.nonZeroDaysCount, 1);

      const convertedToIncome: TransactionItem = { ...tx, type: 'INCOME' };
      const asIncome = buildWeeklySpendingSeries([convertedToIncome], refThursday);
      assert.equal(asIncome.totalWeekSpending, 0);
      assert.equal(asIncome.nonZeroDaysCount, 0);
    });

    test('BUG-001-UT-007: transactionService.updateTransaction transmits PUT method, auth token, and rejects 403/404 ownership errors', async () => {
      let seenMethod = '';
      let seenAuth = '';
      globalThis.fetch = (async (_url: any, init: any) => {
        seenMethod = init.method;
        seenAuth = init.headers.Authorization;
        return new Response(JSON.stringify({ error: 'Transaction not found.' }), {
          status: 404,
          headers: { 'content-type': 'application/json' },
        });
      }) as any;

      await assert.rejects(
        () =>
          transactionService.updateTransaction('jwt_user_b', 'tx_of_user_a', {
            title: 'Hijack',
            amount: 100,
            type: 'EXPENSE',
          }),
        (err: any) => err instanceof ApiError && err.status === 404
      );
      assert.equal(seenMethod, 'PUT');
      assert.equal(seenAuth, 'Bearer jwt_user_b');
    });
  });

  // ─── BUG-002: SPENDING OVERVIEW WEEKLY CHART ─────────────────────────────────

  describe('BUG-002: Weekly Spending Overview Chart Accuracy & Cache Integrity', () => {
    test('BUG-002-UT-001: Screenshot reproduction — single Thursday ₹50 expense creates ONLY one non-zero daily bucket', () => {
      const thursday = new Date(2026, 11, 3, 16, 15, 0); // Thursday Dec 3, 2026
      const singleExpense: TransactionItem = {
        id: 'tx_thurs_50',
        title: 'Evening Chai',
        amount: 50,
        type: 'EXPENSE',
        category: 'Food & Dining',
        date: thursday.toISOString(),
        userId: 'u1',
        createdAt: thursday.toISOString(),
        updatedAt: thursday.toISOString(),
      };

      const series = buildWeeklySpendingSeries([singleExpense], thursday);
      assert.equal(series.points.length, 7);
      assert.deepEqual(
        series.points.map((p) => p.dayLabel),
        ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
      );
      assert.deepEqual(
        series.points.map((p) => p.total),
        [0, 0, 0, 50, 0, 0, 0]
      );
      assert.equal(series.nonZeroDaysCount, 1);
      assert.equal(series.totalWeekSpending, 50);
    });

    test('BUG-002-UT-002: Multiple transactions on the same date aggregate cleanly into one daily bucket', () => {
      const thursdayMorning = new Date(2026, 11, 3, 9, 10, 0);
      const thursdayNight = new Date(2026, 11, 3, 22, 45, 0);
      const txs: TransactionItem[] = [
        {
          id: 'tx_a',
          title: 'Breakfast',
          amount: 120.5,
          type: 'EXPENSE',
          date: thursdayMorning.toISOString(),
          userId: 'u1',
          createdAt: '',
          updatedAt: '',
        },
        {
          id: 'tx_b',
          title: 'Snacks',
          amount: 79.5,
          type: 'EXPENSE',
          date: thursdayNight.toISOString(),
          userId: 'u1',
          createdAt: '',
          updatedAt: '',
        },
      ];

      const series = buildWeeklySpendingSeries(txs, thursdayMorning);
      assert.equal(series.points[3].dayLabel, 'Thu');
      assert.equal(series.points[3].total, 200);
      assert.equal(series.nonZeroDaysCount, 1);
      assert.equal(series.totalWeekSpending, 200);
    });

    test('BUG-002-UT-003: Empty dates remain zero when dataset is empty or sparse', () => {
      const ref = new Date(2026, 11, 3, 12, 0, 0);
      const emptySeries = buildWeeklySpendingSeries([], ref);
      assert.equal(emptySeries.points.length, 7);
      assert.equal(emptySeries.totalWeekSpending, 0);
      assert.equal(emptySeries.nonZeroDaysCount, 0);
      assert.ok(emptySeries.points.every((p) => p.total === 0));
    });

    test('BUG-002-UT-004: INCOME transactions are excluded from spending overview points and totals', () => {
      const thursday = new Date(2026, 11, 3, 15, 0, 0);
      const txs: TransactionItem[] = [
        {
          id: 'tx_inc',
          title: 'Salary',
          amount: 75000,
          type: 'INCOME',
          date: thursday.toISOString(),
          userId: 'u1',
          createdAt: '',
          updatedAt: '',
        },
        {
          id: 'tx_exp',
          title: 'Lunch',
          amount: 250,
          type: 'EXPENSE',
          date: thursday.toISOString(),
          userId: 'u1',
          createdAt: '',
          updatedAt: '',
        },
      ];

      const series = buildWeeklySpendingSeries(txs, thursday);
      assert.equal(series.totalWeekSpending, 250);
      assert.equal(series.points[3].total, 250);
    });

    test('BUG-002-UT-005: Transactions outside the selected Mon-Sun week are excluded', () => {
      const thursday = new Date(2026, 11, 3, 12, 0, 0); // Week is Mon Nov 30 - Sun Dec 6
      const prevSunday = new Date(2026, 10, 29, 23, 59, 59, 999);
      const nextMonday = new Date(2026, 11, 7, 0, 0, 0, 0);

      const txs: TransactionItem[] = [
        {
          id: 'prev_week',
          title: 'Last Sunday',
          amount: 999,
          type: 'EXPENSE',
          date: prevSunday.toISOString(),
          userId: 'u1',
          createdAt: '',
          updatedAt: '',
        },
        {
          id: 'this_week',
          title: 'Current Tuesday',
          amount: 150,
          type: 'EXPENSE',
          date: new Date(2026, 11, 1, 10, 0, 0).toISOString(),
          userId: 'u1',
          createdAt: '',
          updatedAt: '',
        },
        {
          id: 'next_week',
          title: 'Next Monday',
          amount: 888,
          type: 'EXPENSE',
          date: nextMonday.toISOString(),
          userId: 'u1',
          createdAt: '',
          updatedAt: '',
        },
      ];

      const series = buildWeeklySpendingSeries(txs, thursday);
      assert.equal(series.totalWeekSpending, 150);
      assert.equal(series.nonZeroDaysCount, 1);
      assert.equal(series.points[1].total, 150); // Tue
    });

    test('BUG-002-UT-006: Local midnight and Sunday->Monday boundaries bucket accurately by local calendar day', () => {
      const refThu = new Date(2026, 11, 3, 12, 0, 0);
      const bounds = getLocalWeekBounds(refThu);
      assert.equal(bounds.startDateKey, '2026-11-30');
      assert.equal(bounds.endDateKey, '2026-12-06');

      const monMidnight = new Date(2026, 10, 30, 0, 0, 1); // Local Monday 00:00:01
      const sunEndOfDay = new Date(2026, 11, 6, 23, 59, 59); // Local Sunday 23:59:59

      const series = buildWeeklySpendingSeries(
        [
          {
            id: 'mon_start',
            title: 'Midnight Snack',
            amount: 80,
            type: 'EXPENSE',
            date: monMidnight.toISOString(),
            userId: 'u1',
            createdAt: '',
            updatedAt: '',
          },
          {
            id: 'sun_end',
            title: 'Late Cab',
            amount: 120,
            type: 'EXPENSE',
            date: sunEndOfDay.toISOString(),
            userId: 'u1',
            createdAt: '',
            updatedAt: '',
          },
        ],
        refThu
      );

      assert.equal(toLocalDateKey(monMidnight), '2026-11-30');
      assert.equal(toLocalDateKey(sunEndOfDay), '2026-12-06');
      assert.equal(series.points[0].total, 80); // Mon
      assert.equal(series.points[6].total, 120); // Sun
      assert.equal(series.totalWeekSpending, 200);
    });

    test('BUG-002-UT-007: Duplicate IDs and matching clientTxId entries never generate duplicate points or double-count', () => {
      const wed = new Date(2026, 11, 2, 13, 0, 0);
      const txs: TransactionItem[] = [
        {
          id: 'srv_1',
          clientTxId: 'ctx_1',
          title: 'Metro',
          amount: 60,
          type: 'EXPENSE',
          date: wed.toISOString(),
          userId: 'u1',
          createdAt: '',
          updatedAt: '',
        },
        {
          id: 'srv_1',
          clientTxId: 'ctx_1',
          title: 'Metro',
          amount: 60,
          type: 'EXPENSE',
          date: wed.toISOString(),
          userId: 'u1',
          createdAt: '',
          updatedAt: '',
        },
        {
          id: 'ctx_1',
          clientTxId: 'ctx_1',
          title: 'Metro',
          amount: 60,
          type: 'EXPENSE',
          date: wed.toISOString(),
          userId: 'u1',
          createdAt: '',
          updatedAt: '',
        },
      ];

      const series = buildWeeklySpendingSeries(txs, wed);
      assert.equal(series.totalWeekSpending, 60);
      assert.equal(series.points[2].total, 60);
    });

    test('BUG-002-UT-008: Editing a transaction updates chart data accurately across days and amounts', () => {
      const wed = new Date(2026, 11, 2, 13, 0, 0);
      const fri = new Date(2026, 11, 4, 19, 0, 0);

      const beforeEdit: TransactionItem = {
        id: 'tx_ed_chart',
        title: 'Book',
        amount: 300,
        type: 'EXPENSE',
        date: wed.toISOString(),
        userId: 'u1',
        createdAt: '',
        updatedAt: '',
      };

      const series1 = buildWeeklySpendingSeries([beforeEdit], wed);
      assert.equal(series1.points[2].total, 300); // Wed
      assert.equal(series1.points[4].total, 0); // Fri

      const afterEdit: TransactionItem = {
        ...beforeEdit,
        amount: 450,
        date: fri.toISOString(),
      };
      const series2 = buildWeeklySpendingSeries([afterEdit], wed);
      assert.equal(series2.points[2].total, 0);
      assert.equal(series2.points[4].total, 450);
      assert.equal(series2.totalWeekSpending, 450);
    });

    test('BUG-002-UT-009: Deleting a transaction removes it from cache and resets chart point to zero', async () => {
      const mocks = (globalThis as any).__TEST_MOCKS__;
      for (const cb of mocks.netInfoListeners) cb({ isConnected: true, isInternetReachable: true });

      const thu = new Date(2026, 11, 3, 18, 0, 0);
      const tx: TransactionItem = {
        id: 'tx_del_chart',
        title: 'Juice',
        amount: 90,
        type: 'EXPENSE',
        date: thu.toISOString(),
        userId: 'u_del_c',
        createdAt: '',
        updatedAt: '',
      };
      await offlineStorage.cacheTransactions('u_del_c', [tx]);

      (transactionService as any).deleteTransaction = async () => ({ message: 'Deleted' });
      await offlineTransactionService.deleteTransaction('tok', 'u_del_c', tx);

      const remaining = await offlineStorage.getCachedTransactions('u_del_c');
      assert.equal(remaining.length, 0);
      const series = buildWeeklySpendingSeries(remaining, thu);
      assert.equal(series.totalWeekSpending, 0);
      assert.equal(series.nonZeroDaysCount, 0);
    });

    test('BUG-002-UT-010: Weekly chart total reconciles identically with active week transaction list sum', () => {
      const thu = new Date(2026, 11, 3, 12, 0, 0);
      const bounds = getLocalWeekBounds(thu);
      const list: TransactionItem[] = [
        { id: '1', title: 'A', amount: 110.25, type: 'EXPENSE', date: new Date(2026, 10, 30, 10, 0).toISOString(), userId: 'u', createdAt: '', updatedAt: '' },
        { id: '2', title: 'B', amount: 240.75, type: 'EXPENSE', date: new Date(2026, 11, 3, 21, 0).toISOString(), userId: 'u', createdAt: '', updatedAt: '' },
        { id: '3', title: 'C', amount: 5000, type: 'INCOME', date: new Date(2026, 11, 3, 11, 0).toISOString(), userId: 'u', createdAt: '', updatedAt: '' },
      ];

      const manualListTotal = list
        .filter((t) => {
          const ms = new Date(t.date).getTime();
          return t.type === 'EXPENSE' && ms >= bounds.start.getTime() && ms <= bounds.end.getTime();
        })
        .reduce((sum, t) => sum + t.amount, 0);

      const series = buildWeeklySpendingSeries(list, thu);
      const chartBucketSum = series.points.reduce((sum, p) => sum + p.total, 0);

      assert.equal(series.totalWeekSpending, Number(manualListTotal.toFixed(2)));
      assert.equal(chartBucketSum, series.totalWeekSpending);
    });
  });

  // ─── BUG-003: VOICE TIMESTAMP & EDITABLE DATE/TIME PICKERS ───────────────────

  describe('BUG-003: Voice Timestamp Capture & Editable Date/Time Pickers', () => {
    test('BUG-003-UT-001: captureRecordingTimestamp captures current real device instant without randomness', () => {
      const before = Date.now();
      const captured = captureRecordingTimestamp();
      const after = Date.now();

      assert.ok(isValidDateTime(captured));
      assert.ok(captured.getTime() >= before - 5);
      assert.ok(captured.getTime() <= after + 5);
    });

    test('BUG-003-UT-002: Recording timestamp is preserved identically during parseVoiceTranscript', () => {
      const captured = new Date(2026, 11, 3, 20, 47, 33, 250);
      const parsed = parseVoiceTranscript('Spent 250 on coffee', captured);

      assert.equal(parsed.isValid, true);
      assert.equal(parsed.hasExplicitDate, false);
      assert.equal(parsed.dateTime, captured.toISOString());
    });

    test('BUG-003-UT-003: Incomplete transcript and repeated parses never overwrite timestamp with random or 00:00Z values', () => {
      const captured = new Date(2026, 11, 3, 17, 23, 41, 0);
      const incomplete = parseVoiceTranscript('Ordered pizza at Dominos', captured);
      assert.equal(incomplete.isValid, false);
      assert.equal(incomplete.dateTime, captured.toISOString());

      const empty = parseVoiceTranscript('   ', captured);
      assert.equal(empty.dateTime, captured.toISOString());

      // Repeated parses yield identical deterministic timestamp
      const p1 = parseVoiceTranscript('Spent 320 for groceries', captured);
      const p2 = parseVoiceTranscript('Spent 320 for groceries', captured);
      assert.equal(p1.dateTime, p2.dateTime);
      assert.equal(p1.dateTime, captured.toISOString());
    });

    test('BUG-003-UT-004: Date editing updates calendar day while preserving recorded time', () => {
      const original = new Date(2026, 11, 3, 21, 14, 5, 0);
      const updated = updateDatePreservingTime(original, 2026, 10, 28); // Nov 28, 2026

      assert.equal(updated.getFullYear(), 2026);
      assert.equal(updated.getMonth(), 10);
      assert.equal(updated.getDate(), 28);
      assert.equal(updated.getHours(), 21);
      assert.equal(updated.getMinutes(), 14);
      assert.equal(updated.getSeconds(), 5);
    });

    test('BUG-003-UT-005: Time editing updates hour and minute independently while preserving calendar date', () => {
      const original = new Date(2026, 11, 3, 9, 5, 0, 0);
      const updated = updateTimePreservingDate(original, 22, 45);

      assert.equal(updated.getFullYear(), 2026);
      assert.equal(updated.getMonth(), 11);
      assert.equal(updated.getDate(), 3);
      assert.equal(updated.getHours(), 22);
      assert.equal(updated.getMinutes(), 45);
      assert.equal(formatReadableTime(updated), '10:45 PM');
    });

    test('BUG-003-UT-006: Saved voice transaction retains user-selected timestamp without modifying amount, title, category, or type', async () => {
      const mocks = (globalThis as any).__TEST_MOCKS__;
      for (const cb of mocks.netInfoListeners) cb({ isConnected: true, isInternetReachable: true });

      const captured = new Date(2026, 11, 3, 19, 10, 0, 0);
      const parsed = parseVoiceTranscript('Spent 640 on groceries', captured);
      const editedDate = updateTimePreservingDate(
        updateDatePreservingTime(new Date(parsed.dateTime), 2026, 11, 2),
        14,
        25
      );

      let postedPayload: any = null;
      (transactionService as any).createTransaction = async (_tok: string, payload: any) => {
        postedPayload = payload;
        return {
          id: 'tx_voice_1',
          ...payload,
          userId: 'u_voice',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
      };

      const saved = await offlineTransactionService.createTransaction('tok', 'u_voice', {
        title: parsed.title,
        amount: parsed.amount,
        type: parsed.type,
        category: parsed.category,
        date: toIsoTimestamp(editedDate),
      });

      assert.equal(postedPayload.date, editedDate.toISOString());
      assert.equal(saved.transaction.amount, 640);
      assert.equal(saved.transaction.type, 'EXPENSE');
      assert.equal(saved.transaction.category, 'Food & Dining');
      assert.equal(saved.transaction.date, editedDate.toISOString());
    });

    test('BUG-003-UT-007: Invalid date and time inputs are rejected across validation and helper utilities', () => {
      const badDate = new Date('invalid-date-string');
      assert.equal(isValidDateTime(badDate), false);
      assert.equal(isValidDateTime(''), false);
      assert.throws(() => toIsoTimestamp(badDate), /Invalid transaction date/);
      assert.throws(() => updateTimePreservingDate(new Date(), 25, 10), /Hour must be an integer/);
      assert.throws(() => updateTimePreservingDate(new Date(), 10, 65), /Minute must be an integer/);

      const formCheck = validateTransactionForm({
        title: 'Coffee',
        amount: '150',
        type: 'EXPENSE',
        category: 'Food & Dining',
        date: badDate,
        description: '',
      });
      assert.equal(formCheck.isValid, false);
      assert.ok(formCheck.errors.date);
    });

    test('BUG-003-UT-008: Timezone display and ISO serialization represent the exact same instant cleanly', () => {
      const localInstant = new Date(2026, 11, 3, 21, 5, 0, 0);
      const iso = toIsoTimestamp(localInstant);
      const roundTripped = new Date(iso);

      assert.equal(roundTripped.getTime(), localInstant.getTime());
      assert.equal(formatReadableTime(roundTripped), formatReadableTime(localInstant));
      assert.match(formatTransactionDate(iso), /9:05\s?(pm|PM)/i);
    });

    test('BUG-003-UT-009: Explicitly spoken relative date and time adjust target timestamp deterministically', () => {
      const captured = new Date(2026, 11, 3, 18, 30, 0, 0); // Dec 3, 6:30 PM

      const yest = extractTimestamp('Paid 150 for coffee yesterday', captured);
      assert.equal(yest.hasExplicitDate, true);
      assert.equal(toLocalDateKey(yest.dateTime), '2026-12-02');
      assert.equal(yest.dateTime.getHours(), 18);
      assert.equal(yest.dateTime.getMinutes(), 30);

      const withSpokenTime = extractTimestamp('Spent 500 on dinner yesterday at 9:15 pm', captured);
      assert.equal(toLocalDateKey(withSpokenTime.dateTime), '2026-12-02');
      assert.equal(withSpokenTime.dateTime.getHours(), 21);
      assert.equal(withSpokenTime.dateTime.getMinutes(), 15);
    });

    test('BUG-003-UT-010: Failed voice recognition reports error and does not invoke createTransaction', async () => {
      VoicePlatform.OS = 'web';
      let rec: any = null;
      (globalThis as any).window = {
        SpeechRecognition: class {
          onstart: any;
          onresult: any;
          onerror: any;
          onend: any;
          start() {
            rec = this;
            this.onstart?.();
          }
          stop() {
            this.onend?.();
          }
          abort() {}
        },
      };

      let createCalled = false;
      (transactionService as any).createTransaction = async () => {
        createCalled = true;
        throw new Error('Should not be called');
      };

      try {
        let finalReceived = '';
        let errorReceived = '';
        await voiceRecognitionService.startListening({
          onFinal: (t) => {
            finalReceived = t;
          },
          onError: (e) => {
            errorReceived = e;
          },
        });

        rec.onerror({ error: 'no-speech' });
        assert.match(errorReceived, /No speech was detected/);
        assert.equal(finalReceived, '');
        assert.equal(createCalled, false);
        assert.equal(voiceRecognitionService.isListening(), false);
      } finally {
        delete (globalThis as any).window;
      }
    });
  });
});
