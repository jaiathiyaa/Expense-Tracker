import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { getThemeColors, theme } from '../theme';
import { formatTransactionDate } from '../utils/formatters';
import {
  AppNotificationRecord,
  NotificationFilterCategory,
} from '../services/notificationCenterRepository';
import {
  notificationCenterService,
  PermissionSummary,
} from '../services/notificationCenterService';
import { autoSmsService } from '../services/autoSmsService';

const FILTER_TABS: Array<{ key: NotificationFilterCategory; label: string }> = [
  { key: 'ALL', label: 'All' },
  { key: 'SMS_DETECTION', label: 'SMS Detection' },
  { key: 'PERMISSION', label: 'Permissions' },
  { key: 'GENERAL', label: 'General' },
];

export const NotificationCenterScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { user } = useAuth();
  const { isDark, autoSmsDetectionEnabled, refreshNotifications } = useSettings();
  const colors = getThemeColors(isDark);

  const [activeFilter, setActiveFilter] = useState<NotificationFilterCategory>('ALL');
  const [notifications, setNotifications] = useState<AppNotificationRecord[]>([]);
  const [permSummary, setPermSummary] = useState<PermissionSummary | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  const loadCenterData = useCallback(
    async (filter: NotificationFilterCategory = activeFilter, showSpinner: boolean = false) => {
      if (!user?.id) {
        setNotifications([]);
        setIsLoading(false);
        return;
      }
      if (showSpinner) setIsRefreshing(true);
      try {
        await autoSmsService.drainPendingNativeSms();
        const summary = await notificationCenterService.syncAll(
          user.id,
          autoSmsDetectionEnabled
        );
        const list = await notificationCenterService.getNotifications(user.id, filter);
        setPermSummary(summary);
        setNotifications(list);
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [user?.id, autoSmsDetectionEnabled, activeFilter]
  );

  useFocusEffect(
    useCallback(() => {
      loadCenterData(activeFilter, false);
    }, [loadCenterData, activeFilter])
  );

  useEffect(() => {
    const unsub = notificationCenterService.subscribe(async () => {
      if (!user?.id) return;
      const list = await notificationCenterService.getNotifications(user.id, activeFilter);
      setNotifications(list);
    });
    return unsub;
  }, [user?.id, activeFilter]);

  const handleFilterChange = async (filter: NotificationFilterCategory) => {
    setActiveFilter(filter);
    if (user?.id) {
      const list = await notificationCenterService.getNotifications(user.id, filter);
      setNotifications(list);
    }
  };

  const handleMarkAsRead = async (item: AppNotificationRecord) => {
    if (!user?.id || item.isRead) return;
    await notificationCenterService.markAsRead(user.id, item.id);
    await refreshNotifications();
  };

  const handleMarkAllAsRead = async () => {
    if (!user?.id) return;
    await notificationCenterService.markAllAsRead(user.id, activeFilter);
    await refreshNotifications();
  };

  const handleDeleteItem = async (item: AppNotificationRecord) => {
    if (!user?.id) return;
    await notificationCenterService.deleteNotification(user.id, item.id);
    await refreshNotifications();
  };

  const handleClearAll = () => {
    if (!user?.id || notifications.length === 0) return;
    const executeClear = async () => {
      await notificationCenterService.clearAll(user.id, activeFilter);
      await refreshNotifications();
    };

    if (Platform.OS === 'web') {
      if (window.confirm('Clear all displayed notifications? Pending SMS drafts remain available in SMS Import.')) {
        executeClear();
      }
      return;
    }

    Alert.alert(
      'Clear Notifications',
      'Remove all notifications in this view? Pending SMS transactions will remain in SMS Import until confirmed.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear All', style: 'destructive', onPress: executeClear },
      ]
    );
  };

  const handleNotificationPrimaryAction = async (item: AppNotificationRecord) => {
    if (user?.id && !item.isRead) {
      await notificationCenterService.markAsRead(user.id, item.id);
    }
    if (item.actionType === 'REVIEW_SMS' || item.type === 'SMS_DETECTION') {
      navigation.navigate('SmsImport', {
        fromNotification: true,
        smsId: item.relatedSmsId || undefined,
      });
      return;
    }
    if (item.actionType === 'OPEN_SMS_RELIABILITY' || item.type === 'PERMISSION') {
      navigation.navigate('SmsReliability');
      return;
    }
    if (item.actionType === 'OPEN_SMS_DETECT') {
      navigation.navigate('SmsImport');
      return;
    }
    if (item.actionType === 'OPEN_SETTINGS') {
      navigation.navigate('Settings');
    }
  };

  const renderCategoryIcon = (item: AppNotificationRecord) => {
    if (item.type === 'SMS_DETECTION') {
      return {
        name: 'chatbubble-ellipses-outline' as const,
        bg: isDark ? 'rgba(91, 95, 239, 0.22)' : '#EEF2FF',
        fg: colors.primary,
      };
    }
    if (item.type === 'PERMISSION') {
      return {
        name: 'shield-half-outline' as const,
        bg: isDark ? 'rgba(245, 158, 11, 0.2)' : '#FEF3C7',
        fg: '#D97706',
      };
    }
    return {
      name: 'notifications-outline' as const,
      bg: isDark ? 'rgba(139, 92, 246, 0.22)' : '#F3E8FF',
      fg: '#7C3AED',
    };
  };

  const unreadInView = notifications.filter((n) => !n.isRead).length;

  return (
    <SafeAreaView
      style={[styles.safeArea, { backgroundColor: colors.background }]}
      edges={['top', 'left', 'right']}
    >
      {/* Top Bar */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={[styles.headerBtn, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Notification Center</Text>
          <Text style={[styles.headerSubtitle, { color: colors.textSecondary }]}>
            {unreadInView > 0 ? `${unreadInView} unread` : 'All caught up'}
          </Text>
        </View>
        <TouchableOpacity
          onPress={handleClearAll}
          disabled={notifications.length === 0}
          style={[
            styles.headerBtn,
            { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
            notifications.length === 0 && { opacity: 0.4 },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Clear all notifications"
        >
          <Ionicons name="trash-outline" size={18} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => loadCenterData(activeFilter, true)}
            colors={[colors.primary]}
            tintColor={colors.primary}
          />
        }
      >
        {/* Permission & Reliability Status Card */}
        <View
          style={[
            styles.statusCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
            theme.shadows.soft,
          ]}
        >
          <View style={styles.statusHeaderRow}>
            <View style={styles.statusHeaderLeft}>
              <View style={[styles.statusBadgeIcon, { backgroundColor: isDark ? '#1E1B4B' : '#EEF2FF' }]}>
                <Ionicons name="pulse-outline" size={18} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.statusTitle, { color: colors.textPrimary }]}>
                  Background Detection Status
                </Text>
                <Text style={[styles.statusSub, { color: colors.textSecondary }]}>
                  {permSummary?.isAndroid
                    ? permSummary.isSetupComplete
                      ? 'Background reliability setup: Complete'
                      : 'Background reliability setup: Needs setup'
                    : 'Diagnostics available on Android device'}
                </Text>
              </View>
            </View>
          </View>

          {permSummary?.isAndroid && permSummary.diagnostics ? (
            <View style={styles.statusGrid}>
              <StatusRow
                label="SMS permission"
                value={permSummary.smsPermissionEnabled ? 'Enabled' : 'Disabled'}
                ok={permSummary.smsPermissionEnabled}
                colors={colors}
              />
              <StatusRow
                label="Notification permission"
                value={permSummary.notificationPermissionEnabled ? 'Enabled' : 'Disabled'}
                ok={permSummary.notificationPermissionEnabled}
                colors={colors}
              />
              <StatusRow
                label="Battery optimization"
                value={permSummary.batteryUnrestricted ? 'Unrestricted' : 'Restricted'}
                ok={permSummary.batteryUnrestricted}
                colors={colors}
              />
              <StatusRow
                label="MIUI Autostart"
                value={
                  permSummary.miuiAutostartStatus === 'allowed'
                    ? 'Enabled'
                    : permSummary.miuiAutostartStatus === 'restricted'
                    ? 'Disabled'
                    : permSummary.isMiuiDevice
                    ? 'Unknown'
                    : 'Not Applicable'
                }
                ok={
                  permSummary.miuiAutostartStatus === 'allowed' || !permSummary.isMiuiDevice
                }
                colors={colors}
              />
            </View>
          ) : null}

          <TouchableOpacity
            style={[styles.enableBtn, theme.shadows.button]}
            onPress={() => navigation.navigate('SmsReliability')}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Enable SMS Detection"
          >
            <Ionicons name="shield-checkmark-outline" size={17} color="#FFFFFF" />
            <Text style={styles.enableBtnText}>Enable SMS Detection</Text>
          </TouchableOpacity>
        </View>

        {/* Filter Tabs + Mark All Read */}
        <View style={styles.filterRowWrap}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
            {FILTER_TABS.map((tab) => {
              const selected = activeFilter === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  style={[
                    styles.filterPill,
                    {
                      backgroundColor: selected ? colors.primary : colors.surface,
                      borderColor: selected ? colors.primary : colors.border,
                    },
                  ]}
                  onPress={() => handleFilterChange(tab.key)}
                  activeOpacity={0.75}
                >
                  <Text
                    style={[
                      styles.filterPillText,
                      { color: selected ? '#FFFFFF' : colors.textSecondary },
                    ]}
                  >
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {unreadInView > 0 ? (
            <TouchableOpacity onPress={handleMarkAllAsRead} style={styles.markAllBtn}>
              <Text style={[styles.markAllText, { color: colors.primary }]}>Mark all read</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Notifications List */}
        {isLoading ? (
          <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 28 }} />
        ) : notifications.length === 0 ? (
          <View
            style={[
              styles.emptyCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={[styles.emptyIconCircle, { backgroundColor: isDark ? '#1E1B4B' : '#EEF2FF' }]}>
              <Ionicons name="notifications-off-outline" size={32} color={colors.primary} />
            </View>
            <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>No notifications here</Text>
            <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
              Detected bank SMS alerts, confirmation reminders, and permission updates will appear here even if you dismiss Android tray alerts.
            </Text>
          </View>
        ) : (
          notifications.map((item) => {
            const iconSpec = renderCategoryIcon(item);
            const isSms = item.type === 'SMS_DETECTION';
            const isPerm = item.type === 'PERMISSION';

            return (
              <View
                key={item.id}
                style={[
                  styles.notifCard,
                  {
                    backgroundColor: colors.surface,
                    borderColor: item.isRead ? colors.border : colors.primary,
                  },
                  !item.isRead && styles.notifCardUnread,
                  theme.shadows.soft,
                ]}
              >
                <View style={styles.notifTopRow}>
                  <View style={[styles.notifIconCircle, { backgroundColor: iconSpec.bg }]}>
                    <Ionicons name={iconSpec.name} size={19} color={iconSpec.fg} />
                  </View>
                  <View style={styles.notifTextCol}>
                    <View style={styles.notifTitleLine}>
                      {!item.isRead ? <View style={[styles.unreadDot, { backgroundColor: colors.primary }]} /> : null}
                      <Text
                        style={[
                          styles.notifTitle,
                          { color: colors.textPrimary },
                          item.isRead && { fontWeight: '600', opacity: 0.82 },
                        ]}
                      >
                        {item.title}
                      </Text>
                    </View>
                    <Text style={[styles.notifBody, { color: colors.textSecondary }]}>{item.body}</Text>
                    <Text style={[styles.notifTime, { color: colors.textMuted }]}>
                      {formatTransactionDate(item.createdAt)}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => handleDeleteItem(item)}
                    style={styles.deleteIconBtn}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel="Delete notification"
                  >
                    <Ionicons name="close" size={18} color={colors.textMuted} />
                  </TouchableOpacity>
                </View>

                <View style={styles.notifActionsRow}>
                  {isSms ? (
                    <>
                      <TouchableOpacity
                        style={[styles.primaryActionBtn, { backgroundColor: colors.primary }]}
                        onPress={() => handleNotificationPrimaryAction(item)}
                        activeOpacity={0.8}
                      >
                        <Text style={styles.primaryActionText}>Review</Text>
                      </TouchableOpacity>
                      {!item.isRead ? (
                        <TouchableOpacity
                          style={[styles.secondaryActionBtn, { borderColor: colors.border }]}
                          onPress={() => handleMarkAsRead(item)}
                          activeOpacity={0.75}
                        >
                          <Text style={[styles.secondaryActionText, { color: colors.textSecondary }]}>
                            Dismiss
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                    </>
                  ) : isPerm ? (
                    <TouchableOpacity
                      style={[styles.primaryActionBtn, { backgroundColor: '#D97706' }]}
                      onPress={() => handleNotificationPrimaryAction(item)}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.primaryActionText}>Fix Setup</Text>
                    </TouchableOpacity>
                  ) : (
                    !item.isRead ? (
                      <TouchableOpacity
                        style={[styles.secondaryActionBtn, { borderColor: colors.border }]}
                        onPress={() => handleMarkAsRead(item)}
                        activeOpacity={0.75}
                      >
                        <Text style={[styles.secondaryActionText, { color: colors.primary }]}>
                          Mark as read
                        </Text>
                      </TouchableOpacity>
                    ) : null
                  )}
                </View>
              </View>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const StatusRow: React.FC<{
  label: string;
  value: string;
  ok: boolean;
  colors: ReturnType<typeof getThemeColors>;
}> = ({ label, value, ok, colors }) => (
  <View style={styles.statusRowItem}>
    <Text style={[styles.statusLabel, { color: colors.textSecondary }]}>{label}</Text>
    <Text style={[styles.statusValue, { color: ok ? '#10B981' : '#D97706' }]}>{value}</Text>
  </View>
);

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    borderBottomWidth: 1,
  },
  headerBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: {
    alignItems: 'center',
  },
  headerTitle: {
    ...theme.typography.title,
    fontSize: 17,
  },
  headerSubtitle: {
    fontSize: 11,
    marginTop: 1,
  },
  scrollContent: {
    padding: theme.spacing.lg,
    paddingBottom: 48,
    gap: theme.spacing.md,
  },
  statusCard: {
    borderRadius: theme.borderRadius.xl,
    borderWidth: 1,
    padding: theme.spacing.lg,
    gap: theme.spacing.md,
  },
  statusHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  statusBadgeIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  statusSub: {
    fontSize: 12,
    marginTop: 2,
  },
  statusGrid: {
    gap: 6,
  },
  statusRowItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statusLabel: {
    fontSize: 12,
    fontWeight: '500',
  },
  statusValue: {
    fontSize: 12,
    fontWeight: '700',
  },
  enableBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#5B5FEF',
    paddingVertical: 11,
    borderRadius: theme.borderRadius.md,
  },
  enableBtnText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
  filterRowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  filterPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterPillText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  markAllBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  markAllText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  emptyCard: {
    borderRadius: theme.borderRadius.xl,
    borderWidth: 1,
    padding: theme.spacing.xxl,
    alignItems: 'center',
    gap: 10,
    marginTop: 8,
  },
  emptyIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  emptyBody: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  notifCard: {
    borderRadius: theme.borderRadius.xl,
    borderWidth: 1,
    padding: theme.spacing.md,
    gap: 10,
  },
  notifCardUnread: {
    borderWidth: 1.5,
  },
  notifTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  notifIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifTextCol: {
    flex: 1,
  },
  notifTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  unreadDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  notifTitle: {
    fontSize: 14,
    fontWeight: '700',
    flex: 1,
  },
  notifBody: {
    fontSize: 12.5,
    marginTop: 3,
    lineHeight: 18,
  },
  notifTime: {
    fontSize: 11,
    marginTop: 4,
  },
  deleteIconBtn: {
    padding: 4,
  },
  notifActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginLeft: 50,
  },
  primaryActionBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: theme.borderRadius.md,
  },
  primaryActionText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  secondaryActionBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
  },
  secondaryActionText: {
    fontSize: 12,
    fontWeight: '600',
  },
});

