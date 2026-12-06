import test, { describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { autoSmsService } from '../../src/services/autoSmsService';
import { nativeSmsModule } from '../../src/services/nativeSmsModule';
import { offlineStorage } from '../../src/services/offlineStorage';
import { notificationCenterRepository } from '../../src/services/notificationCenterRepository';
import { notificationCenterService } from '../../src/services/notificationCenterService';

/**
 * Persistent SQLite table emulator that survives simulated process restarts
 * while accurately executing the SQL statements used by offlineStorage and
 * notificationCenterRepository.
 */
function createStatefulSqliteStore() {
  const unconfirmedRows = new Map<string, any>(); // id -> row
  const dismissedRows = new Map<string, any>(); // `${userId}::${clientTxId}` -> row
  const pendingRows = new Map<string, any>(); // clientTxId -> row
  const cachedRows = new Map<string, any>(); // `${userId}::${id}` -> row
  const notificationRows = new Map<string, any>(); // `${userId}::${dedupeKey}` -> row

  const createDbHandle = () => ({
    async execAsync(_sql: string) {},
    async withTransactionAsync(fn: () => Promise<void>) {
      await fn();
    },
    async runAsync(sql: string, params: any[] = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();

      if (normalized.startsWith('INSERT OR REPLACE INTO unconfirmed_sms_transactions')) {
        const [
          id,
          clientTxId,
          userId,
          rawText,
          title,
          amount,
          type,
          category,
          date,
          accountHint,
          referenceNumber,
          sender,
          confidence,
          createdAt,
          receivedAt,
        ] = params;
        for (const [k, existing] of unconfirmedRows.entries()) {
          if (existing.clientTxId === clientTxId) {
            unconfirmedRows.delete(k);
          }
        }
        unconfirmedRows.set(id, {
          id,
          clientTxId,
          userId,
          rawText,
          title,
          amount,
          type,
          category,
          date,
          accountHint,
          referenceNumber,
          sender,
          confidence,
          createdAt,
          receivedAt,
        });
        return { changes: 1 };
      }

      if (normalized.startsWith('DELETE FROM unconfirmed_sms_transactions WHERE id = ? AND userId = ?')) {
        const [id, userId] = params;
        const row = unconfirmedRows.get(id);
        if (row && row.userId === userId) {
          unconfirmedRows.delete(id);
          return { changes: 1 };
        }
        return { changes: 0 };
      }

      if (normalized.startsWith('DELETE FROM unconfirmed_sms_transactions WHERE id = ?')) {
        const [id] = params;
        const existed = unconfirmedRows.delete(id);
        return { changes: existed ? 1 : 0 };
      }

      if (normalized.startsWith('DELETE FROM unconfirmed_sms_transactions WHERE userId = ?')) {
        const [userId] = params;
        let changes = 0;
        for (const [k, row] of unconfirmedRows.entries()) {
          if (row.userId === userId) {
            unconfirmedRows.delete(k);
            changes++;
          }
        }
        return { changes };
      }

      if (normalized.startsWith('INSERT OR REPLACE INTO dismissed_sms_transactions')) {
        const [userId, clientTxId, dismissedAt] = params;
        dismissedRows.set(`${userId}::${clientTxId}`, { userId, clientTxId, dismissedAt });
        return { changes: 1 };
      }

      if (normalized.startsWith('INSERT OR REPLACE INTO pending_transactions')) {
        const [
          clientTxId,
          userId,
          title,
          amount,
          type,
          category,
          description,
          date,
          status,
          createdAt,
          lastAttemptedAt,
          retryCount,
          errorMessage,
        ] = params;
        pendingRows.set(clientTxId, {
          clientTxId,
          userId,
          title,
          amount,
          type,
          category,
          description,
          date,
          status,
          createdAt,
          lastAttemptedAt,
          retryCount,
          errorMessage,
        });
        return { changes: 1 };
      }

      if (normalized.startsWith('INSERT OR REPLACE INTO cached_transactions')) {
        const [id, clientTxId, title, amount, type, category, description, date, userId, createdAt, updatedAt] =
          params;
        cachedRows.set(`${userId}::${id}`, {
          id,
          clientTxId,
          title,
          amount,
          type,
          category,
          description,
          date,
          userId,
          createdAt,
          updatedAt,
        });
        return { changes: 1 };
      }

      if (normalized.startsWith('INSERT OR IGNORE INTO app_notifications')) {
        const [
          id,
          userId,
          type,
          title,
          body,
          createdAt,
          isRead,
          relatedSmsId,
          actionType,
          actionPayload,
          dedupeKey,
        ] = params;
        const key = `${userId}::${dedupeKey}`;
        if (!notificationRows.has(key)) {
          notificationRows.set(key, {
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
          return { changes: 1 };
        }
        return { changes: 0 };
      }

      if (normalized.startsWith('UPDATE app_notifications SET isRead = 1 WHERE userId = ? AND relatedSmsId = ?')) {
        const [userId, relatedSmsId] = params;
        let changes = 0;
        for (const row of notificationRows.values()) {
          if (row.userId === userId && row.relatedSmsId === relatedSmsId) {
            row.isRead = 1;
            changes++;
          }
        }
        return { changes };
      }

      if (
        normalized.startsWith(
          'UPDATE app_notifications SET isDeleted = 1, isRead = 1 WHERE userId = ? AND relatedSmsId = ?'
        )
      ) {
        const [userId, relatedSmsId] = params;
        let changes = 0;
        for (const row of notificationRows.values()) {
          if (row.userId === userId && row.relatedSmsId === relatedSmsId) {
            row.isDeleted = 1;
            row.isRead = 1;
            changes++;
          }
        }
        return { changes };
      }

      return { changes: 0 };
    },
    async getAllAsync(sql: string, params: any[] = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.includes('FROM unconfirmed_sms_transactions WHERE userId = ?')) {
        const [userId] = params;
        return Array.from(unconfirmedRows.values())
          .filter((r) => r.userId === userId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      }
      if (normalized.includes('FROM cached_transactions WHERE userId = ?')) {
        const [userId] = params;
        return Array.from(cachedRows.values()).filter((r) => r.userId === userId);
      }
      if (normalized.includes('FROM pending_transactions WHERE userId = ?')) {
        const [userId] = params;
        return Array.from(pendingRows.values()).filter((r) => r.userId === userId);
      }
      if (normalized.includes('FROM app_notifications WHERE userId = ?')) {
        const [userId, type] = params;
        return Array.from(notificationRows.values()).filter(
          (r) => r.userId === userId && r.isDeleted === 0 && (!type || r.type === type)
        );
      }
      return [];
    },
    async getFirstAsync(sql: string, params: any[] = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.includes('FROM unconfirmed_sms_transactions WHERE userId = ? AND clientTxId = ?')) {
        const [userId, clientTxId] = params;
        const count = Array.from(unconfirmedRows.values()).filter(
          (r) => r.userId === userId && r.clientTxId === clientTxId
        ).length;
        return { count };
      }
      if (normalized.includes('FROM pending_transactions WHERE userId = ? AND clientTxId = ?')) {
        const [userId, clientTxId] = params;
        const row = pendingRows.get(clientTxId);
        return { count: row && row.userId === userId ? 1 : 0 };
      }
      if (normalized.includes('FROM cached_transactions WHERE userId = ? AND clientTxId = ?')) {
        const [userId, clientTxId] = params;
        const count = Array.from(cachedRows.values()).filter(
          (r) => r.userId === userId && r.clientTxId === clientTxId
        ).length;
        return { count };
      }
      if (normalized.includes('FROM dismissed_sms_transactions WHERE userId = ? AND clientTxId = ?')) {
        const [userId, clientTxId] = params;
        return { count: dismissedRows.has(`${userId}::${clientTxId}`) ? 1 : 0 };
      }
      if (normalized.includes('FROM app_notifications WHERE userId = ? AND dedupeKey = ?')) {
        const [userId, dedupeKey] = params;
        return notificationRows.get(`${userId}::${dedupeKey}`) ?? null;
      }
      if (normalized.includes('FROM app_notifications WHERE userId = ? AND isDeleted = 0 AND isRead = 0')) {
        const [userId] = params;
        const count = Array.from(notificationRows.values()).filter(
          (r) => r.userId === userId && r.isDeleted === 0 && r.isRead === 0
        ).length;
        return { count };
      }
      return null;
    },
  });

  return {
    unconfirmedRows,
    dismissedRows,
    pendingRows,
    cachedRows,
    notificationRows,
    openDatabase: async () => createDbHandle(),
  };
}

function makeNativeSms(idx: number, tsBase: number) {
  return {
    id: `native_sms_${idx}`,
    sender: 'VM-HDFCBK',
    body: `Alert: Rs.${(100 + idx * 50).toFixed(2)} debited from HDFC Bank A/c **1234 on 06-DEC-26 to MERCHANT${idx}. Ref: REF2630${idx}`,
    timestamp: tsBase + idx * 1000,
    receivedAt: tsBase + idx * 1000,
  };
}

describe('Phase 26.3 Regression Tests: SMS Import Delete Persistence & Pending Count Consistency', () => {
  const origLog = console.log;
  const origWarn = console.warn;
  const origError = console.error;

  beforeEach(async () => {
    (globalThis as any).__resetTestMocks__();
    await notificationCenterRepository.resetForTests();
    autoSmsService.setSession(null, null);
    console.log = () => {};
    console.warn = () => {};
    console.error = () => {};
  });

  afterEach(() => {
    console.log = origLog;
    console.warn = origWarn;
    console.error = origError;
  });

  test('UI wiring: SmsImportScreen persists trash deletions via autoSmsService.discardTransaction and SettingsScreen refreshes count on focus', () => {
    const cwd = (globalThis as any).process?.cwd?.() || '.';
    const frontendRoot = fs.existsSync(path.join(cwd, 'src', 'screens', 'SmsImportScreen.tsx'))
      ? cwd
      : path.join(cwd, 'frontend');

    const smsImportSrc = fs.readFileSync(
      path.join(frontendRoot, 'src', 'screens', 'SmsImportScreen.tsx'),
      'utf8'
    );
    const settingsScreenSrc = fs.readFileSync(
      path.join(frontendRoot, 'src', 'screens', 'SettingsScreen.tsx'),
      'utf8'
    );
    const settingsCtxSrc = fs.readFileSync(
      path.join(frontendRoot, 'src', 'context', 'SettingsContext.tsx'),
      'utf8'
    );

    // SmsImportScreen trash button handler must call autoSmsService.discardTransaction
    assert.ok(smsImportSrc.includes('await autoSmsService.discardTransaction(id)'));
    // SmsImportScreen import handler must use completeImportedTransaction instead of discardTransaction
    assert.ok(smsImportSrc.includes('await autoSmsService.completeImportedTransaction(item.id)'));
    // SettingsScreen refreshes unconfirmed count on screen focus
    assert.ok(settingsScreenSrc.includes('useFocusEffect'));
    assert.ok(settingsScreenSrc.includes('refreshUnconfirmedCount'));
    // SettingsContext exposes and refreshes unconfirmed count on foreground transition
    assert.ok(settingsCtxSrc.includes('refreshUnconfirmedCount'));
  });

  test('Tests A–H: SQLite delete persistence, Settings count, navigation, process death, notifications, new SMS, account isolation & imported safety', async () => {
    const store = createStatefulSqliteStore();
    const mocks = (globalThis as any).__TEST_MOCKS__;
    mocks.platformOS = 'android';
    mocks.sqliteOpenFn = store.openDatabase;

    const tag = Date.now();
    const storageMod = await import(`../../src/services/offlineStorage.ts?p263_1=${tag}`);
    const autoSmsMod = await import(`../../src/services/autoSmsService.ts?p263_1=${tag}`);
    const notifServiceMod = await import(`../../src/services/notificationCenterService.ts?p263_1=${tag}`);
    const nativeMod = await import(`../../src/services/nativeSmsModule.ts?p263_1=${tag}`);

    const storage = storageMod.offlineStorage;
    const smsService = autoSmsMod.autoSmsService;
    const notifService = notifServiceMod.notificationCenterService;
    const nativeSms = nativeMod.nativeSmsModule;

    const USER_A = 'user_account_a';
    const USER_B = 'user_account_b';
    const baseTs = new Date(2026, 11, 6, 10, 0, 0).getTime();

    let nativeQueue = [1, 2, 3, 4, 5].map((i) => makeNativeSms(i, baseTs));
    let cancelAllCalls = 0;
    const cancelledClientTxIds: string[] = [];

    mocks.nativeModules.SmsDetectionModule = {
      isSupported: async () => true,
      checkPermission: async () => 'granted',
      getPendingIncomingSms: async () => [...nativeQueue],
      clearPendingIncomingSms: async (ids: string[]) => {
        const drop = new Set(ids);
        nativeQueue = nativeQueue.filter((item) => !drop.has(item.id));
        return true;
      },
      cancelSmsNotifications: async () => {
        cancelAllCalls++;
        return true;
      },
      cancelSmsNotificationByClientTxId: async (clientTxId: string) => {
        cancelledClientTxIds.push(clientTxId);
        return true;
      },
    };

    // Seed unrelated already-imported financial transactions for Account A (Test H)
    await storage.cacheTransactions(USER_A, [
      {
        id: 'imported_tx_1',
        clientTxId: 'sms_user_account_a_OLDREF1',
        title: 'Existing Groceries',
        amount: 850,
        type: 'EXPENSE',
        category: 'Food & Dining',
        date: '2026-12-05T10:00:00.000Z',
        userId: USER_A,
        createdAt: '2026-12-05T10:00:00.000Z',
        updatedAt: '2026-12-05T10:00:00.000Z',
      },
    ]);
    await storage.savePendingTransaction({
      clientTxId: 'tx_offline_imported_2',
      userId: USER_A,
      title: 'Offline Coffee',
      amount: 120,
      type: 'EXPENSE',
      date: '2026-12-05T12:00:00.000Z',
      status: 'pending',
      createdAt: '2026-12-05T12:00:00.000Z',
      retryCount: 0,
    });

    // Subscribe like SettingsContext does
    let observedSettingsCount = 0;
    const unsubSettings = smsService.subscribe(async () => {
      const items = await smsService.getUnconfirmedTransactions();
      observedSettingsCount = items.length;
    });

    smsService.init(USER_A, 'tok_a');
    await smsService.drainPendingNativeSms();
    await notifService.syncPendingSmsNotifications(USER_A);

    const initialItems = await smsService.getUnconfirmedTransactions();
    assert.equal(initialItems.length, 5);
    assert.equal(observedSettingsCount, 5);
    assert.equal(await notifService.getUnreadCount(USER_A), 5);

    // ------------------------------------------------------------------
    // Test A — Delete one pending SMS
    // ------------------------------------------------------------------
    const itemToDelete1 = initialItems.find((i: any) => i.referenceNumber === 'REF26301')!;
    await smsService.discardTransaction(itemToDelete1.id);

    const afterDelete1 = await smsService.getUnconfirmedTransactions();
    assert.equal(afterDelete1.length, 4);
    assert.equal(afterDelete1.some((i: any) => i.id === itemToDelete1.id), false);
    assert.equal(store.unconfirmedRows.has(itemToDelete1.id), false);
    assert.equal(store.dismissedRows.has(`${USER_A}::${itemToDelete1.clientTxId}`), true);
    assert.ok(cancelledClientTxIds.includes(itemToDelete1.clientTxId));

    // ------------------------------------------------------------------
    // Test B — Settings count consistency (start with 5, delete 2 -> 3)
    // ------------------------------------------------------------------
    const itemToDelete2 = afterDelete1.find((i: any) => i.referenceNumber === 'REF26302')!;
    await smsService.discardTransaction(itemToDelete2.id);

    const afterDelete2 = await smsService.getUnconfirmedTransactions();
    assert.equal(afterDelete2.length, 3);
    assert.equal(observedSettingsCount, 3);

    // ------------------------------------------------------------------
    // Test C — Navigation persistence (leave SmsImport & reopen)
    // ------------------------------------------------------------------
    await smsService.drainPendingNativeSms();
    const reopenedItems = await smsService.getUnconfirmedTransactions();
    assert.equal(reopenedItems.length, 3);
    assert.equal(reopenedItems.some((i: any) => i.id === itemToDelete1.id), false);
    assert.equal(reopenedItems.some((i: any) => i.id === itemToDelete2.id), false);

    // ------------------------------------------------------------------
    // Test G — Account isolation (Account B cannot read or delete Account A's queue)
    // ------------------------------------------------------------------
    const targetOwnedByA = reopenedItems[0];
    smsService.setSession(USER_B, 'tok_b');
    assert.equal((await smsService.getUnconfirmedTransactions()).length, 0);

    // Attempt cross-account discard as Account B -> must fail closed and preserve Account A's 3 items
    await smsService.discardTransaction(targetOwnedByA.id);
    assert.equal(await storage.deleteUnconfirmedSmsTransaction(targetOwnedByA.id, USER_B), false);

    // Also add 1 pending SMS for Account B and ensure Account A's actions never touch it
    nativeQueue.push(makeNativeSms(99, baseTs));
    await smsService.drainPendingNativeSms();
    assert.equal((await smsService.getUnconfirmedTransactions()).length, 1);

    // Switch back to Account A -> all 3 remaining items still intact
    smsService.setSession(USER_A, 'tok_a');
    assert.equal((await smsService.getUnconfirmedTransactions()).length, 3);

    // ------------------------------------------------------------------
    // Test D — Process death & re-ingestion protection
    // ------------------------------------------------------------------
    // Even if native queue still had itemToDelete1 buffered (e.g. from a live event before drain),
    // process death + restart + drain MUST NOT resurrect deleted items!
    nativeQueue.push(makeNativeSms(1, baseTs));

    // Simulate fresh process boot: new module instances with zero JS memory, bound to same SQLite store
    const restartTag = `${Date.now()}_restart`;
    const restartedStorageMod = await import(`../../src/services/offlineStorage.ts?p263_2=${restartTag}`);
    const restartedAutoSmsMod = await import(`../../src/services/autoSmsService.ts?p263_2=${restartTag}`);
    const restartedNotifMod = await import(`../../src/services/notificationCenterService.ts?p263_2=${restartTag}`);

    restartedAutoSmsMod.autoSmsService.init(USER_A, 'tok_a');
    await restartedAutoSmsMod.autoSmsService.drainPendingNativeSms();
    await restartedNotifMod.notificationCenterService.syncPendingSmsNotifications(USER_A);

    const afterRestart = await restartedAutoSmsMod.autoSmsService.getUnconfirmedTransactions();
    assert.equal(afterRestart.length, 3);
    assert.equal(afterRestart.some((i: any) => i.referenceNumber === 'REF26301'), false);
    assert.equal(afterRestart.some((i: any) => i.referenceNumber === 'REF26302'), false);
    assert.equal(await restartedStorageMod.offlineStorage.isTransactionRecorded(USER_A, itemToDelete1.clientTxId), true);

    // ------------------------------------------------------------------
    // Test E — Notification consistency (delete all remaining -> 0 count & cleared notifications)
    // ------------------------------------------------------------------
    const cancelCallsBeforeFinal = cancelAllCalls;
    for (const rem of afterRestart) {
      await restartedAutoSmsMod.autoSmsService.discardTransaction(rem.id);
    }

    const afterFinalDelete = await restartedAutoSmsMod.autoSmsService.getUnconfirmedTransactions();
    assert.equal(afterFinalDelete.length, 0);
    assert.ok(cancelAllCalls > cancelCallsBeforeFinal);
    assert.equal(
      (await restartedNotifMod.notificationCenterService.getNotifications(USER_A, 'SMS_DETECTION')).length,
      0
    );
    assert.equal(await restartedNotifMod.notificationCenterService.getUnreadCount(USER_A), 0);

    // Syncing Notification Center again must not resurrect any deleted SMS alerts
    await restartedNotifMod.notificationCenterService.syncPendingSmsNotifications(USER_A);
    assert.equal(
      (await restartedNotifMod.notificationCenterService.getNotifications(USER_A, 'SMS_DETECTION')).length,
      0
    );

    // ------------------------------------------------------------------
    // Test F — New SMS ingestion works normally after deletions
    // ------------------------------------------------------------------
    const brandNewSms = {
      id: 'native_sms_new_6',
      sender: 'VM-ICICIB',
      body: 'Acct XX7890 debited for Rs 640.00 on 06-DEC-26. Info: UPI/Zomato. Ref: REF26399',
      timestamp: baseTs + 60_000,
      receivedAt: baseTs + 60_000,
    };
    nativeQueue.push(brandNewSms);
    await restartedAutoSmsMod.autoSmsService.drainPendingNativeSms();
    await restartedNotifMod.notificationCenterService.syncPendingSmsNotifications(USER_A);

    const afterNewSms = await restartedAutoSmsMod.autoSmsService.getUnconfirmedTransactions();
    assert.equal(afterNewSms.length, 1);
    assert.equal(afterNewSms[0].referenceNumber, 'REF26399');
    assert.equal(afterNewSms[0].amount, 640);
    assert.equal(
      (await restartedNotifMod.notificationCenterService.getNotifications(USER_A, 'SMS_DETECTION')).length,
      1
    );

    // ------------------------------------------------------------------
    // Test H — Imported financial transactions remain completely intact
    // ------------------------------------------------------------------
    const cachedTxs = await restartedStorageMod.offlineStorage.getCachedTransactions(USER_A);
    const pendingTxs = await restartedStorageMod.offlineStorage.getPendingTransactions(USER_A);
    assert.equal(cachedTxs.length, 1);
    assert.equal(cachedTxs[0].id, 'imported_tx_1');
    assert.equal(cachedTxs[0].amount, 850);
    assert.equal(pendingTxs.length, 1);
    assert.equal(pendingTxs[0].clientTxId, 'tx_offline_imported_2');

    // Account B's isolated pending item is also untouched
    restartedAutoSmsMod.autoSmsService.setSession(USER_B, 'tok_b');
    assert.equal((await restartedAutoSmsMod.autoSmsService.getUnconfirmedTransactions()).length, 1);

    // Live-event drain clears native queue id cleanly when activeUserId is set
    assert.equal(typeof nativeSms.cancelSmsNotificationByClientTxId, 'function');
    unsubSettings();
  });
});

