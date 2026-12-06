import { Platform } from 'react-native';
import { offlineStorage, UnconfirmedSmsRecord } from './offlineStorage';
import {
  nativeSmsModule,
  SmsReliabilityDiagnostics,
} from './nativeSmsModule';
import {
  AppNotificationRecord,
  NotificationCategoryType,
  NotificationFilterCategory,
  notificationCenterRepository,
} from './notificationCenterRepository';

type NotificationListener = () => void;

export interface PermissionSummary {
  smsPermissionEnabled: boolean;
  notificationPermissionEnabled: boolean;
  batteryUnrestricted: boolean;
  miuiAutostartStatus: 'allowed' | 'restricted' | 'unknown' | 'not_applicable';
  isMiuiDevice: boolean;
  isSetupComplete: boolean;
  isAndroid: boolean;
  diagnostics: SmsReliabilityDiagnostics | null;
}

class NotificationCenterService {
  private listeners: Set<NotificationListener> = new Set();

  subscribe(listener: NotificationListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitChange() {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch (err) {
        console.error('[NotificationCenterService] Listener error:', err);
      }
    }
  }

  /**
   * Builds a clean notification copy for an unconfirmed bank SMS without leaking sensitive data.
   */
  buildSmsNotificationSpec(record: UnconfirmedSmsRecord) {
    const isCredit = record.type === 'INCOME';
    const amountText = Number.isFinite(record.amount)
      ? `₹${record.amount.toLocaleString('en-IN')}`
      : 'Transaction';
    const cleanSource =
      record.title &&
      !['Payment', 'Expense', 'Received Funds', 'Credited / Income'].includes(record.title)
        ? record.title
        : '';

    const title = isCredit ? 'Incoming money detected' : 'New bank transaction detected';
    const body = isCredit
      ? `${amountText} received${cleanSource ? ` from ${cleanSource}` : ''} — Tap Review to confirm`
      : `${amountText} spent${cleanSource ? ` at ${cleanSource}` : ''} — Expense SMS awaiting confirmation`;

    return {
      dedupeKey: `sms_notif_${record.clientTxId || record.id}`,
      title,
      body,
      type: 'SMS_DETECTION' as NotificationCategoryType,
      createdAt: record.date || record.createdAt || new Date().toISOString(),
      relatedSmsId: record.id,
      actionType: 'REVIEW_SMS' as const,
      actionPayload: JSON.stringify({
        smsId: record.id,
        clientTxId: record.clientTxId,
        type: record.type,
        amount: record.amount,
      }),
    };
  }

  /**
   * Synchronizes all unconfirmed bank SMS items into the Notification Center store cleanly.
   * Uses stable dedupeKey so repeated syncs or missed Android tray notifications never duplicate.
   */
  async syncPendingSmsNotifications(userId: string): Promise<number> {
    if (!userId) return 0;
    const pendingSms = await offlineStorage.getUnconfirmedSmsTransactions(userId);
    let insertedCount = 0;

    for (const item of pendingSms) {
      const spec = this.buildSmsNotificationSpec(item);
      const { inserted } = await notificationCenterRepository.upsertNotification({
        userId,
        type: spec.type,
        title: spec.title,
        body: spec.body,
        createdAt: spec.createdAt,
        relatedSmsId: spec.relatedSmsId,
        actionType: spec.actionType,
        actionPayload: spec.actionPayload,
        dedupeKey: spec.dedupeKey,
      });
      if (inserted) {
        insertedCount++;
      }
    }

    if (insertedCount > 0) {
      this.emitChange();
    }
    return insertedCount;
  }

  /**
   * Evaluates live native permission/battery telemetry and keeps PERMISSION alerts accurate.
   */
  async syncPermissionAlerts(
    userId: string,
    autoSmsEnabled: boolean,
    providedDiagnostics?: SmsReliabilityDiagnostics | null
  ): Promise<PermissionSummary> {
    const isAndroid = Platform.OS === 'android';
    const diagnostics =
      providedDiagnostics !== undefined
        ? providedDiagnostics
        : await nativeSmsModule.getReliabilityDiagnostics();

    const smsPermissionEnabled = Boolean(diagnostics && diagnostics.smsPermission === 'granted');
    const notificationPermissionEnabled = Boolean(
      diagnostics &&
        diagnostics.notificationPermission === 'granted' &&
        diagnostics.notificationsEnabled
    );
    const batteryUnrestricted = Boolean(
      diagnostics &&
        diagnostics.isIgnoringBatteryOptimizations &&
        !diagnostics.isBackgroundRestricted
    );
    const isMiuiDevice = Boolean(diagnostics?.isMiuiDevice);
    const miuiAutostartStatus = diagnostics?.miuiAutostartState ?? 'unknown';

    const isSetupComplete =
      Boolean(diagnostics) &&
      smsPermissionEnabled &&
      notificationPermissionEnabled &&
      batteryUnrestricted &&
      (!isMiuiDevice || miuiAutostartStatus === 'allowed');

    if (userId && isAndroid && diagnostics) {
      let changed = false;
      const syncAlert = async (
        conditionActive: boolean,
        dedupeKey: string,
        title: string,
        body: string
      ) => {
        if (conditionActive) {
          const { inserted } = await notificationCenterRepository.upsertNotification({
            userId,
            type: 'PERMISSION',
            title,
            body,
            createdAt: new Date().toISOString(),
            actionType: 'OPEN_SMS_RELIABILITY',
            actionPayload: JSON.stringify({ dedupeKey }),
            dedupeKey,
          });
          if (inserted) changed = true;
        } else {
          await notificationCenterRepository.removeByDedupeKey(userId, dedupeKey);
        }
      };

      await syncAlert(
        !autoSmsEnabled || !diagnostics.detectionEnabled,
        'perm_sms_detection_disabled',
        'SMS detection is disabled',
        'Enable automatic bank SMS detection to catch incoming credit & debit alerts in the background.'
      );
      await syncAlert(
        !smsPermissionEnabled,
        'perm_sms_permission_required',
        'Background detection needs setup',
        'Grant SMS permission so Expense Tracker can detect bank transactions reliably.'
      );
      await syncAlert(
        !notificationPermissionEnabled,
        'perm_notification_required',
        'Notification permission required',
        'Enable app notifications so transaction alerts appear promptly.'
      );
      await syncAlert(
        isMiuiDevice && miuiAutostartStatus === 'restricted',
        'perm_miui_autostart_disabled',
        'MIUI Autostart is disabled',
        'Enable Autostart for Expense Tracker so MIUI does not block SMS alerts after closing Recents.'
      );
      await syncAlert(
        !batteryUnrestricted,
        'perm_battery_restrictions',
        'Battery restrictions detected',
        'Set Battery Saver to No restrictions for uninterrupted SMS detection.'
      );

      if (changed) {
        this.emitChange();
      }
    }

    return {
      smsPermissionEnabled,
      notificationPermissionEnabled,
      batteryUnrestricted,
      miuiAutostartStatus,
      isMiuiDevice,
      isSetupComplete,
      isAndroid,
      diagnostics,
    };
  }

  async syncAll(
    userId: string,
    autoSmsEnabled: boolean,
    providedDiagnostics?: SmsReliabilityDiagnostics | null
  ): Promise<PermissionSummary> {
    await this.syncPendingSmsNotifications(userId);
    const summary = await this.syncPermissionAlerts(
      userId,
      autoSmsEnabled,
      providedDiagnostics
    );
    this.emitChange();
    return summary;
  }

  async addGeneralNotification(
    userId: string,
    params: {
      title: string;
      body: string;
      dedupeKey: string;
      actionType?: 'OPEN_SETTINGS' | 'OPEN_SMS_DETECT' | 'OPEN_SMS_RELIABILITY' | 'NONE';
    }
  ): Promise<AppNotificationRecord> {
    const { record } = await notificationCenterRepository.upsertNotification({
      userId,
      type: 'GENERAL',
      title: params.title,
      body: params.body,
      createdAt: new Date().toISOString(),
      actionType: params.actionType ?? 'NONE',
      dedupeKey: params.dedupeKey,
    });
    this.emitChange();
    return record;
  }

  async getNotifications(
    userId: string,
    category: NotificationFilterCategory = 'ALL'
  ): Promise<AppNotificationRecord[]> {
    return notificationCenterRepository.getNotifications(userId, category);
  }

  async getUnreadCount(userId: string): Promise<number> {
    return notificationCenterRepository.getUnreadCount(userId);
  }

  async markAsRead(userId: string, notificationId: string): Promise<void> {
    await notificationCenterRepository.markAsRead(userId, notificationId);
    this.emitChange();
  }

  async markSmsNotificationRead(userId: string, relatedSmsId: string): Promise<void> {
    await notificationCenterRepository.markByRelatedSmsIdAsRead(userId, relatedSmsId);
    this.emitChange();
  }

  async removeSmsNotification(userId: string, relatedSmsId: string): Promise<void> {
    await notificationCenterRepository.deleteByRelatedSmsId(userId, relatedSmsId);
    this.emitChange();
  }

  async markAllAsRead(
    userId: string,
    category: NotificationFilterCategory = 'ALL'
  ): Promise<void> {
    await notificationCenterRepository.markAllAsRead(userId, category);
    this.emitChange();
  }

  async deleteNotification(userId: string, notificationId: string): Promise<void> {
    await notificationCenterRepository.deleteNotification(userId, notificationId);
    this.emitChange();
  }

  async clearAll(
    userId: string,
    category: NotificationFilterCategory = 'ALL'
  ): Promise<void> {
    await notificationCenterRepository.clearAll(userId, category);
    this.emitChange();
  }
}

export const notificationCenterService = new NotificationCenterService();
export default notificationCenterService;

