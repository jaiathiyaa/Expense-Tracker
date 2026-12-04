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

describe('Phase 21 Integration Tests: Background SMS Survival -> Reboot/Cold Start -> Auth-Gated Tap -> Confirm -> PostgreSQL', () => {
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

  test('IT-P21-001: Native SQLite items captured while process killed & locked survive until auth completes, route once via notification tap, and persist exact timestamps to PostgreSQL', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    mocks.platformOS = 'android';
    for (const cb of mocks.netInfoListeners) cb({ isConnected: true, isInternetReachable: true });

    await authService.register({
      name: 'Background Survival User',
      email: 'phase21.bg@test.local',
      password: 'Password123!',
    });

    // Simulate SMS captured natively while app process was killed & phone locked (10:12 PM & 07:45 AM)
    const debitTs = new Date('2026-12-03T16:42:00.000Z').getTime();
    const creditTs = new Date('2026-12-04T02:15:00.000Z').getTime();

    let nativeSqliteQueue = [
      {
        id: 'nat_bg_dr_1',
        sender: 'HDFCBK',
        body: 'Rs. 380.00 debited from HDFC A/c **1234 to Metro Rail. Ref: P21DR100',
        timestamp: debitTs,
        receivedAt: debitTs,
      },
      {
        id: 'nat_bg_cr_1',
        sender: 'ICICIB',
        body: 'Rs.500 received from ABC via UPI. Ref: P21CR100',
        timestamp: creditTs,
        receivedAt: creditTs,
      },
    ];
    let coldRoute: { route: string; smsId?: string } | null = {
      route: 'SmsImport',
      smsId: 'nat_bg_cr_1',
    };

    mocks.nativeModules.SmsDetectionModule = {
      isSupported: async () => true,
      checkPermission: async () => 'granted',
      getPendingIncomingSms: async () => [...nativeSqliteQueue],
      clearPendingIncomingSms: async (ids: string[]) => {
        const drop = new Set(ids);
        nativeSqliteQueue = nativeSqliteQueue.filter((x) => !drop.has(x.id));
        return true;
      },
      consumePendingNotificationRoute: async () => {
        const r = coldRoute;
        coldRoute = null;
        return r;
      },
      cancelSmsNotifications: async () => true,
    };

    const navRoutes: any[] = [];
    const navCtrl = createSmsNotificationNavController({
      isReady: () => true,
      getCurrentRouteName: () => 'Login',
      navigateToSmsImport: (p) => navRoutes.push(p),
    });

    // Step 1: Cold start from tapped notification while user still logged out
    await navCtrl.syncStateAndFlush({ isAuthenticated: false, isLoading: false, isNavReady: true });
    assert.equal(navRoutes.length, 0);
    assert.equal(nativeSqliteQueue.length, 2);

    // Step 2: User completes login -> exact-once navigation & drain
    const login = await authService.login({
      email: 'phase21.bg@test.local',
      password: 'Password123!',
    });
    await navCtrl.syncStateAndFlush({ isAuthenticated: true, isLoading: false, isNavReady: true });
    assert.equal(navRoutes.length, 1);

    autoSmsService.setSession(login.user.id, login.token);
    syncService.setSession(login.user.id, login.token);
    await autoSmsService.drainPendingNativeSms();

    const drafts = await autoSmsService.getUnconfirmedTransactions();
    assert.equal(drafts.length, 2);

    // Confirm both pending transactions
    for (const draft of drafts) {
      await autoSmsService.confirmTransaction(draft.id);
    }

    const pgTx = await transactionService.getTransactions(login.token);
    assert.equal(pgTx.data.length, 2);

    const incomeRow = pgTx.data.find((t) => t.type === 'INCOME')!;
    const expenseRow = pgTx.data.find((t) => t.type === 'EXPENSE')!;
    assert.equal(incomeRow.amount, 500);
    assert.equal(new Date(incomeRow.date).toISOString(), '2026-12-04T02:15:00.000Z');
    assert.equal(expenseRow.amount, 380);
    assert.equal(new Date(expenseRow.date).toISOString(), '2026-12-03T16:42:00.000Z');

    const summary = await dashboardService.getSummary(login.token);
    assert.equal(summary.totalIncome, 500);
    assert.equal(summary.totalExpenses, 380);
    assert.equal(summary.balance, 120);

    await offlineStorage.clearAllUnconfirmedSms(login.user.id);
  });
});

