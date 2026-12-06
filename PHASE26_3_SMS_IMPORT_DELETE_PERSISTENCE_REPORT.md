# PHASE 26.3 — SMS IMPORT DELETE PERSISTENCE & PENDING COUNT CONSISTENCY REPORT

**Application ID:** `com.expensetracker.app` (`versionName: "1.0.0"`, `versionCode: 1`)  
**Target Device:** Redmi 9 Prime (`M2004J19C`, serial `07207d030406`, Android 10 / API 29)  
**Final Status:** `PARTIAL — MANUAL VERIFICATION REQUIRED` (automated Tests A–H, full Phase 16–22 + JVM regression suites, QA APK build/install, and on-device delete/navigation/process-death persistence verified; live cellular carrier SMS arrival for steps 10–11 requires physical SIM/bank SMS reception because non-root ADB cannot broadcast protected `SMS_RECEIVED_ACTION`)

---

## 1. Root Cause

1. **Primary Root Cause — UI-Only Delete in [SmsImportScreen.tsx](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/screens/SmsImportScreen.tsx):**
   - Tapping the trash icon (`accessibilityLabel="Remove item"`) invoked `handleRemoveItem(id)`, which only filtered `parsedItems` and `selectedIds` in React component state.
   - It never invoked `autoSmsService.discardTransaction(id)`, never deleted the row from SQLite (`unconfirmed_sms_transactions`), never updated `SettingsContext.unconfirmedSmsCount`, and never cleared stale Notification Center / Android tray notifications.
   - Navigating back to `SettingsScreen`, reopening `SmsImportScreen`, or restarting the app reloaded all items directly from `unconfirmed_sms_transactions`.

2. **Secondary Persistence, Re-Ingestion & Isolation Gaps:**
   - **Unscoped Delete (`offlineStorage.ts`):** `deleteUnconfirmedSmsTransaction(id)` executed `DELETE FROM unconfirmed_sms_transactions WHERE id = ?` without filtering by `userId`.
   - **Missing Dismissal Tombstone (`offlineStorage.ts`, `autoSmsService.ts`):** Once deleted from `unconfirmed_sms_transactions`, `isTransactionRecorded(userId, clientTxId)` returned `false`. Any buffered duplicate or un-drained native queue record could re-enter the review queue.
   - **Live Event Native Buffer Drain (`autoSmsService.ts`):** `subscribeToIncomingSms` processed live `onIncomingSms` events without calling `nativeSmsModule.clearPendingIncomingSms([item.id])`, leaving live-received rows in `PENDING`/`NOTIFIED` state in `native_sms_queue`.
   - **Notification & Lifecycle Desync (`autoSmsService.ts`, `notificationCenterRepository.ts`, `notificationCenterService.ts`, `SmsNotificationHelper.kt`):**
     - Deleting a pending SMS item left its `SMS_DETECTION` entry unread in `app_notifications` (`unreadNotificationCount` remained stale).
     - `handleImportSelected` called `discardTransaction`, conflating confirmed imports with dismissals.
     - `SettingsScreen` did not explicitly refresh `unconfirmedSmsCount` on focus, and `SmsNotificationHelper.cancelAllNotifications` did not sweep active channel notifications on API 26+.

---

## 2. Files Modified / Added

### Frontend (TypeScript / React Native)
- [SmsImportScreen.tsx](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/screens/SmsImportScreen.tsx): Updated `handleRemoveItem` to persist deletions for unconfirmed drafts via `autoSmsService.discardTransaction(id)` (with double-tap guard and SQLite fallback re-sync on error), tracked review-originated IDs via `unconfirmedReviewIdsRef`, and updated `handleImportSelected` to call `autoSmsService.completeImportedTransaction(item.id)`.
- [autoSmsService.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/services/autoSmsService.ts):
  - Scoped `discardTransaction(unconfirmedId)` to `this.activeUserId`, passed `userId` to `offlineStorage.deleteUnconfirmedSmsTransaction`, recorded dismissal tombstone (`markSmsClientTxDismissed`), cancelled matching native tray notification (`cancelSmsNotificationByClientTxId`), soft-deleted stale `app_notifications` entry (`removeSmsNotification`), cancelled all native SMS notifications if `remaining.length === 0`, and emitted subscriber notification (`this.notify()`).
  - Added `completeImportedTransaction(unconfirmedId)` for confirmed imports (deletes draft + marks notification read without recording a dismissal tombstone).
  - Updated `confirmTransaction` to scope delete to `this.activeUserId`, mark notification read, and cancel native tray notification.
  - Updated live `subscribeToIncomingSms` listener to clear `item.id` from native `native_sms_queue` via `clearPendingIncomingSms([item.id])` when `activeUserId` is present.
- [offlineStorage.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/services/offlineStorage.ts):
  - Added `dismissed_sms_transactions` table (`CREATE TABLE IF NOT EXISTS ... PRIMARY KEY (userId, clientTxId)`) and in-memory `dismissedSmsKeys` fallback without resetting or recreating the database.
  - Scoped `deleteUnconfirmedSmsTransaction(id, userId?)` by `userId` when provided.
  - Added `markSmsClientTxDismissed(userId, clientTxId)` and included `dismissed_sms_transactions` in `isTransactionRecorded(userId, clientTxId)`.
- [notificationCenterRepository.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/services/notificationCenterRepository.ts) & [notificationCenterService.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/services/notificationCenterService.ts): Added `deleteByRelatedSmsId` and `removeSmsNotification(userId, relatedSmsId)` to soft-delete (`isDeleted = 1, isRead = 1`) stale `SMS_DETECTION` alerts while keeping `dedupeKey` intact.
- [SettingsContext.tsx](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/context/SettingsContext.tsx) & [SettingsScreen.tsx](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/screens/SettingsScreen.tsx): Exposed `refreshUnconfirmedCount`, refreshed unconfirmed count on `AppState` `'active'`, and triggered `refreshUnconfirmedCount()` via `useFocusEffect` when `SettingsScreen` gains focus.
- [nativeSmsModule.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/services/nativeSmsModule.ts): Added `cancelSmsNotificationByClientTxId(clientTxId)` bridge wrapper and function guard on `clearPendingIncomingSms`.

### Android Native (Kotlin)
- [NativeSmsQueueDb.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/NativeSmsQueueDb.kt): Added `resolveAndMarkSyncedByClientTxForUser(clientTxId, userId)` scoped strictly by `owner_user_id = ?`.
- [IncomingSmsStore.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/IncomingSmsStore.kt): Added `clearPendingSmsByClientTxId(context, clientTxId)` gated by `NativeSessionPolicy.isActiveAuthenticated`.
- [SmsDetectionModule.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/SmsDetectionModule.kt): Added `@ReactMethod fun cancelSmsNotificationByClientTxId(clientTxId, promise)`.
- [SmsNotificationHelper.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/SmsNotificationHelper.kt): Extended `cancelAllNotifications` on API 26+ to also cancel active notifications on `CHANNEL_ID` (excluding `SESSION_EXPIRED_NOTIFICATION_ID`).

### Regression Tests Added
- [phase26_3SmsDeletePersistence.test.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/tests/unit/phase26_3SmsDeletePersistence.test.ts): Covers UI wiring + Tests A–H against stateful SQLite table emulation and simulated process restarts.
- [Phase26_3SmsDeletePersistenceTest.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/test/java/com/expensetracker/app/Phase26_3SmsDeletePersistenceTest.kt): Kotlin JVM tests for per-user deterministic `clientTxId` isolation and `SmsQueueProcessor` skipping synced/cleared items while processing new valid SMS.

---

## 3. Persistence Mechanism & Pending Count Source of Truth

- **Review Queue Source of Truth:** SQLite table `unconfirmed_sms_transactions` in `expense_tracker.db` scoped by `userId`.
- **Re-Ingestion Protection:** SQLite table `dismissed_sms_transactions` keyed by `(userId, clientTxId)` checked alongside `unconfirmed_sms_transactions`, `pending_transactions`, and `cached_transactions` in `offlineStorage.isTransactionRecorded(userId, clientTxId)`.
- **Native Buffer:** `native_sms_queue` in `expense_tracker_native_sms.db` scoped by `owner_user_id`; drained items (both via `drainPendingNativeSms` and live `onIncomingSms`) are marked `SYNCED` so they are neither re-notified nor re-drained.
- **Pending Count Source of Truth:** `SettingsContext.unconfirmedSmsCount` computed directly from `autoSmsService.getUnconfirmedTransactions()` (`SELECT * FROM unconfirmed_sms_transactions WHERE userId = ?`), updated reactively via `autoSmsService.subscribe()`, `AppState` `'active'`, and `SettingsScreen` `useFocusEffect`.
- **Imported Transaction Safety:** Deletion only mutates `unconfirmed_sms_transactions`, `dismissed_sms_transactions`, `app_notifications` (`relatedSmsId`), and `native_sms_queue` (`SYNCED` status); `cached_transactions`, `pending_transactions`, and backend PostgreSQL records are never touched.

---

## 4. Automated Tests Executed (After Final Edit)

| Suite / Check | Scope / Command | Result |
|---|---|---|
| TypeScript Typechecks | `cd frontend && npm run typecheck && cd ../backend && npx tsc --noEmit` | **0 errors** |
| Frontend Unit Tests (Phases 15–22 + 26.3) | `node --import ./tests/setupMocks.mjs --import .../tsx/dist/loader.mjs --test --test-concurrency=1 --test-force-exit tests/unit/*.test.ts` | **97/97 passed, 0 failed, 0 skipped** (23 suites, incl. Phase 26.3 Tests A–H) |
| Legacy Frontend Regression Scripts | `test-voice-parser.ts`, `test-sms-parser.ts`, `test-voice-recognition.ts`, `test-phase14-fixes.ts` | **87/87 passed** (`9 + 17 + 26 + 35`), **0 failed** |
| Backend Unit Tests | `cd backend && TS_NODE_FILES=true node -r ts-node/register --test --test-concurrency=1 src/test/unit/*.test.ts` | **65/65 passed, 0 failed** (23 suites) |
| Android Kotlin JVM Unit Tests | `cd frontend/android && ./gradlew :app:testQaDebugUnitTest --offline` | **28/28 passed, 0 failed, 0 skipped** (`Phase21BackgroundQueueTest`: 4, `Phase24SecurityTest`: 3, `Phase24_5BackgroundSyncTest`: 4, `Phase25_1IsolationTest`: 4, `Phase26_3SmsDeletePersistenceTest`: 2, `SmsNotificationAndTimestampTest`: 11) |
| Phase 16 Integration Suite | `node scripts/run-phase16-integration.mjs` (live PG 18) | **40/40 passed, 0 failed** |
| Phase 17 E2E Suite | `node scripts/run-phase17-e2e.mjs` (live PG 18) | **13/13 passed, 0 failed** |
| Phase 18 Bug-Fix Suite | `node scripts/run-phase18-tests.mjs` (live PG 18) | **33/33 passed, 0 failed** |
| Phase 19 SMS Notification Suite | `node scripts/run-phase19-tests.mjs` (live PG 18) | **7/7 passed, 0 failed** |
| Phase 20 Credit SMS Suite | `node scripts/run-phase20-tests.mjs` (live PG 18) | **5/5 passed, 0 failed** |
| Phase 21 Background Reliability Suite | `node scripts/run-phase21-tests.mjs` (live PG 18) | **3/3 passed, 0 failed** |
| Phase 22 Notification Center Suite | `node scripts/run-phase22-tests.mjs` (live PG 18) | **6/6 passed, 0 failed** |

---

## 5. Physical Device Verification (`07207d030406` — Redmi 9 Prime)

- **QA APK Build:** Built `frontend/android/app/build/outputs/apk/qa/release/app-qa-release.apk` via `./gradlew assembleQaRelease -PqaReleaseAllowDebugSigning=true` (`BUILD SUCCESSFUL`).
- **Install:** `adb -s 07207d030406 install -r "frontend/android/app/build/outputs/apk/qa/release/app-qa-release.apk"` -> `Success`.
- **Observed On-Device Flows (verified via ADB + `screencap`):**
  1. Opened **Settings**: observed `3 New Transactions Detected` (`Tap to review and confirm import`). *(Device had 3 pending SMS alerts queued prior to test.)*
  2. Opened **SMS Import & Review** -> tapped **Review Detected (3)**: observed 3 items (`-₹3.00`, `+₹15.00`, `-₹6.00`).
  3. Tapped trash/delete icon on `-₹3.00`: item disappeared immediately and screen updated to `Detected Transactions (2)`.
  4. Navigated back to **Settings**: pending banner immediately updated to `2 New Transactions Detected`.
  5. Reopened **SMS Import & Review**: displayed `2 Incoming Transactions Detected!`; `-₹3.00` did not return.
  6. Terminated app process (`adb -s 07207d030406 shell am force-stop com.expensetracker.app`) and cold-relaunched (`am start -W --user 0 -n com.expensetracker.app/.MainActivity`, `LaunchState: COLD`, `TotalTime: 838ms`):
     - **Settings** continued displaying `2 New Transactions Detected`.
     - **SMS Import & Review** -> **Review Detected (2)** showed only `+₹15.00` and `-₹6.00`; `-₹3.00` remained permanently absent.
  7. Checked `adb -s 07207d030406 logcat -d -t 200 | grep -E "AndroidRuntime:E|ReactNativeJS:E"`: **0 runtime errors**.

---

## 6. Remaining Issues / Manual Verification Pending

- **Live Carrier SMS Arrival on Physical Hardware (Checklist Steps 10–11):** Sending a real cellular/bank SMS to the Redmi 9 Prime SIM after deletion could not be triggered via non-root `adb` (`android.provider.Telephony.SMS_RECEIVED` is a system-protected broadcast on Android 10). Automated Test F (`phase26_3SmsDeletePersistence.test.ts`) and `Phase26_3SmsDeletePersistenceTest.kt` verified new SMS ingestion after deletions; receiving a live bank/UPI SMS on the Redmi 9 Prime will confirm steps 10–11 on cellular hardware.
- **Note on Device Pending Count:** During verification on the Redmi 9 Prime, 3 real pending SMS items were present on the device (reduced to 2 after deleting `-₹3.00`), rather than 5.

