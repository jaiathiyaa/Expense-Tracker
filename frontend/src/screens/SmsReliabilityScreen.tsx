import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useSettings } from '../context/SettingsContext';
import { getThemeColors, theme } from '../theme';
import { nativeSmsModule, SmsReliabilityDiagnostics } from '../services/nativeSmsModule';

interface ChecklistStep {
  id: string;
  title: string;
  statusLabel: string;
  statusTone: 'ok' | 'warn' | 'info';
  instructions: string;
  actionLabel: string;
  onAction: () => Promise<unknown> | void;
}

export const SmsReliabilityScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { isDark, autoSmsDetectionEnabled, refreshSmsPermissionStatus } = useSettings();
  const colors = getThemeColors(isDark);

  const [diagnostics, setDiagnostics] = useState<SmsReliabilityDiagnostics | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshDiagnostics = useCallback(async () => {
    setLoading(true);
    try {
      await refreshSmsPermissionStatus();
      const diag = await nativeSmsModule.getReliabilityDiagnostics();
      setDiagnostics(diag);
    } finally {
      setLoading(false);
    }
  }, [refreshSmsPermissionStatus]);

  useEffect(() => {
    refreshDiagnostics();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        refreshDiagnostics();
      }
    });
    return () => sub.remove();
  }, [refreshDiagnostics]);

  const badgeColors = (tone: 'ok' | 'warn' | 'info') => {
    if (tone === 'ok') {
      return {
        bg: isDark ? 'rgba(16, 185, 129, 0.16)' : '#D1FAE5',
        fg: '#10B981',
      };
    }
    if (tone === 'warn') {
      return {
        bg: isDark ? 'rgba(245, 158, 11, 0.18)' : '#FEF3C7',
        fg: '#D97706',
      };
    }
    return {
      bg: isDark ? 'rgba(59, 130, 246, 0.18)' : '#DBEAFE',
      fg: '#3B82F6',
    };
  };

  const steps: ChecklistStep[] = diagnostics
    ? [
        {
          id: 'sms_perm',
          title: '1. SMS Reception Permission (RECEIVE_SMS)',
          statusLabel: diagnostics.smsPermission === 'granted' ? 'Granted' : 'Action Required',
          statusTone: diagnostics.smsPermission === 'granted' ? 'ok' : 'warn',
          instructions:
            'Required for Android to deliver incoming bank SMS broadcasts directly to the native SQLite receiver even when the app UI is closed.',
          actionLabel: 'Open App Permissions',
          onAction: () => nativeSmsModule.openAppSettings(),
        },
        ...(diagnostics.isMiuiDevice
          ? [
              {
                id: 'miui_autostart',
                title: '2. MIUI Autostart Permission',
                statusLabel:
                  diagnostics.miuiAutostartState === 'allowed'
                    ? 'Allowed'
                    : diagnostics.miuiAutostartState === 'restricted'
                    ? 'Blocked by MIUI'
                    : 'Verify in Settings',
                statusTone:
                  diagnostics.miuiAutostartState === 'allowed'
                    ? ('ok' as const)
                    : diagnostics.miuiAutostartState === 'restricted'
                    ? ('warn' as const)
                    : ('info' as const),
                instructions:
                  'On Xiaomi / Redmi MIUI phones, enable Autostart for Expense Tracker so the OS allows SMS_RECEIVED broadcasts to wake the native receiver after swiping the app from Recents or rebooting.',
                actionLabel: 'Open MIUI Autostart',
                onAction: () => nativeSmsModule.openMiuiAutostartSettings(),
              },
            ]
          : []),
        {
          id: 'battery_opt',
          title: diagnostics.isMiuiDevice
            ? '3. Battery Saver -> No Restrictions'
            : '2. Unrestricted Battery Usage',
          statusLabel:
            diagnostics.isIgnoringBatteryOptimizations && !diagnostics.isBackgroundRestricted
              ? 'Unrestricted'
              : 'Restricted / Optimized',
          statusTone:
            diagnostics.isIgnoringBatteryOptimizations && !diagnostics.isBackgroundRestricted
              ? 'ok'
              : 'warn',
          instructions: diagnostics.isMiuiDevice
            ? 'Open Battery Saver settings and select "No restrictions" so MIUI does not delay WorkManager or background broadcast handling when locked.'
            : 'Allow unrestricted battery usage and ensure Background restriction is disabled in App Info > Battery.',
          actionLabel: 'Open Battery Settings',
          onAction: () => nativeSmsModule.openBatteryOptimizationSettings(),
        },
        {
          id: 'notifications',
          title: diagnostics.isMiuiDevice ? '4. Instant Transaction Notifications' : '3. Notifications',
          statusLabel:
            diagnostics.notificationsEnabled && diagnostics.notificationPermission === 'granted'
              ? 'Enabled'
              : 'Disabled / Blocked',
          statusTone:
            diagnostics.notificationsEnabled && diagnostics.notificationPermission === 'granted'
              ? 'ok'
              : 'warn',
          instructions:
            'Keep channel "Detected Bank Transactions" enabled (floating/lock-screen allowed) so debit & credit alerts appear immediately when the app is closed.',
          actionLabel: 'Open Notification Settings',
          onAction: () => nativeSmsModule.openNotificationSettings(),
        },
      ]
    : [];

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top', 'left', 'right']}>
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={[styles.backBtn, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Background SMS Reliability</Text>
        <TouchableOpacity
          onPress={refreshDiagnostics}
          style={[styles.backBtn, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}
          accessibilityRole="button"
          accessibilityLabel="Refresh diagnostics"
        >
          <Ionicons name="refresh" size={18} color={colors.textPrimary} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={[styles.infoCard, { backgroundColor: colors.surface, borderColor: colors.border }, theme.shadows.soft]}>
          <View style={styles.infoTitleRow}>
            <Ionicons name="shield-checkmark" size={22} color={theme.colors.primary} />
            <Text style={[styles.infoTitle, { color: colors.textPrimary }]}>
              Native SQLite + WorkManager Pipeline
            </Text>
          </View>
          <Text style={[styles.infoBody, { color: colors.textSecondary }]}>
            Incoming bank SMS are processed on Android natively via BroadcastReceiver + durable SQLite + WorkManager without needing the React Native UI running. On Xiaomi / MIUI or aggressive battery-saving ROMs, user approval in system settings is still required so broadcasts are delivered reliably.
          </Text>
          {diagnostics ? (
            <View style={[styles.metaStrip, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
              <Text style={[styles.metaText, { color: colors.textSecondary }]}>
                Device: {diagnostics.manufacturer} {diagnostics.model} (API {diagnostics.androidApiLevel}
                {diagnostics.miuiVersion ? `, MIUI ${diagnostics.miuiVersion}` : ''})
              </Text>
              <Text style={[styles.metaText, { color: colors.textSecondary }]}>
                Auto-Detect Toggle: {autoSmsDetectionEnabled && diagnostics.detectionEnabled ? 'Enabled' : 'Disabled'} | Native Queue: {diagnostics.pendingQueueCount + diagnostics.notifiedQueueCount} pending
              </Text>
            </View>
          ) : null}
        </View>

        {Platform.OS !== 'android' ? (
          <View style={[styles.infoCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.infoTitle, { color: colors.textPrimary }]}>Android Only Feature</Text>
            <Text style={[styles.infoBody, { color: colors.textSecondary }]}>
              Background SMS diagnostics apply strictly to Android devices.
            </Text>
          </View>
        ) : loading && !diagnostics ? (
          <ActivityIndicator size="large" color={theme.colors.primary} style={{ marginTop: 24 }} />
        ) : (
          steps.map((step) => {
            const palette = badgeColors(step.statusTone);
            return (
              <View
                key={step.id}
                style={[styles.stepCard, { backgroundColor: colors.surface, borderColor: colors.border }, theme.shadows.soft]}
              >
                <View style={styles.stepHeader}>
                  <Text style={[styles.stepTitle, { color: colors.textPrimary }]}>{step.title}</Text>
                  <View style={[styles.badge, { backgroundColor: palette.bg }]}>
                    <Text style={[styles.badgeText, { color: palette.fg }]}>{step.statusLabel}</Text>
                  </View>
                </View>
                <Text style={[styles.stepBody, { color: colors.textSecondary }]}>{step.instructions}</Text>
                <TouchableOpacity
                  style={styles.actionBtn}
                  onPress={() => step.onAction()}
                  activeOpacity={0.8}
                >
                  <Ionicons name="open-outline" size={16} color="#FFFFFF" />
                  <Text style={styles.actionBtnText}>{step.actionLabel}</Text>
                </TouchableOpacity>
              </View>
            );
          })
        )}

        <View style={[styles.noteCard, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
          <Ionicons name="information-circle-outline" size={18} color={colors.textSecondary} />
          <Text style={[styles.noteText, { color: colors.textSecondary }]}>
            Note: Using Android Settings "Force stop" intentionally puts any app into a stopped state where Android blocks broadcasts until manually reopened. Swiping from Recents does not force-stop when Autostart is enabled.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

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
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    ...theme.typography.title,
    fontSize: 17,
  },
  content: {
    padding: theme.spacing.lg,
    paddingBottom: 40,
    gap: theme.spacing.md,
  },
  infoCard: {
    borderRadius: theme.borderRadius.xl,
    borderWidth: 1,
    padding: theme.spacing.lg,
  },
  infoTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  infoTitle: {
    ...theme.typography.subtitle,
    fontSize: 15,
    fontWeight: '700',
  },
  infoBody: {
    ...theme.typography.caption,
    lineHeight: 19,
  },
  metaStrip: {
    marginTop: 12,
    padding: 10,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    gap: 4,
  },
  metaText: {
    fontSize: 12,
    fontWeight: '500',
  },
  stepCard: {
    borderRadius: theme.borderRadius.xl,
    borderWidth: 1,
    padding: theme.spacing.lg,
  },
  stepHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  stepTitle: {
    fontSize: 14,
    fontWeight: '700',
    flex: 1,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  stepBody: {
    ...theme.typography.caption,
    lineHeight: 18,
    marginBottom: 12,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: theme.colors.primary,
    paddingVertical: 10,
    borderRadius: theme.borderRadius.md,
  },
  actionBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  noteCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderRadius: theme.borderRadius.lg,
    borderWidth: 1,
    padding: theme.spacing.md,
  },
  noteText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
});
