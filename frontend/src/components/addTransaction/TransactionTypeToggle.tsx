import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { useSettings } from '../../context/SettingsContext';

interface TransactionTypeToggleProps {
  type: 'EXPENSE' | 'INCOME';
  onChangeType: (type: 'EXPENSE' | 'INCOME') => void;
  disabled?: boolean;
}

export const TransactionTypeToggle: React.FC<TransactionTypeToggleProps> = ({
  type,
  onChangeType,
  disabled = false,
}) => {
  const { isDark } = useSettings();
  const isExpense = type === 'EXPENSE';
  const isIncome = type === 'INCOME';

  return (
    <View style={[styles.container, isDark && styles.containerDark]}>
      <TouchableOpacity
        style={[
          styles.tab,
          isExpense && (isDark ? styles.tabExpenseActiveDark : styles.tabExpenseActive),
          disabled && styles.tabDisabled,
        ]}
        onPress={() => onChangeType('EXPENSE')}
        activeOpacity={0.8}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel="Select Expense transaction type"
        accessibilityState={{ selected: isExpense }}
      >
        <View
          style={[
            styles.iconWrapper,
            isExpense ? styles.iconExpenseActive : styles.iconInactive,
          ]}
        >
          <Ionicons
            name="arrow-up"
            size={16}
            color={isExpense ? '#FFFFFF' : isDark ? '#94A3B8' : theme.colors.textSecondary}
          />
        </View>
        <Text
          style={[
            styles.tabText,
            isDark && styles.tabTextDark,
            isExpense && styles.tabTextExpenseActive,
          ]}
        >
          Expense
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={[
          styles.tab,
          isIncome && (isDark ? styles.tabIncomeActiveDark : styles.tabIncomeActive),
          disabled && styles.tabDisabled,
        ]}
        onPress={() => onChangeType('INCOME')}
        activeOpacity={0.8}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel="Select Income transaction type"
        accessibilityState={{ selected: isIncome }}
      >
        <View
          style={[
            styles.iconWrapper,
            isIncome ? styles.iconIncomeActive : styles.iconInactive,
          ]}
        >
          <Ionicons
            name="arrow-down"
            size={16}
            color={isIncome ? '#FFFFFF' : isDark ? '#94A3B8' : theme.colors.textSecondary}
          />
        </View>
        <Text
          style={[
            styles.tabText,
            isDark && styles.tabTextDark,
            isIncome && styles.tabTextIncomeActive,
          ]}
        >
          Income
        </Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: theme.borderRadius.lg,
    padding: 5,
    marginVertical: theme.spacing.md,
  },
  containerDark: {
    backgroundColor: '#1E293B',
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: theme.borderRadius.md,
    gap: 8,
  },
  tabExpenseActive: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  tabExpenseActiveDark: {
    backgroundColor: '#151C2C',
    borderWidth: 1,
    borderColor: '#7F1D1D',
  },
  tabIncomeActive: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  tabIncomeActiveDark: {
    backgroundColor: '#151C2C',
    borderWidth: 1,
    borderColor: '#064E3B',
  },
  tabDisabled: {
    opacity: 0.6,
  },
  iconWrapper: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconExpenseActive: {
    backgroundColor: theme.colors.error,
  },
  iconIncomeActive: {
    backgroundColor: theme.colors.success,
  },
  iconInactive: {
    backgroundColor: 'rgba(100, 116, 139, 0.12)',
  },
  tabText: {
    ...theme.typography.subtitle,
    fontSize: 15,
    fontWeight: '600',
    color: theme.colors.textSecondary,
  },
  tabTextDark: {
    color: '#94A3B8',
  },
  tabTextExpenseActive: {
    color: theme.colors.error,
    fontWeight: '700',
  },
  tabTextIncomeActive: {
    color: theme.colors.success,
    fontWeight: '700',
  },
});
