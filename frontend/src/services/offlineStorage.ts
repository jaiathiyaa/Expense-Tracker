import { Platform } from 'react-native';
import * as SQLite from 'expo-sqlite';
import { TransactionItem, SyncStatus } from './dashboardService';
import { User } from '../api/types';

export interface PendingTransactionRecord {
  clientTxId: string;
  userId: string;
  title: string;
  amount: number;
  type: 'INCOME' | 'EXPENSE';
  category?: string | null;
  description?: string | null;
  date: string;
  status: SyncStatus;
  createdAt: string;
  lastAttemptedAt?: string | null;
  retryCount: number;
  errorMessage?: string | null;
}

export function generateClientTxId(): string {
  const timestamp = Date.now();
  const randomPart = Math.random().toString(36).substring(2, 10);
  const perfPart = typeof performance !== 'undefined' ? Math.floor(performance.now() * 1000) % 100000 : Math.floor(Math.random() * 100000);
  return `tx_${timestamp}_${perfPart}_${randomPart}`;
}

const DB_NAME = 'expense_tracker.db';

export interface UnconfirmedSmsRecord {
  id: string;
  clientTxId: string;
  userId: string;
  rawText: string;
  title: string;
  amount: number;
  type: 'EXPENSE' | 'INCOME';
  category?: string | null;
  date: string;
  accountHint?: string | null;
  referenceNumber?: string | null;
  sender?: string | null;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  createdAt: string;
  receivedAt?: number | null;
}

// Fallback in-memory/web store if SQLite native module is unavailable (e.g. web browser)
class MemoryStore {
  cachedTransactions: Map<string, TransactionItem> = new Map();
  pendingTransactions: Map<string, PendingTransactionRecord> = new Map();
  unconfirmedSmsTransactions: Map<string, UnconfirmedSmsRecord> = new Map();
  dismissedSmsKeys: Set<string> = new Set();
  cachedProfiles: Map<string, User> = new Map();
  lastActiveUserId: string | null = null;
}

const memoryStore = new MemoryStore();

let sqliteDbInstance: SQLite.SQLiteDatabase | null = null;
let isDbInitialized = false;

async function getDb(): Promise<SQLite.SQLiteDatabase | null> {
  if (Platform.OS === 'web') {
    return null;
  }
  try {
    if (!sqliteDbInstance) {
      sqliteDbInstance = await SQLite.openDatabaseAsync(DB_NAME);
    }
    return sqliteDbInstance;
  } catch (err) {
    console.warn('[offlineStorage] SQLite.openDatabaseAsync failed, falling back to memory/local store:', err);
    return null;
  }
}

export const offlineStorage = {
  /**
   * Returns initialized SQLite database handle or null when in memory fallback mode.
   */
  async getDatabase(): Promise<SQLite.SQLiteDatabase | null> {
    await this.init();
    return getDb();
  },

  /**
   * Initializes SQLite tables if running on native device
   */
  async init(): Promise<void> {
    if (isDbInitialized) return;

    const db = await getDb();
    if (!db) {
      isDbInitialized = true;
      return;
    }

    try {
      await db.execAsync(`
        PRAGMA journal_mode = WAL;

        CREATE TABLE IF NOT EXISTS cached_transactions (
          id TEXT PRIMARY KEY,
          clientTxId TEXT,
          title TEXT NOT NULL,
          amount REAL NOT NULL,
          type TEXT NOT NULL,
          category TEXT,
          description TEXT,
          date TEXT NOT NULL,
          userId TEXT NOT NULL,
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_cached_user_date ON cached_transactions(userId, date DESC);

        CREATE TABLE IF NOT EXISTS pending_transactions (
          clientTxId TEXT PRIMARY KEY,
          userId TEXT NOT NULL,
          title TEXT NOT NULL,
          amount REAL NOT NULL,
          type TEXT NOT NULL,
          category TEXT,
          description TEXT,
          date TEXT NOT NULL,
          status TEXT NOT NULL,
          createdAt TEXT NOT NULL,
          lastAttemptedAt TEXT,
          retryCount INTEGER NOT NULL DEFAULT 0,
          errorMessage TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_pending_user_status ON pending_transactions(userId, status, createdAt ASC);

        CREATE TABLE IF NOT EXISTS cached_user_profiles (
          userId TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          email TEXT NOT NULL,
          updatedAt TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS unconfirmed_sms_transactions (
          id TEXT PRIMARY KEY,
          clientTxId TEXT UNIQUE,
          userId TEXT NOT NULL,
          rawText TEXT NOT NULL,
          title TEXT NOT NULL,
          amount REAL NOT NULL,
          type TEXT NOT NULL,
          category TEXT,
          date TEXT NOT NULL,
          accountHint TEXT,
          referenceNumber TEXT,
          sender TEXT,
          confidence TEXT NOT NULL,
          createdAt TEXT NOT NULL,
          receivedAt INTEGER
        );

        CREATE INDEX IF NOT EXISTS idx_unconfirmed_sms_user ON unconfirmed_sms_transactions(userId, createdAt DESC);

        CREATE TABLE IF NOT EXISTS dismissed_sms_transactions (
          userId TEXT NOT NULL,
          clientTxId TEXT NOT NULL,
          dismissedAt TEXT NOT NULL,
          PRIMARY KEY (userId, clientTxId)
        );

        CREATE TABLE IF NOT EXISTS app_notifications (
          id TEXT PRIMARY KEY,
          userId TEXT NOT NULL,
          type TEXT NOT NULL,
          title TEXT NOT NULL,
          body TEXT NOT NULL,
          createdAt TEXT NOT NULL,
          isRead INTEGER NOT NULL DEFAULT 0,
          isDeleted INTEGER NOT NULL DEFAULT 0,
          relatedSmsId TEXT,
          actionType TEXT,
          actionPayload TEXT,
          dedupeKey TEXT NOT NULL,
          UNIQUE(userId, dedupeKey)
        );

        CREATE INDEX IF NOT EXISTS idx_app_notifications_user_created ON app_notifications(userId, isDeleted, createdAt DESC);
      `);
      try {
        await db.execAsync(`ALTER TABLE unconfirmed_sms_transactions ADD COLUMN receivedAt INTEGER;`);
      } catch {
        // Column already exists on upgraded databases
      }
      isDbInitialized = true;
    } catch (err) {
      console.error('[offlineStorage] Error initializing SQLite database schema:', err);
    }
  },

  /**
   * Caches server transactions for a specific user
   */
  async cacheTransactions(userId: string, items: TransactionItem[]): Promise<void> {
    if (!userId || !items) return;
    await this.init();

    const db = await getDb();
    if (!db) {
      for (const item of items) {
        if (item.userId === userId) {
          memoryStore.cachedTransactions.set(`${userId}:${item.id}`, { ...item, syncStatus: 'synced' });
        }
      }
      return;
    }

    try {
      await db.withTransactionAsync(async () => {
        for (const item of items) {
          await db.runAsync(
            `INSERT OR REPLACE INTO cached_transactions 
             (id, clientTxId, title, amount, type, category, description, date, userId, createdAt, updatedAt)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
            [
              item.id,
              item.clientTxId || null,
              item.title,
              item.amount,
              item.type,
              item.category || null,
              item.description || null,
              item.date,
              userId,
              item.createdAt || new Date().toISOString(),
              item.updatedAt || new Date().toISOString(),
            ]
          );
        }
      });
    } catch (err) {
      console.error('[offlineStorage] Failed to cache transactions in SQLite:', err);
    }
  },

  /**
   * Updates a single cached transaction in place (or inserts it if not yet cached)
   */
  async updateCachedTransaction(tx: TransactionItem): Promise<void> {
    if (!tx || !tx.userId || !tx.id) return;
    await this.cacheTransactions(tx.userId, [tx]);
  },

  /**
   * Removes a deleted transaction from the local cache so stale data never reappears
   */
  async removeCachedTransaction(userId: string, txId: string): Promise<void> {
    if (!userId || !txId) return;
    await this.init();

    const db = await getDb();
    if (!db) {
      memoryStore.cachedTransactions.delete(`${userId}:${txId}`);
      return;
    }

    try {
      await db.runAsync(
        `DELETE FROM cached_transactions WHERE userId = ? AND id = ?;`,
        [userId, txId]
      );
    } catch (err) {
      console.error('[offlineStorage] Failed to remove cached transaction:', err);
    }
  },

  /**
   * Retrieves cached server transactions for a user with optional filtering
   */
  async getCachedTransactions(
    userId: string,
    filters?: {
      type?: 'INCOME' | 'EXPENSE';
      startDate?: string;
      endDate?: string;
    }
  ): Promise<TransactionItem[]> {
    if (!userId) return [];
    await this.init();

    const db = await getDb();
    if (!db) {
      let results = Array.from(memoryStore.cachedTransactions.values()).filter(
        (t) => t.userId === userId
      );
      if (filters?.type) {
        results = results.filter((t) => t.type === filters.type);
      }
      if (filters?.startDate && filters?.endDate) {
        results = results.filter((t) => t.date >= filters.startDate! && t.date <= filters.endDate!);
      }
      return results.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    }

    try {
      let query = `SELECT * FROM cached_transactions WHERE userId = ?`;
      const params: any[] = [userId];

      if (filters?.type) {
        query += ` AND type = ?`;
        params.push(filters.type);
      }
      if (filters?.startDate && filters?.endDate) {
        query += ` AND date >= ? AND date <= ?`;
        params.push(filters.startDate, filters.endDate);
      }

      query += ` ORDER BY date DESC, createdAt DESC`;

      const rows = await db.getAllAsync<any>(query, params);
      return rows.map((r) => ({
        id: r.id,
        clientTxId: r.clientTxId,
        title: r.title,
        amount: Number(r.amount),
        type: r.type,
        category: r.category,
        description: r.description,
        date: r.date,
        userId: r.userId,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        syncStatus: 'synced',
      }));
    } catch (err) {
      console.error('[offlineStorage] Failed to get cached transactions:', err);
      return [];
    }
  },

  /**
   * Stores a pending local transaction
   */
  async savePendingTransaction(record: PendingTransactionRecord): Promise<void> {
    await this.init();

    const db = await getDb();
    if (!db) {
      memoryStore.pendingTransactions.set(record.clientTxId, { ...record });
      return;
    }

    try {
      await db.runAsync(
        `INSERT OR REPLACE INTO pending_transactions
         (clientTxId, userId, title, amount, type, category, description, date, status, createdAt, lastAttemptedAt, retryCount, errorMessage)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          record.clientTxId,
          record.userId,
          record.title,
          record.amount,
          record.type,
          record.category || null,
          record.description || null,
          record.date,
          record.status,
          record.createdAt,
          record.lastAttemptedAt || null,
          record.retryCount || 0,
          record.errorMessage || null,
        ]
      );
    } catch (err) {
      console.error('[offlineStorage] Failed to save pending transaction:', err);
      throw err;
    }
  },

  /**
   * Retrieves all pending transactions for a user, ordered by creation time (FIFO)
   */
  async getPendingTransactions(userId: string): Promise<PendingTransactionRecord[]> {
    if (!userId) return [];
    await this.init();

    const db = await getDb();
    if (!db) {
      return Array.from(memoryStore.pendingTransactions.values())
        .filter((r) => r.userId === userId)
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    }

    try {
      const rows = await db.getAllAsync<any>(
        `SELECT * FROM pending_transactions WHERE userId = ? ORDER BY createdAt ASC;`,
        [userId]
      );
      return rows.map((r) => ({
        clientTxId: r.clientTxId,
        userId: r.userId,
        title: r.title,
        amount: Number(r.amount),
        type: r.type,
        category: r.category,
        description: r.description,
        date: r.date,
        status: r.status as SyncStatus,
        createdAt: r.createdAt,
        lastAttemptedAt: r.lastAttemptedAt,
        retryCount: Number(r.retryCount),
        errorMessage: r.errorMessage,
      }));
    } catch (err) {
      console.error('[offlineStorage] Failed to get pending transactions:', err);
      return [];
    }
  },

  /**
   * Updates status, retryCount, and error message for a pending transaction
   */
  async updatePendingStatus(
    clientTxId: string,
    status: SyncStatus,
    errorMessage?: string | null
  ): Promise<void> {
    await this.init();

    const db = await getDb();
    if (!db) {
      const existing = memoryStore.pendingTransactions.get(clientTxId);
      if (existing) {
        existing.status = status;
        existing.lastAttemptedAt = new Date().toISOString();
        if (status === 'failed') {
          existing.retryCount += 1;
          existing.errorMessage = errorMessage || null;
        } else if (status === 'syncing') {
          existing.errorMessage = null;
        }
      }
      return;
    }

    try {
      const now = new Date().toISOString();
      if (status === 'failed') {
        await db.runAsync(
          `UPDATE pending_transactions 
           SET status = ?, lastAttemptedAt = ?, retryCount = retryCount + 1, errorMessage = ?
           WHERE clientTxId = ?;`,
          [status, now, errorMessage || null, clientTxId]
        );
      } else {
        await db.runAsync(
          `UPDATE pending_transactions 
           SET status = ?, lastAttemptedAt = ?, errorMessage = NULL
           WHERE clientTxId = ?;`,
          [status, now, clientTxId]
        );
      }
    } catch (err) {
      console.error('[offlineStorage] Failed to update pending status:', err);
    }
  },

  /**
   * Deletes a pending transaction by clientTxId
   */
  async deletePendingTransaction(clientTxId: string): Promise<void> {
    await this.init();

    const db = await getDb();
    if (!db) {
      memoryStore.pendingTransactions.delete(clientTxId);
      return;
    }

    try {
      await db.runAsync(`DELETE FROM pending_transactions WHERE clientTxId = ?;`, [clientTxId]);
    } catch (err) {
      console.error('[offlineStorage] Failed to delete pending transaction:', err);
    }
  },

  /**
   * Atomically reconciles a successfully synced pending record with the server record:
   * Removes from pending_transactions and inserts into cached_transactions
   */
  async reconcilePendingWithServer(
    clientTxId: string,
    serverTx: TransactionItem
  ): Promise<void> {
    await this.init();

    const db = await getDb();
    if (!db) {
      memoryStore.pendingTransactions.delete(clientTxId);
      memoryStore.cachedTransactions.set(`${serverTx.userId}:${serverTx.id}`, {
        ...serverTx,
        syncStatus: 'synced',
      });
      return;
    }

    try {
      await db.withTransactionAsync(async () => {
        // Remove pending
        await db.runAsync(`DELETE FROM pending_transactions WHERE clientTxId = ?;`, [clientTxId]);

        // Insert into cache
        await db.runAsync(
          `INSERT OR REPLACE INTO cached_transactions 
           (id, clientTxId, title, amount, type, category, description, date, userId, createdAt, updatedAt)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            serverTx.id,
            serverTx.clientTxId || clientTxId,
            serverTx.title,
            serverTx.amount,
            serverTx.type,
            serverTx.category || null,
            serverTx.description || null,
            serverTx.date,
            serverTx.userId,
            serverTx.createdAt || new Date().toISOString(),
            serverTx.updatedAt || new Date().toISOString(),
          ]
        );
      });
    } catch (err) {
      console.error('[offlineStorage] Failed to reconcile pending transaction with server:', err);
    }
  },

  /**
   * Caches user profile for offline authentication continuity
   */
  async cacheUserProfile(user: User): Promise<void> {
    if (!user || !user.id) return;
    await this.init();

    const db = await getDb();
    if (!db) {
      memoryStore.cachedProfiles.set(user.id, user);
      memoryStore.lastActiveUserId = user.id;
      return;
    }

    try {
      await db.runAsync(
        `INSERT OR REPLACE INTO cached_user_profiles (userId, name, email, updatedAt) VALUES (?, ?, ?, ?);`,
        [user.id, user.name, user.email, new Date().toISOString()]
      );
    } catch (err) {
      console.error('[offlineStorage] Failed to cache user profile:', err);
    }
  },

  /**
   * Retrieves cached user profile
   */
  async getCachedUserProfile(userId?: string): Promise<User | null> {
    await this.init();

    const db = await getDb();
    if (!db) {
      if (userId) {
        return memoryStore.cachedProfiles.get(userId) || null;
      }
      if (memoryStore.lastActiveUserId) {
        return memoryStore.cachedProfiles.get(memoryStore.lastActiveUserId) || null;
      }
      const all = Array.from(memoryStore.cachedProfiles.values());
      return all.length > 0 ? all[0] : null;
    }

    try {
      let row: any = null;
      if (userId) {
        row = await db.getFirstAsync<any>(
          `SELECT * FROM cached_user_profiles WHERE userId = ?;`,
          [userId]
        );
      } else {
        row = await db.getFirstAsync<any>(
          `SELECT * FROM cached_user_profiles ORDER BY updatedAt DESC LIMIT 1;`
        );
      }

      if (!row) return null;
      return {
        id: row.userId,
        name: row.name,
        email: row.email,
        createdAt: row.updatedAt,
      };
    } catch (err) {
      console.error('[offlineStorage] Failed to retrieve cached user profile:', err);
      return null;
    }
  },

  /**
   * Converts a pending transaction record into a UI-renderable TransactionItem
   */
  pendingToTransactionItem(record: PendingTransactionRecord): TransactionItem {
    return {
      id: record.clientTxId, // temporary client id until reconciled
      clientTxId: record.clientTxId,
      title: record.title,
      amount: record.amount,
      type: record.type,
      category: record.category,
      description: record.description,
      date: record.date,
      userId: record.userId,
      createdAt: record.createdAt,
      updatedAt: record.createdAt,
      syncStatus: record.status,
      syncError: record.errorMessage || undefined,
    };
  },

  /**
   * Saves an unconfirmed SMS transaction pending user review.
   */
  async saveUnconfirmedSmsTransaction(tx: UnconfirmedSmsRecord): Promise<void> {
    await this.init();
    const db = await getDb();
    if (!db) {
      memoryStore.unconfirmedSmsTransactions.set(`${tx.userId}:${tx.clientTxId}`, tx);
      return;
    }
    try {
      await db.runAsync(
        `INSERT OR REPLACE INTO unconfirmed_sms_transactions 
         (id, clientTxId, userId, rawText, title, amount, type, category, date, accountHint, referenceNumber, sender, confidence, createdAt, receivedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          tx.id,
          tx.clientTxId,
          tx.userId,
          tx.rawText,
          tx.title,
          tx.amount,
          tx.type,
          tx.category || null,
          tx.date,
          tx.accountHint || null,
          tx.referenceNumber || null,
          tx.sender || null,
          tx.confidence,
          tx.createdAt,
          tx.receivedAt ?? null,
        ]
      );
    } catch (err) {
      console.error('[offlineStorage] Failed to save unconfirmed SMS transaction:', err);
    }
  },

  /**
   * Retrieves all unconfirmed detected SMS transactions for a user.
   */
  async getUnconfirmedSmsTransactions(userId: string): Promise<UnconfirmedSmsRecord[]> {
    if (!userId) return [];
    await this.init();
    const db = await getDb();
    if (!db) {
      return Array.from(memoryStore.unconfirmedSmsTransactions.values())
        .filter((t) => t.userId === userId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    try {
      const rows = await db.getAllAsync<any>(
        `SELECT * FROM unconfirmed_sms_transactions WHERE userId = ? ORDER BY createdAt DESC;`,
        [userId]
      );
      return rows.map((r) => ({
        id: r.id,
        clientTxId: r.clientTxId,
        userId: r.userId,
        rawText: r.rawText,
        title: r.title,
        amount: Number(r.amount),
        type: r.type as 'EXPENSE' | 'INCOME',
        category: r.category || null,
        date: r.date,
        accountHint: r.accountHint || null,
        referenceNumber: r.referenceNumber || null,
        sender: r.sender || null,
        confidence: r.confidence as 'HIGH' | 'MEDIUM' | 'LOW',
        createdAt: r.createdAt,
        receivedAt: r.receivedAt !== undefined && r.receivedAt !== null ? Number(r.receivedAt) : null,
      }));
    } catch (err) {
      console.error('[offlineStorage] Failed to retrieve unconfirmed SMS transactions:', err);
      return [];
    }
  },

  /**
   * Deletes a specific unconfirmed SMS transaction (e.g. after user confirms or discards),
   * scoped by userId when provided to preserve strict account isolation.
   */
  async deleteUnconfirmedSmsTransaction(id: string, userId?: string): Promise<boolean> {
    if (!id) return false;
    await this.init();
    const db = await getDb();
    if (!db) {
      let deleted = false;
      for (const [key, val] of memoryStore.unconfirmedSmsTransactions.entries()) {
        if (val.id === id && (!userId || val.userId === userId)) {
          memoryStore.unconfirmedSmsTransactions.delete(key);
          deleted = true;
        }
      }
      return deleted;
    }
    try {
      const result = userId
        ? await db.runAsync(
            `DELETE FROM unconfirmed_sms_transactions WHERE id = ? AND userId = ?;`,
            [id, userId]
          )
        : await db.runAsync(`DELETE FROM unconfirmed_sms_transactions WHERE id = ?;`, [id]);
      return typeof (result as any)?.changes === 'number' ? (result as any).changes > 0 : true;
    } catch (err) {
      console.error('[offlineStorage] Failed to delete unconfirmed SMS transaction:', err);
      return false;
    }
  },

  /**
   * Records a dismissed SMS clientTxId so deleted review items cannot be re-imported automatically.
   */
  async markSmsClientTxDismissed(userId: string, clientTxId: string): Promise<void> {
    if (!userId || !clientTxId) return;
    await this.init();
    const db = await getDb();
    if (!db) {
      memoryStore.dismissedSmsKeys.add(`${userId}:${clientTxId}`);
      return;
    }
    try {
      await db.runAsync(
        `INSERT OR REPLACE INTO dismissed_sms_transactions (userId, clientTxId, dismissedAt)
         VALUES (?, ?, ?);`,
        [userId, clientTxId, new Date().toISOString()]
      );
    } catch (err) {
      console.error('[offlineStorage] Failed to record dismissed SMS key:', err);
    }
  },

  /**
   * Clears all unconfirmed SMS transactions for a user.
   */
  async clearAllUnconfirmedSms(userId: string): Promise<void> {
    if (!userId) return;
    await this.init();
    const db = await getDb();
    if (!db) {
      for (const [key, val] of memoryStore.unconfirmedSmsTransactions.entries()) {
        if (val.userId === userId) {
          memoryStore.unconfirmedSmsTransactions.delete(key);
        }
      }
      return;
    }
    try {
      await db.runAsync(`DELETE FROM unconfirmed_sms_transactions WHERE userId = ?;`, [userId]);
    } catch (err) {
      console.error('[offlineStorage] Failed to clear unconfirmed SMS transactions:', err);
    }
  },

  /**
   * Checks whether a transaction with this clientTxId is already recorded in:
   * 1. unconfirmed_sms_transactions
   * 2. pending_transactions
   * 3. cached_transactions
   * 4. dismissed_sms_transactions
   */
  async isTransactionRecorded(userId: string, clientTxId: string): Promise<boolean> {
    if (!userId || !clientTxId) return false;
    await this.init();
    const db = await getDb();
    if (!db) {
      const inUnconfirmed = memoryStore.unconfirmedSmsTransactions.has(`${userId}:${clientTxId}`);
      const inDismissed = memoryStore.dismissedSmsKeys.has(`${userId}:${clientTxId}`);
      const pendingRec = memoryStore.pendingTransactions.get(clientTxId);
      const inPending = Boolean(pendingRec && pendingRec.userId === userId);
      const inCached = Array.from(memoryStore.cachedTransactions.values()).some(
        (t) => t.userId === userId && t.clientTxId === clientTxId
      );
      return inUnconfirmed || inDismissed || inPending || inCached;
    }
    try {
      const row1 = await db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) as count FROM unconfirmed_sms_transactions WHERE userId = ? AND clientTxId = ?;`,
        [userId, clientTxId]
      );
      if (row1 && row1.count > 0) return true;

      const row2 = await db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) as count FROM pending_transactions WHERE userId = ? AND clientTxId = ?;`,
        [userId, clientTxId]
      );
      if (row2 && row2.count > 0) return true;

      const row3 = await db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) as count FROM cached_transactions WHERE userId = ? AND clientTxId = ?;`,
        [userId, clientTxId]
      );
      if (row3 && row3.count > 0) return true;

      const row4 = await db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) as count FROM dismissed_sms_transactions WHERE userId = ? AND clientTxId = ?;`,
        [userId, clientTxId]
      );
      return Boolean(row4 && row4.count > 0);
    } catch (err) {
      console.warn('[offlineStorage] Error in isTransactionRecorded check:', err);
      return false;
    }
  },
};
