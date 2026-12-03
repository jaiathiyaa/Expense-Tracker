import React, { useState, forwardRef, useImperativeHandle, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  Pressable,
  TextInputProps,
} from 'react-native';
import { theme } from '../../theme';
import { useSettings } from '../../context/SettingsContext';

export interface AmountInputProps extends Omit<TextInputProps, 'onChangeText' | 'value'> {
  value: string;
  onChangeText: (value: string) => void;
  type: 'EXPENSE' | 'INCOME';
  error?: string;
  editable?: boolean;
}

export const AmountInput = forwardRef<any, AmountInputProps>(
  ({ value, onChangeText, type, error, editable = true, ...restProps }, ref) => {
    const { isDark } = useSettings();
    const [isFocused, setIsFocused] = useState(false);
    const internalInputRef = useRef<any>(null);

    useImperativeHandle(ref, () => internalInputRef.current);

    const handleTextChange = (input: string) => {
      // Sanitize input: allow only digits and at most one decimal point
      let cleaned = input.replace(/[^0-9.]/g, '');

      // Allow only one decimal point
      const parts = cleaned.split('.');
      if (parts.length > 2) {
        cleaned = parts[0] + '.' + parts.slice(1).join('');
      }

      // Limit decimal places to 2
      if (parts.length === 2 && parts[1].length > 2) {
        cleaned = parts[0] + '.' + parts[1].substring(0, 2);
      }

      onChangeText(cleaned);
    };

    const isExpense = type === 'EXPENSE';
    const accentColor = isExpense ? theme.colors.error : theme.colors.success;

    const handlePressContainer = () => {
      if (editable) {
        internalInputRef.current?.focus();
      }
    };

    return (
      <View style={styles.container}>
        <Text style={[styles.label, isDark && styles.labelDark]}>Amount</Text>

        <Pressable
          onPress={handlePressContainer}
          style={[
            styles.inputContainer,
            isDark && styles.inputContainerDark,
            isFocused && styles.inputContainerFocused,
            error ? (isDark ? styles.inputContainerErrorDark : styles.inputContainerError) : null,
          ]}
        >
          <View
            style={[
              styles.currencyBadge,
              { backgroundColor: isExpense ? (isDark ? '#3B1D24' : '#FEE2E2') : (isDark ? '#064E3B' : '#D1FAE5') },
            ]}
          >
            <Text style={[styles.currencySymbol, { color: accentColor }]}>₹</Text>
          </View>

          <TextInput
            ref={internalInputRef}
            style={[
              styles.amountText,
              {
                color: value
                  ? isDark
                    ? '#F8FAFC'
                    : theme.colors.textPrimary
                  : isDark
                  ? '#64748B'
                  : theme.colors.textMuted,
              },
            ]}
            value={value}
            onChangeText={handleTextChange}
            placeholder="0.00"
            placeholderTextColor={isDark ? '#64748B' : theme.colors.textMuted}
            keyboardType="decimal-pad"
            returnKeyType="next"
            editable={editable}
            onFocus={() => setIsFocused(true)}
            onBlur={() => setIsFocused(false)}
            accessibilityLabel="Transaction amount in rupees"
            maxLength={12}
            {...restProps}
          />

          {value.length > 0 && editable ? (
            <TouchableOpacity
              style={[styles.clearBtn, isDark && styles.clearBtnDark]}
              onPress={() => onChangeText('')}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityLabel="Clear amount"
            >
              <Text style={[styles.clearBtnText, isDark && styles.clearBtnTextDark]}>✕</Text>
            </TouchableOpacity>
          ) : null}
        </Pressable>

        {error ? (
          <Text style={styles.errorText} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
      </View>
    );
  }
);

AmountInput.displayName = 'AmountInput';

const styles = StyleSheet.create({
  container: {
    marginBottom: theme.spacing.lg,
  },
  label: {
    ...theme.typography.caption,
    color: theme.colors.textPrimary,
    fontWeight: '600',
    marginBottom: theme.spacing.xs + 2,
    fontSize: 13,
  },
  labelDark: {
    color: '#F8FAFC',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    borderWidth: 1.5,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.lg,
    paddingHorizontal: theme.spacing.md,
    minHeight: 64,
  },
  inputContainerDark: {
    backgroundColor: '#151C2C',
    borderColor: '#283548',
  },
  // NOTE: Avoid adding dynamic elevation / shadows on focus in Android to prevent view reordering & focus drops
  inputContainerFocused: {
    borderColor: theme.colors.primary,
  },
  inputContainerError: {
    borderColor: theme.colors.error,
    backgroundColor: '#FFF8F8',
  },
  inputContainerErrorDark: {
    borderColor: '#EF4444',
    backgroundColor: '#2A141A',
  },
  currencyBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: theme.spacing.md,
  },
  currencySymbol: {
    fontSize: 22,
    fontWeight: '700',
  },
  amountText: {
    flex: 1,
    fontSize: 30,
    fontWeight: '700',
    letterSpacing: -0.5,
    paddingVertical: 8,
  },
  clearBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearBtnDark: {
    backgroundColor: '#283548',
  },
  clearBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.textSecondary,
  },
  clearBtnTextDark: {
    color: '#94A3B8',
  },
  errorText: {
    ...theme.typography.caption,
    color: theme.colors.error,
    marginTop: theme.spacing.xs,
  },
});
