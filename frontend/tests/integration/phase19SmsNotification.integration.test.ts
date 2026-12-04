import test, { describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { API_CONFIG } from '../../src/api/config';
import { authService } from '../../src/services/authService';
import { transactionService } from '../../src/services/transactionService';
import { dashboardService } from '../../src/services/dashboardService';
import { nativeSmsModule } from '../../src/services/nativeSmsModule';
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

describe('Phase 19 Integration Tests: Native SMS Notification -> Review -> Confirmation -> PostgreSQL Timestamp', () => {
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

  test('IT-P19-001: Cold-start SMS notification tap drains pending queue, never auto-saves before confirmation, and persists exact SMS timestamp on confirm', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    mocks.platformOS = 'android';
    for (const cb of mocks.netInfoListeners) cb({ isConnected: true, isInternetReachable: true });

    await authService.register({
      name: 'Phase 19 User',
      email: 'phase19.sms@test.local',
      password: 'Password123!',
    });
    const login = await authService.login({
      email: 'phase19.sms@test.local',
      password: 'Password123!',
    });
    const { token, user } = login;

    // Historical SMS received timestamps (evening + morning, NOT current test clock)
    const sms1Timestamp = new Date('2026-11-18T15:12:15.000Z').getTime(); // 20:42:15 IST
    const sms2Timestamp = new Date('2026-11-19T04:05:30.000Z').getTime(); // 09:35:30 IST

    let nativeQueue = [
      {
        id: 'native_sms_1',
        sender: 'HDFCBK',
        body: 'Alert: Rs. 250.00 debited from HDFC A/c **1234 to ABC Store. Ref: P19REF001',
        timestamp: sms1Timestamp,
        receivedAt: sms1Timestamp,
      },
      {
        id: 'native_sms_2',
        sender: 'SBIBNK',
        body: 'Your A/c XX5678 credited with INR 1500.00 by Freelance Payout. Ref: P19REF002',
        timestamp: sms2Timestamp,
        receivedAt: sms2Timestamp,
      },
    ];
    let pendingRoute: { route: string; smsId?: string } | null = {
      route: 'SmsImport',
      smsId: 'native_sms_1',
    };
    let notificationsCancelled = 0;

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
      cancelSmsNotifications: async () => {
        notificationsCancelled++;
        return true;
      },
    };

    const navEvents: any[] = [];
    const navController = createSmsNotificationNavController({
      isReady: () => true,
      getCurrentRouteName: () => 'MainTabs',
      navigateToSmsImport: (params) => navEvents.push(params),
    });

    // Simulate app cold-start -> auth complete + nav ready
    await navController.syncStateAndFlush({
      isAuthenticated: true,
      isLoading: false,
      isNavReady: true,
    });
    assert.equal(navEvents.length, 1);
    assert.equal(navEvents[0].fromNotification, true);

    // Drain queued SMS for authenticated session
    autoSmsService.setSession(user.id, token);
    syncService.setSession(user.id, token);
    await autoSmsService.drainPendingNativeSms();

    // Critical requirement: notification/drain NEVER auto-creates a DB transaction
    const beforeConfirm = await transactionService.getTransactions(token);
    assert.equal(beforeConfirm.data.length, 0);

    const pendingItems = await autoSmsService.getUnconfirmedTransactions();
    assert.equal(pendingItems.length, 2);

    const targetDebit = pendingItems.find((i) => i.referenceNumber === 'P19REF001')!;
    const targetCredit = pendingItems.find((i) => i.referenceNumber === 'P19REF002')!;

    // Confirm ONLY the first detected transaction
    await autoSmsService.confirmTransaction(targetDebit.id);

    const afterConfirm1 = await transactionService.getTransactions(token);
    assert.equal(afterConfirm1.data.length, 1);
    assert.equal(afterConfirm1.data[0].amount, 250);
    assert.equal(afterConfirm1.data[0].type, 'EXPENSE');
    // Verify PostgreSQL stored exact original SMS timestamp (NOT 00:00Z / 05:30 AM and NOT test clock!)
    assert.equal(new Date(afterConfirm1.data[0].date).toISOString(), '2026-11-18T15:12:15.000Z');

    // Second item must still remain queued for review (not discarded)
    const remainingPending = await autoSmsService.getUnconfirmedTransactions();
    assert.equal(remainingPending.length, 1);
    assert.equal(remainingPending[0].id, targetCredit.id);

    // Confirm second item and confirm idempotency + exact timestamp
    await autoSmsService.confirmTransaction(targetCredit.id);
    const afterConfirm2 = await transactionService.getTransactions(token);
    assert.equal(afterConfirm2.data.length, 2);

    const creditTx = afterConfirm2.data.find((t) => t.type === 'INCOME')!;
    assert.equal(new Date(creditTx.date).toISOString(), '2026-11-19T04:05:30.000Z');

    // Dashboard totals remain consistent
    const summary = await dashboardService.getSummary(token);
    assert.equal(summary.totalIncome, 1500);
    assert.equal(summary.totalExpenses, 250);
    assert.equal(summary.balance, 1250);
    assert.ok(notificationsCancelled >= 1);

    await offlineStorage.clearAllUnconfirmedSms(user.id);
  });
});

