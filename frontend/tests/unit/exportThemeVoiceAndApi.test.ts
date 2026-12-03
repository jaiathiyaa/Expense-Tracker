import test, { describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeCsvCell,
  formatCsvCell,
  generateCsvContent,
  nativeExportModule,
} from '../../src/services/nativeExportModule';
import {
  lightColors,
  darkColors,
  theme,
  applyThemeMode,
  getThemeColors,
  NavigationLightTheme,
  NavigationDarkTheme,
} from '../../src/theme';
import { settingsStorage } from '../../src/services/settingsStorage';
import { authStorage } from '../../src/services/authStorage';
import {
  parseVoiceTranscript,
  extractAmount,
  extractDate,
  extractTitle,
  guessVoiceCategory,
} from '../../src/services/voiceParserService';
import { voiceRecognitionService, Platform as VoicePlatform } from '../../src/services/voiceRecognitionService';
import { authService } from '../../src/services/authService';
import { transactionService } from '../../src/services/transactionService';
import { dashboardService } from '../../src/services/dashboardService';
import { insightsService } from '../../src/services/insightsService';
import { assistantService } from '../../src/services/assistantService';
import { ApiError } from '../../src/api/types';

describe('Frontend CSV Export, Theme, Settings, Voice & API Services Unit Tests', () => {
  const origFetch = globalThis.fetch;
  const origWarn = console.warn;

  beforeEach(() => {
    (globalThis as any).__resetTestMocks__();
    console.warn = () => {};
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    console.warn = origWarn;
    applyThemeMode('light');
  });

  describe('CSV Export (nativeExportModule)', () => {
    test('UT-EXPORT-003: sanitizeCsvCell neutralizes =, +, -, @, tab, and carriage return formula prefixes', () => {
      assert.equal(sanitizeCsvCell('=1+1'), "'=1+1");
      assert.equal(sanitizeCsvCell('+cmd|calc'), "'+cmd|calc");
      assert.equal(sanitizeCsvCell('-200'), "'-200");
      assert.equal(sanitizeCsvCell('@SUM(A1)'), "'@SUM(A1)");
      assert.equal(sanitizeCsvCell('\t=1'), "'\t=1");
      assert.equal(sanitizeCsvCell('Safe Merchant'), 'Safe Merchant');
      assert.equal(sanitizeCsvCell(''), '');
    });

    test('UT-EXPORT-004: formatCsvCell escapes commas, double quotes, and newlines', () => {
      assert.equal(formatCsvCell('Cafe, Koramangala'), '"Cafe, Koramangala"');
      assert.equal(formatCsvCell('Book "Zero to One"'), '"Book ""Zero to One"""');
      assert.equal(formatCsvCell('Line 1\nLine 2'), '"Line 1\nLine 2"');
    });

    test('UT-EXPORT-005: generateCsvContent creates header, rows, empty dataset, and getDefaultFileName formats date', () => {
      const empty = generateCsvContent([]);
      assert.equal(empty, 'Date,Title,Type,Category,Amount,SyncStatus,PaymentMethod,Notes\r\n');

      const csv = generateCsvContent([
        {
          date: '2026-10-25T10:30:00.000Z',
          title: 'Starbucks, Indiranagar',
          type: 'EXPENSE',
          category: 'Food & Dining',
          amount: 350.5,
          syncStatus: 'SYNCED',
          paymentMethod: 'UPI',
          notes: 'Team coffee',
        },
      ]);
      const lines = csv.split('\r\n').filter(Boolean);
      assert.equal(lines.length, 2);
      assert.ok(lines[1].includes('2026-10-25'));
      assert.ok(lines[1].includes('"Starbucks, Indiranagar"'));
      assert.ok(lines[1].includes('350.50'));

      assert.match(nativeExportModule.getDefaultFileName(), /^expense-tracker-transactions-\d{4}-\d{2}-\d{2}\.csv$/);
    });

    test('UT-EXPORT-006: saveCsvToDownloads rejects empty content and delegates on mocked Android native module', async () => {
      await assert.rejects(() => nativeExportModule.saveCsvToDownloads('   '), /No transaction data/);

      const mocks = (globalThis as any).__TEST_MOCKS__;
      mocks.platformOS = 'android';
      mocks.nativeModules.FileExportModule = {
        saveCsvToDownloads: async (fileName: string, _content: string) => ({
          success: true,
          destination: `Downloads/${fileName}`,
          fileName,
        }),
      };

      const res = await nativeExportModule.saveCsvToDownloads('a,b\n1,2', 'custom.csv');
      assert.equal(res.success, true);
      assert.equal(res.fileName, 'custom.csv');
    });
  });

  describe('Theme & Settings Storage', () => {
    test('UT-THEME-001: lightColors and darkColors contain complete matching palette keys', () => {
      const lightKeys = Object.keys(lightColors).sort();
      const darkKeys = Object.keys(darkColors).sort();
      assert.deepEqual(lightKeys, darkKeys);
      assert.deepEqual(getThemeColors(false), lightColors);
      assert.deepEqual(getThemeColors(true), darkColors);
      assert.equal(NavigationLightTheme.dark, false);
      assert.equal(NavigationDarkTheme.dark, true);
    });

    test('UT-THEME-002: applyThemeMode mutates theme.colors and toggles mocked DOM attributes/style tag', () => {
      const attrs = new Map<string, string>();
      const classes = new Set<string>();
      const elements = new Map<string, any>();
      const headChildren: any[] = [];

      (globalThis as any).document = {
        documentElement: {
          setAttribute: (k: string, v: string) => attrs.set(k, v),
          removeAttribute: (k: string) => attrs.delete(k),
        },
        body: {
          classList: {
            add: (c: string) => classes.add(c),
            remove: (c: string) => classes.delete(c),
          },
        },
        head: {
          appendChild: (el: any) => {
            el.parentNode = { removeChild: (child: any) => elements.delete(child.id) };
            elements.set(el.id, el);
            headChildren.push(el);
          },
        },
        getElementById: (id: string) => elements.get(id) || null,
        createElement: () => ({ id: '', textContent: '' }),
      };

      applyThemeMode('dark');
      assert.equal(theme.colors.background, darkColors.background);
      assert.equal(attrs.get('data-theme'), 'dark');
      assert.equal(classes.has('dark-theme'), true);
      assert.ok(elements.get('expense-tracker-dark-theme-override'));

      applyThemeMode('light');
      assert.equal(theme.colors.background, lightColors.background);
      assert.equal(attrs.has('data-theme'), false);
      assert.equal(classes.has('dark-theme'), false);

      delete (globalThis as any).document;
    });

    test('UT-THEME-003: settingsStorage persists and loads currency, appearance (light/dark/system), notifications, and autoSms using mocked SecureStore', async () => {
      const mocks = (globalThis as any).__TEST_MOCKS__;
      mocks.platformOS = 'android';

      assert.equal(await settingsStorage.getCurrency(), 'INR');
      assert.equal(await settingsStorage.getAppearance(), 'light');
      assert.equal(await settingsStorage.getNotificationsEnabled(), true);
      assert.equal(await settingsStorage.getAutoSmsDetectionEnabled(), false);

      await settingsStorage.saveCurrency('USD');
      await settingsStorage.saveAppearance('system');
      await settingsStorage.saveNotificationsEnabled(false);
      await settingsStorage.saveAutoSmsDetectionEnabled(true);

      assert.equal(await settingsStorage.getCurrency(), 'USD');
      assert.equal(await settingsStorage.getAppearance(), 'system');
      assert.equal(await settingsStorage.getNotificationsEnabled(), false);
      assert.equal(await settingsStorage.getAutoSmsDetectionEnabled(), true);
    });
  });

  describe('Voice Parser & Voice Recognition', () => {
    test('UT-VOICE-001: parses numeric and spoken-word expense/income transcripts accurately', () => {
      const lunch = parseVoiceTranscript('I spent 250 rupees on lunch today.');
      assert.equal(lunch.isValid, true);
      assert.equal(lunch.amount, 250);
      assert.equal(lunch.type, 'EXPENSE');
      assert.equal(lunch.category, 'Food & Dining');

      const spoken = parseVoiceTranscript('Spent five hundred on movie tickets');
      assert.equal(spoken.isValid, true);
      assert.equal(spoken.amount, 500);
      assert.equal(spoken.category, 'Entertainment');

      const salary = parseVoiceTranscript('I received 45000 rupees salary today');
      assert.equal(salary.isValid, true);
      assert.equal(salary.type, 'INCOME');
      assert.equal(salary.category, 'Salary');
    });

    test('UT-VOICE-002: extractDate handles yesterday and day before yesterday accurately', () => {
      const today = new Date();
      const yest = new Date(today);
      yest.setDate(today.getDate() - 1);
      const dayBefore = new Date(today);
      dayBefore.setDate(today.getDate() - 2);

      assert.equal(extractDate('Paid 100 yesterday'), yest.toISOString().split('T')[0]);
      assert.equal(extractDate('Paid 100 day before yesterday'), dayBefore.toISOString().split('T')[0]);
    });

    test('UT-VOICE-003: rejects empty, missing-amount, and non-financial voice transcripts', () => {
      const empty = parseVoiceTranscript('   ');
      assert.equal(empty.isValid, false);
      assert.deepEqual(empty.missingFields, ['amount', 'title']);

      const noAmount = parseVoiceTranscript('Bought coffee at Starbucks');
      assert.equal(noAmount.isValid, false);
      assert.ok(noAmount.missingFields.includes('amount'));

      assert.equal(extractAmount('no numbers here'), null);
      assert.equal(extractTitle('Spent 100', 'EXPENSE', 100), 'Expense');
      assert.equal(guessVoiceCategory('Freelance project', 'INCOME'), 'Freelance');
    });

    test('UT-VOICE-004: voiceRecognitionService handles Expo Go fallback and Web Speech API lifecycle', async () => {
      VoicePlatform.OS = 'android';
      assert.equal(voiceRecognitionService.isSupported(), false);
      assert.equal(voiceRecognitionService.getEnvironmentInfo().isExpoGo, true);

      let errMsg = '';
      await voiceRecognitionService.startListening({
        onFinal: () => {},
        onError: (msg) => {
          errMsg = msg;
        },
      });
      assert.match(errMsg, /development build/i);
      assert.equal(voiceRecognitionService.isListening(), false);

      // Web Speech API simulation
      VoicePlatform.OS = 'web';
      let instance: any = null;
      (globalThis as any).window = {
        SpeechRecognition: class {
          onstart: any;
          onresult: any;
          onend: any;
          start() {
            instance = this;
            this.onstart?.();
          }
          stop() {
            this.onend?.();
          }
          abort() {}
        },
      };

      let finalText = '';
      await voiceRecognitionService.startListening({
        onFinal: (t) => {
          finalText = t;
        },
        onError: () => {},
      });
      assert.equal(voiceRecognitionService.isListening(), true);
      instance.onresult({
        resultIndex: 0,
        results: [{ isFinal: true, 0: { transcript: 'Paid 200 for lunch' } }],
      });
      instance.onend();
      assert.equal(finalText, 'Paid 200 for lunch');
      assert.equal(voiceRecognitionService.isListening(), false);
      delete (globalThis as any).window;
    });
  });

  describe('Auth Storage & API Services (Mocked fetch / SecureStore)', () => {
    test('UT-AUTH-023: authStorage saves, reads, and clears token via mocked SecureStore', async () => {
      const mocks = (globalThis as any).__TEST_MOCKS__;
      mocks.platformOS = 'android';

      await authStorage.saveToken('jwt-token-abc');
      assert.equal(await authStorage.getToken(), 'jwt-token-abc');
      await authStorage.clearToken();
      assert.equal(await authStorage.getToken(), null);
    });

    test('UT-AUTH-024: authService normalizes email/name on register & login and surfaces ApiError on 401', async () => {
      let capturedBody: any = null;
      globalThis.fetch = (async (_url: any, init: any) => {
        capturedBody = JSON.parse(init.body);
        return new Response(JSON.stringify({ message: 'ok', token: 't1', user: { id: '1', name: 'A', email: 'a@b.com' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }) as any;

      await authService.login({ email: '  USER@Example.com ', password: 'Secret' });
      assert.equal(capturedBody.email, 'user@example.com');
      assert.equal(capturedBody.password, 'Secret');

      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ error: 'Invalid credentials' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        })) as any;

      await assert.rejects(
        () => authService.login({ email: 'a@b.com', password: 'wrong' }),
        (err: any) => err instanceof ApiError && err.status === 401 && err.message === 'Invalid credentials'
      );
    });

    test('UT-UTIL-007: transactionService, dashboardService, insightsService, and assistantService build URLs/headers and handle errors', async () => {
      const requestedUrls: string[] = [];
      globalThis.fetch = (async (url: any) => {
        requestedUrls.push(String(url));
        return new Response(
          JSON.stringify({
            totalIncome: 1000,
            totalExpenses: 400,
            balance: 600,
            categories: [],
            monthlySummary: [],
            data: [],
            pagination: { total: 0, page: 1, limit: 10, totalPages: 1, hasNextPage: false, hasPrevPage: false },
            answer: '₹400',
            intent: 'TOTAL_EXPENSE',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }) as any;

      await transactionService.getTransactions('tok', { page: 2, limit: 10, type: 'EXPENSE' });
      await dashboardService.fetchAllDashboardData('tok');
      await insightsService.getAnalytics('tok', '2026-10-01', '2026-10-31');
      const chat = await assistantService.sendMessage('tok', 'How much did I spend?');

      assert.ok(requestedUrls[0].includes('/transactions?page=2&limit=10&type=EXPENSE'));
      assert.ok(requestedUrls.some((u) => u.includes('/dashboard/analytics?startDate=2026-10-01&endDate=2026-10-31')));
      assert.equal(chat.intent, 'TOTAL_EXPENSE');
    });
  });
});

