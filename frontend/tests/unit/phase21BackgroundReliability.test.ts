import test, { describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { nativeSmsModule } from '../../src/services/nativeSmsModule';
import { autoSmsService } from '../../src/services/autoSmsService';
import { createSmsNotificationNavController } from '../../src/services/smsNotificationNavService';
import { offlineStorage } from '../../src/services/offlineStorage';
import { offlineTransactionService } from '../../src/services/offlineTransactionService';

describe('Phase 21 Unit Tests: Background SMS Reliability & Process-Kill Recovery', () => {
  const origLog = console.log;
  const origWarn = console.warn;

  beforeEach(() => {
    (globalThis as any).__resetTestMocks__();
    autoSmsService.setSession(null, null);
    console.log = () => {};
    console.warn = () => {};
  });

  test('UT-P21-001: getReliabilityDiagnostics & MIUI/Battery/Notification launchers bridge native Android telemetry safely', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    assert.equal(await nativeSmsModule.getReliabilityDiagnostics(), null);

    mocks.platformOS = 'android';
    const opened: string[] = [];
    mocks.nativeModules.SmsDetectionModule = {
      getReliabilityDiagnostics: async () => ({
        smsPermission: 'granted',
        notificationPermission: 'granted',
        notificationsEnabled: true,
        detectionEnabled: true,
        isIgnoringBatteryOptimizations: false,
        isBackgroundRestricted: false,
        isPowerSaveMode: false,
        isMiuiDevice: true,
        miuiVersion: 'V12',
        miuiAutostartState: 'restricted',
        manufacturer: 'Xiaomi',
        model: 'M2004J19C',
        androidApiLevel: 29,
        pendingQueueCount: 1,
        notifiedQueueCount: 2,
        syncedQueueCount: 5,
      }),
      openMiuiAutostartSettings: async () => {
        opened.push('autostart');
        return true;
      },
      openBatteryOptimizationSettings: async () => {
        opened.push('battery');
        return true;
      },
      openNotificationSettings: async () => {
        opened.push('notification');
        return true;
      },
    };

    const diag = await nativeSmsModule.getReliabilityDiagnostics();
    assert.ok(diag);
    assert.equal(diag.isMiuiDevice, true);
    assert.equal(diag.miuiAutostartState, 'restricted');
    assert.equal(diag.pendingQueueCount, 1);
    assert.equal(diag.notifiedQueueCount, 2);

    assert.equal(await nativeSmsModule.openMiuiAutostartSettings(), true);
    assert.equal(await nativeSmsModule.openBatteryOptimizationSettings(), true);
    assert.equal(await nativeSmsModule.openNotificationSettings(), true);
    assert.deepEqual(opened, ['autostart', 'battery', 'notification']);
  });

  test('UT-P21-002: App killed / cold restart preserves native SMS captured offline and drains once user logs in without losing timestamp or creating duplicates', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    mocks.platformOS = 'android';

    const bgDebitTs = new Date(2026, 11, 4, 9, 15, 22).getTime();
    const bgCreditTs = new Date(2026, 11, 4, 13, 45, 10).getTime();
    let sqliteQueue = [
      {
        id: 'sms_rx_bg_1',
        sender: 'HDFCBK',
        body: 'Alert: Rs.450.00 debited from HDFC Bank A/c **1234 to Swiggy. Ref: BG9001',
        timestamp: bgDebitTs,
        receivedAt: bgDebitTs,
      },
      {
        id: 'sms_rx_bg_2',
        sender: 'SBIBNK',
        body: 'Your A/c XX1234 is credited with Rs.1,000.00 via NEFT. Ref: BG9002',
        timestamp: bgCreditTs,
        receivedAt: bgCreditTs,
      },
    ];

    mocks.nativeModules.SmsDetectionModule = {
      getPendingIncomingSms: async () => [...sqliteQueue],
      clearPendingIncomingSms: async (ids: string[]) => {
        const drop = new Set(ids);
        sqliteQueue = sqliteQueue.filter((item) => !drop.has(item.id));
        return true;
      },
      cancelSmsNotifications: async () => true,
      consumePendingNotificationRoute: async () => ({
        route: 'SmsImport',
        smsId: 'sms_rx_bg_2',
      }),
    };

    const navEvents: any[] = [];
    const nav = createSmsNotificationNavController({
      isReady: () => true,
      getCurrentRouteName: () => 'MainTabs',
      navigateToSmsImport: (p) => navEvents.push(p),
    });

    // 1. User not authenticated yet during cold start -> SMS queue must NOT be cleared prematurely
    await nav.syncStateAndFlush({ isAuthenticated: false, isLoading: false, isNavReady: true });
    await autoSmsService.drainPendingNativeSms();
    assert.equal(sqliteQueue.length, 2);
    assert.equal(navEvents.length, 0);

    // 2. User authenticates -> notification route fires once and durable native SQLite drains cleanly
    await nav.syncStateAndFlush({ isAuthenticated: true, isLoading: false, isNavReady: true });
    assert.equal(navEvents.length, 1);

    autoSmsService.setSession('user_p21', 'tok_p21');
    await autoSmsService.drainPendingNativeSms();

    assert.equal(sqliteQueue.length, 0);
    const unconfirmed = await autoSmsService.getUnconfirmedTransactions();
    assert.equal(unconfirmed.length, 2);

    const cr = unconfirmed.find((i) => i.referenceNumber === 'BG9002')!;
    const dr = unconfirmed.find((i) => i.referenceNumber === 'BG9001')!;
    assert.equal(cr.type, 'INCOME');
    assert.equal(cr.receivedAt, bgCreditTs);
    assert.equal(cr.date, new Date(bgCreditTs).toISOString());
    assert.equal(dr.type, 'EXPENSE');
    assert.equal(dr.receivedAt, bgDebitTs);
    assert.equal(dr.date, new Date(bgDebitTs).toISOString());

    const origCreate = offlineTransactionService.createTransaction;
    let saved = 0;
    offlineTransactionService.createTransaction = (async (_tok: string, _uid: string, payload: any) => {
      saved++;
      return { id: `tx_${saved}`, ...payload } as any;
    }) as any;

    try {
      await autoSmsService.confirmTransaction(cr.id);
      await autoSmsService.confirmTransaction(dr.id);
      assert.equal(saved, 2);
    } finally {
      offlineTransactionService.createTransaction = origCreate;
      await offlineStorage.clearAllUnconfirmedSms('user_p21');
    }

    console.log = origLog;
    console.warn = origWarn;
  });
});

