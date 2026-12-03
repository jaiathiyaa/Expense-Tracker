import test, { describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { autoSmsService } from '../../src/services/autoSmsService';
import { nativeSmsModule } from '../../src/services/nativeSmsModule';
import { offlineStorage } from '../../src/services/offlineStorage';
import { offlineTransactionService } from '../../src/services/offlineTransactionService';

describe('Frontend Automatic SMS Detection & Native SMS Module Unit Tests', () => {
  const origNativeSms = { ...nativeSmsModule };
  const origOfflineStorage = { ...offlineStorage };
  const origOfflineTxService = { ...offlineTransactionService };
  const origLog = console.log;
  const origWarn = console.warn;
  const origError = console.error;

  beforeEach(() => {
    (globalThis as any).__resetTestMocks__();
    console.log = () => {};
    console.warn = () => {};
    console.error = () => {};
    autoSmsService.setSession(null, null);
  });

  afterEach(() => {
    Object.assign(nativeSmsModule, origNativeSms);
    Object.assign(offlineStorage, origOfflineStorage);
    Object.assign(offlineTransactionService, origOfflineTxService);
    console.log = origLog;
    console.warn = origWarn;
    console.error = origError;
  });

  test('UT-SMS-015: ignores incoming SMS and returns empty unconfirmed list when user session is disabled/logged out', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    let saved = false;
    (offlineStorage as any).saveUnconfirmedSmsTransaction = async () => {
      saved = true;
    };
    (nativeSmsModule as any).getPendingIncomingSms = async () => [
      { id: '1', sender: 'VM-HDFCBK', body: 'Rs 300 debited to Swiggy Ref 112233', timestamp: Date.now() },
    ];

    await autoSmsService.drainPendingNativeSms();
    const list = await autoSmsService.getUnconfirmedTransactions();
    assert.equal(saved, false);
    assert.deepEqual(list, []);
  });

  test('UT-SMS-016: drains valid pending SMS, generates ref-based clientTxId, saves unconfirmed draft, clears native buffer, and notifies subscribers', async () => {
    const savedRecords: any[] = [];
    const clearedIds: string[][] = [];
    let notifyCount = 0;

    (nativeSmsModule as any).getPendingIncomingSms = async () => [
      {
        id: 'native-1',
        sender: 'VM-HDFCBK',
        body: 'Rs. 450.00 debited from HDFC Bank A/c **1234 on 23-OCT-26 to SWIGGY. Ref: REF998877',
        timestamp: 1700000000000,
      },
    ];
    (nativeSmsModule as any).clearPendingIncomingSms = async (ids: string[]) => {
      clearedIds.push(ids);
    };
    (offlineStorage as any).isTransactionRecorded = async () => false;
    (offlineStorage as any).saveUnconfirmedSmsTransaction = async (rec: any) => {
      savedRecords.push(rec);
    };

    const unsub = autoSmsService.subscribe(() => {
      notifyCount++;
    });

    autoSmsService.setSession('user-1', 'token-1');
    // Allow async drainTriggered by setSession to complete
    await new Promise((r) => setTimeout(r, 20));
    unsub();

    assert.equal(savedRecords.length, 1);
    assert.equal(savedRecords[0].clientTxId, 'sms_user-1_REF998877');
    assert.equal(savedRecords[0].amount, 450);
    assert.equal(savedRecords[0].title, 'Swiggy');
    assert.deepEqual(clearedIds, [['native-1']]);
    assert.ok(notifyCount >= 1);
  });

  test('UT-SMS-017: uses deterministic fallback clientTxId when reference number is absent', async () => {
    const savedRecords: any[] = [];
    (nativeSmsModule as any).getPendingIncomingSms = async () => [
      {
        id: 'native-2',
        sender: 'AD-AXISBK',
        body: 'Rs 250.00 spent on Axis Bank Card ending 1234 at STARBUCKS on 23-10-2026.',
        timestamp: 1700000000000,
      },
    ];
    (nativeSmsModule as any).clearPendingIncomingSms = async () => {};
    (offlineStorage as any).isTransactionRecorded = async () => false;
    (offlineStorage as any).saveUnconfirmedSmsTransaction = async (rec: any) => {
      savedRecords.push(rec);
    };

    autoSmsService.setSession('u9', 'tok');
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(savedRecords.length, 1);
    assert.equal(savedRecords[0].clientTxId, 'sms_u9_ADAXISBK_250_00_20261023');
  });

  test('UT-SMS-018: rejects OTP/invalid SMS and skips duplicate clientTxId without saving', async () => {
    const savedRecords: any[] = [];
    const clearedIds: string[][] = [];

    (nativeSmsModule as any).getPendingIncomingSms = async () => [
      { id: 'otp-1', sender: 'VM-BANK', body: 'Your OTP is 123456 for payment.', timestamp: 1 },
      { id: 'dup-1', sender: 'VM-HDFCBK', body: 'Rs 100 debited to Zomato. Ref: DUP12345', timestamp: 2 },
    ];
    (nativeSmsModule as any).clearPendingIncomingSms = async (ids: string[]) => {
      clearedIds.push(ids);
    };
    (offlineStorage as any).isTransactionRecorded = async () => true;
    (offlineStorage as any).saveUnconfirmedSmsTransaction = async (rec: any) => {
      savedRecords.push(rec);
    };

    autoSmsService.setSession('u1', 'tok');
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(savedRecords.length, 0);
    assert.deepEqual(clearedIds, [['otp-1', 'dup-1']]);
  });

  test('UT-SMS-019: handles native drain failure gracefully without throwing', async () => {
    (nativeSmsModule as any).getPendingIncomingSms = async () => {
      throw new Error('Native bridge crashed');
    };
    autoSmsService.setSession('u1', 'tok');
    await assert.doesNotReject(() => autoSmsService.drainPendingNativeSms());
  });

  test('UT-SMS-020: confirmTransaction creates offline/synced tx with overrides, removes draft, and handles missing target', async () => {
    let createdPayload: any = null;
    let deletedId: string | null = null;

    (offlineStorage as any).getUnconfirmedSmsTransactions = async () => [
      {
        id: 'unconf-1',
        clientTxId: 'sms_u1_REF1',
        userId: 'u1',
        rawText: 'raw',
        title: 'Swiggy',
        amount: 450,
        type: 'EXPENSE',
        category: 'Food & Dining',
        date: '2026-10-23',
        accountHint: 'HDFC **1234',
        referenceNumber: 'REF1',
        sender: 'VM-HDFCBK',
        confidence: 'HIGH',
        createdAt: '2026-10-23T00:00:00Z',
      },
    ];
    (offlineTransactionService as any).createTransaction = async (_tok: string, _uid: string, payload: any) => {
      createdPayload = payload;
      return { transaction: { id: 'tx-1', ...payload }, isOffline: false };
    };
    (offlineStorage as any).deleteUnconfirmedSmsTransaction = async (id: string) => {
      deletedId = id;
    };

    (nativeSmsModule as any).getPendingIncomingSms = async () => [];
    autoSmsService.setSession('u1', 'tok-1');

    const missingOk = await autoSmsService.confirmTransaction('does-not-exist');
    assert.equal(missingOk, false);

    const ok = await autoSmsService.confirmTransaction('unconf-1', { title: 'Swiggy Dinner', amount: 460 });
    assert.equal(ok, true);
    assert.equal(createdPayload.clientTxId, 'sms_u1_REF1');
    assert.equal(createdPayload.title, 'Swiggy Dinner');
    assert.equal(createdPayload.amount, 460);
    assert.equal(deletedId, 'unconf-1');
  });

  test('UT-SMS-021: discardTransaction and clearAll invoke offlineStorage cleanup', async () => {
    let discarded: string | null = null;
    let clearedUser: string | null = null;
    (offlineStorage as any).deleteUnconfirmedSmsTransaction = async (id: string) => {
      discarded = id;
    };
    (offlineStorage as any).clearAllUnconfirmedSms = async (uid: string) => {
      clearedUser = uid;
    };
    (nativeSmsModule as any).getPendingIncomingSms = async () => [];

    autoSmsService.setSession('u-clear', 'tok');
    await autoSmsService.discardTransaction('id-5');
    await autoSmsService.clearAll();

    assert.equal(discarded, 'id-5');
    assert.equal(clearedUser, 'u-clear');
  });

  test('UT-SMS-022: nativeSmsModule reports unsupported gracefully on non-Android platforms and handles Android native mocks', async () => {
    // On default web mock
    assert.equal(await nativeSmsModule.isSupported(), false);
    assert.equal(await nativeSmsModule.checkPermission(), 'unsupported');
    assert.equal(await nativeSmsModule.requestPermission(), 'unsupported');
    assert.equal(await nativeSmsModule.isDetectionEnabled(), false);
    assert.deepEqual(await nativeSmsModule.getPendingIncomingSms(), []);

    // Dynamically import fresh copy under Android + SmsDetectionModule mock
    const mocks = (globalThis as any).__TEST_MOCKS__;
    mocks.platformOS = 'android';
    mocks.nativeModules.SmsDetectionModule = {
      isSupported: async () => true,
      checkPermission: async () => 'granted',
      requestPermission: async () => 'granted',
      openAppSettings: async () => {},
      isDetectionEnabled: async () => true,
      setDetectionEnabled: async () => {},
      getPendingIncomingSms: async () => [{ id: 'm1', sender: 'SBI', body: 'test', timestamp: 123 }],
      clearPendingIncomingSms: async () => {},
    };

    const androidNative = await import('../../src/services/nativeSmsModule.ts?android_test=' + Date.now());
    assert.equal(await androidNative.nativeSmsModule.isSupported(), true);
    assert.equal(await androidNative.nativeSmsModule.checkPermission(), 'granted');
    assert.equal((await androidNative.nativeSmsModule.getPendingIncomingSms()).length, 1);

    let received: any = null;
    const unsub = androidNative.nativeSmsModule.subscribeToIncomingSms((sms: any) => {
      received = sms;
    });
    for (const listener of mocks.smsListeners) {
      listener({ id: 'live-1', sender: 'HDFC', body: 'Rs 100 debited', timestamp: 999 });
    }
    unsub();
    assert.equal(received?.id, 'live-1');
  });
});

