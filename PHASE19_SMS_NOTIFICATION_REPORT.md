# Phase 19 — Instant SMS Detection Notifications & Accurate SMS Timestamps

**Package:** `com.expensetracker.app` (`versionName: "1.0.0"`, `versionCode: 1`)
**Target Device:** Redmi 9 Prime (`M2004J19C`, `07207d030406`, Android 10 / MIUI)
**Completion Timestamp:** `2026-12-03T22:14+05:30`

---

## 1. Root Cause Diagnosis

### BUG-001 — No Instant Notification When Bank SMS Is Detected
1. **No notification trigger in native receiver:** `SmsReceiver.kt` persisted incoming SMS into `IncomingSmsStore` and emitted an event only if an active React Native instance was mounted, without building or displaying a local Android notification.
2. **Missing notification permission & channel wiring:** `withIncomingSms.js` and `AndroidManifest.xml` declared `RECEIVE_SMS` but omitted `android.permission.POST_NOTIFICATIONS` (required on Android 13+) and a notification channel for high-priority alerts.
3. **Missing notification tap deep-link coordinator:** `MainActivity.kt` lacked `onNewIntent` / launch extra inspection, and React Navigation lacked a readiness-gated coordinator to consume pending cold-start routes after auth initialization and `NavigationContainer` readiness.

### BUG-002 — Incorrect / Random SMS Detected Date & Time
1. **Shared mutable timestamp loop bug in `SmsReceiver.kt`:** `var timestamp` was shared across senders inside the PDU loop and lacked a `> 0L` guard.
2. **Missing `receivedAt` propagation in JS pipeline:** `autoSmsService.ts` called `parseSingleSms(item.body, item.sender)` without forwarding `item.timestamp` / `item.receivedAt`.
3. **Midnight UTC truncation (`05:30 AM IST` drift):** `smsParserService.ts` returned only a bare `YYYY-MM-DD` string (or UTC `new Date().toISOString().split('T')[0]` at parse/drain time). Sending bare `YYYY-MM-DD` to the backend caused `new Date("YYYY-MM-DD")` to evaluate as `00:00:00.000Z` (**5:30 AM IST**) instead of the carrier SMS received instant.
4. **Date-only UI & modal:** `SmsImportScreen.tsx` rendered `item.date` (`YYYY-MM-DD`) and `EditParsedTransactionModal.tsx` exposed only a `YYYY-MM-DD` text field instead of date and time pickers.

---

## 2. Architecture & Changes Implemented

### Native Android (`frontend/android/app/src/main/`)
- [withIncomingSms.js](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/plugins/withIncomingSms.js) & [AndroidManifest.xml](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/AndroidManifest.xml): Added `android.permission.POST_NOTIFICATIONS` alongside `RECEIVE_SMS`.
- [IncomingSmsStore.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/IncomingSmsStore.kt):
  - Persists explicit `receivedAt` alongside `timestamp` with positive timestamp fallback validation.
  - Adds `addPendingSmsWithStatus(...)` with 60s duplicate-broadcast suppression and `markNotifiedIfNew(...)` 5-minute notification deduplication window.
  - Stores notification toggle (`isNotificationsEnabled` / `setNotificationsEnabled`) and tracks active notification IDs for clean cancellation.
- [SmsNotificationHelper.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/SmsNotificationHelper.kt):
  - Filters relevant debit/credit transaction SMS via `isRelevantTransactionSms` (rejects OTPs, promo/loan spam, failed/declined transactions, and balance-only alerts).
  - Builds privacy-safe alerts (`"Expense Tracker — Transaction Detected"`, `"₹<amt> detected at <merchant> — Tap to review"` when free of account numbers/VPAs, otherwise generic copy) with `VISIBILITY_PRIVATE` + generic `publicVersion` on lock screen.
  - Configures notification channel `"expense_tracker_sms_alerts"` (`IMPORTANCE_HIGH`), `PendingIntent` (`FLAG_UPDATE_CURRENT | FLAG_IMMUTABLE`) targeting `MainActivity`, and `selectEarliestValidTimestamp(...)`.
- [SmsReceiver.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/SmsReceiver.kt): Groups multipart PDUs per sender preserving earliest valid `timestampMillis`, buffers into `IncomingSmsStore`, triggers `SmsNotificationHelper.showTransactionNotification(...)`, and emits JS event only for newly queued items.
- [SmsDetectionModule.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/SmsDetectionModule.kt): Exposes `receivedAt` on live and buffered SMS payloads, manages `consumePendingNotificationRoute`, `setNotificationsEnabled`, `isNotificationsEnabled`, `checkNotificationPermission`, `requestNotificationPermission`, `cancelSmsNotifications`, and cancels notifications when pending queue empties.
- [MainActivity.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/MainActivity.kt): Handles launch intents in `onCreate` and `onNewIntent`, strips navigation extras immediately to prevent replay, cancels tapped notification ID, and dispatches route `"SmsImport"`.

### Frontend TypeScript & UI (`frontend/src/` & `frontend/App.tsx`)
- [nativeSmsModule.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/services/nativeSmsModule.ts): Dynamically accesses `SmsDetectionModule` & `NativeEventEmitter`, adds notification permission/toggle/route/cancel helpers and `subscribeToNotificationTap`.
- [SettingsContext.tsx](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/context/SettingsContext.tsx): Syncs `notificationsEnabled` preference to native `IncomingSmsStore` and handles runtime permission request safely.
- [navigationRef.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/navigation/navigationRef.ts), [types.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/navigation/types.ts), [smsNotificationNavService.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/services/smsNotificationNavService.ts), [App.tsx](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/App.tsx): Implements exact-once notification tap navigation for foreground, background (`onNewIntent`), cold start, and post-login deferral without clearing other queued pending SMS.
- [smsParserService.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/services/smsParserService.ts): Preserves backward-compatible local `YYYY-MM-DD` `date` while adding `dateTime` (ISO-8601 instant) and `receivedAt` via `resolveSmsTimestampContext(text, receivedAtMs)`.
- [offlineStorage.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/services/offlineStorage.ts) & [autoSmsService.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/services/autoSmsService.ts): Persists `receivedAt` (with safe SQLite `ALTER TABLE` migration) and full ISO `date` timestamp through confirmation into PostgreSQL without auto-saving prior to explicit user confirmation.
- [SmsImportScreen.tsx](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/screens/SmsImportScreen.tsx) & [EditParsedTransactionModal.tsx](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/components/smart/EditParsedTransactionModal.tsx): Auto-opens detected review on notification tap while keeping all queued items, displays full local date & time via `formatTransactionDate`, and provides `<DatePickerField />` + `<TimePickerField />` for independent date/time editing.

---

## 3. Verification Results (All Observed in Current State)

| Suite / Check | Command / Scope | Result |
|---|---|---|
| TypeScript Checks | `frontend` (`tsc --noEmit`) & `backend` (`tsc --noEmit`) | **0 errors** |
| Native Android JVM Unit Tests | `:app:testDebugUnitTest` (`SmsNotificationAndTimestampTest.kt`) | **7/7 passed, 0 failed, 0 skipped** |
| Phase 19 Frontend Unit Tests | `tests/unit/phase19SmsNotificationsAndTimestamp.test.ts` | **6/6 passed, 0 failed** |
| Phase 19 Live PG Integration | `tests/integration/phase19SmsNotification.integration.test.ts` | **1/1 passed, 0 failed** |
| Phase 15 Frontend Unit Tests | `tests/unit/*.test.ts` (5 suites) | **51/51 passed, 0 failed** |
| Phase 15 Backend Unit Tests | `src/test/unit/*.test.ts` (4 suites) | **62/62 passed, 0 failed** |
| Legacy Frontend Regression Scripts | `test-voice-parser`, `test-sms-parser`, `test-voice-recognition`, `test-phase14-fixes` | **87/87 passed** (`9+17+26+35`) |
| Phase 16 Integration Suite | `scripts/run-phase16-integration.mjs` (live PG 18) | **40/40 passed, 0 failed** |
| Phase 17 E2E Suite | `scripts/run-phase17-e2e.mjs` (live PG 18) | **13/13 passed, 0 failed** |
| Phase 18 Bug-Fix Suite | `scripts/run-phase18-tests.mjs` (live PG 18) | **33/33 passed, 0 failed** |

---

## 4. Release APK Build & Physical Device Verification (`07207d030406`)

- **APK Artifact:** [app-release.apk](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/build/outputs/apk/release/app-release.apk) (`90M`, built `Dec 3 22:10`, `:app:assembleRelease` succeeded in `4m 48s`).
- **Decoded APK Manifest (`aapt2 dump xmltree`):**
  - `versionCode=1`, `versionName="1.0.0"`
  - `android.permission.POST_NOTIFICATIONS` & `android.permission.RECEIVE_SMS` present
  - `MainActivity` (`launchMode=2` / `singleTask`), `com.expensetracker.app.SmsReceiver` (`BROADCAST_SMS`), `androidx.core.content.FileProvider` present.
- **Physical Device (`07207d030406`, Redmi 9 Prime / `M2004J19C`, Android 10):**
  - Observed multi-user profile (`User 0: Jai Athiyaa` and `User 10: security space`); installed explicitly via `adb -s 07207d030406 install -r --user 0 app-release.apk` (`Success`, `lastUpdateTime=2026-12-03 22:11:21`).
  - **Cold-start intent delivery:** `am start -W --user 0 -a com.expensetracker.app.OPEN_SMS_DETECT -n com.expensetracker.app/.MainActivity --es navigateTo SmsImport --es smsId adb_verify_1 --ei notificationId 999` -> `Status: ok`, `LaunchState: COLD`, `TotalTime: 1094` ms, `pidof`: `31214`, `0` `AndroidRuntime:E` / `ReactNativeJS:E` errors.
  - **Warm `onNewIntent` delivery:** Second `am start` while running -> `Warning: Activity not started, intent has been delivered to currently running top-most instance.`, `WaitTime: 6` ms, same `pidof`: `31214`, `0` runtime errors.
  - **Manual Carrier SMS Device Check Pending:** Physical SIM/carrier SMS delivery, granting `RECEIVE_SMS` under MIUI permissions (`RESTRICTION_INSTALLER_EXEMPT`), lock-screen privacy rendering (`publicVersion`), and real tap-to-review UX with an incoming cellular bank SMS cannot be triggered programmatically over `adb` without mock telephony privileges and require on-device manual SMS verification after granting SMS permission in Settings.

---

## 5. Artifacts Generated

- [phase19-test-results/phase19-summary.json](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/phase19-test-results/phase19-summary.json)
- [phase19-test-results/coverage-summary.json](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/phase19-test-results/coverage-summary.json)
- [phase19-test-results/phase19-fe-unit-junit.xml](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/phase19-test-results/phase19-fe-unit-junit.xml)
- [phase19-test-results/phase19-integration-junit.xml](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/phase19-test-results/phase19-integration-junit.xml)
- [phase19-test-results/android-unit-junit.xml](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/phase19-test-results/android-unit-junit.xml)
- [phase19-test-results/phase19.log](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/phase19-test-results/phase19.log)
