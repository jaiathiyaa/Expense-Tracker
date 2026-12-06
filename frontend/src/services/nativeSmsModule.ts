import { NativeModules, NativeEventEmitter, Platform } from 'react-native';

export type SmsPermissionStatus = 'granted' | 'denied' | 'never_ask_again' | 'unsupported';

export interface RawIncomingSmsItem {
  id: string;
  sender: string;
  body: string;
  timestamp: number;
  receivedAt?: number;
}

export interface SmsNotificationTapEvent {
  route: string;
  smsId?: string;
}

export interface SmsReliabilityDiagnostics {
  smsPermission: 'granted' | 'denied' | 'unsupported';
  notificationPermission: 'granted' | 'denied' | 'unsupported';
  notificationsEnabled: boolean;
  detectionEnabled: boolean;
  isIgnoringBatteryOptimizations: boolean;
  isBackgroundRestricted: boolean;
  isPowerSaveMode: boolean;
  isMiuiDevice: boolean;
  miuiVersion: string;
  miuiAutostartState: 'allowed' | 'restricted' | 'unknown' | 'not_applicable';
  manufacturer: string;
  model: string;
  androidApiLevel: number;
  pendingQueueCount: number;
  notifiedQueueCount: number;
  syncedQueueCount: number;
}

function getSmsDetectionModule(): any {
  if (Platform.OS !== 'android') return null;
  return (NativeModules as any)?.SmsDetectionModule ?? null;
}

let cachedEmitter: NativeEventEmitter | null = null;
let cachedEmitterModule: any = null;

function getSmsEventEmitter(): NativeEventEmitter | null {
  const mod = getSmsDetectionModule();
  if (!mod) return null;
  if (!cachedEmitter || cachedEmitterModule !== mod) {
    cachedEmitter = new NativeEventEmitter(mod);
    cachedEmitterModule = mod;
  }
  return cachedEmitter;
}

export const nativeSmsModule = {
  /**
   * Checks whether native incoming SMS detection is supported on this platform.
   */
  async isSupported(): Promise<boolean> {
    const mod = getSmsDetectionModule();
    if (!mod) {
      return false;
    }
    try {
      return await mod.isSupported();
    } catch {
      return false;
    }
  },

  /**
   * Checks current runtime permission status for RECEIVE_SMS.
   */
  async checkPermission(): Promise<SmsPermissionStatus> {
    const mod = getSmsDetectionModule();
    if (!mod) {
      return 'unsupported';
    }
    try {
      return (await mod.checkPermission()) as SmsPermissionStatus;
    } catch (err) {
      console.warn('[nativeSmsModule] checkPermission error:', err);
      return 'denied';
    }
  },

  /**
   * Prompts the user for RECEIVE_SMS permission.
   */
  async requestPermission(): Promise<SmsPermissionStatus> {
    const mod = getSmsDetectionModule();
    if (!mod) {
      return 'unsupported';
    }
    try {
      return (await mod.requestPermission()) as SmsPermissionStatus;
    } catch (err) {
      console.warn('[nativeSmsModule] requestPermission error:', err);
      return 'denied';
    }
  },

  /**
   * Opens Android system application settings screen.
   */
  async openAppSettings(): Promise<void> {
    const mod = getSmsDetectionModule();
    if (!mod) return;
    try {
      await mod.openAppSettings();
    } catch (err) {
      console.warn('[nativeSmsModule] openAppSettings error:', err);
    }
  },

  /**
   * Returns whether native auto detection is toggled on in native storage.
   */
  async isDetectionEnabled(): Promise<boolean> {
    const mod = getSmsDetectionModule();
    if (!mod) return false;
    try {
      return await mod.isDetectionEnabled();
    } catch {
      return false;
    }
  },

  /**
   * Synchronizes detection toggle with native receiver.
   */
  async setDetectionEnabled(enabled: boolean): Promise<void> {
    const mod = getSmsDetectionModule();
    if (!mod) return;
    try {
      await mod.setDetectionEnabled(enabled);
    } catch (err) {
      console.warn('[nativeSmsModule] setDetectionEnabled error:', err);
    }
  },

  /**
   * Synchronizes SMS notification preference with native receiver.
   */
  async setNotificationsEnabled(enabled: boolean): Promise<void> {
    const mod = getSmsDetectionModule();
    if (!mod || typeof mod.setNotificationsEnabled !== 'function') return;
    try {
      await mod.setNotificationsEnabled(enabled);
    } catch (err) {
      console.warn('[nativeSmsModule] setNotificationsEnabled error:', err);
    }
  },

  /**
   * Checks notification permission status (Android 13+ POST_NOTIFICATIONS / channel enabled).
   */
  async checkNotificationPermission(): Promise<SmsPermissionStatus> {
    const mod = getSmsDetectionModule();
    if (!mod || typeof mod.checkNotificationPermission !== 'function') {
      return 'unsupported';
    }
    try {
      return (await mod.checkNotificationPermission()) as SmsPermissionStatus;
    } catch (err) {
      console.warn('[nativeSmsModule] checkNotificationPermission error:', err);
      return 'denied';
    }
  },

  /**
   * Requests Android 13+ POST_NOTIFICATIONS runtime permission cleanly (no-op on Android <= 12).
   */
  async requestNotificationPermission(): Promise<SmsPermissionStatus> {
    const mod = getSmsDetectionModule();
    if (!mod || typeof mod.requestNotificationPermission !== 'function') {
      return 'unsupported';
    }
    try {
      return (await mod.requestNotificationPermission()) as SmsPermissionStatus;
    } catch (err) {
      console.warn('[nativeSmsModule] requestNotificationPermission error:', err);
      return 'denied';
    }
  },

  /**
   * Atomically retrieves & clears a pending cold-start or background notification navigation target.
   */
  async consumePendingNotificationRoute(): Promise<SmsNotificationTapEvent | null> {
    const mod = getSmsDetectionModule();
    if (!mod || typeof mod.consumePendingNotificationRoute !== 'function') {
      return null;
    }
    try {
      const res = await mod.consumePendingNotificationRoute();
      return res && typeof res === 'object' ? (res as SmsNotificationTapEvent) : null;
    } catch (err) {
      console.warn('[nativeSmsModule] consumePendingNotificationRoute error:', err);
      return null;
    }
  },

  /**
   * Dismisses active SMS alert notifications once the user has reviewed/confirmed items.
   */
  async cancelSmsNotifications(): Promise<boolean> {
    const mod = getSmsDetectionModule();
    if (!mod || typeof mod.cancelSmsNotifications !== 'function') {
      return false;
    }
    try {
      return Boolean(await mod.cancelSmsNotifications());
    } catch (err) {
      console.warn('[nativeSmsModule] cancelSmsNotifications error:', err);
      return false;
    }
  },

  /**
   * Clears any native pending entry and cancels the tray notification matching a specific clientTxId.
   */
  async cancelSmsNotificationByClientTxId(clientTxId: string): Promise<boolean> {
    if (!clientTxId) return false;
    const mod = getSmsDetectionModule();
    if (!mod || typeof mod.cancelSmsNotificationByClientTxId !== 'function') {
      return false;
    }
    try {
      return Boolean(await mod.cancelSmsNotificationByClientTxId(clientTxId));
    } catch (err) {
      console.warn('[nativeSmsModule] cancelSmsNotificationByClientTxId error:', err);
      return false;
    }
  },

  /**
   * Queries Android/MIUI background SMS reliability telemetry (read-only).
   */
  async getReliabilityDiagnostics(): Promise<SmsReliabilityDiagnostics | null> {
    const mod = getSmsDetectionModule();
    if (!mod || typeof mod.getReliabilityDiagnostics !== 'function') {
      return null;
    }
    try {
      const res = await mod.getReliabilityDiagnostics();
      return res as SmsReliabilityDiagnostics;
    } catch (err) {
      console.warn('[nativeSmsModule] getReliabilityDiagnostics error:', err);
      return null;
    }
  },

  async openMiuiAutostartSettings(): Promise<boolean> {
    const mod = getSmsDetectionModule();
    if (!mod || typeof mod.openMiuiAutostartSettings !== 'function') {
      await this.openAppSettings();
      return false;
    }
    try {
      return Boolean(await mod.openMiuiAutostartSettings());
    } catch (err) {
      console.warn('[nativeSmsModule] openMiuiAutostartSettings error:', err);
      return false;
    }
  },

  async openBatteryOptimizationSettings(): Promise<boolean> {
    const mod = getSmsDetectionModule();
    if (!mod || typeof mod.openBatteryOptimizationSettings !== 'function') {
      await this.openAppSettings();
      return false;
    }
    try {
      return Boolean(await mod.openBatteryOptimizationSettings());
    } catch (err) {
      console.warn('[nativeSmsModule] openBatteryOptimizationSettings error:', err);
      return false;
    }
  },

  async openNotificationSettings(): Promise<boolean> {
    const mod = getSmsDetectionModule();
    if (!mod || typeof mod.openNotificationSettings !== 'function') {
      await this.openAppSettings();
      return false;
    }
    try {
      return Boolean(await mod.openNotificationSettings());
    } catch (err) {
      console.warn('[nativeSmsModule] openNotificationSettings error:', err);
      return false;
    }
  },

  /**
   * Retrieves pending SMS messages buffered in native storage.
   */
  async getPendingIncomingSms(): Promise<RawIncomingSmsItem[]> {
    const mod = getSmsDetectionModule();
    if (!mod) return [];
    try {
      const items = await mod.getPendingIncomingSms();
      return Array.isArray(items) ? items : [];
    } catch (err) {
      console.warn('[nativeSmsModule] getPendingIncomingSms error:', err);
      return [];
    }
  },

  /**
   * Clears drained SMS message IDs from native buffer.
   */
  async clearPendingIncomingSms(ids: string[]): Promise<void> {
    const mod = getSmsDetectionModule();
    if (!mod || typeof mod.clearPendingIncomingSms !== 'function' || ids.length === 0) return;
    try {
      await mod.clearPendingIncomingSms(ids);
    } catch (err) {
      console.warn('[nativeSmsModule] clearPendingIncomingSms error:', err);
    }
  },

  /**
   * Subscribes to real-time incoming SMS events when app is active.
   */
  subscribeToIncomingSms(callback: (sms: RawIncomingSmsItem) => void): () => void {
    const emitter = getSmsEventEmitter();
    if (!emitter) {
      return () => {};
    }
    const subscription = emitter.addListener('onIncomingSms', (event: any) => {
      callback(event as RawIncomingSmsItem);
    });
    return () => {
      subscription.remove();
    };
  },

  /**
   * Subscribes to notification tap navigation events dispatched from MainActivity.
   */
  subscribeToNotificationTap(callback: (event: SmsNotificationTapEvent) => void): () => void {
    const emitter = getSmsEventEmitter();
    if (!emitter) {
      return () => {};
    }
    const subscription = emitter.addListener('onSmsNotificationTap', (event: any) => {
      callback(event as SmsNotificationTapEvent);
    });
    return () => {
      subscription.remove();
    };
  },
};
