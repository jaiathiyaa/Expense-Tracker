# Phase 21 — Reliable Background SMS Detection & Process Survival Report

**Package:** `com.expensetracker.app` (`versionName: "1.0.0"`, `versionCode: 1`)
**Target Device:** Redmi 9 Prime (`M2004J19C`, `07207d030406`, Android 10 / MIUI)
**Completion Timestamp:** `2026-12-04T19:05+05:30`

---

## 1. Root Cause Analysis

Inspecting the native Android layer, JS bridge, and live Redmi 9 Prime device diagnostics identified four distinct issues causing background SMS detection drops when the app was minimized, swiped from Recent Apps, killed, locked, or inactive:

1. **MIUI OS Autostart & Battery Optimization Restrictions Observed on Device:**
   - Live device inspection on Redmi 9 Prime (`07207d030406`) via `cmd appops get --user 0 com.expensetracker.app` showed `MIUIOP(10008): ignore` (MIUI Autostart blocked, with active reject timestamps) and `dumpsys deviceidle whitelist` showed the package was not exempted from battery optimizations.
   - Without MIUI Autostart and unrestricted battery settings, MIUI terminates or suppresses background broadcast wakeups for `SMS_RECEIVED` once the app leaves the foreground.
2. **Non-Transactional `SharedPreferences` JSON Array Persistence (`IncomingSmsStore.kt`):**
   - Previously `IncomingSmsStore` persisted pending SMS in a `SharedPreferences` JSON string using asynchronous `.apply()` (no SQLite WAL durability, no transaction boundaries, no `status` lifecycle, no persistent dedupe index, capped at 50 JSON entries).
3. **`SmsReceiver.kt` Lacked `goAsync()` & `WorkManager` Recovery:**
   - `SmsReceiver.onReceive` ran inline without `goAsync()`, risking premature receiver process teardown before durable storage and notification posting completed, and had no `WorkManager` retry/recovery worker.
4. **No Reboot Recovery (`BOOT_COMPLETED`):**
   - There was no boot receiver or `RECEIVE_BOOT_COMPLETED` declaration to recover unconfirmed SMS items in the native queue or re-surface tray notifications wiped during device reboot.
5. **Release R8 Full-Mode ProGuard Strip Caught During Device Testing (`WorkDatabase_Impl`):**
   - `room-runtime:2.5.0` shipped `-keep class * extends androidx.room.RoomDatabase` without `<init>()`, causing R8 full-mode (`minifyEnabled true`) in the first release build to break `WorkManagerInitializer` (`Failed to create an instance of class androidx.work.impl.WorkDatabase.canonicalName`). Adding explicit Room/WorkManager/Worker keep rules in [proguard-rules.pro](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/proguard-rules.pro) resolved the crash cleanly.

---

## 2. Background Execution Architecture Implemented

### Native Android Pipeline ([frontend/android/app/src/main/java/com/expensetracker/app/](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/))
- **Durable Transactional Native SQLite Queue ([NativeSmsQueueDb.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/NativeSmsQueueDb.kt)):**
  - Dedicated `SQLiteOpenHelper` database (`expense_tracker_native_sms.db`, WAL enabled) with table `native_sms_queue` (`id`, `dedupe_key UNIQUE`, `sender`, `body`, `amount`, `transaction_type`, `received_at`, `status` [`PENDING` | `NOTIFIED` | `SYNCED`], `notification_id`, `retry_count`, `created_at`, `updated_at`).
  - Transactional enqueue (`enqueueTransactional`), retry increment (`incrementRetryTransactional`), status transition (`markStatusTransactional`), and sync-retention cleanup (`markSyncedTransactional`, retaining `dedupe_key` history for 7 days to block duplicate broadcasts across restarts).
- **Storage Facade & Legacy Migration ([IncomingSmsStore.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/IncomingSmsStore.kt)):**
  - Automatically migrates any legacy `SharedPreferences` `pending_sms_items` JSON records into `NativeSmsQueueDb` on first access (`migrateLegacyPrefsIfNeeded`) and commits detection/notification settings synchronously (`.commit()`).
- **Async Native Broadcast Receiver ([SmsReceiver.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/SmsReceiver.kt)):**
  - Runs independently of React Native / `MainActivity` using `goAsync()` + single background executor + guaranteed `PendingResult.finish()`.
  - Aggregates multipart PDUs per sender preserving earliest valid `receivedAt`, applies debit/credit relevance filtering (`SmsNotificationHelper.isRelevantTransactionSms`), persists to SQLite **before** posting native notification or calling React Native, and schedules `SmsWorkScheduler`.
- **WorkManager Bounded Recovery ([SmsQueueWorker.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/SmsQueueWorker.kt), [SmsWorkScheduler.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/SmsWorkScheduler.kt)):**
  - Uses `OneTimeWorkRequestBuilder` with exponential backoff (`15s` base, `MAX_RETRY_ATTEMPTS = 5`) and no infinite foreground service or aggressive wake locks. Ensures `PENDING` alerts complete and re-surfaces wiped notifications safely after device reboot without duplicating active tray notifications.
- **Boot & App-Start Recovery ([BootCompletedReceiver.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/BootCompletedReceiver.kt), [MainApplication.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/MainApplication.kt), [withIncomingSms.js](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/plugins/withIncomingSms.js), [AndroidManifest.xml](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/AndroidManifest.xml)):**
  - Declares `RECEIVE_BOOT_COMPLETED` and handles `BOOT_COMPLETED`, `MY_PACKAGE_REPLACED`, `QUICKBOOT_POWERON`, and `com.htc.intent.action.QUICKBOOT_POWERON` via `goAsync()`, scheduling `SmsWorkScheduler` (`trigger = "boot_recovery"`) only when SMS detection is enabled and active queue rows exist.

### Redmi / MIUI Diagnostics & In-App Guidance UI
- **Native Diagnostics & Settings Deep Links ([SmsDetectionModule.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/SmsDetectionModule.kt), [nativeSmsModule.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/services/nativeSmsModule.ts)):**
  - Read-only `getReliabilityDiagnostics` checks `RECEIVE_SMS`, notification permission/enabled status, `PowerManager.isIgnoringBatteryOptimizations`, `ActivityManager.isBackgroundRestricted`, `PowerManager.isPowerSaveMode`, MIUI brand/version, read-only `OP_AUTO_START` (`10008`) status, and live native SQLite queue counts.
  - Exposes safe intents for MIUI Autostart, Battery Optimization / PowerKeeper, Notifications, and App Settings without mutating system settings silently.
- **Checklist Screen ([SmsReliabilityScreen.tsx](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/screens/SmsReliabilityScreen.tsx), [SettingsScreen.tsx](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/screens/SettingsScreen.tsx), [SmsImportScreen.tsx](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/screens/SmsImportScreen.tsx), [AppNavigator.tsx](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/navigation/AppNavigator.tsx), [types.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/navigation/types.ts)):**
  - Dedicated **"Background SMS Reliability"** screen reachable from both `Settings` and `SMS Import`, displaying live device telemetry and guided actions for Autostart, Battery Saver ("No restrictions"), Background Activity, and Notifications.

---

## 3. Battery & Permission Requirements (Android / MIUI)

For reliable background detection when the app is closed or swiped away on Redmi 9 Prime (MIUI Android 10):
1. **SMS Permission (`RECEIVE_SMS`):** Required (including MIUI `RESTRICTION_INSTALLER_EXEMPT` / App Permissions allow).
2. **MIUI Autostart:** Must be manually enabled in MIUI Security (`Autostart Management`) so MIUI allows `SMS_RECEIVED` & `BOOT_COMPLETED` broadcasts to wake the native receiver.
3. **Battery Saver:** Set Expense Tracker to **No restrictions** (unrestricted) in Battery Optimization / MIUI PowerKeeper.
4. **Notifications:** Channel `"expense_tracker_sms_alerts"` enabled (floating & lock-screen notifications allowed).
5. **Android OS Limitation (Do Not Force-Stop):** Explicitly pressing **Force stop** in Android App Info places the package into Android's stopped state, where Android blocks implicit/broadcast wakeups until the user manually opens the app again. Swiping from Recents does **not** force-stop when MIUI Autostart is enabled. Furthermore, no user-space app can guarantee 100% OS process immunity across extreme vendor memory/thermal kills without OEM user whitelist approval.

---

## 4. Automated Test Verification

| Suite / Check | Scope | Result |
|---|---|---|
| TypeScript Checks | `frontend` (`tsc --noEmit`) & `backend` (`tsc --noEmit`) | **0 errors** |
| Native Android JVM Unit Tests | `:app:testDebugUnitTest` (`SmsNotificationAndTimestampTest` + `Phase21BackgroundQueueTest`) | **15/15 passed** (`11 + 4`, `0` failed, `0` skipped) |
| Phase 21 FE Unit & PG Integration | `scripts/run-phase21-tests.mjs` (`2` FE unit + `1` live PG int) | **3/3 passed, 0 failed** |
| Phase 15 Frontend Unit Tests | `tests/unit/*.test.ts` (5 suites) | **51/51 passed, 0 failed** |
| Phase 15 Backend Unit Tests | `src/test/unit/*.test.ts` (4 suites) | **62/62 passed, 0 failed** |
| Legacy Frontend Regression Scripts | `test-voice-parser`, `test-sms-parser`, `test-voice-recognition`, `test-phase14-fixes` | **87/87 passed** (`9+17+26+35`) |
| Phase 16 Integration Suite | `scripts/run-phase16-integration.mjs` (live PG 18) | **40/40 passed, 0 failed** |
| Phase 17 E2E Suite | `scripts/run-phase17-e2e.mjs` (live PG 18) | **13/13 passed, 0 failed** |
| Phase 18 Bug-Fix Suite | `scripts/run-phase18-tests.mjs` (live PG 18) | **33/33 passed, 0 failed** |
| Phase 19 Notification & Timestamp | `scripts/run-phase19-tests.mjs` (`6` FE unit + `1` live PG int) | **7/7 passed, 0 failed** |
| Phase 20 Credit SMS Suite | `scripts/run-phase20-tests.mjs` (`4` FE unit + `1` live PG int) | **5/5 passed, 0 failed** |

---

## 5. Release APK & Physical Device Verification (`07207d030406`)

- **APK Artifact:** [app-release.apk](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/build/outputs/apk/release/app-release.apk) (`91M`, built `Dec 4 18:54` with WorkManager/Room R8 keep rules, `:app:assembleRelease` succeeded in `3m 7s`).
- **Decoded APK Manifest (`aapt2 dump xmltree`):** Verified `RECEIVE_BOOT_COMPLETED`, `POST_NOTIFICATIONS`, `RECEIVE_SMS`, `SmsReceiver`, `BootCompletedReceiver` (`BOOT_COMPLETED`, `QUICKBOOT_POWERON`), and `MainActivity` (`launchMode=2`).
- **ADB Physical Device Verification (`M2004J19C`, `07207d030406`, Android 10 / MIUI):**
  - Installed explicitly to `User 0` (`adb -s 07207d030406 install -r --user 0 app-release.apk`: `Success`, `lastUpdateTime=2026-12-04 19:03:19`).
  - `dumpsys package` verified `SmsReceiver` & `BootCompletedReceiver` filters registered and `RECEIVE_SMS` + `RECEIVE_BOOT_COMPLETED` granted on `User 0`.
  - Cold-start notification launch (`am start --user 0 -a com.expensetracker.app.OPEN_SMS_DETECT -n com.expensetracker.app/.MainActivity --es navigateTo SmsImport --es smsId p21_adb_fixed --ei notificationId 2123`) kept app alive cleanly at PID `18505` with **zero** `AndroidRuntime:E` / `ReactNativeJS:E` crashes (confirming `WorkManagerInitializer` & `WorkDatabase_Impl` issue resolved).
  - Live device audit captured initial OEM state (`MIUIOP(10008): ignore`, `NOT_IN_DOZE_WHITELIST`), confirming the necessity of enabling Autostart & Battery No Restrictions via the in-app **Background SMS Reliability** checklist.
- **On-Device Live Carrier Validation Pending User Setup & Real SMS:**
  - Physical-device tests #1–#8 with actual cellular SIM bank/UPI SMS across foreground, minimized, Recent Apps swipe-away, process death, and locked screen (after granting MIUI Autostart + Unrestricted Battery in the new screen) cannot be forged over non-root `adb` telephony and must be executed on the physical device with live SMS alerts.

---

## 6. Artifacts Generated

- [phase21-test-results/phase21-summary.json](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/phase21-test-results/phase21-summary.json)
- [phase21-test-results/coverage-summary.json](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/phase21-test-results/coverage-summary.json)
- [phase21-test-results/TEST-com.expensetracker.app.Phase21BackgroundQueueTest.xml](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/phase21-test-results/TEST-com.expensetracker.app.Phase21BackgroundQueueTest.xml)
- [phase21-test-results/TEST-com.expensetracker.app.SmsNotificationAndTimestampTest.xml](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/phase21-test-results/TEST-com.expensetracker.app.SmsNotificationAndTimestampTest.xml)
- [phase21-test-results/phase21-fe-unit-junit.xml](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/phase21-test-results/phase21-fe-unit-junit.xml)
- [phase21-test-results/phase21-integration-junit.xml](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/phase21-test-results/phase21-integration-junit.xml)
- [phase21-test-results/phase21.log](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/phase21-test-results/phase21.log)

