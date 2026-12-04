import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme, getThemeColors } from '../../theme';
import { useSettings } from '../../context/SettingsContext';
import { getTimeOfDayGreeting } from '../../utils/formatters';

export function formatUnreadBadgeCount(count?: number): string | null {
  if (!count || count <= 0) return null;
  if (count > 99) return '99+';
  return String(Math.floor(count));
}

interface DashboardHeaderProps {
  userName?: string;
  onProfilePress?: () => void;
  onAssistantPress?: () => void;
  onNotificationsPress?: () => void;
  unreadCount?: number;
}

export const DashboardHeader: React.FC<DashboardHeaderProps> = ({
  userName = 'Friend',
  onProfilePress,
  onAssistantPress,
  onNotificationsPress,
  unreadCount = 0,
}) => {
  const { isDark } = useSettings();
  const colors = getThemeColors(isDark);
  const { greeting, emoji } = getTimeOfDayGreeting();
  const badgeText = formatUnreadBadgeCount(unreadCount);

  const handleAssistant = () => {
    if (onAssistantPress) {
      onAssistantPress();
    } else {
      Alert.alert(
        'AI Financial Assistant',
        'AI-powered spending insights and auto-categorization are scheduled for an upcoming phase.',
        [{ text: 'Got it' }]
      );
    }
  };

  const initial = userName ? userName.charAt(0).toUpperCase() : 'U';

  return (
    <View style={styles.container}>
      <View style={styles.greetingSection}>
        <View style={styles.greetingRow}>
          <Text style={[styles.greetingText, { color: colors.textSecondary }]}>{greeting}</Text>
          <Text style={styles.emojiText}> {emoji}</Text>
        </View>
        <Text style={[styles.userNameText, { color: colors.textPrimary }]} numberOfLines={1}>
          {userName}
        </Text>
      </View>

      <View style={styles.actionsRow}>
        {/* AI Assistant Button */}
        <TouchableOpacity
          style={[styles.iconButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={handleAssistant}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Open AI Assistant"
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        >
          <Ionicons name="sparkles" size={18} color={colors.primary} />
        </TouchableOpacity>

        {/* Notification Center Bell Button */}
        <TouchableOpacity
          style={[styles.iconButton, styles.bellButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={onNotificationsPress}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={
            badgeText
              ? `Open Notification Center, ${badgeText} unread notifications`
              : 'Open Notification Center'
          }
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        >
          <Ionicons name="notifications-outline" size={20} color={colors.primary} />
          {badgeText ? (
            <View style={[styles.badgePill, { borderColor: colors.background }]}>
              <Text style={styles.badgeText}>{badgeText}</Text>
            </View>
          ) : null}
        </TouchableOpacity>

        {/* Profile Avatar Button */}
        <TouchableOpacity
          style={[styles.avatarButton, { backgroundColor: colors.primaryLight, borderColor: colors.primary }]}
          onPress={onProfilePress}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Open Profile"
        >
          <Text style={[styles.avatarLetter, { color: colors.primary }]}>{initial}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.xl,
    paddingTop: theme.spacing.md,
    paddingBottom: theme.spacing.md,
  },
  greetingSection: {
    flex: 1,
    marginRight: theme.spacing.md,
  },
  greetingRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  greetingText: {
    ...theme.typography.caption,
    color: theme.colors.textSecondary,
    fontSize: 13,
  },
  emojiText: {
    fontSize: 14,
  },
  userNameText: {
    ...theme.typography.title,
    color: theme.colors.textPrimary,
    fontSize: 22,
    marginTop: 2,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: theme.spacing.sm,
    ...theme.shadows.soft,
  },
  bellButton: {
    position: 'relative',
  },
  badgePill: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: '#5B5FEF',
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '800',
    lineHeight: 11,
  },
  avatarButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: theme.colors.primaryLight,
    borderWidth: 2,
    borderColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...theme.shadows.soft,
  },
  avatarLetter: {
    ...theme.typography.subtitle,
    color: theme.colors.primary,
    fontSize: 18,
    fontWeight: '700',
  },
});
