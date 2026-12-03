import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseSingleSms,
  parseBatchSms,
  flagDuplicates,
  guessCategory,
} from '../../src/services/smsParserService';

describe('Frontend SMS Parser Service Unit Tests', () => {
  test('UT-SMS-001: parses HDFC Bank debit SMS with merchant, amount, date, account hint, and ref', () => {
    const res = parseSingleSms(
      'Alert: Rs.450.00 debited from HDFC Bank A/c **1234 on 23-OCT-26 to SWIGGY. Info: UPI/329482. Avl Bal Rs 24,000.'
    );
    assert.equal(res.isValid, true);
    assert.equal(res.type, 'EXPENSE');
    assert.equal(res.amount, 450);
    assert.equal(res.title, 'Swiggy');
    assert.equal(res.category, 'Food & Dining');
    assert.equal(res.date, '2026-10-23');
    assert.equal(res.accountHint, 'HDFC **1234');
    assert.equal(res.confidence, 'HIGH');
  });

  test('UT-SMS-002: parses SBI Bank debit SMS with Ref No and comma-separated amount', () => {
    const res = parseSingleSms(
      'Dear SBI User, your A/c ending 4321 debited by Rs 1,200.50 on 23-Oct-2026 transfer to Amazon. Ref: 239048.'
    );
    assert.equal(res.isValid, true);
    assert.equal(res.type, 'EXPENSE');
    assert.equal(res.amount, 1200.5);
    assert.equal(res.title, 'Amazon');
    assert.equal(res.category, 'Shopping');
    assert.equal(res.referenceNumber, '239048');
    assert.equal(res.accountHint, 'SBI **4321');
  });

  test('UT-SMS-003: parses ICICI UPI debit SMS and strips VPA handle', () => {
    const res = parseSingleSms(
      'Acct XX789 debited for Rs 350.00 on 23-Oct-26. Info: UPI/Zomato/zomato@icici. Available Bal: Rs 15,400.00'
    );
    assert.equal(res.isValid, true);
    assert.equal(res.type, 'EXPENSE');
    assert.equal(res.amount, 350);
    assert.equal(res.category, 'Food & Dining');
    assert.equal(res.date, '2026-10-23');
  });

  test('UT-SMS-004: parses Axis Bank card spend SMS', () => {
    const res = parseSingleSms(
      'Rs 620.00 spent on Axis Bank Card ending 9012 at STARBUCKS on 23-10-2026. Avl Lmt Rs 75,000.'
    );
    assert.equal(res.isValid, true);
    assert.equal(res.type, 'EXPENSE');
    assert.equal(res.amount, 620);
    assert.equal(res.title, 'Starbucks');
    assert.equal(res.accountHint, 'AXIS **9012');
  });

  test('UT-SMS-005: parses Credit Card spent SMS as EXPENSE (not INCOME)', () => {
    const res = parseSingleSms(
      'Rs 850.00 spent on HDFC Credit Card ending 5678 at Swiggy on 23-10-2026. Avl Lmt Rs 45,000.'
    );
    assert.equal(res.isValid, true);
    assert.equal(res.type, 'EXPENSE');
    assert.equal(res.amount, 850);
  });

  test('UT-SMS-006: parses generic UPI payment SMS and extracts reference number', () => {
    const res = parseSingleSms('Paid Rs. 150 to Chai Point using UPI ref 2394820938.');
    assert.equal(res.isValid, true);
    assert.equal(res.type, 'EXPENSE');
    assert.equal(res.amount, 150);
    assert.equal(res.title, 'Chai Point');
    assert.equal(res.referenceNumber, '2394820938');
  });

  test('UT-SMS-007: detects salary credit and refund credit as INCOME', () => {
    const salary = parseSingleSms(
      'Your A/c **1234 is credited with Rs 45,000.00 on 23-OCT-26 by Salary/TRANSFER.'
    );
    assert.equal(salary.isValid, true);
    assert.equal(salary.type, 'INCOME');
    assert.equal(salary.amount, 45000);
    assert.equal(salary.category, 'Salary');

    const refund = parseSingleSms(
      'Refund of Rs 299.00 credited to your A/c **4321 on 23-OCT-26 from Zomato. Ref: 893201.'
    );
    assert.equal(refund.isValid, true);
    assert.equal(refund.type, 'INCOME');
    assert.equal(refund.amount, 299);
    assert.equal(refund.category, 'Other');
  });

  test('UT-SMS-008: rejects OTP, verification code, promotional, failed, cancelled, and balance-only SMS', () => {
    const invalidCases = [
      'Your One Time Password (OTP) for transaction of Rs 500 is 482901. Do not share.',
      'Your verification code is 991200 for login.',
      'Alert: Payment of Rs. 850.00 to Swiggy failed due to technical error.',
      'Your transaction of Rs 400.00 at Amazon has been cancelled.',
      'Dear Customer, your A/c **1234 available balance is Rs 54,200.50 as on 26-Oct.',
      'Congratulations! You are eligible for a pre-approved personal loan of Rs 5,00,000. Apply now!',
    ];

    for (const msg of invalidCases) {
      const res = parseSingleSms(msg);
      assert.equal(res.isValid, false, `Expected invalid for: ${msg}`);
    }
  });

  test('UT-SMS-009: disentangles preceding available balance from actual debit amount', () => {
    const res = parseSingleSms(
      'Total Avl Bal Rs 50,000. Rs 350.00 debited from ICICI A/c **789 on 23-Oct-26 to ZOMATO. Ref: 982301.'
    );
    assert.equal(res.isValid, true);
    assert.equal(res.amount, 350);
    assert.equal(res.title, 'Zomato');
  });

  test('UT-SMS-010: handles empty, malformed, unknown sender, and unicode whitespace SMS safely', () => {
    assert.equal(parseSingleSms('').isValid, false);
    assert.equal(parseSingleSms('   \u00A0\u200B  ').isValid, false);
    assert.equal(parseSingleSms('Random non financial text hello').isValid, false);
    assert.equal(parseSingleSms('Rs debited from account today').isValid, false);

    const unicodeSms = 'Paid\u00A0Rs.\u200B275.50\u00A0to\u00A0Uber\u00A0on 23/10/2026.';
    const res = parseSingleSms(unicodeSms, 'UNKNOWN-SENDER');
    assert.equal(res.isValid, true);
    assert.equal(res.amount, 275.5);
    assert.equal(res.category, 'Travel & Transport');
    assert.equal(res.date, '2026-10-23');
    assert.equal(res.sender, 'UNKNOWN-SENDER');
  });

  test('UT-SMS-011: identifies bank hint from sender ID when body omits bank name', () => {
    const res = parseSingleSms('Rs 199.00 debited on 23-Oct-26 towards Netflix Subscription. Ref: 489201.', 'VM-HDFCBK');
    assert.equal(res.isValid, true);
    assert.equal(res.accountHint, 'HDFC Alert');
    assert.equal(res.category, 'Entertainment');
  });

  test('UT-SMS-012: guessCategory maps expense and income categories accurately', () => {
    assert.equal(guessCategory('BESCOM electricity bill', 'EXPENSE'), 'Bills & Utilities');
    assert.equal(guessCategory('Apollo pharmacy', 'EXPENSE'), 'Health & Medical');
    assert.equal(guessCategory('Monthly apartment rent', 'EXPENSE'), 'Housing & Rent');
    assert.equal(guessCategory('Udemy course', 'EXPENSE'), 'Education');
    assert.equal(guessCategory('Cult.fit gym', 'EXPENSE'), 'Personal Care');
    assert.equal(guessCategory('Upwork freelance payout', 'INCOME'), 'Freelance');
    assert.equal(guessCategory('Zerodha dividend', 'INCOME'), 'Investments');
  });

  test('UT-SMS-013: parseBatchSms splits multiple messages and handles empty batch', () => {
    assert.deepEqual(parseBatchSms(''), []);
    const batch = `
Alert: Rs.450.00 debited from HDFC Bank A/c **1234 on 23-OCT-26 to SWIGGY. Info: UPI/329482.
---
Dear SBI User, your A/c ending 4321 debited by Rs 1200.00 on 23-Oct-2026 transfer to Amazon. Ref: 239048.
`;
    const results = parseBatchSms(batch);
    assert.equal(results.length, 2);
    assert.equal(results[0].amount, 450);
    assert.equal(results[1].amount, 1200);
  });

  test('UT-SMS-014: flagDuplicates marks matching transactions and ignores invalid or unmatched ones', () => {
    const parsed = [
      parseSingleSms('Alert: Rs.450.00 debited from HDFC Bank A/c **1234 on 23-OCT-26 to SWIGGY. Info: UPI/329482.'),
      parseSingleSms('Dear SBI User, your A/c ending 4321 debited by Rs 1200.00 on 23-Oct-2026 transfer to Amazon. Ref: 239048.'),
      parseSingleSms('OTP is 123456'),
    ];

    const flagged = flagDuplicates(parsed, [
      { title: 'Swiggy', amount: 450, type: 'EXPENSE', date: '2026-10-23T08:00:00Z' },
    ]);

    assert.equal(flagged[0].isLikelyDuplicate, true);
    assert.equal(flagged[1].isLikelyDuplicate, false);
    assert.equal(flagged[2].isLikelyDuplicate, undefined);
  });
});

