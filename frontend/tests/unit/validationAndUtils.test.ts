import test, { describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { validateTransactionForm } from '../../src/utils/transactionValidation';
import {
  formatCurrency,
  formatINR,
  setActiveCurrencyCode,
  getActiveCurrencyCode,
  getActiveCurrencyInfo,
  getTimeOfDayGreeting,
  formatTransactionDate,
} from '../../src/utils/formatters';
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  getCategoryDefinition,
} from '../../src/utils/categories';
import { groupTransactionsByDate } from '../../src/utils/dateGrouping';
import {
  todayUTC,
  getPeriodBounds,
  formatChartLabel,
  percentageChange,
  clampPct,
  selectAxisLabels,
} from '../../src/utils/insightsHelpers';

describe('Frontend Validation, Formatters, Categories, DateGrouping & Insights Helpers', () => {
  beforeEach(() => {
    setActiveCurrencyCode('INR');
  });

  afterEach(() => {
    setActiveCurrencyCode('INR');
  });

  describe('transactionValidation', () => {
    test('UT-TRANSACTION-015: accepts valid expense and income form inputs with decimal precision', () => {
      const res = validateTransactionForm({
        title: '  Swiggy Dinner  ',
        amount: ' 450.75 ',
        type: 'EXPENSE',
        category: 'Food & Dining',
        date: new Date('2026-10-15T10:00:00Z'),
        description: 'Biryani',
      });
      assert.equal(res.isValid, true);
      assert.deepEqual(res.errors, {});
      assert.equal(res.parsedAmount, 450.75);
    });

    test('UT-TRANSACTION-016: rejects empty title, 1-char title, zero/negative/excessive amount, invalid type, missing category, and invalid date', () => {
      const badTitle = validateTransactionForm({
        title: 'A',
        amount: '100',
        type: 'EXPENSE',
        category: 'Shopping',
        date: new Date(),
        description: '',
      });
      assert.equal(badTitle.isValid, false);
      assert.match(badTitle.errors.title || '', /at least 2 characters/);

      const zeroAmt = validateTransactionForm({
        title: 'Coffee',
        amount: '0',
        type: 'EXPENSE',
        category: 'Food & Dining',
        date: new Date(),
        description: '',
      });
      assert.equal(zeroAmt.isValid, false);
      assert.ok(zeroAmt.errors.amount);

      const negAmt = validateTransactionForm({
        title: 'Coffee',
        amount: '-50',
        type: 'EXPENSE',
        category: 'Food & Dining',
        date: new Date(),
        description: '',
      });
      assert.equal(negAmt.isValid, false);
      assert.ok(negAmt.errors.amount);

      const overMax = validateTransactionForm({
        title: 'House',
        amount: '1000000001',
        type: 'EXPENSE',
        category: 'Housing & Rent',
        date: new Date(),
        description: '',
      });
      assert.equal(overMax.isValid, false);
      assert.match(overMax.errors.amount || '', /cannot exceed/);

      const badOther = validateTransactionForm({
        title: 'Item',
        amount: '',
        type: 'INVALID' as any,
        category: '  ',
        date: new Date('invalid-date'),
        description: '',
      });
      assert.equal(badOther.isValid, false);
      assert.ok(badOther.errors.amount);
      assert.ok(badOther.errors.type);
      assert.ok(badOther.errors.category);
      assert.ok(badOther.errors.date);
      assert.equal(badOther.parsedAmount, 0);
    });
  });

  describe('formatters', () => {
    test('UT-UTIL-001: formats INR with Lakhs/Crores grouping, USD with standard thousands, JPY with 0 decimals, and handles NaN/negative/sign', () => {
      assert.equal(formatCurrency(1234567.5, false, 'INR'), '₹12,34,567.50');
      assert.equal(formatCurrency(-450, false, 'INR'), '-₹450.00');
      assert.equal(formatCurrency(450, true, 'INR'), '+₹450.00');
      assert.equal(formatCurrency(1234567.89, false, 'USD'), '$1,234,567.89');
      assert.equal(formatCurrency(1500.75, false, 'JPY'), '¥1,501');
      assert.equal(formatCurrency(Number.NaN, false, 'INR'), '₹0.00');
    });

    test('UT-UTIL-002: setActiveCurrencyCode ignores unsupported codes and updates formatINR', () => {
      setActiveCurrencyCode('USD');
      assert.equal(getActiveCurrencyCode(), 'USD');
      assert.equal(getActiveCurrencyInfo().symbol, '$');
      assert.equal(formatINR(100), '$100.00');

      setActiveCurrencyCode('XYZ_FAKE');
      assert.equal(getActiveCurrencyCode(), 'USD');
    });

    test('UT-UTIL-003: getTimeOfDayGreeting returns valid greeting and formatTransactionDate formats Today, Yesterday, older, and invalid dates', () => {
      const greeting = getTimeOfDayGreeting();
      assert.ok(['Good morning', 'Good afternoon', 'Good evening', 'Good night'].includes(greeting.greeting));
      assert.ok(greeting.emoji.length > 0);

      const now = new Date();
      assert.ok(formatTransactionDate(now.toISOString()).startsWith('Today, '));

      const yest = new Date();
      yest.setDate(yest.getDate() - 1);
      assert.ok(formatTransactionDate(yest.toISOString()).startsWith('Yesterday, '));

      assert.equal(formatTransactionDate('not-a-date'), 'not-a-date');
      const old = formatTransactionDate('2025-03-15T10:30:00Z');
      assert.ok(old.includes('Mar') || old.includes('15'));
    });
  });

  describe('categories', () => {
    test('UT-UTIL-004: getCategoryDefinition matches case-insensitively and provides fallback for unknown categories', () => {
      assert.ok(EXPENSE_CATEGORIES.length >= 5);
      assert.ok(INCOME_CATEGORIES.length >= 5);

      const food = getCategoryDefinition('food & dining', 'EXPENSE');
      assert.equal(food.id, 'food');

      const customExp = getCategoryDefinition('Pet Care', 'EXPENSE');
      assert.equal(customExp.id, 'custom');
      assert.equal(customExp.name, 'Pet Care');
      assert.equal(customExp.icon, 'arrow-up-circle-outline');

      const customInc = getCategoryDefinition(null, 'INCOME');
      assert.equal(customInc.id, 'custom');
      assert.equal(customInc.name, INCOME_CATEGORIES[0].name);
      assert.equal(customInc.icon, 'arrow-down-circle-outline');
    });
  });

  describe('dateGrouping', () => {
    test('UT-UTIL-005: groupTransactionsByDate groups Today, Yesterday, historical dates, and invalid dates cleanly', () => {
      const today = new Date();
      const yesterday = new Date();
      yesterday.setDate(today.getDate() - 1);

      const groups = groupTransactionsByDate([
        { id: '1', title: 'Coffee', amount: 100, type: 'EXPENSE', date: today.toISOString(), userId: 'u1', createdAt: '', updatedAt: '' },
        { id: '2', title: 'Lunch', amount: 250, type: 'EXPENSE', date: today.toISOString(), userId: 'u1', createdAt: '', updatedAt: '' },
        { id: '3', title: 'Cab', amount: 180, type: 'EXPENSE', date: yesterday.toISOString(), userId: 'u1', createdAt: '', updatedAt: '' },
        { id: '4', title: 'Rent', amount: 15000, type: 'EXPENSE', date: '2025-01-10T10:00:00Z', userId: 'u1', createdAt: '', updatedAt: '' },
        { id: '5', title: 'Corrupt', amount: 10, type: 'EXPENSE', date: 'bad-date', userId: 'u1', createdAt: '', updatedAt: '' },
      ]);

      assert.equal(groups.length, 4);
      assert.equal(groups[0].title, 'Today');
      assert.equal(groups[0].data.length, 2);
      assert.equal(groups[1].title, 'Yesterday');
      assert.equal(groups[2].data[0].id, '4');
      assert.equal(groups[3].title, 'Other Transactions');
      assert.deepEqual(groupTransactionsByDate([]), []);
    });
  });

  describe('insightsHelpers', () => {
    test('UT-UTIL-006: todayUTC, getPeriodBounds, formatChartLabel, percentageChange, clampPct, and selectAxisLabels work across edge cases', () => {
      assert.match(todayUTC(), /^\d{4}-\d{2}-\d{2}$/);

      for (const range of ['week', 'month', '3months', '1year'] as const) {
        const bounds = getPeriodBounds(range);
        assert.ok(bounds.startDate <= bounds.endDate);
        assert.ok(bounds.calendarDays >= 1);
      }

      assert.ok(formatChartLabel('2026-10', 'month').length > 0);
      assert.ok(formatChartLabel('2026-10-15', 'day').includes('15'));

      assert.equal(percentageChange(0, 0), null);
      assert.deepEqual(percentageChange(500, 0), { value: 0, isNew: true });
      assert.deepEqual(percentageChange(150, 100), { value: 50, isNew: false });

      assert.equal(clampPct(0), 0);
      assert.equal(clampPct(1), 3);
      assert.equal(clampPct(120), 100);

      assert.deepEqual(selectAxisLabels(['a', 'b'], 5), ['a', 'b']);
      const sparse = selectAxisLabels(['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7'], 3);
      assert.equal(sparse.length, 7);
      assert.equal(sparse[0], 'd1');
      assert.equal(sparse[6], 'd7');
    });
  });
});

