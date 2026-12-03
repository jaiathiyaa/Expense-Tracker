import React from 'react';
import { View, StyleSheet, Animated } from 'react-native';
import { theme, getThemeColors } from '../../theme';
import { useSettings } from '../../context/SettingsContext';

const SkeletonBox: React.FC<{
  width?: number | string;
  height: number;
  borderRadius?: number;
  style?: any;
  bgColor?: string;
}> = ({ width = '100%', height, borderRadius = theme.borderRadius.sm, style, bgColor }) => {
  return (
    <View
      style={[
        styles.skeleton,
        { width: width as any, height, borderRadius },
        bgColor ? { backgroundColor: bgColor } : undefined,
        style,
      ]}
    />
  );
};

const CardSkeleton: React.FC<{ children: React.ReactNode; cardStyle?: any }> = ({ children, cardStyle }) => (
  <View style={[styles.card, cardStyle]}>{children}</View>
);

export const InsightsSkeleton: React.FC = () => {
  const { isDark } = useSettings();
  const colors = getThemeColors(isDark);
  const cardColors = { backgroundColor: colors.surface, borderColor: colors.border };

  return (
    <View style={styles.container}>
      {/* Time range selector */}
      <View style={styles.selectorRow}>
        <SkeletonBox height={38} borderRadius={theme.borderRadius.lg} bgColor={colors.border} />
      </View>

      {/* Summary cards */}
      <View style={styles.row}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={[styles.summaryCard, cardColors]}>
            <SkeletonBox width={32} height={32} borderRadius={16} style={styles.mb8} bgColor={colors.border} />
            <SkeletonBox width="80%" height={14} style={styles.mb4} bgColor={colors.border} />
            <SkeletonBox width="60%" height={10} bgColor={colors.border} />
          </View>
        ))}
      </View>

      {/* Trend chart */}
      <View style={styles.px}>
        <CardSkeleton cardStyle={cardColors}>
          <SkeletonBox width="50%" height={14} style={styles.mb8} bgColor={colors.border} />
          <SkeletonBox height={110} borderRadius={theme.borderRadius.md} bgColor={colors.border} />
        </CardSkeleton>
      </View>

      {/* Category breakdown */}
      <View style={styles.px}>
        <CardSkeleton cardStyle={cardColors}>
          <SkeletonBox width="60%" height={14} style={styles.mb12} bgColor={colors.border} />
          <View style={styles.row}>
            <SkeletonBox width={110} height={110} borderRadius={55} bgColor={colors.border} />
            <View style={{ flex: 1, marginLeft: 12, gap: 10 }}>
              {[0, 1, 2, 3].map((i) => (
                <SkeletonBox key={i} height={12} width={`${70 - i * 10}%`} bgColor={colors.border} />
              ))}
            </View>
          </View>
          <View style={[styles.mb8, { marginTop: 16 }]}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={{ marginBottom: 12 }}>
                <SkeletonBox height={12} width="100%" style={{ marginBottom: 6 }} bgColor={colors.border} />
                <SkeletonBox height={5} width={`${80 - i * 15}%`} bgColor={colors.border} />
              </View>
            ))}
          </View>
        </CardSkeleton>
      </View>

      {/* Period comparison */}
      <View style={styles.px}>
        <CardSkeleton cardStyle={cardColors}>
          <SkeletonBox width="55%" height={14} style={styles.mb12} bgColor={colors.border} />
          <SkeletonBox height={54} borderRadius={theme.borderRadius.md} style={styles.mb8} bgColor={colors.border} />
          <SkeletonBox height={90} borderRadius={theme.borderRadius.sm} bgColor={colors.border} />
        </CardSkeleton>
      </View>

      {/* Top merchants */}
      <View style={styles.px}>
        <CardSkeleton cardStyle={cardColors}>
          <SkeletonBox width="50%" height={14} style={styles.mb12} bgColor={colors.border} />
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={[styles.row, { marginBottom: 12 }]}>
              <SkeletonBox width={26} height={26} borderRadius={13} bgColor={colors.border} />
              <SkeletonBox width={28} height={28} borderRadius={14} style={{ marginLeft: 8 }} bgColor={colors.border} />
              <View style={{ flex: 1, marginLeft: 8, gap: 4 }}>
                <SkeletonBox height={12} width="70%" bgColor={colors.border} />
                <SkeletonBox height={9} width="45%" bgColor={colors.border} />
              </View>
              <SkeletonBox width={60} height={12} bgColor={colors.border} />
            </View>
          ))}
        </CardSkeleton>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  skeleton: {
    backgroundColor: theme.colors.border,
  },
  selectorRow: {
    paddingHorizontal: theme.spacing.xl,
    paddingVertical: theme.spacing.md,
  },
  row: {
    flexDirection: 'row',
    paddingHorizontal: theme.spacing.xl,
    gap: theme.spacing.sm,
    marginBottom: theme.spacing.xl,
  },
  summaryCard: {
    flex: 1,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  px: {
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
  mb4: { marginBottom: 4 },
  mb8: { marginBottom: 8 },
  mb12: { marginBottom: 12 },
});
