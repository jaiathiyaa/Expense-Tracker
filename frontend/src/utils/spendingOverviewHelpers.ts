import { MonthlySummaryItem, TransactionItem } from '../services/dashboardService';

export interface DailySpendingPoint {
  dateKey: string; // YYYY-MM-DD (local calendar date)
  dayLabel: string; // Mon, Tue, ...
  total: number;
}

export interface LocalWeekBounds {
  start: Date; // Local Monday 00:00:00.000
  end: Date;   // Local Sunday 23:59:59.999
  startDateKey: string;
  endDateKey: string;
  paddedQueryStartDate: string; // YYYY-MM-DD (1 day before start for UTC-safe API fetch)
  paddedQueryEndDate: string;   // YYYY-MM-DD (1 day after end for UTC-safe API fetch)
  dayKeys: string[];
  dayLabels: string[];
  rangeLabel: string;
}

export interface WeeklySpendingResult {
  points: DailySpendingPoint[];
  totalWeekSpending: number;
  maxDailySpending: number;
  nonZeroDaysCount: number;
  rangeLabel: string;
  startDateKey: string;
  endDateKey: string;
}

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * Formats a Date or ISO date string into local YYYY-MM-DD calendar date.
 * Never shifts dates across UTC day boundaries.
 */
export function toLocalDateKey(dateInput: Date | string): string | null {
  const d = dateInput instanceof Date ? new Date(dateInput.getTime()) : new Date(dateInput);
  if (isNaN(d.getTime())) return null;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setDate(next.getDate() + days);
  return next;
}

function formatShortDate(date: Date): string {
  try {
    return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  } catch {
    return toLocalDateKey(date) || '';
  }
}

/**
 * Computes exact Monday..Sunday local week bounds for a reference date.
 */
export function getLocalWeekBounds(referenceDate: Date = new Date()): LocalWeekBounds {
  const ref = isNaN(referenceDate.getTime()) ? new Date() : new Date(referenceDate.getTime());
  const dayOfWeek = ref.getDay(); // 0 = Sun, 1 = Mon, ... 6 = Sat
  const daysFromMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;

  const start = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - daysFromMonday, 0, 0, 0, 0);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6, 23, 59, 59, 999);

  const dayKeys: string[] = [];
  for (let i = 0; i < 7; i++) {
    const dayDate = addDays(start, i);
    dayKeys.push(toLocalDateKey(dayDate) as string);
  }

  // Pad backend query by +-1 day in UTC/ISO calendar format so local midnight boundaries
  // around UTC offsets are never missed before local millisecond filtering.
  const paddedStart = addDays(start, -1);
  const paddedEnd = addDays(end, 1);

  return {
    start,
    end,
    startDateKey: dayKeys[0],
    endDateKey: dayKeys[6],
    paddedQueryStartDate: toLocalDateKey(paddedStart) as string,
    paddedQueryEndDate: toLocalDateKey(paddedEnd) as string,
    dayKeys,
    dayLabels: [...WEEKDAY_LABELS],
    rangeLabel: `${formatShortDate(start)} – ${formatShortDate(end)}`,
  };
}

/**
 * Builds deterministic Mon-Sun daily spending buckets from persisted transactions.
 * - Deduplicates by transaction id / clientTxId.
 * - Excludes INCOME transactions.
 * - Excludes invalid dates, non-positive amounts, and transactions outside [weekStart, weekEnd].
 * - Aggregates strictly by local calendar date without creating synthetic non-zero points.
 */
export function buildWeeklySpendingSeries(
  transactions: TransactionItem[] = [],
  referenceDate: Date = new Date()
): WeeklySpendingResult {
  const bounds = getLocalWeekBounds(referenceDate);
  const startMs = bounds.start.getTime();
  const endMs = bounds.end.getTime();

  const dailyTotals = new Map<string, number>();
  bounds.dayKeys.forEach((key) => dailyTotals.set(key, 0));

  const seenIds = new Set<string>();
  const seenClientTxIds = new Set<string>();

  for (const tx of transactions) {
    if (!tx) continue;

    // Deduplicate across server/cache/pending sources
    if (tx.id && seenIds.has(tx.id)) continue;
    if (tx.clientTxId && seenClientTxIds.has(tx.clientTxId)) continue;
    if (tx.id) seenIds.add(tx.id);
    if (tx.clientTxId) seenClientTxIds.add(tx.clientTxId);

    // Expenses only
    if (tx.type !== 'EXPENSE') continue;

    const amount = Number(tx.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;

    const txDate = new Date(tx.date);
    const txMs = txDate.getTime();
    if (isNaN(txMs) || txMs < startMs || txMs > endMs) continue;

    const localKey = toLocalDateKey(txDate);
    if (!localKey || !dailyTotals.has(localKey)) continue;

    const prev = dailyTotals.get(localKey) ?? 0;
    dailyTotals.set(localKey, Math.round((prev + amount) * 100) / 100);
  }

  let totalWeekSpending = 0;
  let maxDailySpending = 0;
  let nonZeroDaysCount = 0;

  const points: DailySpendingPoint[] = bounds.dayKeys.map((dateKey, idx) => {
    const total = Number((dailyTotals.get(dateKey) ?? 0).toFixed(2));
    totalWeekSpending = Math.round((totalWeekSpending + total) * 100) / 100;
    if (total > maxDailySpending) maxDailySpending = total;
    if (total > 0) nonZeroDaysCount += 1;
    return {
      dateKey,
      dayLabel: bounds.dayLabels[idx],
      total,
    };
  });

  return {
    points,
    totalWeekSpending,
    maxDailySpending,
    nonZeroDaysCount,
    rangeLabel: bounds.rangeLabel,
    startDateKey: bounds.startDateKey,
    endDateKey: bounds.endDateKey,
  };
}

/**
 * Builds a deterministic 6-month local-calendar summary from transactions (used for offline fallback).
 */
export function buildLocalMonthlySummary(
  transactions: TransactionItem[] = [],
  referenceDate: Date = new Date()
): MonthlySummaryItem[] {
  const ref = isNaN(referenceDate.getTime()) ? new Date() : new Date(referenceDate.getTime());
  const months = new Map<string, { income: number; expenses: number }>();

  for (let i = 5; i >= 0; i--) {
    const d = new Date(ref.getFullYear(), ref.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    months.set(key, { income: 0, expenses: 0 });
  }

  const seenIds = new Set<string>();
  for (const tx of transactions) {
    if (!tx) continue;
    if (tx.id && seenIds.has(tx.id)) continue;
    if (tx.id) seenIds.add(tx.id);

    const d = new Date(tx.date);
    if (isNaN(d.getTime())) continue;

    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const bucket = months.get(key);
    if (!bucket) continue;

    const amount = Number(tx.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;

    if (tx.type === 'INCOME') {
      bucket.income = Math.round((bucket.income + amount) * 100) / 100;
    } else if (tx.type === 'EXPENSE') {
      bucket.expenses = Math.round((bucket.expenses + amount) * 100) / 100;
    }
  }

  return Array.from(months.entries()).map(([month, totals]) => ({
    month,
    income: Number(totals.income.toFixed(2)),
    expenses: Number(totals.expenses.toFixed(2)),
    balance: Number((totals.income - totals.expenses).toFixed(2)),
  }));
}

