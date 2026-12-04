import test, { describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { API_CONFIG } from '../../src/api/config';
import { authService } from '../../src/services/authService';
import { transactionService } from '../../src/services/transactionService';
import { dashboardService } from '../../src/services/dashboardService';
import { autoSmsService } from '../../src/services/autoSmsService';
import { offlineStorage } from '../../src/services/offlineStorage';
import { syncService } from '../../src/services/syncService';
import { createSmsNotificationNavController } from '../../src/services/smsNotificationNavService';

const BASE_API = process.env.EXPO_PUBLIC_API_URL || '';

async function resetDb(): Promise<void> {
  if (!BASE_API.startsWith('http://127.0.0.1:')) {
    throw new Error(`SAFETY ABORT: Expected local test API, got ${BASE_API}`);
  }
  const res = await fetch(`${BASE_API}/__test_reset`, { method: 'POST' });
  assert.equal(res.status, 200);
}

describe('Phase 20 Integration Tests: Incoming Credit SMS -> Notification -> SmsImport -> Confirm -> PostgreSQL INCOME', () => {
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
    autoSmsService.setSession(null, null);
    syncService.setSession(null, null);
    console.log = () => {};
    console.warn = () => {};
    console.error = () => {};
    await resetDb();
  });

  test('IT-P20-001: End-to-end incoming credit SMS notification opens SMS Detect, parses INCOME with exact timestamp, prevents duplicates, and updates PostgreSQL + dashboard', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    mocks.platformOS = 'android';
    for (const cb of mocks.netInfoListeners) cb({ isConnected: true, isInternetReachable: true });

    await authService.register({
      name: 'Credit SMS User',
      email: 'phase20.credit@test.local',
      password: 'Password123!',
    });
    const login = await authService.login({
      email: 'phase20.credit@test.local',
      password: 'Password123!',
    });
    const { token, user } = login;

    const creditTs1 = new Date('2026-12-03T16:40:12.000Z').getTime();
    const debitTs1 = new Date('2026-12-03T17:10:05.000Z').getTime();

    let nativeQueue = [
      {
        id: 'nat_credit_1',
        sender: 'HDFCBK',
        body: 'Your A/c XX1234 is credited with Rs.1,000.00 on 03-Dec-2026 via NEFT. Ref: NEFT2001',
        timestamp: creditTs1,
        receivedAt: creditTs1,
      },
      {
        id: 'nat_debit_1',
        sender: 'ICICIB',
        body: 'Rs.250.00 debited from A/c XX4321 to Swiggy. Ref: UPI2002',
        timestamp: debitTs1,
        receivedAt: debitTs1,
      },
    ];
    let pendingRoute: { route: string; smsId?: string } | null = {
      route: 'SmsImport',
      smsId: 'nat_credit_1',
    };

    mocks.nativeModules.SmsDetectionModule = {
      isSupported: async () => true,
      checkPermission: async () => 'granted',
      isDetectionEnabled: async () => true,
      setDetectionEnabled: async () => true,
      setNotificationsEnabled: async () => true,
      getPendingIncomingSms: async () => [...nativeQueue],
      clearPendingIncomingSms: async (ids: string[]) => {
        const drop = new Set(ids);
        nativeQueue = nativeQueue.filter((item) => !drop.has(item.id));
        return true;
      },
      consumePendingNotificationRoute: async () => {
        const res = pendingRoute;
        pendingRoute = null;
        return res;
      },
      cancelSmsNotifications: async () => true,
    };

    // 1. Notification tap navigates to SmsImport
    const navCalls: any[] = [];
    const navController = createSmsNotificationNavController({
      isReady: () => true,
      getCurrentRouteName: () => 'MainTabs',
      navigateToSmsImport: (params) => navCalls.push(params),
    });
    await navController.syncStateAndFlush({
      isAuthenticated: true,
      isLoading: false,
      isNavReady: true,
    });
    assert.equal(navCalls.length, 1);
    assert.equal(navCalls[0].fromNotification, true);

    // 2. Drain queued SMS (both incoming credit + outgoing debit)
    autoSmsService.setSession(user.id, token);
    syncService.setSession(user.id, token);
    await autoSmsService.drainPendingNativeSms();

    // 3. No transaction auto-created before confirmation
    assert.equal((await transactionService.getTransactions(token)).data.length, 0);

    const unconfirmed = await autoSmsService.getUnconfirmedTransactions();
    assert.equal(unconfirmed.length, 2);

    const creditDraft = unconfirmed.find((u) => u.referenceNumber === 'NEFT2001')!;
    const debitDraft = unconfirmed.find((u) => u.referenceNumber === 'UPI2002')!;
    assert.equal(creditDraft.type, 'INCOME');
    assert.equal(creditDraft.amount, 1000);
    assert.equal(debitDraft.type, 'EXPENSE');
    assert.equal(debitDraft.amount, 250);

    // 4. Confirm both transactions
    await autoSmsService.confirmTransaction(creditDraft.id);
    await autoSmsService.confirmTransaction(debitDraft.id);

    // 5. Re-deliver duplicate SMS -> must be ignored cleanly (exactly 2 rows total)
    nativeQueue.push({
      id: 'nat_credit_dup',
      sender: 'HDFCBK',
      body: 'Your A/c XX1234 is credited with Rs.1,000.00 on 03-Dec-2026 via NEFT. Ref: NEFT2001',
      timestamp: creditTs1 + 30000,
      receivedAt: creditTs1 + 30000,
    });
    await autoSmsService.drainPendingNativeSms();
    assert.equal((await autoSmsService.getUnconfirmedTransactions()).length, 0);

    // 6. Verify PostgreSQL state & exact timestamp
    const persisted = await transactionService.getTransactions(token);
    assert.equal(persisted.data.length, 2);

    const pgCredit = persisted.data.find((t) => t.type === 'INCOME')!;
    assert.equal(pgCredit.amount, 1000);
    assert.equal(new Date(pgCredit.date).toISOString(), '2026-12-03T16:40:12.000Z');

    const summary = await dashboardService.getSummary(token);
    assert.equal(summary.totalIncome, 1000);
    assert.equal(summary.totalExpenses, 250);
    assert.equal(summary.balance, 750);

    await offlineStorage.clearAllUnconfirmedSms(user.id);
  });
});

