import { AppState, AppStateStatus } from 'react-native';
import { nativeSmsModule, RawIncomingSmsItem } from './nativeSmsModule';
import { formatLocalDateYYYYMMDD, parseSingleSms } from './smsParserService';
import { offlineStorage, UnconfirmedSmsRecord } from './offlineStorage';
import { offlineTransactionService } from './offlineTransactionService';
import { notificationCenterService } from './notificationCenterService';

type AutoSmsListener = () => void;

export function resolveValidSmsTimestamp(
  item: Pick<RawIncomingSmsItem, 'receivedAt' | 'timestamp'>,
  fallbackNow: number = Date.now()
): number {
  const candidates = [item?.receivedAt, item?.timestamp];
  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0) {
      return Math.floor(candidate);
    }
  }
  return fallbackNow;
}

function generateDedupeKey(userId: string, refNumber?: string, sender?: string, amount?: number, date?: string): string {
  if (refNumber && refNumber.trim().length >= 4) {
    const cleanRef = refNumber.replace(/[^a-zA-Z0-9]/g, '_');
    return `sms_${userId}_${cleanRef}`;
  }
  // Fallback hash when refNumber is absent: sender + amount + local calendar date
  const cleanSender = (sender || 'bank').replace(/[^a-zA-Z0-9]/g, '');
  const cleanAmount = (amount || 0).toFixed(2).replace('.', '_');
  const fallbackDate = formatLocalDateYYYYMMDD(new Date());
  const datePrefix = date && /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 10) : fallbackDate;
  const cleanDate = datePrefix.replace(/-/g, '');
  return `sms_${userId}_${cleanSender}_${cleanAmount}_${cleanDate}`;
}

class AutoSmsService {
  private activeUserId: string | null = null;
  private activeToken: string | null = null;
  private isInitialized: boolean = false;
  private drainPromise: Promise<void> | null = null;
  private listeners: Set<AutoSmsListener> = new Set();
  private appStateSubscription: any = null;
  private smsEventUnsubscribe: (() => void) | null = null;

  /**
   * Initializes real-time listener and AppState drain.
   */
  init(userId: string | null, token: string | null) {
    this.activeUserId = userId;
    this.activeToken = token;

    if (this.isInitialized) {
      if (userId && token) {
        this.drainPendingNativeSms();
      }
      return;
    }

    this.isInitialized = true;

    // 1. Subscribe to real-time events when app is active
    this.smsEventUnsubscribe = nativeSmsModule.subscribeToIncomingSms(async (item) => {
      if (!this.activeUserId) return;
      await this.processRawIncomingSms(item);
      if (item?.id) {
        await nativeSmsModule.clearPendingIncomingSms([item.id]);
      }
    });

    // 2. Subscribe to AppState changes (when returning from background or unlocked)
    this.appStateSubscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active' && this.activeUserId) {
        this.drainPendingNativeSms();
      }
    });

    // Initial drain
    if (this.activeUserId) {
      this.drainPendingNativeSms();
    }
  }

  /**
   * Updates authentication credentials.
   */
  setSession(userId: string | null, token: string | null) {
    this.activeUserId = userId;
    this.activeToken = token;
    if (userId) {
      this.drainPendingNativeSms();
    }
    this.notify();
  }

  /**
   * Subscribes UI components to unconfirmed SMS changes.
   */
  subscribe(listener: AutoSmsListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.listeners.forEach((listener) => {
      try {
        listener();
      } catch (err) {
        console.error('[AutoSmsService] Listener error:', err);
      }
    });
  }

  /**
   * Drains buffered SMS messages from native storage.
   */
  async drainPendingNativeSms() {
    if (!this.activeUserId) return;
    if (this.drainPromise) return this.drainPromise;

    this.drainPromise = (async () => {
      try {
        const pendingItems = await nativeSmsModule.getPendingIncomingSms();
        if (!pendingItems || pendingItems.length === 0) return;

        const processedIds: string[] = [];

        for (const item of pendingItems) {
          await this.processRawIncomingSms(item);
          processedIds.push(item.id);
        }

        if (processedIds.length > 0) {
          await nativeSmsModule.clearPendingIncomingSms(processedIds);
        }
      } catch (err) {
        console.warn('[AutoSmsService] Failed to drain pending native SMS:', err);
      } finally {
        this.drainPromise = null;
      }
    })();

    return this.drainPromise;
  }

  /**
   * Processes an incoming raw SMS item:
   * 1. Parses with enhanced smsParserService.
   * 2. Checks validity (ignores OTPs, balance queries, failed transactions).
   * 3. Checks deduplication (clientTxId in unconfirmed, pending, or cached).
   * 4. Persists to unconfirmed_sms_transactions in SQLite.
   */
  private async processRawIncomingSms(item: RawIncomingSmsItem): Promise<boolean> {
    const userId = this.activeUserId;
    if (!userId) {
      // User is not logged in; message remains buffered in native storage
      return false;
    }

    try {
      const receivedAt = resolveValidSmsTimestamp(item);
      const parsed = parseSingleSms(item.body, item.sender, receivedAt);
      if (!parsed.isValid) {
        // Redacted debug log
        console.log(`[AutoSmsService] SMS ignored: ${parsed.parseError || 'Invalid transaction'}`);
        return false;
      }

      // Generate stable deduplication key using calendar date + ref
      const clientTxId = generateDedupeKey(
        userId,
        parsed.referenceNumber,
        item.sender,
        parsed.amount,
        parsed.date
      );

      // Check deduplication
      const alreadyExists = await offlineStorage.isTransactionRecorded(userId, clientTxId);
      if (alreadyExists) {
        console.log(`[AutoSmsService] Duplicate detected for clientTxId ${clientTxId}, skipping.`);
        return false;
      }

      const fullIsoTimestamp = parsed.dateTime || new Date(receivedAt).toISOString();
      const unconfirmedRecord: UnconfirmedSmsRecord = {
        id: `unconf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        clientTxId,
        userId,
        rawText: parsed.rawText,
        title: parsed.title,
        amount: parsed.amount,
        type: parsed.type,
        category: parsed.category,
        date: fullIsoTimestamp,
        accountHint: parsed.accountHint || null,
        referenceNumber: parsed.referenceNumber || null,
        sender: item.sender || null,
        confidence: parsed.confidence,
        createdAt: new Date(receivedAt).toISOString(),
        receivedAt,
      };

      await offlineStorage.saveUnconfirmedSmsTransaction(unconfirmedRecord);
      this.notify();
      return true;
    } catch (err) {
      console.error('[AutoSmsService] Error processing incoming SMS:', err);
      return false;
    }
  }

  /**
   * Retrieves pending unconfirmed SMS transactions for active user.
   */
  async getUnconfirmedTransactions(): Promise<UnconfirmedSmsRecord[]> {
    if (!this.activeUserId) return [];
    return offlineStorage.getUnconfirmedSmsTransactions(this.activeUserId);
  }

  /**
   * Confirms and imports an unconfirmed detected transaction.
   * Transfers from unconfirmed queue to pending offline/sync queue!
   */
  async confirmTransaction(
    unconfirmedId: string,
    overrides?: {
      title?: string;
      amount?: number;
      type?: 'EXPENSE' | 'INCOME';
      category?: string;
      date?: string;
    }
  ): Promise<boolean> {
    if (!this.activeUserId || !this.activeToken) return false;

    const items = await this.getUnconfirmedTransactions();
    const target = items.find((i) => i.id === unconfirmedId);
    if (!target) return false;

    try {
      const description = `Auto-detected via SMS [${target.accountHint || target.sender || 'Bank'}] ${
        target.referenceNumber ? `Ref: ${target.referenceNumber}` : ''
      }`.trim();

      await offlineTransactionService.createTransaction(this.activeToken, this.activeUserId, {
        clientTxId: target.clientTxId,
        title: (overrides?.title || target.title).trim(),
        amount: overrides?.amount || target.amount,
        type: overrides?.type || target.type,
        category: overrides?.category || target.category || undefined,
        date: overrides?.date || target.date,
        description,
      });

      // Remove from unconfirmed review list (scoped to activeUserId)
      await offlineStorage.deleteUnconfirmedSmsTransaction(unconfirmedId, this.activeUserId);
      await notificationCenterService.markSmsNotificationRead(this.activeUserId, unconfirmedId);
      if (target.clientTxId) {
        nativeSmsModule.cancelSmsNotificationByClientTxId(target.clientTxId).catch(() => {});
      }
      const remaining = await this.getUnconfirmedTransactions();
      if (remaining.length === 0) {
        nativeSmsModule.cancelSmsNotifications().catch(() => {});
      }
      this.notify();
      return true;
    } catch (err) {
      console.error('[AutoSmsService] Failed to confirm transaction:', err);
      throw err;
    }
  }

  /**
   * Removes an already-imported unconfirmed SMS draft from the review queue
   * without marking its clientTxId as dismissed.
   */
  async completeImportedTransaction(unconfirmedId: string): Promise<void> {
    const userId = this.activeUserId;
    if (!userId || !unconfirmedId) return;
    const items = await this.getUnconfirmedTransactions();
    const target = items.find((i) => i.id === unconfirmedId);

    await offlineStorage.deleteUnconfirmedSmsTransaction(unconfirmedId, userId);
    await notificationCenterService.markSmsNotificationRead(userId, unconfirmedId);
    if (target?.clientTxId) {
      nativeSmsModule.cancelSmsNotificationByClientTxId(target.clientTxId).catch(() => {});
    }
    const remaining = await this.getUnconfirmedTransactions();
    if (remaining.length === 0) {
      nativeSmsModule.cancelSmsNotifications().catch(() => {});
    }
    this.notify();
  }

  /**
   * Permanently discards an unconfirmed detected transaction without importing,
   * records a per-user dismissal tombstone so it cannot be re-imported,
   * and clears stale Notification Center / Android tray notifications.
   */
  async discardTransaction(unconfirmedId: string): Promise<void> {
    const userId = this.activeUserId;
    if (!userId || !unconfirmedId) return;

    const items = await this.getUnconfirmedTransactions();
    const target = items.find((i) => i.id === unconfirmedId);

    await offlineStorage.deleteUnconfirmedSmsTransaction(unconfirmedId, userId);
    if (target?.clientTxId) {
      await offlineStorage.markSmsClientTxDismissed(userId, target.clientTxId);
      nativeSmsModule.cancelSmsNotificationByClientTxId(target.clientTxId).catch(() => {});
    }
    await notificationCenterService.removeSmsNotification(userId, unconfirmedId);
    const remaining = await this.getUnconfirmedTransactions();
    if (remaining.length === 0) {
      nativeSmsModule.cancelSmsNotifications().catch(() => {});
    }
    this.notify();
  }

  /**
   * Clears all unconfirmed detected transactions for active user.
   */
  async clearAll(): Promise<void> {
    if (!this.activeUserId) return;
    await offlineStorage.clearAllUnconfirmedSms(this.activeUserId);
    nativeSmsModule.cancelSmsNotifications().catch(() => {});
    this.notify();
  }
}

export const autoSmsService = new AutoSmsService();
