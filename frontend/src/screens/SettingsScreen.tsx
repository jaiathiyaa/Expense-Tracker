import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Switch,
  ActivityIndicator,
  Alert,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { theme } from '../theme';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { CurrencyPickerModal } from '../components/settings/CurrencyPickerModal';
import { ChangePasswordModal } from '../components/settings/ChangePasswordModal';
import { DeleteAccountModal } from '../components/settings/DeleteAccountModal';
import { DataPrivacyModal } from '../components/settings/DataPrivacyModal';
import { SmsPrivacyModal } from '../components/settings/SmsPrivacyModal';

export const SettingsScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { logout } = useAuth();
  const {
    currencyInfo,
    appearance,
    isDark,
    setAppearance,
    notificationsEnabled,
    setNotificationsEnabled,
    autoSmsDetectionEnabled,
    smsPermissionStatus,
    unconfirmedSmsCount,
    refreshUnconfirmedCount,
    toggleAutoSmsDetection,
    openSmsAppSettings,
    exportTransactions,
    isExporting,
  } = useSettings();

  // Modals state
  const [currencyModalVisible, setCurrencyModalVisible] = useState(false);
  const [changePasswordModalVisible, setChangePasswordModalVisible] = useState(false);
  const [deleteAccountModalVisible, setDeleteAccountModalVisible] = useState(false);
  const [privacyModalVisible, setPrivacyModalVisible] = useState(false);
  const [smsPrivacyModalVisible, setSmsPrivacyModalVisible] = useState(false);

  // Export status feedback
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      refreshUnconfirmedCount();
    }, [refreshUnconfirmedCount])
  );

  const handleExport = async () => {
    setExportNotice(null);
    setExportError(null);
    try {
      const result = await exportTransactions();
      const count = result.rowCount !== undefined ? result.rowCount : 0;
      if (count === 0) {
        const emptyMsg = 'You do not have any recorded transactions to export yet.';
        setExportNotice(emptyMsg);
        if (Platform.OS !== 'web') {
          Alert.alert('No Transactions', emptyMsg);
        }
        return;
      }
      const destination = result.destination || 'Downloads folder';
      const msg = `Successfully exported ${count} transaction${count === 1 ? '' : 's'} to ${destination}.`;
      setExportNotice(msg);
      if (Platform.OS !== 'web') {
        Alert.alert('Export Complete', msg);
      }
    } catch (err: any) {
      const msg = err.message || 'Failed to export transactions.';
      setExportError(msg);
      if (Platform.OS !== 'web') {
        Alert.alert('Export Failed', msg);
      }
    }
  };

  const handleLogout = () => {
    if (Platform.OS === 'web') {
      const confirmed = window.confirm('Are you sure you want to log out?');
      if (confirmed) {
        logout();
      }
      return;
    }

    Alert.alert(
      'Log Out',
      'Are you sure you want to log out of your account?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Log Out',
          style: 'destructive',
          onPress: logout,
        },
      ]
    );
  };

  return (
    <SafeAreaView
      style={[styles.safeArea, isDark && styles.safeAreaDark]}
      edges={['top', 'left', 'right']}
    >
      {/* Top Header */}
      <View style={[styles.topHeader, isDark && styles.topHeaderDark]}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backButton}
          accessibilityRole="button"
          accessibilityLabel="Go back to profile"
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons
            name="arrow-back"
            size={24}
            color={isDark ? '#F8FAFC' : theme.colors.textPrimary}
          />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, isDark && styles.headerTitleDark]}>Settings</Text>
        <View style={styles.placeholder} />
      </View>

      <ScrollView
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}
      >
        {/* GROUP 1: PREFERENCES */}
        <Text style={[styles.groupHeader, isDark && styles.groupHeaderDark]}>Preferences</Text>
        <View style={[styles.cardGroup, isDark ? styles.cardGroupDark : theme.shadows.soft]}>
          {/* Currency Preference */}
          <TouchableOpacity
            style={styles.rowItem}
            activeOpacity={0.7}
            onPress={() => setCurrencyModalVisible(true)}
            accessibilityRole="button"
            accessibilityLabel={`Currency preference, currently ${currencyInfo.name}`}
          >
            <View style={[styles.iconBadge, { backgroundColor: isDark ? '#1E1B4B' : theme.colors.primaryLight }]}>
              <Ionicons name="cash-outline" size={20} color={isDark ? '#818CF8' : theme.colors.primary} />
            </View>
            <View style={styles.rowContent}>
              <Text style={[styles.rowTitle, isDark && styles.rowTitleDark]}>Display Currency</Text>
              <Text style={[styles.rowSubtitle, isDark && styles.rowSubtitleDark]}>{currencyInfo.name}</Text>
            </View>
            <View style={styles.rowTrailing}>
              <Text style={styles.currencyCodeBadge}>{currencyInfo.code}</Text>
              <Ionicons name="chevron-forward" size={18} color={isDark ? '#64748B' : theme.colors.textMuted} />
            </View>
          </TouchableOpacity>

          <View style={[styles.divider, isDark && styles.dividerDark]} />

          {/* Appearance Preference */}
          <View style={styles.rowItem}>
            <View style={[styles.iconBadge, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}>
              <Ionicons
                name={isDark ? 'moon' : 'sunny'}
                size={20}
                color={isDark ? '#F59E0B' : '#475569'}
              />
            </View>
            <View style={styles.rowContent}>
              <Text style={[styles.rowTitle, isDark && styles.rowTitleDark]}>Theme & Appearance</Text>
              <Text style={[styles.rowSubtitle, isDark && styles.rowSubtitleDark]}>
                {appearance === 'system'
                  ? `System (${isDark ? 'Dark Mode' : 'Light Mode'})`
                  : appearance === 'dark'
                  ? 'Dark Midnight theme active'
                  : 'Light Cool-Grey theme active'}
              </Text>
            </View>
          </View>

          {/* Theme selector chips */}
          <View style={styles.themeChipsRow}>
            {(['light', 'dark', 'system'] as const).map((mode) => {
              const isSelected = appearance === mode;
              const label =
                mode === 'light' ? 'Light' : mode === 'dark' ? 'Dark' : 'System';
              const iconName =
                mode === 'light'
                  ? 'sunny-outline'
                  : mode === 'dark'
                  ? 'moon-outline'
                  : 'phone-portrait-outline';

              return (
                <TouchableOpacity
                  key={mode}
                  style={[
                    styles.themeChip,
                    isDark && styles.themeChipDark,
                    isSelected && (isDark ? styles.themeChipSelectedDark : styles.themeChipSelected),
                  ]}
                  onPress={() => setAppearance(mode)}
                  activeOpacity={0.7}
                >
                  <Ionicons
                    name={iconName}
                    size={15}
                    color={
                      isSelected
                        ? (isDark ? '#A5B4FC' : theme.colors.primary)
                        : (isDark ? '#94A3B8' : theme.colors.textSecondary)
                    }
                  />
                  <Text
                    style={[
                      styles.themeChipText,
                      isDark && styles.themeChipTextDark,
                      isSelected && (isDark ? styles.themeChipTextSelectedDark : styles.themeChipTextSelected),
                    ]}
                  >
                    {label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={[styles.divider, isDark && styles.dividerDark]} />

          {/* Notifications Preference */}
          <View style={styles.rowItem}>
            <View style={[styles.iconBadge, { backgroundColor: isDark ? '#451A03' : '#FEF3C7' }]}>
              <Ionicons name="notifications-outline" size={20} color={isDark ? '#FBBF24' : '#D97706'} />
            </View>
            <View style={styles.rowContent}>
              <Text style={[styles.rowTitle, isDark && styles.rowTitleDark]}>Notifications & Reminders</Text>
              <Text style={[styles.rowSubtitle, isDark && styles.rowSubtitleDark]}>Daily expense logging prompt</Text>
            </View>
            <Switch
              value={notificationsEnabled}
              onValueChange={setNotificationsEnabled}
              trackColor={{ false: isDark ? '#334155' : theme.colors.border, true: theme.colors.primary }}
              thumbColor={Platform.OS === 'android' ? '#FFFFFF' : undefined}
            />
          </View>
        </View>

        {/* GROUP: AUTOMATIC BANK SMS DETECTION */}
        <Text style={[styles.groupHeader, isDark && styles.groupHeaderDark]}>Smart Detection</Text>
        <View style={[styles.cardGroup, isDark ? styles.cardGroupDark : theme.shadows.soft]}>
          <View style={styles.rowItem}>
            <View style={[styles.iconBadge, { backgroundColor: isDark ? '#1E1B4B' : theme.colors.primaryLight }]}>
              <Ionicons name="chatbubble-ellipses-outline" size={20} color={theme.colors.primary} />
            </View>
            <View style={styles.rowContent}>
              <Text style={[styles.rowTitle, isDark && styles.rowTitleDark]}>Automatic Bank SMS Detection</Text>
              <Text style={[styles.rowSubtitle, isDark && styles.rowSubtitleDark]}>
                {autoSmsDetectionEnabled
                  ? smsPermissionStatus === 'granted'
                    ? 'Active (Zero-upload local processing)'
                    : 'Permission needed to detect incoming SMS'
                  : 'Detect debit/credit alerts as they arrive'}
              </Text>
            </View>
            <Switch
              value={autoSmsDetectionEnabled && smsPermissionStatus === 'granted'}
              onValueChange={async (value) => {
                const success = await toggleAutoSmsDetection(value);
                if (value && !success) {
                  Alert.alert(
                    'SMS Permission Required',
                    'To automatically detect incoming bank transaction alerts, Expense Tracker requires SMS reception permission. All processing happens 100% locally on your phone.',
                    [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Open Settings', onPress: openSmsAppSettings },
                    ]
                  );
                }
              }}
              trackColor={{ false: isDark ? '#334155' : theme.colors.border, true: theme.colors.primary }}
              thumbColor={Platform.OS === 'android' ? '#FFFFFF' : undefined}
            />
          </View>

          {/* Unconfirmed Detected SMS Badge */}
          {unconfirmedSmsCount > 0 ? (
            <>
              <View style={[styles.divider, isDark && styles.dividerDark]} />
              <TouchableOpacity
                style={[styles.rowItem, { backgroundColor: isDark ? '#1E293B' : '#EFF6FF' }]}
                activeOpacity={0.8}
                onPress={() => navigation.navigate('SmsImport')}
              >
                <View style={[styles.iconBadge, { backgroundColor: '#3B82F6' }]}>
                  <Ionicons name="flash" size={18} color="#FFFFFF" />
                </View>
                <View style={styles.rowContent}>
                  <Text style={[styles.rowTitle, { color: '#2563EB', fontWeight: '700' }]}>
                    {unconfirmedSmsCount} New Transaction{unconfirmedSmsCount === 1 ? '' : 's'} Detected
                  </Text>
                  <Text style={[styles.rowSubtitle, isDark && styles.rowSubtitleDark]}>Tap to review and confirm import</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#2563EB" />
              </TouchableOpacity>
            </>
          ) : null}

          {/* Blocked Permission Warning */}
          {autoSmsDetectionEnabled && smsPermissionStatus !== 'granted' ? (
            <>
              <View style={[styles.divider, isDark && styles.dividerDark]} />
              <TouchableOpacity
                style={[styles.rowItem, { backgroundColor: isDark ? '#451A03' : '#FEF3C7' }]}
                activeOpacity={0.8}
                onPress={openSmsAppSettings}
              >
                <View style={[styles.iconBadge, { backgroundColor: '#F59E0B' }]}>
                  <Ionicons name="alert-circle" size={18} color="#FFFFFF" />
                </View>
                <View style={styles.rowContent}>
                  <Text style={[styles.rowTitle, { color: '#B45309', fontWeight: '700' }]}>
                    Permission Blocked
                  </Text>
                  <Text style={[styles.rowSubtitle, isDark && styles.rowSubtitleDark]}>Tap to grant SMS permission in Android Settings</Text>
                </View>
                <Ionicons name="open-outline" size={18} color="#B45309" />
              </TouchableOpacity>
            </>
          ) : null}

          <View style={[styles.divider, isDark && styles.dividerDark]} />

          {/* Background Reliability & MIUI Battery Setup Guide */}
          <TouchableOpacity
            style={styles.rowItem}
            activeOpacity={0.7}
            onPress={() => navigation.navigate('SmsReliability')}
            accessibilityRole="button"
            accessibilityLabel="Background SMS Reliability Setup"
          >
            <View style={[styles.iconBadge, { backgroundColor: isDark ? '#1E3A8A' : '#DBEAFE' }]}>
              <Ionicons name="battery-charging-outline" size={18} color="#2563EB" />
            </View>
            <View style={styles.rowContent}>
              <Text style={[styles.rowTitle, isDark && styles.rowTitleDark]}>Background SMS Reliability</Text>
              <Text style={[styles.rowSubtitle, isDark && styles.rowSubtitleDark]}>Autostart, Battery Saver & MIUI setup checklist</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={isDark ? '#64748B' : theme.colors.textMuted} />
          </TouchableOpacity>

          <View style={[styles.divider, isDark && styles.dividerDark]} />

          {/* Privacy & How it works */}
          <TouchableOpacity
            style={styles.rowItem}
            activeOpacity={0.7}
            onPress={() => setSmsPrivacyModalVisible(true)}
          >
            <View style={[styles.iconBadge, { backgroundColor: isDark ? '#064E3B' : '#D1FAE5' }]}>
              <Ionicons name="shield-checkmark-outline" size={18} color="#059669" />
            </View>
            <View style={styles.rowContent}>
              <Text style={[styles.rowTitle, isDark && styles.rowTitleDark]}>SMS Privacy & Control</Text>
              <Text style={[styles.rowSubtitle, isDark && styles.rowSubtitleDark]}>Local parsing only, zero cloud upload, manual confirmation</Text>
            </View>
            <Ionicons name="information-circle-outline" size={18} color={isDark ? '#64748B' : theme.colors.textMuted} />
          </TouchableOpacity>
        </View>

        {/* GROUP 2: SECURITY */}
        <Text style={[styles.groupHeader, isDark && styles.groupHeaderDark]}>Security</Text>
        <View style={[styles.cardGroup, isDark ? styles.cardGroupDark : theme.shadows.soft]}>
          {/* Change Password */}
          <TouchableOpacity
            style={styles.rowItem}
            activeOpacity={0.7}
            onPress={() => setChangePasswordModalVisible(true)}
            accessibilityRole="button"
            accessibilityLabel="Change Password"
          >
            <View style={[styles.iconBadge, { backgroundColor: isDark ? '#2E1065' : '#EDE9FE' }]}>
              <Ionicons name="key-outline" size={20} color="#7C3AED" />
            </View>
            <View style={styles.rowContent}>
              <Text style={[styles.rowTitle, isDark && styles.rowTitleDark]}>Change Password</Text>
              <Text style={[styles.rowSubtitle, isDark && styles.rowSubtitleDark]}>Update your sign-in password</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={isDark ? '#64748B' : theme.colors.textMuted} />
          </TouchableOpacity>

          <View style={[styles.divider, isDark && styles.dividerDark]} />

          {/* Session Security */}
          <View style={styles.rowItem}>
            <View style={[styles.iconBadge, { backgroundColor: isDark ? '#064E3B' : '#D1FAE5' }]}>
              <Ionicons name="shield-checkmark-outline" size={20} color="#059669" />
            </View>
            <View style={styles.rowContent}>
              <Text style={[styles.rowTitle, isDark && styles.rowTitleDark]}>Session Security</Text>
              <Text style={[styles.rowSubtitle, isDark && styles.rowSubtitleDark]}>24h encrypted JWT bearer session</Text>
            </View>
            <View style={styles.secureBadge}>
              <Text style={styles.secureBadgeText}>Active</Text>
            </View>
          </View>

          <View style={[styles.divider, isDark && styles.dividerDark]} />

          {/* Storage Security */}
          <View style={styles.rowItem}>
            <View style={[styles.iconBadge, { backgroundColor: isDark ? '#082F49' : '#E0F2FE' }]}>
              <Ionicons name="lock-closed-outline" size={20} color="#0284C7" />
            </View>
            <View style={styles.rowContent}>
              <Text style={[styles.rowTitle, isDark && styles.rowTitleDark]}>Key Storage</Text>
              <Text style={[styles.rowSubtitle, isDark && styles.rowSubtitleDark]}>
                {Platform.OS === 'web' ? 'Encrypted Browser Storage' : 'Hardware SecureStore'}
              </Text>
            </View>
          </View>
        </View>

        {/* GROUP 3: DATA & PRIVACY */}
        <Text style={[styles.groupHeader, isDark && styles.groupHeaderDark]}>Data & Privacy</Text>
        <View style={[styles.cardGroup, isDark ? styles.cardGroupDark : theme.shadows.soft]}>
          {/* Export Transactions */}
          <TouchableOpacity
            style={styles.rowItem}
            activeOpacity={0.7}
            onPress={handleExport}
            disabled={isExporting}
            accessibilityRole="button"
            accessibilityLabel="Export my transactions to CSV"
          >
            <View style={[styles.iconBadge, { backgroundColor: isDark ? '#064E3B' : '#DCFCE7' }]}>
              {isExporting ? (
                <ActivityIndicator size="small" color="#16A34A" />
              ) : (
                <Ionicons name="download-outline" size={20} color="#16A34A" />
              )}
            </View>
            <View style={styles.rowContent}>
              <Text style={[styles.rowTitle, isDark && styles.rowTitleDark]}>Export My Transactions</Text>
              <Text style={[styles.rowSubtitle, isDark && styles.rowSubtitleDark]}>Download full history as CSV</Text>
            </View>
            <View style={styles.exportActionBadge}>
              <Text style={styles.exportActionText}>
                {isExporting ? 'Exporting...' : 'CSV'}
              </Text>
            </View>
          </TouchableOpacity>

          {/* Export notice or error */}
          {exportNotice ? (
            <View style={styles.exportNoticeBox}>
              <Ionicons name="checkmark-circle" size={16} color="#16A34A" />
              <Text style={styles.exportNoticeText}>{exportNotice}</Text>
            </View>
          ) : null}

          {exportError ? (
            <View style={styles.exportErrorBox}>
              <Ionicons name="alert-circle" size={16} color={theme.colors.error} />
              <Text style={styles.exportErrorText}>{exportError}</Text>
            </View>
          ) : null}

          <View style={[styles.divider, isDark && styles.dividerDark]} />

          {/* Privacy Information */}
          <TouchableOpacity
            style={styles.rowItem}
            activeOpacity={0.7}
            onPress={() => setPrivacyModalVisible(true)}
            accessibilityRole="button"
            accessibilityLabel="Privacy policy and data handling explanation"
          >
            <View style={[styles.iconBadge, { backgroundColor: isDark ? '#3B0764' : '#F3E8FF' }]}>
              <Ionicons name="document-text-outline" size={20} color="#9333EA" />
            </View>
            <View style={styles.rowContent}>
              <Text style={[styles.rowTitle, isDark && styles.rowTitleDark]}>Data & Privacy Policy</Text>
              <Text style={[styles.rowSubtitle, isDark && styles.rowSubtitleDark]}>Read our data protection practices</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={isDark ? '#64748B' : theme.colors.textMuted} />
          </TouchableOpacity>
        </View>

        {/* GROUP 4: ACCOUNT ACTIONS */}
        <Text style={[styles.groupHeader, isDark && styles.groupHeaderDark]}>Account Actions</Text>
        <View style={[styles.cardGroup, isDark ? styles.cardGroupDark : theme.shadows.soft]}>
          {/* About & Version */}
          <View style={styles.rowItem}>
            <View style={[styles.iconBadge, { backgroundColor: isDark ? '#1E293B' : '#F8FAFC' }]}>
              <Ionicons name="information-circle-outline" size={20} color={isDark ? '#94A3B8' : '#64748B'} />
            </View>
            <View style={styles.rowContent}>
              <Text style={[styles.rowTitle, isDark && styles.rowTitleDark]}>About Expense Tracker</Text>
              <Text style={[styles.rowSubtitle, isDark && styles.rowSubtitleDark]}>Phase 6 Production Build</Text>
            </View>
            <Text style={[styles.versionBadge, isDark && styles.versionBadgeDark]}>v1.0.0</Text>
          </View>

          <View style={[styles.divider, isDark && styles.dividerDark]} />

          {/* Log Out */}
          <TouchableOpacity
            style={styles.rowItem}
            activeOpacity={0.7}
            onPress={handleLogout}
            accessibilityRole="button"
            accessibilityLabel="Log out of account"
          >
            <View style={[styles.iconBadge, { backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : '#FEE2E2' }]}>
              <Ionicons name="log-out-outline" size={20} color={isDark ? '#F87171' : theme.colors.error} />
            </View>
            <View style={styles.rowContent}>
              <Text style={[styles.rowTitle, { color: isDark ? '#F87171' : theme.colors.error }]}>Log Out</Text>
              <Text style={[styles.rowSubtitle, isDark && styles.rowSubtitleDark]}>Clear session and sign out</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={isDark ? '#64748B' : theme.colors.textMuted} />
          </TouchableOpacity>

          <View style={[styles.divider, isDark && styles.dividerDark]} />

          {/* Delete Account */}
          <TouchableOpacity
            style={styles.rowItem}
            activeOpacity={0.7}
            onPress={() => setDeleteAccountModalVisible(true)}
            accessibilityRole="button"
            accessibilityLabel="Delete account and erase all data"
          >
            <View style={[styles.iconBadge, { backgroundColor: theme.colors.errorLight }]}>
              <Ionicons name="trash-outline" size={20} color={theme.colors.error} />
            </View>
            <View style={styles.rowContent}>
              <Text style={[styles.rowTitle, { color: theme.colors.error }]}>Delete Account</Text>
              <Text style={[styles.rowSubtitle, isDark && styles.rowSubtitleDark]}>Permanently erase account and data</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={theme.colors.error} />
          </TouchableOpacity>
        </View>

        {/* Footer info */}
        <Text style={[styles.footerNote, isDark && styles.footerNoteDark]}>
          Expense Tracker • Built with React Native & Expo SDK 57
        </Text>
      </ScrollView>

      {/* Modals */}
      <CurrencyPickerModal
        visible={currencyModalVisible}
        onClose={() => setCurrencyModalVisible(false)}
      />

      <ChangePasswordModal
        visible={changePasswordModalVisible}
        onClose={() => setChangePasswordModalVisible(false)}
      />

      <DeleteAccountModal
        visible={deleteAccountModalVisible}
        onClose={() => setDeleteAccountModalVisible(false)}
      />

      <DataPrivacyModal
        visible={privacyModalVisible}
        onClose={() => setPrivacyModalVisible(false)}
      />

      <SmsPrivacyModal
        visible={smsPrivacyModalVisible}
        onClose={() => setSmsPrivacyModalVisible(false)}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
  },
  backButton: {
    padding: theme.spacing.xs,
  },
  headerTitle: {
    ...theme.typography.title,
    fontSize: 18,
    color: theme.colors.textPrimary,
  },
  placeholder: {
    width: 32,
  },
  container: {
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.lg,
    paddingBottom: 40,
  },
  groupHeader: {
    ...theme.typography.caption,
    textTransform: 'uppercase',
    color: theme.colors.textSecondary,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginBottom: theme.spacing.sm,
    marginLeft: theme.spacing.xs,
    marginTop: theme.spacing.md,
  },
  cardGroup: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.xl,
    borderWidth: 1,
    borderColor: theme.colors.border,
    overflow: 'hidden',
    marginBottom: theme.spacing.md,
  },
  rowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing.md + 2,
    paddingHorizontal: theme.spacing.lg,
  },
  iconBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: theme.spacing.md,
  },
  rowContent: {
    flex: 1,
  },
  rowTitle: {
    ...theme.typography.bodyBold,
    color: theme.colors.textPrimary,
  },
  rowSubtitle: {
    ...theme.typography.caption,
    color: theme.colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  rowTrailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
  currencyCodeBadge: {
    ...theme.typography.caption,
    fontWeight: '700',
    color: theme.colors.primary,
    backgroundColor: theme.colors.primaryLight,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 2,
    borderRadius: theme.borderRadius.sm,
  },
  themeChipsRow: {
    flexDirection: 'row',
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
    gap: theme.spacing.sm,
  },
  themeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  themeChipSelected: {
    backgroundColor: theme.colors.primaryLight,
    borderColor: theme.colors.primary,
  },
  themeChipText: {
    ...theme.typography.caption,
    color: theme.colors.textSecondary,
    fontWeight: '600',
  },
  themeChipTextSelected: {
    color: theme.colors.primary,
    fontWeight: '700',
  },
  secureBadge: {
    backgroundColor: '#D1FAE5',
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 2,
    borderRadius: theme.borderRadius.sm,
  },
  secureBadgeText: {
    ...theme.typography.caption,
    color: '#065F46',
    fontWeight: '700',
    fontSize: 11,
  },
  exportActionBadge: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 2,
    borderRadius: theme.borderRadius.sm,
  },
  exportActionText: {
    ...theme.typography.caption,
    color: '#15803D',
    fontWeight: '700',
    fontSize: 11,
  },
  exportNoticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    backgroundColor: '#F0FDF4',
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.sm,
    borderTopWidth: 1,
    borderTopColor: '#BBF7D0',
  },
  exportNoticeText: {
    ...theme.typography.caption,
    color: '#166534',
    fontSize: 12,
  },
  exportErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    backgroundColor: '#FEF2F2',
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.sm,
    borderTopWidth: 1,
    borderTopColor: '#FECACA',
  },
  exportErrorText: {
    ...theme.typography.caption,
    color: '#991B1B',
    fontSize: 12,
  },
  versionBadge: {
    ...theme.typography.caption,
    color: theme.colors.textMuted,
    fontWeight: '600',
  },
  divider: {
    height: 1,
    backgroundColor: theme.colors.surfaceSubtle,
    marginLeft: 66,
  },
  footerNote: {
    ...theme.typography.caption,
    color: theme.colors.textMuted,
    textAlign: 'center',
    marginTop: theme.spacing.lg,
    fontSize: 11,
  },
  safeAreaDark: {
    backgroundColor: '#0B0F19',
  },
  topHeaderDark: {
    backgroundColor: '#151C2C',
    borderBottomColor: '#283548',
  },
  headerTitleDark: {
    color: '#F8FAFC',
  },
  groupHeaderDark: {
    color: '#94A3B8',
  },
  cardGroupDark: {
    backgroundColor: '#151C2C',
    borderColor: '#283548',
  },
  rowTitleDark: {
    color: '#F8FAFC',
  },
  rowSubtitleDark: {
    color: '#94A3B8',
  },
  dividerDark: {
    backgroundColor: '#283548',
  },
  themeChipDark: {
    backgroundColor: '#1E293B',
    borderColor: '#334155',
  },
  themeChipSelectedDark: {
    backgroundColor: '#312E81',
    borderColor: '#6366F1',
  },
  themeChipTextDark: {
    color: '#94A3B8',
  },
  themeChipTextSelectedDark: {
    color: '#A5B4FC',
  },
  versionBadgeDark: {
    color: '#64748B',
  },
  footerNoteDark: {
    color: '#64748B',
  },
});
