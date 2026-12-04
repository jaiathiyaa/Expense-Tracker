import test, { describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { API_CONFIG } from '../../src/api/config';
import { authService } from '../../src/services/authService';
import { transactionService } from '../../src/services/transactionService';
import { dashboardService } from '../../src/services/dashboardService';
import { autoSmsService } from '../../src/services/autoSmsService';
import { offlineStorage } from '../../src/services/offlineStorage';
import { syncService } from '../../src/services/syncService';
import { notificationCenterRepository } from '../../src/services/notificationCenterRepository';
import { notificationCenterService } from '../../src/services/notificationCenterService';

const BASE_API = process.env.EXPO_PUBLIC_API_URL || '';

async function resetDb(): Promise<void> {
  if (!BASE_API.startsWith('http://127.0.0.1:')) {
    throw new Error(`SAFETY ABORT: Expected local test API, got ${BASE_API}`);
  }
  const res = await fetch(`${BASE_API}/__test_reset`, { method: 'POST' });
  assert.equal(res.status, 200);
}

describe('Phase 22 Integration Tests: Notification Center + SMS Sync -> Review -> Confirm -> PostgreSQL', () => {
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
    await notificationCenterRepository.resetForTests();
    autoSmsService.setSession(null, null);
    syncService.setSession(null, null);
    console.log = () => {};
    console.warn = () => {};
    console.error = () => {};
    await resetDb();
  });

  test('IT-P22-001: Dismissed Android tray SMS still appears in Notification Center, dismissing read-state never auto-creates DB transaction, and confirming via Review creates exact PostgreSQL record', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    mocks.platformOS = 'android';
    for (const cb of mocks.netInfoListeners) cb({ isConnected: true, isInternetReachable: true });

    await authService.register({
      name: 'Phase 22 User',
      email: 'phase22.nc@test.local',
      password: 'Password123!',
    });
    const login = await authService.login({
      email: 'phase22.nc@test.local',
      password: 'Password123!',
    });
    const { token, user } = login;

    const smsCreditTs = new Date('2026-12-04T08:15:30.000Z').getTime();
    const smsDebitTs = new Date('2026-12-04T12:30:45.000Z').getTime();

    mocks.nativeModules.SmsDetectionModule = {
      isSupported: async () => true,
      checkPermission: async () => 'granted',
      getPendingIncomingSms: async () => [
        {
          id: 'nc_nat_cr',
          sender: 'SBIBNK',
          body: 'Rs.1,200 received from ClientX via UPI. Ref: P22CR1',
          timestamp: smsCreditTs,
          receivedAt: smsCreditTs,
        },
        {
          id: 'nc_nat_dr',
          sender: 'HDFCBK',
          body: 'Rs.320.00 debited from A/c **1234 to Metro. Ref: P22DR1',
          timestamp: smsDebitTs,
          receivedAt: smsDebitTs,
        },
      ],
      clearPendingIncomingSms: async () => true,
      cancelSmsNotifications: async () => true,
    };

    // App opens later after user dismissed/missed Android tray notifications
    autoSmsService.setSession(user.id, token);
    syncService.setSession(user.id, token);
    await autoSmsService.drainPendingNativeSms();

    await notificationCenterService.syncPendingSmsNotifications(user.id);
    const items = await notificationCenterService.getNotifications(user.id, 'SMS_DETECTION');
    assert.equal(items.length, 2);
    assert.equal(await notificationCenterService.getUnreadCount(user.id), 2);

    // Zero DB transactions before confirmation
    assert.equal((await transactionService.getTransactions(token)).data.length, 0);

    // User taps Dismiss on debit notification -> marked read cleanly, still 0 DB transactions & both SMS drafts intact!
    const debitNotif = items.find((n) => n.title === 'New bank transaction detected')!;
    const creditNotif = items.find((n) => n.title === 'Incoming money detected')!;
    await notificationCenterService.markAsRead(user.id, debitNotif.id);
    assert.equal(await notificationCenterService.getUnreadCount(user.id), 1);
    assert.equal((await autoSmsService.getUnconfirmedTransactions()).length, 2);
    assert.equal((await transactionService.getTransactions(token)).data.length, 0);

    // User taps Review on credit notification & confirms it
    await notificationCenterService.markAsRead(user.id, creditNotif.id);
    await autoSmsService.confirmTransaction(creditNotif.relatedSmsId!);

    const pgTx = await transactionService.getTransactions(token);
    assert.equal(pgTx.data.length, 1);
    assert.equal(pgTx.data[0].type, 'INCOME');
    assert.equal(pgTx.data[0].amount, 1200);
    assert.equal(new Date(pgTx.data[0].date).toISOString(), '2026-12-04T08:15:30.000Z');

    // Syncing again must NOT duplicate Notification Center or PostgreSQL rows
    assert.equal(await notificationCenterService.syncPendingSmsNotifications(user.id), 0);
    assert.equal((await transactionService.getTransactions(token)).data.length, 1);

    const summary = await dashboardService.getSummary(token);
    assert.equal(summary.totalIncome, 1200);
    assert.equal(summary.balance, 1200);

    await offlineStorage.clearAllUnconfirmedSms(user.id);
  });
});

