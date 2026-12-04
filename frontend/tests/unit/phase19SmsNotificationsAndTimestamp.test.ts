import test, { describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatLocalDateYYYYMMDD,
  parseSingleSms,
  resolveSmsTimestampContext,
} from '../../src/services/smsParserService';
import {
  autoSmsService,
  resolveValidSmsTimestamp,
} from '../../src/services/autoSmsService';
import { nativeSmsModule } from '../../src/services/nativeSmsModule';
import {
  createSmsNotificationNavController,
  NotificationNavAdapter,
  NotificationTapSource,
} from '../../src/services/smsNotificationNavService';
import { offlineStorage } from '../../src/services/offlineStorage';
import { offlineTransactionService } from '../../src/services/offlineTransactionService';
import { formatTransactionDate } from '../../src/utils/formatters';

describe('Phase 19 Unit Tests: SMS Instant Notifications & Timestamp Accuracy', () => {
  const origLog = console.log;
  const origWarn = console.warn;

  beforeEach(() => {
    (globalThis as any).__resetTestMocks__();
    autoSmsService.setSession(null, null);
    console.log = () => {};
    console.warn = () => {};
  });

  test('UT-P19-001: Cold start notification tap defers until auth & nav ready and executes exactly once', async () => {
    let navigatedCalls: Array<{ route: string; params: any }> = [];
    let cancelledNotifications = 0;
    let pendingNativeRoute: { route: string; smsId?: string } | null = {
      route: 'SmsImport',
      smsId: 'sms_cold_1',
    };

    const navAdapter: NotificationNavAdapter = {
      isReady: () => true,
      getCurrentRouteName: () => 'MainTabs',
      navigateToSmsImport: (params) => {
        navigatedCalls.push({ route: 'SmsImport', params });
      },
    };

    const tapSource: NotificationTapSource = {
      consumePendingNotificationRoute: async () => {
        const res = pendingNativeRoute;
        pendingNativeRoute = null;
        return res;
      },
      subscribeToNotificationTap: () => () => {},
      cancelSmsNotifications: async () => {
        cancelledNotifications++;
        return true;
      },
    };

    const controller = createSmsNotificationNavController(navAdapter, tapSource);

    // Still loading auth -> must NOT navigate or consume native route prematurely
    assert.equal(
      await controller.syncStateAndFlush({ isAuthenticated: false, isLoading: true, isNavReady: true }),
      false
    );
    assert.equal(navigatedCalls.length, 0);
    assert.notEqual(pendingNativeRoute, null);

    // Unauthenticated (logged out) -> must NOT navigate to protected screen
    assert.equal(
      await controller.syncStateAndFlush({ isAuthenticated: false, isLoading: false, isNavReady: true }),
      false
    );
    assert.equal(navigatedCalls.length, 0);

    // Auth succeeds & Nav is ready -> consumes native route once and navigates once
    assert.equal(
      await controller.syncStateAndFlush({ isAuthenticated: true, isLoading: false, isNavReady: true }),
      true
    );
    assert.equal(navigatedCalls.length, 1);
    assert.deepEqual(navigatedCalls[0], {
      route: 'SmsImport',
      params: { fromNotification: true, smsId: 'sms_cold_1' },
    });
    assert.equal(cancelledNotifications, 1);

    // Duplicate flush or duplicate native emission does NOT double-navigate
    assert.equal(
      await controller.syncStateAndFlush({ isAuthenticated: true, isLoading: false, isNavReady: true }),
      false
    );
    controller.handleTapEvent({ route: 'SmsImport', smsId: 'sms_cold_1' });
    assert.equal(navigatedCalls.length, 1);
  });

  test('UT-P19-002: Foreground and Background notification taps route cleanly; updates params when already on SmsImport', async () => {
    let currentRoute = 'Dashboard';
    const actions: string[] = [];
    let liveListener: ((ev: { route: string; smsId?: string }) => void) | null = null;
    const triggerTap = (ev: { route: string; smsId?: string }) => {
      if (liveListener) liveListener(ev);
    };

    const controller = createSmsNotificationNavController(
      {
        isReady: () => true,
        getCurrentRouteName: () => currentRoute,
        navigateToSmsImport: (params) => actions.push(`navigate:${params.smsId || ''}`),
        setSmsImportParams: (params) => actions.push(`setParams:${params.smsId || ''}`),
      },
      {
        consumePendingNotificationRoute: async () => null,
        subscribeToNotificationTap: (cb) => {
          liveListener = cb;
          return () => {
            liveListener = null;
          };
        },
        cancelSmsNotifications: async () => true,
      }
    );

    controller.start();
    await controller.syncStateAndFlush({ isAuthenticated: true, isLoading: false, isNavReady: true });

    // Tap while app is in foreground on Dashboard
    triggerTap({ route: 'SmsImport', smsId: 'sms_fg_1' });
    assert.deepEqual(actions, ['navigate:sms_fg_1']);

    // Now user is already viewing SmsImport and another SMS arrives -> notification tap updates params instead of stacking duplicate screen
    currentRoute = 'SmsImport';
    triggerTap({ route: 'SmsImport', smsId: 'sms_bg_2' });
    assert.deepEqual(actions, ['navigate:sms_fg_1', 'setParams:sms_bg_2']);
    controller.stop();
  });

  test('UT-P19-003: Notification tap before login waits cleanly and routes right after user logs in', async () => {
    const actions: any[] = [];
    let liveListener: ((ev: { route: string; smsId?: string }) => void) | null = null;
    const triggerTap = (ev: { route: string; smsId?: string }) => {
      if (liveListener) liveListener(ev);
    };

    const controller = createSmsNotificationNavController(
      {
        isReady: () => true,
        getCurrentRouteName: () => 'Login',
        navigateToSmsImport: (params) => actions.push(params),
      },
      {
        consumePendingNotificationRoute: async () => null,
        subscribeToNotificationTap: (cb) => {
          liveListener = cb;
          return () => {
            liveListener = null;
          };
        },
      }
    );

    controller.start();
    await controller.syncStateAndFlush({ isAuthenticated: false, isLoading: false, isNavReady: true });

    // User taps notification while logged out
    triggerTap({ route: 'SmsImport', smsId: 'sms_wait_auth' });
    assert.equal(actions.length, 0);
    assert.equal(controller.getPendingTap()?.smsId, 'sms_wait_auth');

    // User logs in -> immediately dispatches pending navigation
    await controller.syncStateAndFlush({ isAuthenticated: true, isLoading: false, isNavReady: true });
    assert.equal(actions.length, 1);
    assert.equal(actions[0].smsId, 'sms_wait_auth');
    controller.stop();
  });

  test('UT-P19-004: nativeSmsModule notification helpers and tap listener bridge work dynamically via NativeModules', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    mocks.platformOS = 'android';
    let syncNotificationsFlag: boolean | null = null;
    mocks.nativeModules.SmsDetectionModule = {
      setNotificationsEnabled: async (enabled: boolean) => {
        syncNotificationsFlag = enabled;
        return true;
      },
      checkNotificationPermission: async () => 'granted',
      requestNotificationPermission: async () => 'granted',
      consumePendingNotificationRoute: async () => ({ route: 'SmsImport', smsId: 's_99' }),
      cancelSmsNotifications: async () => true,
    };

    await nativeSmsModule.setNotificationsEnabled(false);
    assert.equal(syncNotificationsFlag, false);
    assert.equal(await nativeSmsModule.checkNotificationPermission(), 'granted');
    assert.deepEqual(await nativeSmsModule.consumePendingNotificationRoute(), {
      route: 'SmsImport',
      smsId: 's_99',
    });
    assert.equal(await nativeSmsModule.cancelSmsNotifications(), true);

    const receivedEvents: any[] = [];
    const unsub = nativeSmsModule.subscribeToNotificationTap((ev) => receivedEvents.push(ev));
    for (const cb of mocks.smsNotificationTapListeners) {
      cb({ route: 'SmsImport', smsId: 's_live' });
    }
    assert.deepEqual(receivedEvents, [{ route: 'SmsImport', smsId: 's_live' }]);
    unsub();
  });

  test('UT-P19-005: SMS parser & timestamp context preserve exact SMS received date/time instead of midnight UTC shift', () => {
    // Choose a concrete evening timestamp: 2026-11-12 21:37:45 local time
    const localEvening = new Date(2026, 10, 12, 21, 37, 45, 250);
    const receivedAtMs = localEvening.getTime();

    // 1. SMS without explicit date text must use SMS received timestamp (date & time)
    const parsedNoDate = parseSingleSms(
      'Rs. 320.00 debited from HDFC A/c **1234 to Blue Tokai Coffee. Ref: 778899',
      'HDFCBK',
      receivedAtMs
    );
    assert.equal(parsedNoDate.isValid, true);
    assert.equal(parsedNoDate.date, formatLocalDateYYYYMMDD(localEvening));
    assert.equal(parsedNoDate.dateTime, localEvening.toISOString());
    assert.equal(parsedNoDate.receivedAt, receivedAtMs);

    // 2. Same-day SMS with explicit calendar date preserves exact received time-of-day
    const parsedSameDay = parseSingleSms(
      'Alert: Rs. 450 debited on 12-Nov-2026 to SWIGGY. Ref: 112233.',
      'HDFCBK',
      receivedAtMs
    );
    assert.equal(parsedSameDay.date, '2026-11-12');
    assert.equal(parsedSameDay.dateTime, localEvening.toISOString());

    // 3. Explicit SMS date different from clock preserves received time-of-day (not 00:00Z / 05:30 IST!)
    const parsedBackdated = parseSingleSms(
      'Alert: Rs. 850 debited on 10-Nov-2026 to AMAZON. Ref: 445566.',
      'SBIBNK',
      receivedAtMs
    );
    assert.equal(parsedBackdated.date, '2026-11-10');
    const backdatedObj = new Date(parsedBackdated.dateTime!);
    assert.equal(backdatedObj.getHours(), 21);
    assert.equal(backdatedObj.getMinutes(), 37);
    assert.equal(backdatedObj.getSeconds(), 45);

    // 4. Direct helper guards invalid timestamps cleanly
    const ctxInvalid = resolveSmsTimestampContext('Rs 100 paid to Store', -5);
    assert.equal(ctxInvalid.receivedAt, undefined);
    assert.ok(!isNaN(new Date(ctxInvalid.dateTime).getTime()));

    console.log = origLog;
    console.warn = origWarn;
  });

  test('UT-P19-006: autoSmsService drains native queue, preserves multiple pending timestamps, and cancels alerts once cleared', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    mocks.platformOS = 'android';

    const ts1 = new Date(2026, 10, 14, 14, 15, 0).getTime();
    const ts2 = new Date(2026, 10, 14, 19, 45, 30).getTime();
    let clearedIds: string[] = [];
    let cancelCalls = 0;

    mocks.nativeModules.SmsDetectionModule = {
      isSupported: async () => true,
      checkPermission: async () => 'granted',
      getPendingIncomingSms: async () => [
        {
          id: 'nat_1',
          sender: 'HDFCBK',
          body: 'Rs. 250.00 debited to Cafe Mocha on 14-Nov-26. Ref: 110011',
          timestamp: ts1,
          receivedAt: ts1,
        },
        {
          id: 'nat_2',
          sender: 'ICICIB',
          body: 'INR 1299.00 spent on Credit Card XX4321 at Flipkart. Ref: 220022',
          timestamp: ts2,
          receivedAt: ts2,
        },
      ],
      clearPendingIncomingSms: async (ids: string[]) => {
        clearedIds = ids;
        return true;
      },
      cancelSmsNotifications: async () => {
        cancelCalls++;
        return true;
      },
    };

    const origCreate = offlineTransactionService.createTransaction;
    const createdPayloads: any[] = [];
    offlineTransactionService.createTransaction = (async (_tok: string, _uid: string, payload: any) => {
      createdPayloads.push(payload);
      return { id: 'tx_mock_1', ...payload } as any;
    }) as any;

    try {
      autoSmsService.setSession('user_p19', 'tok_p19');
      await autoSmsService.drainPendingNativeSms();

      assert.deepEqual(clearedIds, ['nat_1', 'nat_2']);
      const pending = await autoSmsService.getUnconfirmedTransactions();
      assert.equal(pending.length, 2);

      const first = pending.find((p) => p.referenceNumber === '110011')!;
      const second = pending.find((p) => p.referenceNumber === '220022')!;
      assert.equal(first.receivedAt, ts1);
      assert.equal(first.date, new Date(ts1).toISOString());
      assert.equal(second.receivedAt, ts2);
      assert.equal(second.date, new Date(ts2).toISOString());

      // Formatted display reflects true time-of-day (not midnight)
      assert.ok(formatTransactionDate(first.date).length > 5);

      // Confirm only the first transaction -> second remains queued, notification not wiped prematurely
      await autoSmsService.confirmTransaction(first.id);
      assert.equal(createdPayloads.length, 1);
      assert.equal(createdPayloads[0].date, new Date(ts1).toISOString());
      assert.equal((await autoSmsService.getUnconfirmedTransactions()).length, 1);
      assert.equal(cancelCalls, 0);

      // Confirm second transaction -> queue reaches 0 -> notifications cancelled cleanly
      await autoSmsService.confirmTransaction(second.id);
      assert.equal(createdPayloads.length, 2);
      assert.equal(createdPayloads[1].date, new Date(ts2).toISOString());
      assert.equal((await autoSmsService.getUnconfirmedTransactions()).length, 0);
      assert.equal(cancelCalls, 1);

      // Helper fallback check
      assert.equal(resolveValidSmsTimestamp({ timestamp: 0, receivedAt: undefined }, 9999), 9999);
    } finally {
      offlineTransactionService.createTransaction = origCreate;
      await offlineStorage.clearAllUnconfirmedSms('user_p19');
    }
  });
});

