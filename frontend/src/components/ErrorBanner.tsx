import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme, getThemeColors } from '../theme';
import { useSettings } from '../context/SettingsContext';

interface ErrorBannerProps {
  message?: string | null;
  type?: 'error' | 'success' | 'info';
}

export const ErrorBanner: React.FC<ErrorBannerProps> = ({
  message,
  type = 'error',
}) => {
  const { isDark } = useSettings();
  const colors = getThemeColors(isDark);

  if (!message) return null;

  const isError = type === 'error';
  const isSuccess = type === 'success';

  const containerStyle = [
    styles.container,
    isError
      ? { backgroundColor: colors.errorLight, borderColor: colors.errorBorder }
      : isSuccess
      ? { backgroundColor: colors.successLight, borderColor: colors.successBorder }
      : { backgroundColor: colors.primaryLight, borderColor: colors.borderActive },
  ];

  const textStyle = [
    styles.messageText,
    isError
      ? { color: isDark ? '#FCA5A5' : '#B91C1C' }
      : isSuccess
      ? { color: isDark ? '#6EE7B7' : '#047857' }
      : { color: isDark ? '#A5B4FC' : colors.primaryDark },
  ];

  const iconName = isError
    ? 'alert-circle'
    : isSuccess
    ? 'checkmark-circle'
    : 'information-circle';

  const iconColor = isError
    ? colors.error
    : isSuccess
    ? colors.success
    : colors.primary;

  return (
    <View style={containerStyle} accessibilityRole="alert">
      <Ionicons name={iconName} size={20} color={iconColor} style={styles.icon} />
      <Text style={textStyle}>{message}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: theme.spacing.md,
    borderRadius: theme.borderRadius.md,
    marginBottom: theme.spacing.lg,
    borderWidth: 1,
  },
  icon: {
    marginRight: theme.spacing.sm,
  },
  messageText: {
    ...theme.typography.body,
    flex: 1,
    fontSize: 13,
  },
  errorContainer: {
    backgroundColor: theme.colors.errorLight,
    borderColor: theme.colors.errorBorder,
  },
  errorText: {
    color: '#B91C1C',
  },
  successContainer: {
    backgroundColor: theme.colors.successLight,
    borderColor: theme.colors.successBorder,
  },
  successText: {
    color: '#047857',
  },
  infoContainer: {
    backgroundColor: theme.colors.primaryLight,
    borderColor: theme.colors.borderActive,
  },
  infoText: {
    color: theme.colors.primaryDark,
  },
});
