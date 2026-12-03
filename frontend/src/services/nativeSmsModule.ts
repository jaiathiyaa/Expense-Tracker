import { NativeModules, NativeEventEmitter, Platform } from 'react-native';

export type SmsPermissionStatus = 'granted' | 'denied' | 'never_ask_again' | 'unsupported';

export interface RawIncomingSmsItem {
  id: string;
  sender: string;
  body: string;
  timestamp: number;
}

const { SmsDetectionModule } = NativeModules;

const isAndroid = Platform.OS === 'android';

let eventEmitter: NativeEventEmitter | null = null;
if (isAndroid && SmsDetectionModule) {
  eventEmitter = new NativeEventEmitter(SmsDetectionModule);
}

export const nativeSmsModule = {
  /**
   * Checks whether native incoming SMS detection is supported on this platform.
   */
  async isSupported(): Promise<boolean> {
    if (!isAndroid || !SmsDetectionModule) {
      return false;
    }
    try {
      return await SmsDetectionModule.isSupported();
    } catch {
      return false;
    }
  },

  /**
   * Checks current runtime permission status for RECEIVE_SMS.
   */
  async checkPermission(): Promise<SmsPermissionStatus> {
    if (!isAndroid || !SmsDetectionModule) {
      return 'unsupported';
    }
    try {
      return (await SmsDetectionModule.checkPermission()) as SmsPermissionStatus;
    } catch (err) {
      console.warn('[nativeSmsModule] checkPermission error:', err);
      return 'denied';
    }
  },

  /**
   * Prompts the user for RECEIVE_SMS permission.
   */
  async requestPermission(): Promise<SmsPermissionStatus> {
    if (!isAndroid || !SmsDetectionModule) {
      return 'unsupported';
    }
    try {
      return (await SmsDetectionModule.requestPermission()) as SmsPermissionStatus;
    } catch (err) {
      console.warn('[nativeSmsModule] requestPermission error:', err);
      return 'denied';
    }
  },

  /**
   * Opens Android system application settings screen.
   */
  async openAppSettings(): Promise<void> {
    if (!isAndroid || !SmsDetectionModule) return;
    try {
      await SmsDetectionModule.openAppSettings();
    } catch (err) {
      console.warn('[nativeSmsModule] openAppSettings error:', err);
    }
  },

  /**
   * Returns whether native auto detection is toggled on in native storage.
   */
  async isDetectionEnabled(): Promise<boolean> {
    if (!isAndroid || !SmsDetectionModule) return false;
    try {
      return await SmsDetectionModule.isDetectionEnabled();
    } catch {
      return false;
    }
  },

  /**
   * Synchronizes detection toggle with native receiver.
   */
  async setDetectionEnabled(enabled: boolean): Promise<void> {
    if (!isAndroid || !SmsDetectionModule) return;
    try {
      await SmsDetectionModule.setDetectionEnabled(enabled);
    } catch (err) {
      console.warn('[nativeSmsModule] setDetectionEnabled error:', err);
    }
  },

  /**
   * Retrieves pending SMS messages buffered in native storage.
   */
  async getPendingIncomingSms(): Promise<RawIncomingSmsItem[]> {
    if (!isAndroid || !SmsDetectionModule) return [];
    try {
      const items = await SmsDetectionModule.getPendingIncomingSms();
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
    if (!isAndroid || !SmsDetectionModule || ids.length === 0) return;
    try {
      await SmsDetectionModule.clearPendingIncomingSms(ids);
    } catch (err) {
      console.warn('[nativeSmsModule] clearPendingIncomingSms error:', err);
    }
  },

  /**
   * Subscribes to real-time incoming SMS events when app is active.
   */
  subscribeToIncomingSms(callback: (sms: RawIncomingSmsItem) => void): () => void {
    if (!eventEmitter) {
      return () => {};
    }
    const subscription = eventEmitter.addListener('onIncomingSms', (event: any) => {
      callback(event as RawIncomingSmsItem);
    });
    return () => {
      subscription.remove();
    };
  },
};
