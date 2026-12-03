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
import { parseSingleSms } from '../../src/services/smsParserService';
import { voiceRecognitionService, Platform as VoicePlatform } from '../../src/services/voiceRecognitionService';
import { parseVoiceTranscript } from '../../src/services/voiceParserService';
import { nativeExportModule, generateCsvContent } from '../../src/services/nativeExportModule';
import { settingsStorage } from '../../src/services/settingsStorage';
import { applyThemeMode, theme, darkColors, lightColors, getThemeColors } from '../../src/theme';

const BASE_API = process.env.EXPO_PUBLIC_API_URL || '';
const PROJECT_ROOT = process.env.E2E_PROJECT_ROOT || path.resolve(process.cwd(), '..');

async function resetE2eServerDb(): Promise<void> {
  if (!BASE_API.startsWith('http://127.0.0.1:')) {
    throw new Error(`SAFETY ABORT: Expected local E2E server, got ${BASE_API}`);
  }
  const res = await fetch(`${BASE_API}/__test_reset`, { method: 'POST' });
  assert.equal(res.status, 200);
}

async function restartE2eBackend(
  opts: { openAiKey?: string; openAiMode?: 'ok' | 'error' } = {}
): Promise<{ oldPid: number; newPid: number }> {
  const res = await fetch(`${BASE_API}/__test_restart`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(opts),
  });
  assert.equal(res.status, 200);
  return res.json() as Promise<{ oldPid: number; newPid: number }>;
}

async function controlMockOpenAi(opts: {
  mode?: 'ok' | 'error';
  resetStats?: boolean;
}): Promise<{ mode: string; calls: number }> {
  const res = await fetch(`${BASE_API}/__test_llm_control`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(opts),
  });
  assert.equal(res.status, 200);
  return res.json() as Promise<{ mode: string; calls: number }>;
}

async function registerAndLogin(name: string, email: string, password: string) {
  const reg = await authService.register({ name, email, password });
  const login = await authService.login({ email, password });
  return { reg, token: login.token, user: login.user };
}

describe('Phase 17 E2E User Journeys (E2E-001 through E2E-013)', () => {
  let exportTempDir = '';
  const origWarn = console.warn;
  const origLog = console.log;
  const origError = console.error;

  before(async () => {
    assert.ok(BASE_API.startsWith('http://127.0.0.1:'), 'EXPO_PUBLIC_API_URL must point to local E2E proxy');
    API_CONFIG.BASE_URL = BASE_API;
    exportTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'et-e2e-export-'));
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
    applyThemeMode('light');
    await resetE2eServerDb();
  });

  test('E2E-001: Complete authentication flow (register, persist session, logout, invalid login, valid login, protected 401)', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    mocks.platformOS = 'android';

    // 1. Register new account in PostgreSQL
    const reg = await authService.register({
      name: 'E2E Primary User',
      email: 'e2e.auth@example.com',
      password: 'Password@123',
    });
    assert.ok(reg.user.id);
    assert.equal(reg.user.email, 'e2e.auth@example.com');

    // 2. Login -> persist session token -> Logout -> clear SecureStore token
    const firstLogin = await authService.login({
      email: 'e2e.auth@example.com',
      password: 'Password@123',
    });
    await authStorage.saveToken(firstLogin.token);
    assert.equal(await authStorage.getToken(), firstLogin.token);
    await authStorage.clearToken();
    assert.equal(await authStorage.getToken(), null);

    // 3. Invalid password rejected
    await assert.rejects(
      () => authService.login({ email: 'e2e.auth@example.com', password: 'WrongPassword!' }),
      (err: any) => err instanceof ApiError && err.status === 401
    );

    // 4. Protected routes reject unauthenticated or invalid JWT requests
    await assert.rejects(
      () => authService.getMe('invalid.jwt.token'),
      (err: any) => err instanceof ApiError && err.status === 401
    );
    await assert.rejects(
      () => transactionService.getTransactions(''),
      (err: any) => err instanceof ApiError && err.status === 401
    );

    // 5. Valid login + dashboard loads cleanly
    const login = await authService.login({
      email: 'e2e.auth@example.com',
      password: 'Password@123',
    });
    await authStorage.saveToken(login.token);
    const dash = await dashboardService.fetchAllDashboardData(login.token);
    assert.equal(dash.summary.balance, 0);
    assert.deepEqual(dash.recentTransactions, []);
  });

  test('E2E-002: Expense creation updates list & dashboard and survives true backend OS process restart', async () => {
    const { token } = await registerAndLogin(
      'Expense Persistence User',
      'e2e.expense@example.com',
      'Password@123'
    );

    const txDate = new Date().toISOString();
    const created = await transactionService.createTransaction(token, {
      title: 'Blue Tokai Coffee',
      amount: 345.5,
      type: 'EXPENSE',
      category: 'Food & Dining',
      description: 'Morning cold brew',
      date: txDate,
    });
    assert.equal(created.amount, 345.5);
    assert.equal(created.type, 'EXPENSE');
    assert.equal(created.category, 'Food & Dining');

    const beforeRestartDash = await dashboardService.fetchAllDashboardData(token);
    assert.equal(beforeRestartDash.summary.totalExpenses, 345.5);
    assert.equal(beforeRestartDash.summary.balance, -345.5);

    // Real backend OS process restart -> new Express app & new PrismaClient against PostgreSQL
    const restartInfo = await restartE2eBackend();
    assert.notEqual(restartInfo.newPid, restartInfo.oldPid);

    const afterRestartList = await transactionService.getTransactions(token);
    assert.equal(afterRestartList.data.length, 1);
    assert.equal(afterRestartList.data[0].id, created.id);
    assert.equal(afterRestartList.data[0].title, 'Blue Tokai Coffee');
    assert.equal(afterRestartList.data[0].amount, 345.5);
  });

  test('E2E-003: Income creation classification, income totals, and net balance calculation', async () => {
    const { token } = await registerAndLogin(
      'Income User',
      'e2e.income@example.com',
      'Password@123'
    );

    const nowIso = new Date().toISOString();
    const income = await transactionService.createTransaction(token, {
      title: 'TechCorp Monthly Salary',
      amount: 85000,
      type: 'INCOME',
      category: 'Work & Salary',
      date: nowIso,
    });
    assert.equal(income.type, 'INCOME');

    await transactionService.createTransaction(token, {
      title: 'House Rent',
      amount: 22000,
      type: 'EXPENSE',
      category: 'Bills & Utilities',
      date: nowIso,
    });

    const dash = await dashboardService.fetchAllDashboardData(token);
    assert.equal(dash.summary.totalIncome, 85000);
    assert.equal(dash.summary.totalExpenses, 22000);
    assert.equal(dash.summary.balance, 63000);
    assert.equal(dash.categories[0].category, 'Bills & Utilities');
    assert.equal(dash.categories[0].total, 22000);
  });

  test('E2E-004: Edit and delete transaction updates PostgreSQL and recalculates dashboard totals', async () => {
    const { token } = await registerAndLogin(
      'Edit Delete User',
      'e2e.editdel@example.com',
      'Password@123'
    );

    const nowIso = new Date().toISOString();
    await transactionService.createTransaction(token, {
      title: 'Freelance Payout',
      amount: 10000,
      type: 'INCOME',
      category: 'Work & Salary',
      date: nowIso,
    });
    const exp1 = await transactionService.createTransaction(token, {
      title: 'Grocery Mart',
      amount: 1200,
      type: 'EXPENSE',
      category: 'Groceries',
      date: nowIso,
    });
    const exp2 = await transactionService.createTransaction(token, {
      title: 'Cab Ride',
      amount: 300,
      type: 'EXPENSE',
      category: 'Transport',
      date: nowIso,
    });

    // Update exp1 amount & title via backend PUT /api/transactions/:id
    const putRes = await fetch(`${BASE_API}/transactions/${exp1.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        title: 'BigBasket Supermart',
        amount: 2500,
        category: 'Groceries',
        type: 'EXPENSE',
      }),
    });
    assert.equal(putRes.status, 200);
    const updatedTx = (await putRes.json()) as any;
    assert.equal(updatedTx.title, 'BigBasket Supermart');
    assert.equal(updatedTx.amount, 2500);

    let dash = await dashboardService.fetchAllDashboardData(token);
    assert.equal(dash.summary.totalExpenses, 2800);
    assert.equal(dash.summary.balance, 7200);

    // Delete exp2 via transactionService
    const delRes = await transactionService.deleteTransaction(token, exp2.id);
    assert.ok(delRes.message);

    dash = await dashboardService.fetchAllDashboardData(token);
    assert.equal(dash.summary.totalExpenses, 2500);
    assert.equal(dash.summary.balance, 7500);
    assert.equal(dash.recentTransactions.some((t) => t.id === exp2.id), false);
  });

  test('E2E-005: Filtering by type & date range and multi-page pagination consistency', async () => {
    const { token } = await registerAndLogin(
      'Filter Page User',
      'e2e.filter@example.com',
      'Password@123'
    );

    // Seed 7 expenses and 2 incomes across two months
    for (let i = 1; i <= 7; i++) {
      await transactionService.createTransaction(token, {
        title: `Expense Item ${i}`,
        amount: 100 * i,
        type: 'EXPENSE',
        category: i % 2 === 0 ? 'Food & Dining' : 'Shopping',
        date: `2026-10-${String(10 + i).padStart(2, '0')}T10:00:00.000Z`,
      });
    }
    await transactionService.createTransaction(token, {
      title: 'September Bonus',
      amount: 5000,
      type: 'INCOME',
      category: 'Work & Salary',
      date: '2026-09-15T10:00:00.000Z',
    });
    await transactionService.createTransaction(token, {
      title: 'October Salary',
      amount: 30000,
      type: 'INCOME',
      category: 'Work & Salary',
      date: '2026-10-01T10:00:00.000Z',
    });

    // Page 1 & Page 2 pagination for EXPENSE only
    const page1 = await transactionService.getTransactions(token, {
      type: 'EXPENSE',
      page: 1,
      limit: 4,
      sortBy: 'amount',
      order: 'desc',
    });
    assert.equal(page1.data.length, 4);
    assert.equal(page1.pagination.total, 7);
    assert.equal(page1.pagination.totalPages, 2);
    assert.equal(page1.pagination.hasNextPage, true);
    assert.equal(page1.data[0].amount, 700);

    const page2 = await transactionService.getTransactions(token, {
      type: 'EXPENSE',
      page: 2,
      limit: 4,
      sortBy: 'amount',
      order: 'desc',
    });
    assert.equal(page2.data.length, 3);
    assert.equal(page2.pagination.hasNextPage, false);
    assert.equal(page2.pagination.hasPrevPage, true);

    // Date range filter excluding September
    const octOnly = await transactionService.getTransactions(token, {
      startDate: '2026-10-01',
      endDate: '2026-10-31',
      limit: 20,
    });
    assert.equal(octOnly.pagination.total, 8);
    assert.equal(octOnly.data.some((t) => t.title === 'September Bonus'), false);
  });

  test('E2E-006: Insights analytics category percentages, time series, period comparison & empty state', async () => {
    const { token } = await registerAndLogin(
      'Insights User',
      'e2e.insights@example.com',
      'Password@123'
    );

    // Empty database check first
    const emptyAnalytics = await insightsService.getAnalytics(token, '2026-10-01', '2026-10-31');
    assert.equal(emptyAnalytics.summary.totalSpending, 0);
    assert.equal(emptyAnalytics.summary.transactionCount, 0);
    assert.deepEqual(emptyAnalytics.categories, []);

    // Previous period + current period expenses (incomes must NOT skew expense analytics)
    await transactionService.createTransaction(token, {
      title: 'Zomato',
      amount: 1000,
      type: 'EXPENSE',
      category: 'Food & Dining',
      date: '2026-09-12T10:00:00.000Z',
    });
    await transactionService.createTransaction(token, {
      title: 'Swiggy',
      amount: 1500,
      type: 'EXPENSE',
      category: 'Food & Dining',
      date: '2026-10-10T10:00:00.000Z',
    });
    await transactionService.createTransaction(token, {
      title: 'Uber',
      amount: 500,
      type: 'EXPENSE',
      category: 'Transport',
      date: '2026-10-12T10:00:00.000Z',
    });
    await transactionService.createTransaction(token, {
      title: 'Salary',
      amount: 90000,
      type: 'INCOME',
      category: 'Work & Salary',
      date: '2026-10-05T10:00:00.000Z',
    });

    const analytics = await insightsService.getAnalytics(token, '2026-10-01', '2026-10-31');
    assert.equal(analytics.summary.totalSpending, 2000);
    assert.equal(analytics.summary.transactionCount, 2);
    assert.equal(analytics.summary.largestExpense, 1500);
    assert.equal(analytics.categories.length, 2);
    assert.equal(analytics.categories[0].category, 'Food & Dining');
    assert.equal(analytics.categories[0].total, 1500);
    assert.ok(analytics.timeSeries.length >= 2);
    assert.equal(analytics.topMerchants[0].title, 'Swiggy');
  });

  test('E2E-007: Offline queue -> restart persistence -> reconnect auto-sync -> idempotency', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    const { token, user } = await registerAndLogin(
      'Offline E2E User',
      'e2e.offline@example.com',
      'Password@123'
    );

    for (const cb of mocks.netInfoListeners) cb({ isConnected: false, isInternetReachable: false });
    syncService.setSession(token, user.id);

    const queuedExpense = await offlineTransactionService.createTransaction(token, user.id, {
      title: 'Offline Metro Card',
      amount: 500,
      type: 'EXPENSE',
      category: 'Transport',
      date: new Date().toISOString(),
    });
    assert.equal(queuedExpense.isOffline, true);
    assert.ok(queuedExpense.transaction.clientTxId);

    // Edit queued offline record before sync
    const pendingList = await offlineStorage.getPendingTransactions(user.id);
    assert.equal(pendingList.length, 1);
    await offlineStorage.savePendingTransaction({
      ...pendingList[0],
      amount: 600,
      title: 'Offline Metro Card Topup',
    });

    // Simulate backend server restart while device is still offline
    await restartE2eBackend();

    // Device comes back online -> NetInfo listener automatically triggers sync to fresh backend worker -> PostgreSQL
    for (const cb of mocks.netInfoListeners) cb({ isConnected: true, isInternetReachable: true });
    for (let i = 0; i < 40; i++) {
      const state = await syncService.getFullState();
      if (!state.isSyncing && state.pendingCount === 0) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    const syncRes = await syncService.syncPendingTransactions();
    assert.equal(syncRes.failedCount, 0);
    assert.deepEqual(await offlineStorage.getPendingTransactions(user.id), []);

    // Verify record in PostgreSQL and idempotency on duplicate clientTxId push
    const serverRows = await transactionService.getTransactions(token);
    assert.equal(serverRows.data.length, 1);
    assert.equal(serverRows.data[0].amount, 600);
    assert.equal(serverRows.data[0].title, 'Offline Metro Card Topup');

    await transactionService.createTransaction(token, {
      clientTxId: pendingList[0].clientTxId,
      title: 'Offline Metro Card Topup',
      amount: 600,
      type: 'EXPENSE',
      date: pendingList[0].date,
    });
    const afterDup = await transactionService.getTransactions(token);
    assert.equal(afterDup.pagination.total, 1);
    assert.equal(await offlineStorage.isTransactionRecorded(user.id, pendingList[0].clientTxId), true);
  });

  test('E2E-008: Automatic SMS detection filters OTP, classifies credit card debit as EXPENSE, dedupes & persists', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    const { token, user } = await registerAndLogin(
      'SMS E2E User',
      'e2e.sms@example.com',
      'Password@123'
    );
    for (const cb of mocks.netInfoListeners) cb({ isConnected: true, isInternetReachable: true });
    syncService.setSession(token, user.id);

    // Verify pure parser first (Phase 15 credit card debit regression guard)
    const ccParsed = parseSingleSms(
      'Rs 1,249.00 spent on ICICI Credit Card ending 4321 at Amazon on 24-10-2026.'
    );
    assert.equal(ccParsed.isValid, true);
    assert.equal(ccParsed.type, 'EXPENSE');
    assert.equal(ccParsed.amount, 1249);

    const origGet = nativeSmsModule.getPendingIncomingSms;
    const origClear = nativeSmsModule.clearPendingIncomingSms;
    (nativeSmsModule as any).getPendingIncomingSms = async () => [
      { id: 'e2e-otp', sender: 'AD-HDFCBK', body: '123456 is your OTP for login.', timestamp: Date.now() },
      { id: 'e2e-cc-1', sender: 'AD-ICICIB', body: 'Rs 1,249.00 spent on ICICI Credit Card ending 4321 at Amazon. Ref: AMZ77', timestamp: Date.now() },
      { id: 'e2e-cc-2', sender: 'AD-ICICIB', body: 'Rs 1,249.00 spent on ICICI Credit Card ending 4321 at Amazon. Ref: AMZ77', timestamp: Date.now() },
      { id: 'e2e-cr-1', sender: 'AD-HDFCBK', body: 'INR 15,000.00 credited to a/c XX9900 for freelance payout. Ref: CR88', timestamp: Date.now() },
    ];
    (nativeSmsModule as any).clearPendingIncomingSms = async () => {};

    try {
      autoSmsService.setSession(user.id, token);
      await autoSmsService.drainPendingNativeSms();
      const queue = await autoSmsService.getUnconfirmedTransactions();
      assert.equal(queue.length, 2);

      for (const item of queue) {
        const ok = await autoSmsService.confirmTransaction(item.id);
        assert.equal(ok, true);
      }

      const dash = await dashboardService.fetchAllDashboardData(token);
      assert.equal(dash.summary.totalIncome, 15000);
      assert.equal(dash.summary.totalExpenses, 1249);
      assert.equal(dash.summary.balance, 13751);
    } finally {
      (nativeSmsModule as any).getPendingIncomingSms = origGet;
      (nativeSmsModule as any).clearPendingIncomingSms = origClear;
    }
  });

  test('E2E-009: Voice recognition transcript parsing (including day before yesterday fix) & PostgreSQL persistence', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    const { token, user } = await registerAndLogin(
      'Voice E2E User',
      'e2e.voice@example.com',
      'Password@123'
    );
    for (const cb of mocks.netInfoListeners) cb({ isConnected: true, isInternetReachable: true });
    syncService.setSession(token, user.id);

    VoicePlatform.OS = 'web';
    let rec: any = null;
    (globalThis as any).window = {
      SpeechRecognition: class {
        onstart: any;
        onresult: any;
        onerror: any;
        onend: any;
        start() {
          rec = this;
          this.onstart?.();
        }
        stop() {
          this.onend?.();
        }
        abort() {}
      },
    };

    try {
      let transcript = '';
      await voiceRecognitionService.startListening({
        onFinal: (t) => {
          transcript = t;
        },
        onError: () => {},
      });
      rec.onresult({
        resultIndex: 0,
        results: [{ isFinal: true, 0: { transcript: 'Spent 750 on groceries day before yesterday' } }],
      });
      rec.onend();

      const parsed = parseVoiceTranscript(transcript);
      assert.equal(parsed.isValid, true);
      assert.equal(parsed.amount, 750);
      assert.equal(parsed.type, 'EXPENSE');

      const expectedDate = new Date();
      expectedDate.setDate(expectedDate.getDate() - 2);
      assert.equal(parsed.date, expectedDate.toISOString().split('T')[0]);

      await offlineTransactionService.createTransaction(token, user.id, {
        title: parsed.title,
        amount: parsed.amount,
        type: parsed.type,
        category: parsed.category,
        date: `${parsed.date}T12:00:00.000Z`,
      });

      const list = await transactionService.getTransactions(token);
      assert.equal(list.data.length, 1);
      assert.equal(list.data[0].amount, 750);
    } finally {
      delete (globalThis as any).window;
    }
  });

  test('E2E-010: CSV export (Downloads save, Share sheet bridge, special character escaping & FileProvider config)', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    const { token } = await registerAndLogin(
      'Export E2E User',
      'e2e.export@example.com',
      'Password@123'
    );

    await transactionService.createTransaction(token, {
      title: 'Cafe "Roast", Indiranagar',
      amount: 480.75,
      type: 'EXPENSE',
      category: 'Food & Dining',
    });

    const csvText = await transactionService.exportTransactionsCsv(token);
    assert.ok(csvText.includes('ID,Date,Title,Type,Category,Amount,Description'));
    assert.ok(csvText.includes('"Cafe ""Roast"", Indiranagar"'));

    mocks.platformOS = 'android';
    let sharedInvocation: any = null;
    mocks.nativeModules.FileExportModule = {
      saveCsvToDownloads: async (fileName: string, content: string) => {
        const dest = path.join(exportTempDir, fileName);
        fs.writeFileSync(dest, content, 'utf8');
        return { success: true, destination: dest, fileName, uri: `file://${dest}` };
      },
      shareCsv: async (fileName: string, content: string, title: string) => {
        const cacheFile = path.join(exportTempDir, 'exports', fileName);
        fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
        fs.writeFileSync(cacheFile, content, 'utf8');
        sharedInvocation = { fileName, title, cacheFile };
        return {
          success: true,
          destination: 'Share sheet opened',
          fileName,
          uri: `content://com.expensetracker.app.provider/shared_exports/${fileName}`,
        };
      },
    };

    const fileName = nativeExportModule.getDefaultFileName();
    const dl = await nativeExportModule.saveCsvToDownloads(csvText, fileName);
    assert.equal(dl.success, true);
    assert.equal(fs.readFileSync(dl.destination, 'utf8'), csvText);

    const sh = await nativeExportModule.shareCsv(csvText, fileName);
    assert.equal(sh.success, true);
    assert.match(sh.uri || '', /^content:\/\/com\.expensetracker\.app\.provider\/shared_exports\//);
    assert.equal(sharedInvocation.title, 'Export Transactions');

    // Empty dataset helper check
    assert.equal(
      generateCsvContent([]).trim(),
      'Date,Title,Type,Category,Amount,SyncStatus,PaymentMethod,Notes'
    );
  });

  test('E2E-011: AI Assistant with mocked OpenAI + deterministic DB grounding + graceful outage fallback', async () => {
    const { token } = await registerAndLogin(
      'AI E2E User',
      'e2e.ai@example.com',
      'Password@123'
    );

    const nowIso = new Date().toISOString();
    await transactionService.createTransaction(token, {
      title: 'Swiggy Bowl',
      amount: 1200,
      type: 'EXPENSE',
      category: 'Food & Dining',
      date: nowIso,
    });
    await transactionService.createTransaction(token, {
      title: 'Bonus',
      amount: 10000,
      type: 'INCOME',
      category: 'Work & Salary',
      date: nowIso,
    });

    // 1. Mock OpenAI healthy -> verify LLM intent + DB-backed exact numbers (never LLM-fabricated math)
    await controlMockOpenAi({ mode: 'ok', resetStats: true });
    const llmRes = await assistantService.sendMessage(token, 'How much did I spend this month?');
    assert.equal(llmRes.intent, 'TOTAL_EXPENSE');
    assert.equal(llmRes.data.total, 1200);
    const statsAfterOk = await controlMockOpenAi({});
    assert.ok(statsAfterOk.calls >= 1);

    // 2. Mock OpenAI upstream 503 outage -> automatic deterministic regex fallback returns exact DB numbers
    await controlMockOpenAi({ mode: 'error' });
    const fallbackRes = await assistantService.sendMessage(token, 'How much income did I earn this month?');
    assert.equal(fallbackRes.intent, 'TOTAL_INCOME');
    assert.equal(fallbackRes.data.total, 10000);
    assert.equal(fallbackRes.meta?.source, 'regex_fallback');
  });

  test('E2E-012: Dark mode persistence across app reload & complete component theme audit (BUG-IT-004)', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    mocks.platformOS = 'android';

    // Persist dark appearance -> simulate app restart (SecureStore intact, module re-read)
    await settingsStorage.saveAppearance('dark');
    assert.equal(await settingsStorage.getAppearance(), 'dark');

    applyThemeMode('dark');
    assert.equal(theme.colors.background, darkColors.background);
    assert.equal(getThemeColors(true).surface, darkColors.surface);
    assert.equal(getThemeColors(false).surface, lightColors.surface);

    // Verify all screens and interactive components (excluding decorative illustration & gradient balance card) wire theme hooks
    const checkTargets = [
      'frontend/src/screens/GetStartedScreen.tsx',
      'frontend/src/screens/LoginScreen.tsx',
      'frontend/src/screens/RegisterScreen.tsx',
      'frontend/src/components/AuthHeader.tsx',
      'frontend/src/components/PasswordInput.tsx',
      'frontend/src/components/ErrorBanner.tsx',
      'frontend/src/components/PrimaryButton.tsx',
      'frontend/src/components/offline/OfflineSyncBanner.tsx',
      'frontend/src/components/transactions/TransactionDetailModal.tsx',
      'frontend/src/components/transactions/TransactionFilterModal.tsx',
      'frontend/src/components/transactions/TransactionSummaryCards.tsx',
      'frontend/src/components/transactions/SyncStatusBadge.tsx',
      'frontend/src/components/settings/ChangePasswordModal.tsx',
      'frontend/src/components/settings/CurrencyPickerModal.tsx',
      'frontend/src/components/settings/DeleteAccountModal.tsx',
      'frontend/src/components/settings/DataPrivacyModal.tsx',
      'frontend/src/components/settings/SmsPrivacyModal.tsx',
      'frontend/src/components/profile/EditProfileModal.tsx',
      'frontend/src/components/dashboard/DashboardHeader.tsx',
      'frontend/src/components/dashboard/QuickActions.tsx',
      'frontend/src/components/dashboard/CategoryBreakdown.tsx',
      'frontend/src/components/dashboard/RecentTransactions.tsx',
      'frontend/src/components/dashboard/SpendingOverview.tsx',
      'frontend/src/components/dashboard/DashboardSkeleton.tsx',
      'frontend/src/components/insights/InsightsSummaryCards.tsx',
      'frontend/src/components/insights/InsightsCategoryBreakdown.tsx',
      'frontend/src/components/insights/PeriodComparison.tsx',
      'frontend/src/components/insights/SpendingTrendChart.tsx',
      'frontend/src/components/insights/TimeRangeSelector.tsx',
      'frontend/src/components/insights/TopMerchants.tsx',
      'frontend/src/components/insights/InsightsSkeleton.tsx',
      'frontend/src/components/addTransaction/PaymentMethodSelector.tsx',
      'frontend/src/components/addTransaction/QuickActionButtons.tsx',
    ];

    for (const relPath of checkTargets) {
      const content = fs.readFileSync(path.join(PROJECT_ROOT, relPath), 'utf8');
      assert.ok(
        content.includes('useSettings') || content.includes('getThemeColors'),
        `Expected dark mode support in ${relPath}`
      );
    }

    await settingsStorage.saveAppearance('light');
    applyThemeMode('light');
    assert.equal(theme.colors.background, lightColors.background);
  });

  test('E2E-013: Cross-user isolation and Android release manifest/FileProvider/SMS configuration checks', async () => {
    const userA = await registerAndLogin('User A', 'e2e.usera@example.com', 'Password@123');
    const userB = await registerAndLogin('User B', 'e2e.userb@example.com', 'Password@123');

    const txA = await transactionService.createTransaction(userA.token, {
      title: 'Private A Salary',
      amount: 42000,
      type: 'INCOME',
      category: 'Work & Salary',
    });

    // User B sees 0 transactions, 0 dashboard balance, cannot delete User A transaction, cannot export User A data
    const listB = await transactionService.getTransactions(userB.token);
    assert.equal(listB.data.length, 0);

    const dashB = await dashboardService.fetchAllDashboardData(userB.token);
    assert.equal(dashB.summary.balance, 0);

    await assert.rejects(
      () => transactionService.deleteTransaction(userB.token, txA.id),
      (err: any) => err instanceof ApiError && (err.status === 403 || err.status === 404)
    );

    const csvB = await transactionService.exportTransactionsCsv(userB.token);
    assert.equal(csvB.includes('Private A Salary'), false);

    // Native Android release config checks (BUG-IT-002 & BUG-IT-003 source readiness)
    const manifest = fs.readFileSync(
      path.join(PROJECT_ROOT, 'frontend/android/app/src/main/AndroidManifest.xml'),
      'utf8'
    );
    assert.ok(manifest.includes('android.permission.RECEIVE_SMS'));
    assert.ok(manifest.includes('.SmsReceiver'));
    assert.ok(manifest.includes('androidx.core.content.FileProvider'));
    assert.ok(manifest.includes('${applicationId}.provider'));
    assert.ok(manifest.includes('@xml/file_paths'));

    const filePathsXml = fs.readFileSync(
      path.join(PROJECT_ROOT, 'frontend/android/app/src/main/res/xml/file_paths.xml'),
      'utf8'
    );
    assert.ok(filePathsXml.includes('shared_exports'));
    assert.ok(filePathsXml.includes('exports/'));
    assert.equal(filePathsXml.includes('root-path'), false);
  });
});
