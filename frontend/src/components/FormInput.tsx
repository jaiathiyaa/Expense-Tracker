import React, { useState, forwardRef, useImperativeHandle, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TextInputProps,
  StyleSheet,
  ViewStyle,
  TextStyle,
  Pressable,
} from 'react-native';
import { theme } from '../theme';
import { useSettings } from '../context/SettingsContext';

export interface FormInputProps extends TextInputProps {
  label: string;
  error?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  containerStyle?: ViewStyle;
  inputStyle?: TextStyle;
  helperText?: string;
}

export const FormInput = forwardRef<any, FormInputProps>(
  (
    {
      label,
      error,
      leftIcon,
      rightIcon,
      containerStyle,
      inputStyle,
      helperText,
      onFocus,
      onBlur,
      editable = true,
      ...restProps
    },
    ref
  ) => {
    const { isDark } = useSettings();
    const [isFocused, setIsFocused] = useState(false);
    const internalRef = useRef<any>(null);

    useImperativeHandle(ref, () => internalRef.current);

    const handleFocus = (e: any) => {
      setIsFocused(true);
      onFocus?.(e);
    };

    const handleBlur = (e: any) => {
      setIsFocused(false);
      onBlur?.(e);
    };

    const getBorderColor = () => {
      if (error) return isDark ? '#EF4444' : theme.colors.borderError;
      if (isFocused) return isDark ? '#6366F1' : theme.colors.borderActive;
      return isDark ? '#283548' : theme.colors.border;
    };

    const handlePressContainer = () => {
      if (editable) {
        internalRef.current?.focus();
      }
    };

    return (
      <View style={[styles.container, containerStyle]}>
        <Text style={[styles.label, isDark && styles.labelDark]}>{label}</Text>
        <Pressable
          onPress={handlePressContainer}
          style={[
            styles.inputWrapper,
            isDark && styles.inputWrapperDark,
            { borderColor: getBorderColor() },
            isFocused && styles.inputFocused,
            error ? (isDark ? styles.inputErrorDark : styles.inputError) : null,
          ]}
        >
          {leftIcon ? <View style={styles.leftIconContainer}>{leftIcon}</View> : null}
          <TextInput
            ref={internalRef}
            style={[
              styles.input,
              isDark && styles.inputDark,
              inputStyle,
            ]}
            placeholderTextColor={isDark ? '#64748B' : theme.colors.textMuted}
            onFocus={handleFocus}
            onBlur={handleBlur}
            editable={editable}
            accessibilityLabel={label}
            {...restProps}
          />
          {rightIcon ? <View style={styles.rightIconContainer}>{rightIcon}</View> : null}
        </Pressable>
        {error ? (
          <Text style={styles.errorText} accessibilityRole="alert">
            {error}
          </Text>
        ) : helperText ? (
          <Text style={[styles.helperText, isDark && styles.helperTextDark]}>
            {helperText}
          </Text>
        ) : null}
      </View>
    );
  }
);

FormInput.displayName = 'FormInput';

const styles = StyleSheet.create({
  container: {
    marginBottom: theme.spacing.lg,
  },
  label: {
    ...theme.typography.caption,
    color: theme.colors.textPrimary,
    fontWeight: '600',
    marginBottom: theme.spacing.xs + 2,
  },
  labelDark: {
    color: '#F8FAFC',
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    borderWidth: 1.5,
    borderRadius: theme.borderRadius.md,
    minHeight: 52,
    paddingHorizontal: theme.spacing.md,
  },
  inputWrapperDark: {
    backgroundColor: '#151C2C',
    borderColor: '#283548',
  },
  inputFocused: {
    borderColor: theme.colors.primary,
  },
  inputError: {
    backgroundColor: '#FFF8F8',
  },
  inputErrorDark: {
    backgroundColor: '#2A141A',
  },
  leftIconContainer: {
    marginRight: theme.spacing.sm,
  },
  rightIconContainer: {
    marginLeft: theme.spacing.sm,
  },
  input: {
    flex: 1,
    ...theme.typography.body,
    color: theme.colors.textPrimary,
    paddingVertical: theme.spacing.sm + 2,
  },
  inputDark: {
    color: '#F8FAFC',
  },
  errorText: {
    ...theme.typography.caption,
    color: theme.colors.error,
    marginTop: theme.spacing.xs,
  },
  helperText: {
    ...theme.typography.caption,
    color: theme.colors.textSecondary,
    marginTop: theme.spacing.xs,
  },
  helperTextDark: {
    color: '#94A3B8',
  },
});
