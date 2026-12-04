import test, { describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatLocalDateYYYYMMDD,
  parseSingleSms,
} from '../../src/services/smsParserService';
import { autoSmsService } from '../../src/services/autoSmsService';
import { offlineStorage } from '../../src/services/offlineStorage';
import { offlineTransactionService } from '../../src/services/offlineTransactionService';

describe('Phase 20 Unit Tests: Incoming Credit SMS Detection & Parser', () => {
  const origLog = console.log;
  const origWarn = console.warn;

  beforeEach(() => {
    (globalThis as any).__resetTestMocks__();
    autoSmsService.setSession(null, null);
    console.log = () => {};
    console.warn = () => {};
  });

  test('UT-P20-001: Recognizes standard credit SMS patterns (bank, UPI, NEFT, IMPS, generic) as INCOME', () => {
    const receivedMs = new Date(2026, 11, 3, 18, 22, 40).getTime();

    // Pattern 1 — Bank account credit
    const p1 = parseSingleSms(
      'Your A/c XX1234 is credited with Rs.1,000.00 on 03-Dec-2026.',
      'HDFCBK',
      receivedMs
    );
    assert.equal(p1.isValid, true);
    assert.equal(p1.type, 'INCOME');
    assert.equal(p1.amount, 1000);
    assert.equal(p1.date, '2026-12-03');
    assert.equal(p1.receivedAt, receivedMs);
    assert.equal(p1.dateTime, new Date(receivedMs).toISOString());

    // Pattern 2 — UPI money received
    const p2 = parseSingleSms('Rs.500 received from ABC via UPI.', 'SBIBNK', receivedMs);
    assert.equal(p2.isValid, true);
    assert.equal(p2.type, 'INCOME');
    assert.equal(p2.amount, 500);
    assert.equal(p2.title, 'Abc');
    assert.equal(p2.receivedAt, receivedMs);

    // Pattern 3 — NEFT / IMPS credit
    const p3 = parseSingleSms('INR 2,500 credited to your account through NEFT.', 'ICICIB', receivedMs);
    assert.equal(p3.isValid, true);
    assert.equal(p3.type, 'INCOME');
    assert.equal(p3.amount, 2500);

    const p3Imps = parseSingleSms('Rs 3,250.50 deposited in your A/c XX9988 via IMPS from Employer Co.', 'AXISBK', receivedMs);
    assert.equal(p3Imps.isValid, true);
    assert.equal(p3Imps.type, 'INCOME');
    assert.equal(p3Imps.amount, 3250.5);
    assert.equal(p3Imps.title, 'Employer Co');

    // Pattern 4 — Generic credit ("credited by Rs.750" must NOT extract "Rs" as merchant!)
    const p4 = parseSingleSms('Your account has been credited by Rs.750.', 'KOTAKB', receivedMs);
    assert.equal(p4.isValid, true);
    assert.equal(p4.type, 'INCOME');
    assert.equal(p4.amount, 750);
    assert.ok(!p4.title.toLowerCase().includes('rs'));

    // Pattern 5 — Directional UPI receive ("ABC sent you Rs. 450") & transferred to your account
    const p5 = parseSingleSms('ABC sent you Rs. 450 via UPI.', 'GPAY', receivedMs);
    assert.equal(p5.isValid, true);
    assert.equal(p5.type, 'INCOME');
    assert.equal(p5.amount, 450);

    const p6 = parseSingleSms('Rs. 1,500 transferred to your account from XYZ.', 'PNBSMS', receivedMs);
    assert.equal(p6.isValid, true);
    assert.equal(p6.type, 'INCOME');
    assert.equal(p6.amount, 1500);
    assert.equal(p6.title, 'Xyz');
  });

  test('UT-P20-002: Supports Indian currency formats (Rs.1,000, Rs 1000, INR 1,000.00, ₹1,000, and bare 1,000.00) while excluding balance', () => {
    const receivedMs = new Date(2026, 11, 3, 14, 5, 0).getTime();

    const samples = [
      'Your A/c XX1234 is credited with Rs.1,000. Updated Bal: Rs. 25,000.00.',
      'Your A/c XX1234 is credited with Rs 1000. Closing Bal: Rs 45,000.00.',
      'INR 1,000.00 credited to your A/c XX1234. Avl Bal INR 99,999.00.',
      '₹1,000 received from Client Co. Total Balance: ₹50,000.',
      'Your A/c XX1234 is credited with 1,000.00 on 03-Dec-2026. Bal: Rs. 32,000.00.',
    ];

    for (const msg of samples) {
      const parsed = parseSingleSms(msg, 'HDFCBK', receivedMs);
      assert.equal(parsed.isValid, true, `Expected valid for: ${msg}`);
      assert.equal(parsed.type, 'INCOME', `Expected INCOME for: ${msg}`);
      assert.equal(parsed.amount, 1000, `Expected 1000 (not balance) for: ${msg}`);
      assert.equal(parsed.receivedAt, receivedMs);
    }
  });

  test('UT-P20-003: Preserves debit EXPENSE behavior and handles refunds, credit card limit/payment, balance-only Cr, OTP, promo, failed, and ambiguous messages safely', () => {
    const receivedMs = new Date(2026, 11, 4, 11, 30, 0).getTime();

    // Debit regression still produces EXPENSE
    const debit = parseSingleSms(
      'Alert: Rs.450.00 debited from HDFC Bank A/c **1234 on 04-DEC-26 to SWIGGY. Ref: 991122.',
      'HDFCBK',
      receivedMs
    );
    assert.equal(debit.isValid, true);
    assert.equal(debit.type, 'EXPENSE');
    assert.equal(debit.amount, 450);

    // Refund for a debit purchase -> INCOME
    const refund = parseSingleSms(
      'Refund of Rs. 499.00 for debit card purchase credited to your A/c XX1234 from Amazon.',
      'HDFCBK',
      receivedMs
    );
    assert.equal(refund.isValid, true);
    assert.equal(refund.type, 'INCOME');
    assert.equal(refund.amount, 499);
    assert.equal(refund.title, 'Amazon');

    // Credit card payment MUST NOT be classified as INCOME
    const ccPay = parseSingleSms(
      'Thank you for your credit card payment of Rs. 5,000.00 towards Card XX4321.',
      'HDFCBK',
      receivedMs
    );
    assert.equal(ccPay.isValid, true);
    assert.equal(ccPay.type, 'EXPENSE');
    assert.equal(ccPay.amount, 5000);

    // Credit card limit message MUST NOT produce INCOME or valid txn
    const ccLimit = parseSingleSms(
      'Your HDFC credit card limit is enhanced to Rs. 2,00,000.',
      'HDFCBK',
      receivedMs
    );
    assert.equal(ccLimit.isValid, false);

    // Balance-only with trailing "Cr." MUST be ignored
    const balCr = parseSingleSms(
      'Your HDFC Bank A/c **1234 available balance is Rs 24,500.00 Cr.',
      'HDFCBK',
      receivedMs
    );
    assert.equal(balCr.isValid, false);

    // Failed credit SMS rejected
    const failedCredit = parseSingleSms(
      'IMPS credit of Rs. 2,500.00 has failed due to network error.',
      'SBIBNK',
      receivedMs
    );
    assert.equal(failedCredit.isValid, false);

    // Credit OTP rejected
    const otpCredit = parseSingleSms(
      '849201 is your OTP to credit Rs. 1,000 points. Do not share.',
      'AXISBK',
      receivedMs
    );
    assert.equal(otpCredit.isValid, false);

    // Promo SMS rejected
    const promo = parseSingleSms(
      'Congratulations! Pre-approved credit card offer of Rs. 3,00,000. Apply now!',
      'ICICIB',
      receivedMs
    );
    assert.equal(promo.isValid, false);

    // Ambiguous self-transfer mentioning both debited and credited -> rejected safely instead of guessing
    const ambiguous = parseSingleSms(
      'Rs. 500.00 debited from A/c XX1111 and credited to A/c XX2222 on 04-Dec-26.',
      'SBIBNK',
      receivedMs
    );
    assert.equal(ambiguous.isValid, false);
  });

  test('UT-P20-004: autoSmsService drains incoming credit SMS, preserves receivedAt & ISO timestamp, and confirms as INCOME', async () => {
    const mocks = (globalThis as any).__TEST_MOCKS__;
    mocks.platformOS = 'android';
    const creditTs = new Date(2026, 11, 3, 21, 15, 30).getTime();

    mocks.nativeModules.SmsDetectionModule = {
      isSupported: async () => true,
      checkPermission: async () => 'granted',
      getPendingIncomingSms: async () => [
        {
          id: 'cr_nat_1',
          sender: 'HDFCBK',
          body: 'Rs.500 received from ABC via UPI. Ref: P20CR001',
          timestamp: creditTs,
          receivedAt: creditTs,
        },
      ],
      clearPendingIncomingSms: async () => true,
      cancelSmsNotifications: async () => true,
    };

    const origCreate = offlineTransactionService.createTransaction;
    const savedPayloads: any[] = [];
    offlineTransactionService.createTransaction = (async (_tok: string, _uid: string, payload: any) => {
      savedPayloads.push(payload);
      return { id: 'tx_cr_1', ...payload } as any;
    }) as any;

    try {
      autoSmsService.setSession('user_p20', 'tok_p20');
      await autoSmsService.drainPendingNativeSms();

      const pending = await autoSmsService.getUnconfirmedTransactions();
      assert.equal(pending.length, 1);
      assert.equal(pending[0].type, 'INCOME');
      assert.equal(pending[0].amount, 500);
      assert.equal(pending[0].title, 'Abc');
      assert.equal(pending[0].receivedAt, creditTs);
      assert.equal(pending[0].date, new Date(creditTs).toISOString());
      assert.equal(formatLocalDateYYYYMMDD(new Date(pending[0].date)), '2026-12-03');

      await autoSmsService.confirmTransaction(pending[0].id);
      assert.equal(savedPayloads.length, 1);
      assert.equal(savedPayloads[0].type, 'INCOME');
      assert.equal(savedPayloads[0].amount, 500);
      assert.equal(savedPayloads[0].date, new Date(creditTs).toISOString());
    } finally {
      offlineTransactionService.createTransaction = origCreate;
      await offlineStorage.clearAllUnconfirmedSms('user_p20');
    }

    console.log = origLog;
    console.warn = origWarn;
  });
});
