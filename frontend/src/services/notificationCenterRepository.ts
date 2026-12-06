import { offlineStorage } from './offlineStorage';

export type NotificationCategoryType = 'SMS_DETECTION' | 'PERMISSION' | 'GENERAL';
export type NotificationActionType =
  | 'REVIEW_SMS'
  | 'OPEN_SMS_RELIABILITY'
  | 'OPEN_SMS_DETECT'
  | 'OPEN_SETTINGS'
  | 'NONE';

export interface AppNotificationRecord {
  id: string;
  userId: string;
  type: NotificationCategoryType;
  title: string;
  body: string;
  createdAt: string;
  isRead: boolean;
  isDeleted?: boolean;
  relatedSmsId?: string | null;
  actionType?: NotificationActionType | null;
  actionPayload?: string | null;
  dedupeKey: string;
}

export type NotificationFilterCategory = 'ALL' | NotificationCategoryType;

// In-memory fallback map scoped by `${userId}::${dedupeKey}` when SQLite is unavailable
const memoryNotifications = new Map<string, AppNotificationRecord>();

function mapRow(row: any): AppNotificationRecord {
  return {
    id: row.id,
    userId: row.userId,
    type: row.type as NotificationCategoryType,
    title: row.title,
    body: row.body,
    createdAt: row.createdAt,
    isRead: Boolean(row.isRead),
    isDeleted: Boolean(row.isDeleted),
    relatedSmsId: row.relatedSmsId ?? null,
    actionType: (row.actionType as NotificationActionType) ?? null,
    actionPayload: row.actionPayload ?? null,
    dedupeKey: row.dedupeKey,
  };
}

export const notificationCenterRepository = {
  /**
   * Inserts a notification transactionally if its (userId, dedupeKey) has not already been created.
   * Existing records preserve their current read/deleted status cleanly to guarantee idempotency.
   */
  async upsertNotification(
    input: Omit<AppNotificationRecord, 'id' | 'isRead' | 'isDeleted'> & {
      id?: string;
      isRead?: boolean;
    }
  ): Promise<{ inserted: boolean; record: AppNotificationRecord }> {
    const db = await offlineStorage.getDatabase();
    const recordId =
      input.id || `notif_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    if (!db) {
      const key = `${input.userId}::${input.dedupeKey}`;
      const existing = memoryNotifications.get(key);
      if (existing) {
        return { inserted: false, record: { ...existing } };
      }
      const created: AppNotificationRecord = {
        id: recordId,
        userId: input.userId,
        type: input.type,
        title: input.title,
        body: input.body,
        createdAt: input.createdAt,
        isRead: Boolean(input.isRead),
        isDeleted: false,
        relatedSmsId: input.relatedSmsId ?? null,
        actionType: input.actionType ?? 'NONE',
        actionPayload: input.actionPayload ?? null,
        dedupeKey: input.dedupeKey,
      };
      memoryNotifications.set(key, created);
      return { inserted: true, record: { ...created } };
    }

    try {
      let existingRow: any = null;
      await db.runAsync(
        `INSERT OR IGNORE INTO app_notifications
         (id, userId, type, title, body, createdAt, isRead, isDeleted, relatedSmsId, actionType, actionPayload, dedupeKey)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?);`,
        [
          recordId,
          input.userId,
          input.type,
          input.title,
          input.body,
          input.createdAt,
          input.isRead ? 1 : 0,
          input.relatedSmsId ?? null,
          input.actionType ?? 'NONE',
          input.actionPayload ?? null,
          input.dedupeKey,
        ]
      );
      existingRow = await db.getFirstAsync<any>(
        `SELECT * FROM app_notifications WHERE userId = ? AND dedupeKey = ? LIMIT 1;`,
        [input.userId, input.dedupeKey]
      );
      const record = existingRow
        ? mapRow(existingRow)
        : {
            id: recordId,
            userId: input.userId,
            type: input.type,
            title: input.title,
            body: input.body,
            createdAt: input.createdAt,
            isRead: Boolean(input.isRead),
            isDeleted: false,
            relatedSmsId: input.relatedSmsId ?? null,
            actionType: input.actionType ?? 'NONE',
            actionPayload: input.actionPayload ?? null,
            dedupeKey: input.dedupeKey,
          };
      return {
        inserted: record.id === recordId,
        record,
      };
    } catch (err) {
      console.error('[notificationCenterRepository] upsertNotification failed:', err);
      throw err;
    }
  },

  async getNotifications(
    userId: string,
    category: NotificationFilterCategory = 'ALL'
  ): Promise<AppNotificationRecord[]> {
    if (!userId) return [];
    const db = await offlineStorage.getDatabase();

    if (!db) {
      return Array.from(memoryNotifications.values())
        .filter(
          (n) =>
            n.userId === userId &&
            !n.isDeleted &&
            (category === 'ALL' || n.type === category)
        )
        .map((n) => ({ ...n }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }

    try {
      const rows =
        category === 'ALL'
          ? await db.getAllAsync<any>(
              `SELECT * FROM app_notifications WHERE userId = ? AND isDeleted = 0 ORDER BY createdAt DESC;`,
              [userId]
            )
          : await db.getAllAsync<any>(
              `SELECT * FROM app_notifications WHERE userId = ? AND type = ? AND isDeleted = 0 ORDER BY createdAt DESC;`,
              [userId, category]
            );
      return rows.map(mapRow);
    } catch (err) {
      console.error('[notificationCenterRepository] getNotifications failed:', err);
      return [];
    }
  },

  async getUnreadCount(userId: string): Promise<number> {
    if (!userId) return 0;
    const db = await offlineStorage.getDatabase();

    if (!db) {
      let count = 0;
      for (const n of memoryNotifications.values()) {
        if (n.userId === userId && !n.isDeleted && !n.isRead) {
          count++;
        }
      }
      return count;
    }

    try {
      const row = await db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) as count FROM app_notifications WHERE userId = ? AND isDeleted = 0 AND isRead = 0;`,
        [userId]
      );
      return row?.count ?? 0;
    } catch (err) {
      console.error('[notificationCenterRepository] getUnreadCount failed:', err);
      return 0;
    }
  },

  async markAsRead(userId: string, notificationId: string): Promise<void> {
    if (!userId || !notificationId) return;
    const db = await offlineStorage.getDatabase();

    if (!db) {
      for (const [key, item] of memoryNotifications.entries()) {
        if (item.userId === userId && item.id === notificationId) {
          memoryNotifications.set(key, { ...item, isRead: true });
        }
      }
      return;
    }

    await db.runAsync(
      `UPDATE app_notifications SET isRead = 1 WHERE userId = ? AND id = ?;`,
      [userId, notificationId]
    );
  },

  async markByRelatedSmsIdAsRead(userId: string, relatedSmsId: string): Promise<void> {
    if (!userId || !relatedSmsId) return;
    const db = await offlineStorage.getDatabase();

    if (!db) {
      for (const [key, item] of memoryNotifications.entries()) {
        if (item.userId === userId && item.relatedSmsId === relatedSmsId) {
          memoryNotifications.set(key, { ...item, isRead: true });
        }
      }
      return;
    }

    await db.runAsync(
      `UPDATE app_notifications SET isRead = 1 WHERE userId = ? AND relatedSmsId = ?;`,
      [userId, relatedSmsId]
    );
  },

  async deleteByRelatedSmsId(userId: string, relatedSmsId: string): Promise<void> {
    if (!userId || !relatedSmsId) return;
    const db = await offlineStorage.getDatabase();

    if (!db) {
      for (const [key, item] of memoryNotifications.entries()) {
        if (item.userId === userId && item.relatedSmsId === relatedSmsId) {
          memoryNotifications.set(key, { ...item, isDeleted: true, isRead: true });
        }
      }
      return;
    }

    await db.runAsync(
      `UPDATE app_notifications SET isDeleted = 1, isRead = 1 WHERE userId = ? AND relatedSmsId = ?;`,
      [userId, relatedSmsId]
    );
  },

  async markAllAsRead(
    userId: string,
    category: NotificationFilterCategory = 'ALL'
  ): Promise<void> {
    if (!userId) return;
    const db = await offlineStorage.getDatabase();

    if (!db) {
      for (const [key, item] of memoryNotifications.entries()) {
        if (
          item.userId === userId &&
          !item.isDeleted &&
          (category === 'ALL' || item.type === category)
        ) {
          memoryNotifications.set(key, { ...item, isRead: true });
        }
      }
      return;
    }

    if (category === 'ALL') {
      await db.runAsync(
        `UPDATE app_notifications SET isRead = 1 WHERE userId = ? AND isDeleted = 0;`,
        [userId]
      );
    } else {
      await db.runAsync(
        `UPDATE app_notifications SET isRead = 1 WHERE userId = ? AND type = ? AND isDeleted = 0;`,
        [userId, category]
      );
    }
  },

  async deleteNotification(userId: string, notificationId: string): Promise<void> {
    if (!userId || !notificationId) return;
    const db = await offlineStorage.getDatabase();

    if (!db) {
      for (const [key, item] of memoryNotifications.entries()) {
        if (item.userId === userId && item.id === notificationId) {
          // Soft-delete preserves dedupeKey so dismissed/deleted SMS alert never duplicates on next sync
          memoryNotifications.set(key, { ...item, isDeleted: true, isRead: true });
        }
      }
      return;
    }

    await db.runAsync(
      `UPDATE app_notifications SET isDeleted = 1, isRead = 1 WHERE userId = ? AND id = ?;`,
      [userId, notificationId]
    );
  },

  async removeByDedupeKey(userId: string, dedupeKey: string): Promise<void> {
    if (!userId || !dedupeKey) return;
    const db = await offlineStorage.getDatabase();

    if (!db) {
      memoryNotifications.delete(`${userId}::${dedupeKey}`);
      return;
    }

    await db.runAsync(
      `DELETE FROM app_notifications WHERE userId = ? AND dedupeKey = ?;`,
      [userId, dedupeKey]
    );
  },

  async clearAll(
    userId: string,
    category: NotificationFilterCategory = 'ALL'
  ): Promise<void> {
    if (!userId) return;
    const db = await offlineStorage.getDatabase();

    if (!db) {
      for (const [key, item] of memoryNotifications.entries()) {
        if (item.userId === userId && (category === 'ALL' || item.type === category)) {
          memoryNotifications.set(key, { ...item, isDeleted: true, isRead: true });
        }
      }
      return;
    }

    if (category === 'ALL') {
      await db.runAsync(
        `UPDATE app_notifications SET isDeleted = 1, isRead = 1 WHERE userId = ?;`,
        [userId]
      );
    } else {
      await db.runAsync(
        `UPDATE app_notifications SET isDeleted = 1, isRead = 1 WHERE userId = ? AND type = ?;`,
        [userId, category]
      );
    }
  },

  async resetForTests(): Promise<void> {
    memoryNotifications.clear();
  },
};

