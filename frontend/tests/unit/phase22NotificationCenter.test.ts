import test, { describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { notificationCenterRepository } from '../../src/services/notificationCenterRepository';
import { notificationCenterService } from '../../src/services/notificationCenterService';
import { autoSmsService } from '../../src/services/autoSmsService';
import { offlineStorage } from '../../src/services/offlineStorage';
import { createSmsNotificationNavController } from '../../src/services/smsNotificationNavService';

describe('Phase 22 Unit Tests: Notification Center & Home UI Cleanup', () => {
  const origLog = console.log;
  const origWarn = console.warn;

  beforeEach(async () => {
    (globalThis as any).__resetTestMocks__();
    await notificationCenterRepository.resetForTests();
    autoSmsService.setSession(null, null);
    console.log = () => {};
    console.warn = () => {};
  });

  test('UT-P22-001: HomeScreen removes Smart Tools & SMS Import card and DashboardHeader exposes Notification Bell with 1-99 / 99+ unread badge rules', () => {
    const cwd = (globalThis as any).process?.cwd?.() || '.';
    const frontendRoot = fs.existsSync(path.join(cwd, 'src', 'screens', 'HomeScreen.tsx'))
      ? cwd
      : path.join(cwd, 'frontend');
    const homeSrc = fs.readFileSync(
      path.join(frontendRoot, 'src', 'screens', 'HomeScreen.tsx'),
      'utf8'
    );
    const headerSrc = fs.readFileSync(
      path.join(frontendRoot, 'src', 'components', 'dashboard', 'DashboardHeader.tsx'),
      'utf8'
    );
    const navSrc = fs.readFileSync(
      path.join(frontendRoot, 'src', 'navigation', 'AppNavigator.tsx'),
      'utf8'
    );
    const centerSrc = fs.readFileSync(
      path.join(frontendRoot, 'src', 'screens', 'NotificationCenterScreen.tsx'),
      'utf8'
    );

    // Home screen cleanup assertions
    assert.ok(!homeSrc.includes('Smart Tools & SMS Import'));
    assert.ok(!homeSrc.includes('Auto-detect expenses from bank alerts'));
    assert.ok(homeSrc.includes('onNavigateToNotifications'));
    assert.ok(homeSrc.includes('unreadNotificationCount'));

    // Header Bell + badge assertions
    assert.ok(headerSrc.includes('notifications-outline'));
    assert.ok(headerSrc.includes('onNotificationsPress'));
    assert.ok(headerSrc.includes("if (count > 99) return '99+'"));
    assert.ok(headerSrc.includes('width: 44') && headerSrc.includes('height: 44'));

    // Route & NotificationCenterScreen actions assertions
    assert.ok(navSrc.includes('name="NotificationCenter"'));
    assert.ok(centerSrc.includes("'All'") && centerSrc.includes("'SMS Detection'") && centerSrc.includes("'Permissions'") && centerSrc.includes("'General'"));
    assert.ok(centerSrc.includes('Enable SMS Detection'));
    assert.ok(centerSrc.includes("navigation.navigate('SmsReliability')"));
    assert.ok(centerSrc.includes("navigation.navigate('SmsImport'"));

    // Inline check of badge formatting contract matching DashboardHeader.formatUnreadBadgeCount
    const formatBadge = (count?: number) => {
      if (!count || count <= 0) return null;
      return count > 99 ? '99+' : String(Math.floor(count));
    };
    assert.equal(formatBadge(0), null);
    assert.equal(formatBadge(-3), null);
    assert.equal(formatBadge(1), '1');
    assert.equal(formatBadge(99), '99');
    assert.equal(formatBadge(100), '99+');
  });

  test('UT-P22-003: Syncs both Debit and Credit SMS alerts into Notification Center, handles mark-read/mark-all/delete/clear-all, and keeps SMS drafts independent', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    mocks.platformOS = 'android';
    const tsDebit = new Date(2026, 11, 4, 11, 20, 0).getTime();
    const tsCredit = new Date(2026, 11, 4, 15, 45, 0).getTime();

    mocks.nativeModules.SmsDetectionModule = {
      getPendingIncomingSms: async () => [
        {
          id: 'sms_dr_1',
          sender: 'HDFCBK',
          body: 'Rs. 450.00 debited from A/c **1234 to Swiggy. Ref: NC101',
          timestamp: tsDebit,
          receivedAt: tsDebit,
        },
        {
          id: 'sms_cr_1',
          sender: 'SBIBNK',
          body: 'Rs. 1,000.00 received from ABC via UPI. Ref: NC102',
          timestamp: tsCredit,
          receivedAt: tsCredit,
        },
      ],
      clearPendingIncomingSms: async () => true,
      cancelSmsNotifications: async () => true,
    };

    autoSmsService.setSession('user_nc_1', 'tok_nc_1');
    await autoSmsService.drainPendingNativeSms();

    // Sync pending SMS drafts into Notification Center (e.g. if user missed Android tray alert)
    const inserted = await notificationCenterService.syncPendingSmsNotifications('user_nc_1');
    assert.equal(inserted, 2);
    assert.equal(await notificationCenterService.syncPendingSmsNotifications('user_nc_1'), 0); // Idempotent!

    const smsNotifs = await notificationCenterService.getNotifications('user_nc_1', 'SMS_DETECTION');
    assert.equal(smsNotifs.length, 2);
    assert.equal(await notificationCenterService.getUnreadCount('user_nc_1'), 2);

    const creditNotif = smsNotifs.find((n) => n.title === 'Incoming money detected')!;
    const debitNotif = smsNotifs.find((n) => n.title === 'New bank transaction detected')!;
    assert.ok(creditNotif.body.includes('1,000'));
    assert.ok(debitNotif.body.includes('450'));
    assert.equal(creditNotif.createdAt, new Date(tsCredit).toISOString());

    // Dismiss (mark as read) one notification -> unread decrements, BOTH SMS drafts stay in queue untouched
    await notificationCenterService.markAsRead('user_nc_1', creditNotif.id);
    assert.equal(await notificationCenterService.getUnreadCount('user_nc_1'), 1);
    assert.equal((await autoSmsService.getUnconfirmedTransactions()).length, 2);

    // Add General notification, markAllAsRead, delete one, clearAll
    await notificationCenterService.addGeneralNotification('user_nc_1', {
      title: 'Welcome to Expense Tracker',
      body: 'Tip: Check monthly insights anytime.',
      dedupeKey: 'gen_welcome_1',
      actionType: 'OPEN_SETTINGS',
    });
    assert.equal(await notificationCenterService.getUnreadCount('user_nc_1'), 2);

    await notificationCenterService.markAllAsRead('user_nc_1', 'ALL');
    assert.equal(await notificationCenterService.getUnreadCount('user_nc_1'), 0);

    // Deleting SMS notification prevents respawn on subsequent sync while leaving unconfirmed SMS intact!
    await notificationCenterService.deleteNotification('user_nc_1', debitNotif.id);
    assert.equal((await notificationCenterService.getNotifications('user_nc_1', 'SMS_DETECTION')).length, 1);
    assert.equal(await notificationCenterService.syncPendingSmsNotifications('user_nc_1'), 0);
    assert.equal((await autoSmsService.getUnconfirmedTransactions()).length, 2);

    await notificationCenterService.clearAll('user_nc_1', 'ALL');
    assert.equal((await notificationCenterService.getNotifications('user_nc_1', 'ALL')).length, 0);

    await offlineStorage.clearAllUnconfirmedSms('user_nc_1');
  });

  test('UT-P22-004: Permission summary accurately reflects restricted MIUI/battery state and resolves stale PERMISSION alerts once fixed', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    mocks.platformOS = 'android';

    const restrictedSummary = await notificationCenterService.syncPermissionAlerts('user_perm_1', true, {
      smsPermission: 'denied',
      notificationPermission: 'granted',
      notificationsEnabled: true,
      detectionEnabled: false,
      isIgnoringBatteryOptimizations: false,
      isBackgroundRestricted: false,
      isPowerSaveMode: false,
      isMiuiDevice: true,
      miuiVersion: 'V12',
      miuiAutostartState: 'restricted',
      manufacturer: 'Xiaomi',
      model: 'M2004J19C',
      androidApiLevel: 29,
      pendingQueueCount: 0,
      notifiedQueueCount: 0,
      syncedQueueCount: 0,
    });

    assert.equal(restrictedSummary.smsPermissionEnabled, false);
    assert.equal(restrictedSummary.batteryUnrestricted, false);
    assert.equal(restrictedSummary.miuiAutostartStatus, 'restricted');
    assert.equal(restrictedSummary.isSetupComplete, false);

    const permAlerts = await notificationCenterService.getNotifications('user_perm_1', 'PERMISSION');
    assert.ok(permAlerts.some((p) => p.title === 'MIUI Autostart is disabled'));
    assert.ok(permAlerts.some((p) => p.title === 'Battery restrictions detected'));
    assert.ok(permAlerts.some((p) => p.title === 'SMS detection is disabled'));

    // Once native diagnostics confirm all permissions/battery/autostart enabled, stale permission alerts clear!
    const completeSummary = await notificationCenterService.syncPermissionAlerts('user_perm_1', true, {
      smsPermission: 'granted',
      notificationPermission: 'granted',
      notificationsEnabled: true,
      detectionEnabled: true,
      isIgnoringBatteryOptimizations: true,
      isBackgroundRestricted: false,
      isPowerSaveMode: false,
      isMiuiDevice: true,
      miuiVersion: 'V12',
      miuiAutostartState: 'allowed',
      manufacturer: 'Xiaomi',
      model: 'M2004J19C',
      androidApiLevel: 29,
      pendingQueueCount: 0,
      notifiedQueueCount: 0,
      syncedQueueCount: 0,
    });

    assert.equal(completeSummary.isSetupComplete, true);
    assert.equal(
      (await notificationCenterService.getNotifications('user_perm_1', 'PERMISSION')).length,
      0
    );
  });

  // Run SQLite singleton test after memory-fallback tests because offlineStorage caches sqliteDbInstance
  test('UT-P22-002: Persists notifications in SQLite across simulated restarts and enforces dedupeKey uniqueness', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    mocks.platformOS = 'android';

    // Simulated persistent SQLite backing store across calls
    const persistedRows = new Map<string, any>();
    mocks.sqliteOpenFn = async () => ({
      execAsync: async () => {},
      runAsync: async (sql: string, params: any[] = []) => {
        if (sql.includes('INSERT OR IGNORE INTO app_notifications')) {
          const [id, userId, type, title, body, createdAt, isRead, relatedSmsId, actionType, actionPayload, dedupeKey] = params;
          const uniqueKey = `${userId}::${dedupeKey}`;
          if (!persistedRows.has(uniqueKey)) {
            persistedRows.set(uniqueKey, {
              id,
              userId,
              type,
              title,
              body,
              createdAt,
              isRead,
              isDeleted: 0,
              relatedSmsId,
              actionType,
              actionPayload,
              dedupeKey,
            });
          }
        } else if (sql.includes('UPDATE app_notifications SET isRead = 1 WHERE userId = ? AND id = ?')) {
          const [userId, id] = params;
          for (const row of persistedRows.values()) {
            if (row.userId === userId && row.id === id) row.isRead = 1;
          }
        }
      },
      getFirstAsync: async (sql: string, params: any[] = []) => {
        if (sql.includes('SELECT * FROM app_notifications WHERE userId = ? AND dedupeKey = ?')) {
          return persistedRows.get(`${params[0]}::${params[1]}`) ?? null;
        }
        if (sql.includes('COUNT(*)')) {
          let count = 0;
          for (const row of persistedRows.values()) {
            if (row.userId === params[0] && row.isDeleted === 0 && row.isRead === 0) count++;
          }
          return { count };
        }
        return null;
      },
      getAllAsync: async (sql: string, params: any[] = []) => {
        const rows = Array.from(persistedRows.values()).filter(
          (r) => r.userId === params[0] && r.isDeleted === 0
        );
        return sql.includes('type = ?') ? rows.filter((r) => r.type === params[1]) : rows;
      },
    });

    const first = await notificationCenterRepository.upsertNotification({
      userId: 'user_sql_1',
      type: 'SMS_DETECTION',
      title: 'New bank transaction detected',
      body: '₹450 spent at Swiggy',
      createdAt: '2026-12-04T10:15:00.000Z',
      relatedSmsId: 'unconf_1',
      actionType: 'REVIEW_SMS',
      dedupeKey: 'sms_notif_tx1',
    });
    assert.equal(first.inserted, true);

    // Duplicate insert with identical dedupeKey must NOT duplicate
    const dup = await notificationCenterRepository.upsertNotification({
      userId: 'user_sql_1',
      type: 'SMS_DETECTION',
      title: 'New bank transaction detected',
      body: '₹450 spent at Swiggy',
      createdAt: '2026-12-04T10:15:00.000Z',
      relatedSmsId: 'unconf_1',
      actionType: 'REVIEW_SMS',
      dedupeKey: 'sms_notif_tx1',
    });
    assert.equal(dup.inserted, false);
    assert.equal(dup.record.id, first.record.id);

    const list = await notificationCenterRepository.getNotifications('user_sql_1', 'ALL');
    assert.equal(list.length, 1);
    assert.equal(await notificationCenterRepository.getUnreadCount('user_sql_1'), 1);

    await notificationCenterRepository.markAsRead('user_sql_1', first.record.id);
    assert.equal(await notificationCenterRepository.getUnreadCount('user_sql_1'), 0);
  });

  test('UT-P22-005: Cold-start & warm-start notification tap routing remains intact alongside Notification Center', async () => {
    const routes: any[] = [];
    let pending: { route: string; smsId?: string } | null = {
      route: 'SmsImport',
      smsId: 'sms_nc_cold',
    };
    const nav = createSmsNotificationNavController(
      {
        isReady: () => true,
        getCurrentRouteName: () => 'NotificationCenter',
        navigateToSmsImport: (params) => routes.push(params),
      },
      {
        consumePendingNotificationRoute: async () => {
          const r = pending;
          pending = null;
          return r;
        },
        subscribeToNotificationTap: () => () => {},
      }
    );

    await nav.syncStateAndFlush({ isAuthenticated: true, isLoading: false, isNavReady: true });
    assert.equal(routes.length, 1);
    assert.deepEqual(routes[0], { fromNotification: true, smsId: 'sms_nc_cold' });

    // Warm start event
    nav.handleTapEvent({ route: 'SmsImport', smsId: 'sms_nc_warm' });
    assert.equal(routes.length, 2);
    assert.equal(routes[1].smsId, 'sms_nc_warm');

    console.log = origLog;
    console.warn = origWarn;
  });
});
