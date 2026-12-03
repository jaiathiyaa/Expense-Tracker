import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import Svg, { Path, Defs, LinearGradient, Stop, Circle, Line } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { theme, getThemeColors } from '../../theme';
import { useSettings } from '../../context/SettingsContext';
import { formatINR } from '../../utils/formatters';
import { MonthlySummaryItem } from '../../services/dashboardService';
import { WeeklySpendingResult } from '../../utils/spendingOverviewHelpers';

interface SpendingOverviewProps {
  monthlySummary?: MonthlySummaryItem[];
  weeklySpending?: WeeklySpendingResult;
}

export const SpendingOverview: React.FC<SpendingOverviewProps> = ({
  monthlySummary = [],
  weeklySpending,
}) => {
  const { isDark } = useSettings();
  const colors = getThemeColors(isDark);
  const [viewMode, setViewMode] = useState<'week' | 'month'>('week');

  const showWeekly = viewMode === 'week' && Boolean(weeklySpending);

  // Weekly calculation
  const weekPoints = weeklySpending?.points || [];
  const weekTotal = weeklySpending?.totalWeekSpending || 0;

  // Monthly calculation (for 6-month toggle or legacy callers passing only monthlySummary)
  const currentMonthData =
    monthlySummary.length > 0
      ? monthlySummary[monthlySummary.length - 1]
      : { month: '', income: 0, expenses: 0, balance: 0 };

  const prevMonthData =
    monthlySummary.length > 1
      ? monthlySummary[monthlySummary.length - 2]
      : null;

  const currentExpense = currentMonthData.expenses || 0;
  const prevExpense = prevMonthData ? prevMonthData.expenses || 0 : 0;

  let percentageChange: number | null = null;
  let comparisonText = showWeekly
    ? weekTotal > 0
      ? `${weeklySpending?.nonZeroDaysCount || 0} active spending day${weeklySpending?.nonZeroDaysCount === 1 ? '' : 's'} this week`
      : 'No expenses this week'
    : 'No previous month data';
  let isIncrease = false;

  if (!showWeekly) {
    if (prevMonthData && prevExpense > 0) {
      percentageChange = ((currentExpense - prevExpense) / prevExpense) * 100;
      isIncrease = percentageChange > 0;
      comparisonText = `${Math.abs(percentageChange).toFixed(1)}% vs last month`;
    } else if (prevMonthData && prevExpense === 0 && currentExpense > 0) {
      comparisonText = 'First month with recorded expenses';
    } else if (currentExpense === 0) {
      comparisonText = 'No expenses this month';
    }
  }

  let formattedMonthLabel = 'Current Month';
  try {
    if (currentMonthData.month) {
      const [year, month] = currentMonthData.month.split('-');
      const date = new Date(parseInt(year, 10), parseInt(month, 10) - 1, 1);
      formattedMonthLabel = date.toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric',
      });
    }
  } catch {
    formattedMonthLabel = currentMonthData.month || 'Current Month';
  }

  const activeItems = showWeekly
    ? weekPoints.map((p) => ({ val: p.total, label: p.dayLabel }))
    : monthlySummary.map((m) => ({ val: m.expenses || 0, label: m.month.slice(5) }));

  const expenseValues = activeItems.map((it) => it.val);
  const maxExpense = Math.max(...expenseValues, 1);
  const chartWidth = 280;
  const chartHeight = 80;
  const paddingX = 15;
  const paddingY = 10;
  const availableWidth = chartWidth - paddingX * 2;
  const availableHeight = chartHeight - paddingY * 2;

  const points = activeItems.map((item, index) => {
    const x =
      activeItems.length > 1
        ? paddingX + (index / (activeItems.length - 1)) * availableWidth
        : chartWidth / 2;
    const y =
      chartHeight -
      paddingY -
      (item.val / maxExpense) * availableHeight;
    return { x, y, val: item.val, label: item.label };
  });

  // Construct clean line & area path (never overshoots baseline on flat zero days)
  let linePath = '';
  let fillPath = '';

  if (points.length > 0) {
    linePath = `M ${points[0].x} ${points[0].y}`;
    for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1];
      const curr = points[i];
      if (prev.val === 0 && curr.val === 0) {
        linePath += ` L ${curr.x} ${curr.y}`;
      } else {
        const cx1 = prev.x + (curr.x - prev.x) / 2;
        const cy1 = prev.y;
        const cx2 = prev.x + (curr.x - prev.x) / 2;
        const cy2 = curr.y;
        linePath += ` C ${cx1} ${cy1}, ${cx2} ${cy2}, ${curr.x} ${curr.y}`;
      }
    }

    const baseLineY = chartHeight - paddingY;
    fillPath = `${linePath} L ${points[points.length - 1].x} ${baseLineY} L ${points[0].x} ${baseLineY} Z`;
  }

  const hasAnyExpenses = expenseValues.some((v) => v > 0);
  const displayedTotal = showWeekly ? weekTotal : currentExpense;
  const displayedSubLabel = showWeekly
    ? `This Week (${weeklySpending?.rangeLabel || 'Mon–Sun'})`
    : formattedMonthLabel;

  return (
    <View style={styles.container}>
      <View style={[styles.card, theme.shadows.soft, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        {/* Header */}
        <View style={styles.cardHeader}>
          <View style={{ flex: 1, marginRight: theme.spacing.sm }}>
            <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>Spending Overview</Text>
            <Text style={[styles.monthLabel, { color: colors.textSecondary }]}>{displayedSubLabel}</Text>
          </View>

          <View style={styles.headerRight}>
            {weeklySpending ? (
              <View style={[styles.modeToggle, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
                <TouchableOpacity
                  onPress={() => setViewMode('week')}
                  style={[styles.modeBtn, viewMode === 'week' && { backgroundColor: colors.primary }]}
                  activeOpacity={0.75}
                >
                  <Text
                    style={[
                      styles.modeBtnText,
                      { color: viewMode === 'week' ? '#FFFFFF' : colors.textSecondary },
                    ]}
                  >
                    Week
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setViewMode('month')}
                  style={[styles.modeBtn, viewMode === 'month' && { backgroundColor: colors.primary }]}
                  activeOpacity={0.75}
                >
                  <Text
                    style={[
                      styles.modeBtnText,
                      { color: viewMode === 'month' ? '#FFFFFF' : colors.textSecondary },
                    ]}
                  >
                    6M
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {/* Comparison Badge (6M mode) */}
            {!showWeekly && percentageChange !== null ? (
              <View
                style={[
                  styles.comparisonBadge,
                  isIncrease ? styles.badgeIncrease : styles.badgeDecrease,
                ]}
              >
                <Ionicons
                  name={isIncrease ? 'arrow-up' : 'arrow-down'}
                  size={12}
                  color={isIncrease ? '#DC2626' : '#059669'}
                />
                <Text
                  style={[
                    styles.comparisonText,
                    isIncrease ? styles.textIncrease : styles.textDecrease,
                  ]}
                >
                  {Math.abs(percentageChange).toFixed(0)}%
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        {/* Total Expense Figure */}
        <View style={styles.figureRow}>
          <Text style={[styles.amountText, { color: colors.textPrimary }]}>{formatINR(displayedTotal)}</Text>
          <Text style={[styles.comparisonSubtext, { color: colors.textSecondary }]}>{comparisonText}</Text>
        </View>

        {/* Chart View */}
        <View style={styles.chartContainer}>
          {hasAnyExpenses ? (
            <Svg width="100%" height={chartHeight} viewBox={`0 0 ${chartWidth} ${chartHeight}`}>
              <Defs>
                <LinearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={theme.colors.primary} stopOpacity="0.25" />
                  <Stop offset="1" stopColor={theme.colors.primary} stopOpacity="0.0" />
                </LinearGradient>
              </Defs>

              {/* Grid Lines */}
              <Line
                x1={0}
                y1={chartHeight - 1}
                x2={chartWidth}
                y2={chartHeight - 1}
                stroke={colors.border}
                strokeWidth="1"
              />
              <Line
                x1={0}
                y1={chartHeight / 2}
                x2={chartWidth}
                y2={chartHeight / 2}
                stroke={colors.border}
                strokeDasharray="4, 4"
                strokeWidth="1"
                opacity="0.6"
              />

              {/* Area gradient under curve */}
              <Path d={fillPath} fill="url(#chartFill)" />

              {/* Smooth Trend Line */}
              <Path
                d={linePath}
                fill="none"
                stroke={colors.primary}
                strokeWidth="2.5"
                strokeLinecap="round"
              />

              {/* Data Point Dots — emphasize days with actual spending */}
              {points.map((pt, idx) => (
                <Circle
                  key={idx}
                  cx={pt.x}
                  cy={pt.y}
                  r={pt.val > 0 ? '4.5' : '2.5'}
                  fill={pt.val > 0 ? colors.primary : colors.surface}
                  stroke={pt.val > 0 ? colors.primary : colors.border}
                  strokeWidth={pt.val > 0 ? '2' : '1.5'}
                />
              ))}
            </Svg>
          ) : (
            <View style={[styles.emptyChartBox, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
              <Ionicons
                name="bar-chart-outline"
                size={28}
                color={colors.textMuted}
              />
              <Text style={[styles.emptyChartText, { color: colors.textSecondary }]}>
                {showWeekly
                  ? 'No expenses logged this week'
                  : 'No expenses logged in the last 6 months'}
              </Text>
            </View>
          )}

          {/* Axis Labels */}
          {activeItems.length > 0 ? (
            <View style={styles.labelsRow}>
              {activeItems.map((it, idx) => (
                <Text key={idx} style={[styles.axisLabel, { color: colors.textMuted }]}>
                  {it.label}
                </Text>
              ))}
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: theme.spacing.xl,
    marginBottom: theme.spacing.xl,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.xl,
    padding: theme.spacing.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: theme.spacing.xs,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  modeToggle: {
    flexDirection: 'row',
    borderRadius: theme.borderRadius.full,
    borderWidth: 1,
    padding: 2,
  },
  modeBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: theme.borderRadius.full,
  },
  modeBtnText: {
    fontSize: 10,
    fontWeight: '700',
  },
  sectionLabel: {
    ...theme.typography.subtitle,
    color: theme.colors.textPrimary,
  },
  monthLabel: {
    ...theme.typography.caption,
    color: theme.colors.textSecondary,
    marginTop: 2,
  },
  comparisonBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 3,
    borderRadius: theme.borderRadius.full,
  },
  badgeIncrease: {
    backgroundColor: '#FEE2E2',
  },
  badgeDecrease: {
    backgroundColor: '#D1FAE5',
  },
  comparisonText: {
    ...theme.typography.caption,
    fontSize: 11,
    fontWeight: '700',
    marginLeft: 2,
  },
  textIncrease: {
    color: '#DC2626',
  },
  textDecrease: {
    color: '#059669',
  },
  figureRow: {
    marginVertical: theme.spacing.xs,
  },
  amountText: {
    ...theme.typography.title,
    fontSize: 26,
    color: theme.colors.textPrimary,
    fontWeight: '800',
  },
  comparisonSubtext: {
    ...theme.typography.caption,
    color: theme.colors.textSecondary,
    marginTop: 2,
    fontSize: 12,
  },
  chartContainer: {
    marginTop: theme.spacing.md,
  },
  labelsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: theme.spacing.xs,
    paddingHorizontal: 8,
  },
  axisLabel: {
    ...theme.typography.caption,
    fontSize: 10,
    color: theme.colors.textMuted,
  },
  emptyChartBox: {
    height: 80,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.surfaceSubtle,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderStyle: 'dashed',
  },
  emptyChartText: {
    ...theme.typography.caption,
    color: theme.colors.textSecondary,
    marginTop: theme.spacing.xs,
    fontSize: 11,
  },
});
