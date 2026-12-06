import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import {
  CurrencyInfo,
  SUPPORTED_CURRENCIES,
  setActiveCurrencyCode,
  formatCurrency,
} from '../utils/formatters';
import { applyThemeMode } from '../theme';
import { settingsStorage } from '../services/settingsStorage';
import { transactionService } from '../services/transactionService';
import { nativeSmsModule, SmsPermissionStatus } from '../services/nativeSmsModule';
import { autoSmsService } from '../services/autoSmsService';
import { nativeExportModule } from '../services/nativeExportModule';
import { notificationCenterService } from '../services/notificationCenterService';
import { useAuth } from './AuthContext';
import { Platform, Alert, Appearance, AppState } from 'react-native';

interface SettingsContextType {
  currency: string;
  currencyInfo: CurrencyInfo;
  setCurrency: (code: string) => Promise<void>;
  appearance: 'light' | 'dark' | 'system';
  isDark: boolean;
  setAppearance: (mode: 'light' | 'dark' | 'system') => Promise<void>;
  notificationsEnabled: boolean;
  setNotificationsEnabled: (enabled: boolean) => Promise<void>;
  autoSmsDetectionEnabled: boolean;
  smsPermissionStatus: SmsPermissionStatus;
  unconfirmedSmsCount: number;
  unreadNotificationCount: number;
  refreshUnconfirmedCount: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
  toggleAutoSmsDetection: (enable: boolean) => Promise<boolean>;
  refreshSmsPermissionStatus: () => Promise<void>;
  openSmsAppSettings: () => Promise<void>;
  formatAmount: (amount: number, showSign?: boolean) => string;
  exportTransactions: () => Promise<{ success: boolean; rowCount?: number; destination?: string }>;
  isExporting: boolean;
}

const SettingsContext = createContext<SettingsContextType | undefined>(undefined);

export const SettingsProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { token, user } = useAuth();
  const [currency, setCurrencyState] = useState<string>('INR');
  const [appearance, setAppearanceState] = useState<'light' | 'dark' | 'system'>('light');
  const [systemColorScheme, setSystemColorScheme] = useState<'light' | 'dark'>(
    Appearance.getColorScheme() === 'dark' ? 'dark' : 'light'
  );
  const [notificationsEnabled, setNotificationsEnabledState] = useState<boolean>(true);
  const [autoSmsDetectionEnabled, setAutoSmsDetectionEnabledState] = useState<boolean>(false);
  const [smsPermissionStatus, setSmsPermissionStatus] = useState<SmsPermissionStatus>('denied');
  const [unconfirmedSmsCount, setUnconfirmedSmsCount] = useState<number>(0);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState<number>(0);
  const [isExporting, setIsExporting] = useState<boolean>(false);

  const isDark =
    appearance === 'dark' || (appearance === 'system' && systemColorScheme === 'dark');

  // Apply theme mode whenever isDark changes
  useEffect(() => {
    applyThemeMode(isDark ? 'dark' : 'light');
  }, [isDark]);

  // Listen to system color scheme changes
  useEffect(() => {
    const subscription = Appearance.addChangeListener(({ colorScheme }) => {
      setSystemColorScheme(colorScheme === 'dark' ? 'dark' : 'light');
    });
    return () => subscription.remove();
  }, []);

  const refreshUnreadNotifications = async () => {
    if (user?.id) {
      try {
        const unread = await notificationCenterService.getUnreadCount(user.id);
        setUnreadNotificationCount(unread);
      } catch (err) {
        console.warn('Failed to load unread notification count:', err);
      }
    } else {
      setUnreadNotificationCount(0);
    }
  };

  const refreshNotifications = async () => {
    if (!user?.id) {
      setUnreadNotificationCount(0);
      return;
    }
    try {
      await notificationCenterService.syncAll(user.id, autoSmsDetectionEnabled);
      await refreshUnreadNotifications();
    } catch (err) {
      console.warn('Failed to sync Notification Center:', err);
    }
  };

  // Update AutoSmsService session whenever user or token changes
  useEffect(() => {
    autoSmsService.init(user?.id || null, token);
    refreshUnconfirmedCount();
    refreshNotifications();
  }, [user?.id, token]);

  const refreshUnconfirmedCount = async () => {
    if (user?.id) {
      try {
        const items = await autoSmsService.getUnconfirmedTransactions();
        setUnconfirmedSmsCount(items.length);
      } catch (err) {
        console.warn('Failed to load unconfirmed SMS count:', err);
      }
    } else {
      setUnconfirmedSmsCount(0);
    }
  };

  // Subscribe to unconfirmed SMS & notification center changes
  useEffect(() => {
    const unsubscribeSms = autoSmsService.subscribe(() => {
      refreshUnconfirmedCount();
      if (user?.id) {
        notificationCenterService.syncPendingSmsNotifications(user.id).then(refreshUnreadNotifications).catch(() => {});
      }
    });
    const unsubscribeNotif = notificationCenterService.subscribe(() => {
      refreshUnreadNotifications();
    });
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && user?.id) {
        refreshUnconfirmedCount();
        refreshNotifications();
      }
    });
    return () => {
      unsubscribeSms();
      unsubscribeNotif();
      appStateSub.remove();
    };
  }, [user?.id, autoSmsDetectionEnabled]);

  const refreshSmsPermissionStatus = async () => {
    const status = await nativeSmsModule.checkPermission();
    setSmsPermissionStatus(status);
  };

  // Load persisted settings on mount
  useEffect(() => {
    const loadSettings = async () => {
      try {
        const storedCurrency = await settingsStorage.getCurrency();
        if (SUPPORTED_CURRENCIES[storedCurrency]) {
          setCurrencyState(storedCurrency);
          setActiveCurrencyCode(storedCurrency);
        }

        const storedAppearance = await settingsStorage.getAppearance();
        setAppearanceState(storedAppearance);

        const storedNotifications = await settingsStorage.getNotificationsEnabled();
        setNotificationsEnabledState(storedNotifications);

        const storedAutoSms = await settingsStorage.getAutoSmsDetectionEnabled();
        setAutoSmsDetectionEnabledState(storedAutoSms);

        const permStatus = await nativeSmsModule.checkPermission();
        setSmsPermissionStatus(permStatus);

        // Sync with native layer
        await nativeSmsModule.setNotificationsEnabled(storedNotifications);
        await nativeSmsModule.setDetectionEnabled(storedAutoSms && permStatus === 'granted');
      } catch (err) {
        console.warn('Failed to load initial settings:', err);
      }
    };

    loadSettings();
  }, []);

  const setCurrency = async (code: string) => {
    if (SUPPORTED_CURRENCIES[code]) {
      setCurrencyState(code);
      setActiveCurrencyCode(code);
      await settingsStorage.saveCurrency(code);
    }
  };

  const setAppearance = async (mode: 'light' | 'dark' | 'system') => {
    setAppearanceState(mode);
    await settingsStorage.saveAppearance(mode);
  };

  const setNotificationsEnabled = async (enabled: boolean) => {
    setNotificationsEnabledState(enabled);
    await settingsStorage.saveNotificationsEnabled(enabled);
    await nativeSmsModule.setNotificationsEnabled(enabled);
    if (enabled) {
      await nativeSmsModule.requestNotificationPermission();
    }
  };

  const toggleAutoSmsDetection = async (enable: boolean): Promise<boolean> => {
    if (enable) {
      // User is enabling automatic detection: check or request permission
      let permStatus = await nativeSmsModule.checkPermission();

      if (permStatus !== 'granted') {
        permStatus = await nativeSmsModule.requestPermission();
        setSmsPermissionStatus(permStatus);
      }

      if (permStatus === 'granted') {
        setAutoSmsDetectionEnabledState(true);
        await settingsStorage.saveAutoSmsDetectionEnabled(true);
        await nativeSmsModule.setNotificationsEnabled(notificationsEnabled);
        await nativeSmsModule.setDetectionEnabled(true);
        if (notificationsEnabled) {
          await nativeSmsModule.requestNotificationPermission();
        }
        // Opportunistically drain any pending messages
        await autoSmsService.drainPendingNativeSms();
        return true;
      } else {
        setAutoSmsDetectionEnabledState(false);
        await settingsStorage.saveAutoSmsDetectionEnabled(false);
        await nativeSmsModule.setDetectionEnabled(false);
        return false;
      }
    } else {
      // User is disabling automatic detection
      setAutoSmsDetectionEnabledState(false);
      await settingsStorage.saveAutoSmsDetectionEnabled(false);
      await nativeSmsModule.setDetectionEnabled(false);
      return true;
    }
  };

  const openSmsAppSettings = async () => {
    await nativeSmsModule.openAppSettings();
  };

  const formatAmount = (amount: number, showSign: boolean = false): string => {
    return formatCurrency(amount, showSign, currency);
  };

  const exportTransactions = async (): Promise<{ success: boolean; rowCount?: number; destination?: string }> => {
    if (!token) {
      throw new Error('Authentication required to export transactions.');
    }

    try {
      setIsExporting(true);
      const csvText = await transactionService.exportTransactionsCsv(token);
      const lines = csvText.trim().split('\n');
      const rowCount = Math.max(0, lines.length - 1);

      if (rowCount === 0) {
        return { success: true, rowCount: 0, destination: '' };
      }

      const saveResult = await nativeExportModule.saveCsvToDownloads(csvText);

      return {
        success: true,
        rowCount,
        destination: saveResult.destination,
      };
    } catch (err: any) {
      console.error('Error during transaction export:', err);
      throw err;
    } finally {
      setIsExporting(false);
    }
  };

  const currencyInfo = SUPPORTED_CURRENCIES[currency] || SUPPORTED_CURRENCIES.INR;

  return (
    <SettingsContext.Provider
      value={{
        currency,
        currencyInfo,
        setCurrency,
        appearance,
        isDark,
        setAppearance,
        notificationsEnabled,
        setNotificationsEnabled,
        autoSmsDetectionEnabled,
        smsPermissionStatus,
        unconfirmedSmsCount,
        unreadNotificationCount,
        refreshUnconfirmedCount,
        refreshNotifications,
        toggleAutoSmsDetection,
        refreshSmsPermissionStatus,
        openSmsAppSettings,
        formatAmount,
        exportTransactions,
        isExporting,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
};

export const useSettings = (): SettingsContextType => {
  const context = useContext(SettingsContext);
  if (!context) {
    throw new Error('useSettings must be used within a SettingsProvider');
  }
  return context;
};

