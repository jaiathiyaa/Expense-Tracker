import test, { describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { API_CONFIG } from '../../src/api/config';
import { ApiError } from '../../src/api/types';
import { authService } from '../../src/services/authService';
import { transactionService } from '../../src/services/transactionService';
import { dashboardService } from '../../src/services/dashboardService';
import { insightsService } from '../../src/services/insightsService';
import { offlineTransactionService } from '../../src/services/offlineTransactionService';
import { offlineStorage } from '../../src/services/offlineStorage';
import { syncService } from '../../src/services/syncService';
import { buildWeeklySpendingSeries, getLocalWeekBounds } from '../../src/utils/spendingOverviewHelpers';
import { parseVoiceTranscript } from '../../src/services/voiceParserService';
import { toIsoTimestamp, updateDatePreservingTime, updateTimePreservingDate } from '../../src/utils/dateTimeHelpers';

const BASE_API = process.env.EXPO_PUBLIC_API_URL || '';

async function resetDb(): Promise<void> {
  if (!BASE_API.startsWith('http://127.0.0.1:')) {
    throw new Error(`SAFETY ABORT: Expected local test API, got ${BASE_API}`);
  }
  const res = await fetch(`${BASE_API}/__test_reset`, { method: 'POST' });
  assert.equal(res.status, 200);
}

async function registerAndLogin(name: string, email: string, password: string) {
  await authService.register({ name, email, password });
  const login = await authService.login({ email, password });
  return { token: login.token, user: login.user };
}

describe('Phase 18 Integration Tests: BUG-001, BUG-002, BUG-003 (Live Express + PostgreSQL)', () => {
  const origLog = console.log;
  const origWarn = console.warn;
  const origError = console.error;

  before(() => {
    assert.ok(BASE_API.startsWith('http://127.0.0.1:'));
    API_CONFIG.BASE_URL = BASE_API;
  });

  after(() => {
    console.log = origLog;
    console.warn = origWarn;
    console.error = origError;
  });

  beforeEach(async () => {
    (globalThis as any).__resetTestMocks__();
    console.log = () => {};
    console.warn = () => {};
    console.error = () => {};
    syncService.setSession(null, null);
    await resetDb();
  });

  test('BUG-001-IT-001: End-to-end edit preserves ID & createdAt, supports EXPENSE <-> INCOME conversion, enforces user ownership, and updates PostgreSQL + dashboard + weekly chart', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    for (const cb of mocks.netInfoListeners) cb({ isConnected: true, isInternetReachable: true });

    const owner = await registerAndLogin('Owner User', 'owner18@example.com', 'Password@123');
    const intruder = await registerAndLogin('Intruder User', 'intruder18@example.com', 'Password@123');

    const thursday = new Date(2026, 11, 3, 14, 0, 0, 0);
    const created = await offlineTransactionService.createTransaction(owner.token, owner.user.id, {
      title: 'Original Expense',
      amount: 500,
      type: 'EXPENSE',
      category: 'Shopping',
      description: 'Initial note',
      date: thursday.toISOString(),
    });

    // Intruder cannot edit owner's transaction
    await assert.rejects(
      () =>
        transactionService.updateTransaction(intruder.token, created.transaction.id, {
          title: 'Tampered',
          amount: 1,
          type: 'EXPENSE',
        }),
      (err: any) => err instanceof ApiError && err.status === 404
    );

    // Owner converts EXPENSE -> INCOME with updated amount & notes
    const edited = await offlineTransactionService.updateTransaction(
      owner.token,
      owner.user.id,
      created.transaction,
      {
        title: 'Client Refund Income',
        amount: 1250,
        type: 'INCOME',
        category: 'Other',
        description: 'Refunded by merchant',
        date: thursday.toISOString(),
      }
    );

    assert.equal(edited.transaction.id, created.transaction.id);
    assert.equal(edited.transaction.createdAt, created.transaction.createdAt);
    assert.equal(edited.transaction.type, 'INCOME');
    assert.equal(edited.transaction.amount, 1250);

    const dash = await dashboardService.fetchAllDashboardData(owner.token);
    assert.equal(dash.summary.totalIncome, 1250);
    assert.equal(dash.summary.totalExpenses, 0);
    assert.equal(dash.summary.balance, 1250);

    const weekBounds = getLocalWeekBounds(thursday);
    const rangeTxs = await dashboardService.getTransactionsForDateRange(
      owner.token,
      weekBounds.paddedQueryStartDate,
      weekBounds.paddedQueryEndDate
    );
    const weekly = buildWeeklySpendingSeries(rangeTxs, thursday);
    assert.equal(weekly.totalWeekSpending, 0);
    assert.equal(weekly.nonZeroDaysCount, 0);
  });

  test('BUG-002-IT-001: Persisted single Thursday expense -> edit -> delete reconciles Weekly Spending Overview & Insights analytics with PostgreSQL', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    for (const cb of mocks.netInfoListeners) cb({ isConnected: true, isInternetReachable: true });

    const { token, user } = await registerAndLogin('Chart User', 'chart18@example.com', 'Password@123');
    const thursday = new Date(2026, 11, 3, 19, 30, 0, 0);

    // 1. Add single ₹50 expense on Thursday
    const created = await offlineTransactionService.createTransaction(token, user.id, {
      title: 'Street Tea',
      amount: 50,
      type: 'EXPENSE',
      category: 'Food & Dining',
      date: thursday.toISOString(),
    });

    const weekBounds = getLocalWeekBounds(thursday);
    let weekTxs = await dashboardService.getTransactionsForDateRange(
      token,
      weekBounds.paddedQueryStartDate,
      weekBounds.paddedQueryEndDate
    );
    let weekly = buildWeeklySpendingSeries(weekTxs, thursday);
    assert.equal(weekly.nonZeroDaysCount, 1);
    assert.equal(weekly.points[3].dayLabel, 'Thu');
    assert.equal(weekly.points[3].total, 50);

    // 2. Edit transaction amount 50 -> 175
    await offlineTransactionService.updateTransaction(token, user.id, created.transaction, {
      title: 'Tea & Snacks',
      amount: 175,
      type: 'EXPENSE',
      category: 'Food & Dining',
      date: thursday.toISOString(),
    });

    weekTxs = await dashboardService.getTransactionsForDateRange(
      token,
      weekBounds.paddedQueryStartDate,
      weekBounds.paddedQueryEndDate
    );
    weekly = buildWeeklySpendingSeries(weekTxs, thursday);
    assert.equal(weekly.totalWeekSpending, 175);
    assert.equal(weekly.points[3].total, 175);

    const insights = await insightsService.getAnalytics(
      token,
      weekBounds.startDateKey,
      weekBounds.endDateKey,
      thursday.getTimezoneOffset()
    );
    assert.equal(insights.summary.totalSpending, 175);
    assert.equal(insights.period.calendarDays, 7);

    // 3. Delete transaction -> chart & cache return to 0
    await offlineTransactionService.deleteTransaction(token, user.id, created.transaction);
    weekTxs = await dashboardService.getTransactionsForDateRange(
      token,
      weekBounds.paddedQueryStartDate,
      weekBounds.paddedQueryEndDate
    );
    weekly = buildWeeklySpendingSeries(weekTxs, thursday);
    assert.equal(weekly.totalWeekSpending, 0);
    assert.equal(weekly.nonZeroDaysCount, 0);
    assert.equal((await offlineStorage.getCachedTransactions(user.id)).length, 0);
  });

  test('BUG-003-IT-001: Voice recorded timestamp survives parsing, custom Date/Time edit, PostgreSQL persistence, and rejects invalid dates', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    for (const cb of mocks.netInfoListeners) cb({ isConnected: true, isInternetReachable: true });

    const { token, user } = await registerAndLogin('Voice User', 'voice18@example.com', 'Password@123');
    const capturedAt = new Date(2026, 11, 3, 20, 41, 15, 0);
    const parsed = parseVoiceTranscript('Spent 420 on dinner', capturedAt);
    assert.equal(parsed.dateTime, capturedAt.toISOString());

    // User independently tweaks date to Dec 2 and time to 9:15 PM
    let editedDt = updateDatePreservingTime(new Date(parsed.dateTime), 2026, 11, 2);
    editedDt = updateTimePreservingDate(editedDt, 21, 15);

    const saved = await offlineTransactionService.createTransaction(token, user.id, {
      title: parsed.title,
      amount: parsed.amount,
      type: parsed.type,
      category: parsed.category,
      date: toIsoTimestamp(editedDt),
    });

    const fetched = await transactionService.getTransactions(token);
    assert.equal(fetched.data.length, 1);
    assert.equal(new Date(fetched.data[0].date).getTime(), editedDt.getTime());
    assert.equal(saved.transaction.amount, 420);

    // Invalid date is rejected with HTTP 400 by backend
    await assert.rejects(
      () =>
        transactionService.createTransaction(token, {
          title: 'Bad Date Test',
          amount: 100,
          type: 'EXPENSE',
          date: 'not-a-date',
        }),
      (err: any) => err instanceof ApiError && err.status === 400
    );
  });
});

