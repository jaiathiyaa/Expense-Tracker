import test, { describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { API_CONFIG } from '../../src/api/config';
import { ApiError } from '../../src/api/types';
import { authService } from '../../src/services/authService';
import { authStorage } from '../../src/services/authStorage';
import { transactionService } from '../../src/services/transactionService';
import { dashboardService } from '../../src/services/dashboardService';
import { insightsService } from '../../src/services/insightsService';
import { assistantService } from '../../src/services/assistantService';
import { offlineStorage } from '../../src/services/offlineStorage';
import { offlineTransactionService } from '../../src/services/offlineTransactionService';
import { syncService } from '../../src/services/syncService';
import { autoSmsService } from '../../src/services/autoSmsService';
import { nativeSmsModule } from '../../src/services/nativeSmsModule';
import { voiceRecognitionService, Platform as VoicePlatform } from '../../src/services/voiceRecognitionService';
import { parseVoiceTranscript } from '../../src/services/voiceParserService';
import { nativeExportModule, generateCsvContent } from '../../src/services/nativeExportModule';
import { settingsStorage } from '../../src/services/settingsStorage';
import { applyThemeMode, theme, darkColors, lightColors } from '../../src/theme';

const BASE_API = process.env.EXPO_PUBLIC_API_URL || '';

async function resetServerTestDb(): Promise<void> {
  if (!BASE_API.startsWith('http://127.0.0.1:')) {
    throw new Error(`SAFETY ABORT: Expected local integration API URL, got ${BASE_API}`);
  }
  const res = await fetch(`${BASE_API}/__test_reset`, { method: 'POST' });
  if (!res.ok) {
    throw new Error(`Failed to reset integration test DB: ${res.status}`);
  }
}

describe('IT-FE: Frontend Services <-> Express Backend <-> PostgreSQL Integration', () => {
  let exportTempDir = '';
  const origWarn = console.warn;
  const origLog = console.log;
  const origError = console.error;

  before(async () => {
    assert.ok(BASE_API.startsWith('http://127.0.0.1:'), 'EXPO_PUBLIC_API_URL must point to local test server');
    API_CONFIG.BASE_URL = BASE_API;
    exportTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'et-export-it-'));
  });

  after(() => {
    if (exportTempDir && fs.existsSync(exportTempDir)) {
      fs.rmSync(exportTempDir, { recursive: true, force: true });
    }
    console.warn = origWarn;
    console.log = origLog;
    console.error = origError;
  });

  beforeEach(async () => {
    (globalThis as any).__resetTestMocks__();
    console.warn = () => {};
    console.log = () => {};
    console.error = () => {};
    syncService.setSession(null, null);
    autoSmsService.setSession(null, null);
    await resetServerTestDb();
  });

  test('IT-FE-001: Frontend authService, transactionService, dashboardService, insightsService & assistantService integrate cleanly with live backend', async () => {
    // 1. Register & Login via frontend authService
    const reg = await authService.register({
      name: 'FE User',
      email: 'fe@example.com',
      password: 'Password@123',
    });
    assert.equal(reg.user.email, 'fe@example.com');

    const login = await authService.login({
      email: 'fe@example.com',
      password: 'Password@123',
    });
    assert.ok(login.token);

    // 2. Persist token in mocked SecureStore (Android platform)
    const mocks = (globalThis as any).__TEST_MOCKS__;
    mocks.platformOS = 'android';
    await authStorage.saveToken(login.token);
    assert.equal(await authStorage.getToken(), login.token);

    const me = await authService.getMe(login.token);
    assert.equal(me.user.id, login.user.id);

    // 3. Create income & expense via transactionService
    const nowIso = new Date().toISOString();
    await transactionService.createTransaction(login.token, {
      title: 'Monthly Salary',
      amount: 50000,
      type: 'INCOME',
      category: 'Work & Salary',
      date: nowIso,
    });
    await transactionService.createTransaction(login.token, {
      title: 'Swiggy Dinner',
      amount: 650,
      type: 'EXPENSE',
      category: 'Food & Dining',
      date: nowIso,
    });

    // 4. Verify dashboardService & insightsService match persisted DB
    const dash = await dashboardService.fetchAllDashboardData(login.token);
    assert.equal(dash.summary.totalIncome, 50000);
    assert.equal(dash.summary.totalExpenses, 650);
    assert.equal(dash.summary.balance, 49350);
    assert.equal(dash.recentTransactions.length, 2);

    const today = nowIso.slice(0, 10);
    const analytics = await insightsService.getAnalytics(login.token, today, today);
    assert.equal(analytics.summary.totalSpending, 650);
    assert.equal(analytics.summary.transactionCount, 1);

    // 5. Verify assistantService receives DB-backed response
    const ai = await assistantService.sendMessage(login.token, 'How much did I spend this month?');
    assert.equal(ai.intent, 'TOTAL_EXPENSE');
    assert.equal(ai.data.total, 650);

    // 6. Verify error handling (401 on invalid token)
    await assert.rejects(
      () => authService.getMe('invalid.jwt.token'),
      (err: any) => err instanceof ApiError && err.status === 401
    );
  });

  test('IT-FE-002: Complete Offline-First workflow (online login -> offline create/edit/delete -> reconnect -> sync -> idempotency -> restart persistence)', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    await authService.register({
      name: 'Offline User',
      email: 'offline@example.com',
      password: 'Password@123',
    });
    const login = await authService.login({
      email: 'offline@example.com',
      password: 'Password@123',
    });
    const token = login.token;
    const userId = login.user.id;

    // 1. Go online & set session
    for (const cb of mocks.netInfoListeners) cb({ isConnected: true, isInternetReachable: true });
    syncService.setSession(token, userId);

    // 2. Device goes offline
    for (const cb of mocks.netInfoListeners) cb({ isConnected: false, isInternetReachable: false });
    assert.equal(syncService.getStateSync().isOnline, false);

    // 3. Create 2 transactions offline -> queued locally
    const off1 = await offlineTransactionService.createTransaction(token, userId, {
      title: 'Offline Coffee',
      amount: 180,
      type: 'EXPENSE',
      category: 'Food & Dining',
      date: new Date().toISOString(),
    });
    const off2 = await offlineTransactionService.createTransaction(token, userId, {
      title: 'Offline To Delete',
      amount: 99,
      type: 'EXPENSE',
      category: 'Shopping',
      date: new Date().toISOString(),
    });
    assert.equal(off1.isOffline, true);
    assert.equal(off2.isOffline, true);

    // 4. Edit pending item #1 locally & delete pending item #2 locally
    const queued = await offlineStorage.getPendingTransactions(userId);
    assert.equal(queued.length, 2);
    await offlineStorage.savePendingTransaction({
      ...queued[0],
      title: 'Offline Coffee Edited',
      amount: 210,
    });
    await offlineStorage.deletePendingTransaction(queued[1].clientTxId!);

    // 5. Reconnect -> NetInfo listener automatically triggers sync to live PostgreSQL backend
    for (const cb of mocks.netInfoListeners) cb({ isConnected: true, isInternetReachable: true });
    // Wait briefly for the auto-triggered syncPendingTransactions() promise to finish
    for (let i = 0; i < 30; i++) {
      const state = await syncService.getFullState();
      if (!state.isSyncing && state.pendingCount === 0) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    const syncRes = await syncService.syncPendingTransactions();
    assert.equal(syncRes.failedCount, 0);

    // 6. Pending queue is empty & cached transactions updated
    assert.deepEqual(await offlineStorage.getPendingTransactions(userId), []);
    const merged = await offlineTransactionService.getTransactions(token, userId, { page: 1, limit: 10 });
    assert.equal(merged.data.length, 1);
    assert.equal(merged.data[0].title, 'Offline Coffee Edited');
    assert.equal(merged.data[0].amount, 210);

    // 7. Re-pushing same clientTxId preserves idempotency (no duplicate DB row)
    const dupPush = await transactionService.createTransaction(token, {
      clientTxId: queued[0].clientTxId,
      title: 'Offline Coffee Edited',
      amount: 210,
      type: 'EXPENSE',
      date: queued[0].date,
    });
    assert.equal(dupPush.id, merged.data[0].id);

    const serverList = await transactionService.getTransactions(token, { page: 1, limit: 20 });
    assert.equal(serverList.pagination.total, 1);

    // 8. Phase 15 deduplication check: isTransactionRecorded stays true for reconciled clientTxId
    assert.equal(await offlineStorage.isTransactionRecorded(userId, queued[0].clientTxId), true);
  });

  test('IT-FE-003: SMS detection pipeline (native buffer -> parser -> unconfirmed -> confirm -> PostgreSQL + dedupe)', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    await authService.register({ name: 'SMS User', email: 'sms@example.com', password: 'Password@123' });
    const login = await authService.login({ email: 'sms@example.com', password: 'Password@123' });

    for (const cb of mocks.netInfoListeners) cb({ isConnected: true, isInternetReachable: true });
    syncService.setSession(login.token, login.user.id);

    const origGetPending = nativeSmsModule.getPendingIncomingSms;
    const origClearPending = nativeSmsModule.clearPendingIncomingSms;
    const cleared: string[] = [];

    (nativeSmsModule as any).getPendingIncomingSms = async () => [
      { id: 'sms-1', sender: 'VM-HDFCBK', body: 'Your OTP for txn is 445566. Do not share.', timestamp: Date.now() },
      { id: 'sms-2', sender: 'VM-HDFCBK', body: 'Rs 850.00 spent on HDFC Credit Card ending 5678 at Swiggy on 23-10-2026. Ref: CC9001', timestamp: Date.now() },
      { id: 'sms-3', sender: 'VM-HDFCBK', body: 'Rs 850.00 spent on HDFC Credit Card ending 5678 at Swiggy on 23-10-2026. Ref: CC9001', timestamp: Date.now() },
    ];
    (nativeSmsModule as any).clearPendingIncomingSms = async (ids: string[]) => {
      cleared.push(...ids);
    };

    try {
      autoSmsService.setSession(login.user.id, login.token);
      await autoSmsService.drainPendingNativeSms();

      // OTP filtered & duplicate Ref skipped -> only 1 unconfirmed record
      const unconfirmed = await autoSmsService.getUnconfirmedTransactions();
      assert.equal(unconfirmed.length, 1);
      assert.equal(unconfirmed[0].type, 'EXPENSE'); // Phase 15 credit-card fix preserved!
      assert.equal(unconfirmed[0].amount, 850);
      assert.deepEqual(cleared, ['sms-1', 'sms-2', 'sms-3']);

      // Confirm -> persists to PostgreSQL via offlineTransactionService
      const confirmed = await autoSmsService.confirmTransaction(unconfirmed[0].id);
      assert.equal(confirmed, true);
      assert.deepEqual(await autoSmsService.getUnconfirmedTransactions(), []);

      const remote = await transactionService.getTransactions(login.token);
      assert.equal(remote.data.length, 1);
      assert.equal(remote.data[0].amount, 850);
      assert.equal(remote.data[0].type, 'EXPENSE');
    } finally {
      (nativeSmsModule as any).getPendingIncomingSms = origGetPending;
      (nativeSmsModule as any).clearPendingIncomingSms = origClearPending;
    }
  });

  test('IT-FE-004: Voice recognition bridge -> parser -> backend persistence and error handling', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    await authService.register({ name: 'Voice User', email: 'voice@example.com', password: 'Password@123' });
    const login = await authService.login({ email: 'voice@example.com', password: 'Password@123' });
    for (const cb of mocks.netInfoListeners) cb({ isConnected: true, isInternetReachable: true });
    syncService.setSession(login.token, login.user.id);

    // Web Speech bridge simulation delivering transcript
    VoicePlatform.OS = 'web';
    let recInstance: any = null;
    (globalThis as any).window = {
      SpeechRecognition: class {
        onstart: any;
        onresult: any;
        onerror: any;
        onend: any;
        start() {
          recInstance = this;
          this.onstart?.();
        }
        stop() {
          this.onend?.();
        }
        abort() {}
      },
    };

    try {
      let heardTranscript = '';
      await voiceRecognitionService.startListening({
        onFinal: (t) => {
          heardTranscript = t;
        },
        onError: () => {},
      });

      recInstance.onresult({
        resultIndex: 0,
        results: [{ isFinal: true, 0: { transcript: 'Paid 420 for coffee day before yesterday' } }],
      });
      recInstance.onend();

      const parsed = parseVoiceTranscript(heardTranscript);
      assert.equal(parsed.isValid, true);
      assert.equal(parsed.amount, 420);
      assert.equal(parsed.type, 'EXPENSE');
      assert.equal(parsed.category, 'Food & Dining');

      const expectedDayBefore = new Date();
      expectedDayBefore.setDate(expectedDayBefore.getDate() - 2);
      assert.equal(parsed.date, expectedDayBefore.toISOString().split('T')[0]);

      const created = await offlineTransactionService.createTransaction(login.token, login.user.id, {
        title: parsed.title,
        amount: parsed.amount,
        type: parsed.type,
        category: parsed.category,
        date: `${parsed.date}T10:00:00.000Z`,
      });
      assert.equal(created.isOffline, false);

      // Error handling for no-speech
      let errMessage = '';
      await voiceRecognitionService.startListening({
        onFinal: () => {},
        onError: (msg) => {
          errMessage = msg;
        },
      });
      recInstance.onerror({ error: 'no-speech' });
      assert.match(errMessage, /No speech was detected/);
    } finally {
      delete (globalThis as any).window;
    }
  });

  test('IT-FE-005: End-to-end CSV export retrieves live DB records, writes accessible CSV file, and validates contents', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    await authService.register({ name: 'Exp User', email: 'export@example.com', password: 'Password@123' });
    const login = await authService.login({ email: 'export@example.com', password: 'Password@123' });

    await transactionService.createTransaction(login.token, {
      title: 'Starbucks, Koramangala',
      amount: 390,
      type: 'EXPENSE',
      category: 'Food & Dining',
    });

    const csvText = await transactionService.exportTransactionsCsv(login.token);
    assert.ok(csvText.includes('ID,Date,Title,Type,Category,Amount,Description'));
    assert.ok(csvText.includes('"Starbucks, Koramangala"'));

    // Mock Android FileExportModule writing actual CSV file to temp directory and verify file can be opened/read
    mocks.platformOS = 'android';
    mocks.nativeModules.FileExportModule = {
      saveCsvToDownloads: async (fileName: string, content: string) => {
        const target = path.join(exportTempDir, fileName);
        fs.writeFileSync(target, content, 'utf8');
        return { success: true, destination: target, fileName, uri: `file://${target}` };
      },
    };

    const defaultName = nativeExportModule.getDefaultFileName();
    assert.match(defaultName, /^expense-tracker-transactions-\d{4}-\d{2}-\d{2}\.csv$/);
    const saveRes = await nativeExportModule.saveCsvToDownloads(csvText, defaultName);
    assert.equal(saveRes.success, true);
    assert.equal(fs.existsSync(saveRes.destination), true);

    const diskContent = fs.readFileSync(saveRes.destination, 'utf8');
    assert.equal(diskContent, csvText);

    // Empty frontend CSV helper check
    const emptyCsv = generateCsvContent([]);
    assert.equal(emptyCsv.trim(), 'Date,Title,Type,Category,Amount,SyncStatus,PaymentMethod,Notes');
  });

  test('IT-FE-006: Theme persistence across settingsStorage reload and global theme application', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    mocks.platformOS = 'android';

    await settingsStorage.saveAppearance('dark');
    const loadedMode = await settingsStorage.getAppearance();
    assert.equal(loadedMode, 'dark');

    applyThemeMode(loadedMode === 'dark' ? 'dark' : 'light');
    assert.equal(theme.colors.background, darkColors.background);
    assert.equal(theme.colors.textPrimary, darkColors.textPrimary);

    await settingsStorage.saveAppearance('light');
    const reloaded = await settingsStorage.getAppearance();
    applyThemeMode(reloaded === 'dark' ? 'dark' : 'light');
    assert.equal(theme.colors.background, lightColors.background);
  });
});
