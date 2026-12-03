# Phase 16: Expense Tracker Integration Testing Report

## 1. Executive Summary

Phase 16 integration testing was executed against a dedicated, isolated **PostgreSQL 18** test database (`127.0.0.1:55432/expense_tracker_test`) with all 4 Prisma migrations applied, a live Express HTTP server, and the actual frontend TypeScript service layer (`authService`, `transactionService`, `dashboardService`, `insightsService`, `assistantService`, `offlineTransactionService`, `syncService`, `autoSmsService`, `voiceRecognitionService`, `nativeExportModule`, and `settingsStorage`).

- **Automated Integration Tests Executed:** **40** (`34` Backend PostgreSQL/Express API + `6` Frontend-to-Backend end-to-end service flows)
- **Passed:** **40** (**100.00%**)
- **Failed:** **0**
- **Blocked:** **0** (live Neon DB & external OpenAI network calls were intentionally replaced by an isolated local PostgreSQL 18 test database and mocked OpenAI responses)
- **Not Tested (Physical Device / Manual):** **6** Android physical-device scenarios (Redmi 9 / Redmi 9 Prime `07207d030406` was not connected over ADB during this session)
- **Phase 15 Regression & Typechecks (Post-Fix):**
  - Backend unit tests: **62/62 passed**
  - Frontend unit tests: **51/51 passed** (total **113/113 passed**)
  - Frontend standalone regression scripts: **87/87 passed**
  - TypeScript (`tsc --noEmit`): **0 errors** (both `backend` and `frontend`)
- **Defects Found & Fixed:** **1** code defect fixed and verified (`AutoSmsService.drainPendingNativeSms()` concurrent drain race condition); **3** configuration/UI observations documented for Phase 17 (missing `FileProvider` manifest declaration for `shareCsv`, stale Oct 25 `app-release.apk` vs Oct 27 `app-debug.apk`, and missing `isDark` overrides on 3 auth screens and static modal stylesheets).

---

## 2. Environment Details

- **Execution Timestamp:** `2026-12-03 19:42:40 +05:30`
- **Node.js Runtime:** `v24.21.0` (`node:test` + V8 `--experimental-test-coverage`)
- **Backend Stack:** Node.js, Express `5.2.1`, Prisma `6.19.3`, TypeScript `5.9.3`, `bcrypt`, `jsonwebtoken`
- **Frontend Stack:** React Native `0.88.0`, Expo SDK `58.0.0`, TypeScript `6.0.3`
- **Dedicated Integration Database:** Local PostgreSQL 18 cluster initialized at `/tmp/pg_integration_test/data` on `127.0.0.1:55432`, database `expense_tracker_test` (production Neon database was never touched)
- **ADB Physical Device Check (`adb devices -l`):** Empty device list (`07207d030406` not connected)
- **Android Build Artifacts Inspected:**
  - [app-debug.apk](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/build/outputs/apk/debug/app-debug.apk) (`193M`, built Oct 27 15:43)
  - [app-release.apk](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/build/outputs/apk/release/app-release.apk) (`90M`, built Oct 25 19:05)

---

## 3. Test Architecture & Layer Classification

To avoid conflating real database/HTTP integration with mocked native bridges or unexecuted device tests, every check is classified explicitly:

1. **Real PostgreSQL + Real Express HTTP Integration (`IT-DB-*`, `IT-AUTH-*`, `IT-TX-*`, `IT-DASH-*`, `IT-EXP-*`, `IT-SEC-*`, `IT-AI-*`):**
   - Runs real Express routes, middleware, controllers, and Prisma Client against PostgreSQL 18 on `127.0.0.1:55432`.
   - OpenAI API calls are mocked or run with missing API key to deterministically validate intent/grounding fallback without external network dependency.
2. **Real Frontend Services <-> Live Express + PostgreSQL (`IT-FE-*`):**
   - Points `API_CONFIG.BASE_URL` at an ephemeral local Express server (`http://127.0.0.1:<port>/api`) backed by PostgreSQL 18.
   - Uses real Node `fetch`, real parsers/services, and real temporary disk writes for CSV export verification; mocks React Native runtime bridges (`NetInfo`, `SecureStore`, `SmsDetectionModule`, `ExpoSpeechRecognitionModule`, `FileExportModule`) via [frontend/tests/setupMocks.mjs](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/tests/setupMocks.mjs).
3. **Static / Build Configuration Verification (`IT-AND-*`, `IT-THM-*`):**
   - Direct inspection of `AndroidManifest.xml`, Kotlin modules (`SmsReceiver.kt`, `SmsDetectionModule.kt`, `SmsDetectionPackage.kt`, `FileExportModule.kt`, `IncomingSmsStore.kt`), Expo config plugin (`withIncomingSms.js`), `build.gradle`, `output-metadata.json`, `manifest-merger-*-report.txt`, and screen/component dark-mode usage.
4. **Physical Device Tests (`MD-*`):**
   - Marked **NOT TESTED** because Redmi 9 / Redmi 9 Prime (`07207d030406`) is not attached.

---

## 4. Integration Test Cases, Results & Status

### 4.1 Automated Integration Test Cases (Executed: 40/40 Passed)

| Test ID | Suite / Area | Test Case | Execution Mode | Actual Result | Status |
|---|---|---|---|---|---|
| IT-DB-001 | Environment & DB | `GET /api/health` connects to PostgreSQL test DB and returns 200 healthy | Real HTTP + PG 18 | Returned `200`, `status: 'healthy'`, `database: 'connected'` | **PASSED** |
| IT-DB-002 | Environment & DB | Prisma migrations applied and CRUD works on `User` & `Transaction` | Real Prisma + PG 18 | Created and queried `User` and `Transaction` rows | **PASSED** |
| IT-DB-003 | Environment & DB | Foreign key constraint rejects `Transaction` with nonexistent `userId` | Real Prisma + PG 18 | Rejected with Prisma `P2003` | **PASSED** |
| IT-DB-004 | Environment & DB | Unique constraints reject duplicate `User.email` and `(userId, clientTxId)` | Real Prisma + PG 18 | Both rejected with Prisma `P2002` | **PASSED** |
| IT-DB-005 | Environment & DB | Deleting `User` cascades and deletes associated `Transaction` rows | Real Prisma + PG 18 | `transaction.count` dropped to `0` after `user.delete` | **PASSED** |
| IT-DB-006 | Environment & DB | Transactions persist across backend Express server restart | Real HTTP + PG 18 | Created on server #1; retrieved `200` on server #2 | **PASSED** |
| IT-DB-007 | Environment & DB | Simulated DB failure on `/api/health` returns 503 without leaking URL | Real HTTP + Mocked PG error | Returned `503` `unhealthy` with no connection string leak | **PASSED** |
| IT-AUTH-001 | Authentication | Register persists bcrypt-hashed password and lowercased/trimmed email | Real HTTP + PG 18 | HTTP `201`; DB password starts with `$2`; email normalized | **PASSED** |
| IT-AUTH-002 | Authentication | Duplicate email registration returns 409 Conflict regardless of casing | Real HTTP + PG 18 | HTTP `409 Conflict` | **PASSED** |
| IT-AUTH-003 | Authentication | Login issues valid JWT and authenticates `GET /api/auth/me` | Real HTTP + PG 18 | HTTP `200` with token; `/api/auth/me` returned user | **PASSED** |
| IT-AUTH-004 | Authentication | Invalid credentials return 401 without issuing a token | Real HTTP + PG 18 | HTTP `401` on bad password & unknown email | **PASSED** |
| IT-AUTH-005 | Authentication | Expired, invalid, and missing JWT tokens rejected with 401 | Real HTTP + PG 18 | All 3 rejected with `401` | **PASSED** |
| IT-AUTH-006 | Authentication | Profile update, password change, and account deletion end-to-end | Real HTTP + PG 18 | Old password failed `401`; new succeeded `200`; delete removed user (`404`) | **PASSED** |
| IT-AUTH-007 | Authentication | User A cannot view, update, or delete User B profile or transactions | Real HTTP + PG 18 | Returned `404` on B's transactions and `403` on B's profile | **PASSED** |
| IT-TX-001 | Transaction API | Full lifecycle: create expense & income, get by ID, update, delete | Real HTTP + PG 18 | `201` create, `200` get/update/delete, `404` after delete | **PASSED** |
| IT-TX-002 | Transaction API | Pagination and sorting (`sortBy=amount&order=desc`) over PG dataset | Real HTTP + PG 18 | Page 1 returned `[500, 400]` with `total=5, totalPages=3` | **PASSED** |
| IT-TX-003 | Transaction API | Date range & type filtering and `DELETE /api/transactions/range` | Real HTTP + PG 18 | Filtered 1 match; range delete removed `2` rows | **PASSED** |
| IT-TX-004 | Transaction API | Rejects empty title, negative amount, invalid type, inverted dates | Real HTTP + PG 18 | All 4 rejected with `400` | **PASSED** |
| IT-TX-005 | Transaction API | Duplicate `clientTxId` prevents duplicate DB rows (idempotency) | Real HTTP + PG 18 | Retry returned `200` with same ID; DB count = `1` | **PASSED** |
| IT-TX-006 | Transaction API | API response schema matches Frontend `TransactionItem` contract | Real HTTP + PG 18 | Verified `id, title, amount, type, date, userId, createdAt, updatedAt` types | **PASSED** |
| IT-DASH-001 | Dashboard & Insights | Empty DB returns zero summary, empty categories, 6 zeroed months, zero analytics | Real HTTP + PG 18 | Returned `{0,0,0}`, `[]`, 6 zeroed months, `totalSpending=0` | **PASSED** |
| IT-DASH-002 | Dashboard & Insights | Summary, categories, and monthly summary match persisted PG records | Real HTTP + PG 18 | `totalIncome=80000, totalExpenses=24000, balance=56000` | **PASSED** |
| IT-DASH-003 | Dashboard & Insights | `/api/dashboard/analytics` computes date-filtered spending, delta, topMerchants | Real HTTP + PG 18 | `totalSpending=1300, largest=600, prev=1000`, top merchant `Starbucks` | **PASSED** |
| IT-AI-001 | AI Assistant | Unauthenticated `/api/assistant/chat` and `/reset` return 401 | Real HTTP + PG 18 | Both returned `401` | **PASSED** |
| IT-AI-002 | AI Assistant | Missing OpenAI key uses regex fallback backed by real PG totals & user isolation | Real HTTP + PG 18 | Returned User A `total=1000` (`count=2`), excluding User B | **PASSED** |
| IT-AI-003 | AI Assistant | Mocked LLM intent extraction uses PG totals & rejects hallucinated phrasing | Real HTTP + PG 18 + Mock LLM | Grounding guard rejected `99,999`, returned PG `1,200.00` | **PASSED** |
| IT-AI-004 | AI Assistant | Multi-turn context persists across follow-ups and clears on `/reset` | Real HTTP + PG 18 | Follow-up resolved `CATEGORY_SPENDING`; post-reset returned `UNKNOWN` | **PASSED** |
| IT-AI-005 | AI Assistant | Rejects empty and `>500`-char assistant queries with 400 | Real HTTP + PG 18 | Both rejected with `400` | **PASSED** |
| IT-EXP-001 | CSV Export | `GET /api/transactions/export` returns RFC-4180 CSV with formula neutralization | Real HTTP + PG 18 | Headers + `"'=CMD(""calc"")"` and `"Food, Dining"` verified | **PASSED** |
| IT-EXP-002 | CSV Export | Empty user dataset exports header-only CSV | Real HTTP + PG 18 | Returned `'ID,Date,Title,Type,Category,Amount,Description'` | **PASSED** |
| IT-SEC-001 | Security | Auth & user endpoints never expose password hashes | Real HTTP + PG 18 | No `password` or `$2b$` substring in any response | **PASSED** |
| IT-SEC-002 | Security | All 11 protected endpoint patterns reject unauthenticated requests | Real HTTP + PG 18 | All 11 returned `401` | **PASSED** |
| IT-SEC-003 | Security | SQL injection payloads are safely parameterized by Prisma | Real HTTP + PG 18 | Stored literal SQLi string without executing SQL | **PASSED** |
| IT-SEC-004 | Security | Login rate limiter enforces 429 after 10 failed attempts with `Retry-After` | Real HTTP + PG 18 | 11th attempt returned `429` with `Retry-After` header | **PASSED** |
| IT-FE-001 | Frontend ↔ Backend | `authService`, `transactionService`, `dashboardService`, `insightsService`, `assistantService` end-to-end | Real FE Services + Live Express + PG 18 | Registered, logged in, created tx, fetched dashboard/insights/AI, verified 401 `ApiError` | **PASSED** |
| IT-FE-002 | Offline-First Sync | Online login → offline create/edit/delete → reconnect auto-sync → idempotency → dedupe | Real FE Services + Live Express + PG 18 + Mock NetInfo | Synced edited item to PG, deleted removed item, `0` duplicates, `isTransactionRecorded=true` | **PASSED** |
| IT-FE-003 | SMS Pipeline | Native buffer → `autoSmsService` → `smsParserService` → confirm → PG + dedupe | Real FE Services + Live Express + PG 18 + Mock Native SMS | Filtered OTP, parsed credit-card spend as `EXPENSE`, confirmed 1 tx to PG | **PASSED** |
| IT-FE-004 | Voice Pipeline | Speech bridge → `voiceParserService` → backend persistence + `no-speech` error | Real FE Services + Live Express + PG 18 + Mock Speech | Parsed `"day before yesterday"` (`today-2d`) and saved `₹420` to PG | **PASSED** |
| IT-FE-005 | Export File Flow | `transactionService.exportTransactionsCsv` → `nativeExportModule` → disk CSV readback | Real FE Services + Live Express + PG 18 + Temp Disk Write | Wrote `expense-tracker-transactions-YYYY-MM-DD.csv` and verified exact contents | **PASSED** |
| IT-FE-006 | Theme Persistence | `settingsStorage` dark/light persistence + `applyThemeMode` global palette update | Real FE Services + Mock SecureStore | Saved `'dark'`/`'light'`, reloaded, verified `theme.colors` switch | **PASSED** |

### 4.2 Integration Code Coverage Summary (V8 Coverage)

- **Combined Integration Coverage:** Line **71.66%** (`6,073 / 8,475`) | Branch **59.57%** (`585 / 982`) | Function **74.83%** (`324 / 433`)
- **Backend Integration Coverage:** Line **65.17%** (`2,311 / 3,546`) | Branch **56.89%** (`223 / 392`) | Function **76.92%** (`70 / 91`)
  - All 5 route modules (`assistant.route.ts`, `auth.route.ts`, `dashboard.route.ts`, `transactions.route.ts`, `user.route.ts`), `prisma.ts`, and `health.controller.ts` achieved **100%** line coverage during HTTP integration runs.
- **Frontend Service Integration Coverage:** Line **76.32%** (`3,762 / 4,929`) | Branch **61.36%** (`362 / 590`) | Function **74.27%** (`254 / 342`)

---

## 5. Defects Found, Root Cause & Fixes

### Defect 1 (Fixed & Verified): Concurrent `AutoSmsService.drainPendingNativeSms()` Race Condition
- **ID:** `BUG-IT-001`
- **Severity:** Medium
- **Module:** [frontend/src/services/autoSmsService.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/services/autoSmsService.ts)
- **Root Cause:** `setSession()` invoked `this.drainPendingNativeSms()` without awaiting or guarding against overlapping drains. When a second `drainPendingNativeSms()` call ran concurrently (e.g., from `AppState` resume or `toggleAutoSmsDetection` while login drain was still awaiting SQLite/native storage), both invocations read the same buffered items from `nativeSmsModule.getPendingIncomingSms()` and called `clearPendingIncomingSms()` twice for the same IDs.
- **Fix Applied:** Added a shared `private drainPromise: Promise<void> | null = null` single-flight guard in `drainPendingNativeSms()` so overlapping callers await the active drain rather than reading the native buffer concurrently.
- **Verification:** Re-ran `IT-FE-003` (`40/40` integration passed) and all Phase 15 unit/regression tests (`113/113` + `87/87` passed) + `tsc --noEmit` (`0` errors).

### Defect 2 (Documented for Phase 17): Missing `FileProvider` Manifest Declaration for `FileExportModule.shareCsv`
- **ID:** `BUG-IT-002`
- **Severity:** Medium (Android 7.0+ Share Sheet fallback)
- **Modules:** [FileExportModule.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/FileExportModule.kt#L115-L123) & [AndroidManifest.xml](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/AndroidManifest.xml)
- **Finding:** `FileExportModule.shareCsv()` calls `FileProvider.getUriForFile(reactContext, "${reactContext.packageName}.provider", cacheFile)`, catching any exception and falling back to `Uri.fromFile(cacheFile)`. However, `AndroidManifest.xml` does not declare `<provider android:name="androidx.core.content.FileProvider" android:authorities="com.expensetracker.app.provider" .../>`. On Android 7.0+ (API 24+), `Uri.fromFile()` triggers `FileUriExposedException` when starting an `ACTION_SEND` chooser. Note: `saveCsvToDownloads()` (the primary Downloads export path) uses `MediaStore.Downloads` on API 29+ and is unaffected.

### Defect 3 (Documented for Phase 17): Stale `app-release.apk` vs `app-debug.apk`
- **ID:** `BUG-IT-003`
- **Severity:** High (if distributing the existing `app-release.apk` binary)
- **Finding:** Inspection of [manifest-merger-debug-report.txt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/build/outputs/logs/manifest-merger-debug-report.txt) vs [manifest-merger-release-report.txt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/build/outputs/logs/manifest-merger-release-report.txt) shows `app-debug.apk` (Oct 27) includes `android.permission.RECEIVE_SMS` and `.SmsReceiver`, whereas the older `app-release.apk` (Oct 25) predates the SMS receiver changes and lacks them. A fresh `./gradlew assembleRelease` is required before release distribution.

### Defect 4 (Documented for Phase 17): Incomplete Dark Mode Coverage in Auth Screens & Static Modals
- **ID:** `BUG-IT-004`
- **Severity:** Low / UI Consistency
- **Finding:** Static audit of all 13 screens and 40 components showed:
  - 10/13 authenticated screens (`HomeScreen`, `TransactionsScreen`, `InsightsScreen`, `AddTransactionScreen`, `ProfileScreen`, `SettingsScreen`, `SmartFeaturesScreen`, `SmsImportScreen`, `VoiceEntryScreen`, `AiAssistantScreen`), `App.tsx`, `AppNavigator.tsx`, and `MainTabNavigator.tsx` integrate `useSettings().isDark` and `NavigationDarkTheme`/`NavigationLightTheme`.
  - 3/13 auth/onboarding screens (`GetStartedScreen.tsx`, `LoginScreen.tsx`, `RegisterScreen.tsx`) and several child components/modals (e.g., `ChangePasswordModal.tsx`, `EditProfileModal.tsx`, `CurrencyPickerModal.tsx`, `DataPrivacyModal.tsx`, `DeleteAccountModal.tsx`, `SmsPrivacyModal.tsx`, `TransactionDetailModal.tsx`, `TransactionFilterModal.tsx`, `CategoryBreakdown.tsx`, `RecentTransactions.tsx`, `SpendingOverview.tsx`) have `0` references to `isDark` and bind static `theme.colors.*` values inside `StyleSheet.create(...)` at module evaluation time. On native Android/iOS (where `DARK_CSS` web overrides do not apply), toggling dark mode requires `isDark` style overrides on those modals/screens.

---

## 6. Database Integration Summary

- **Engine:** PostgreSQL 18 (isolated test instance on `127.0.0.1:55432/expense_tracker_test`)
- **Migrations Applied:** `20260920070752_init`, `20260920084936_update_schema`, `20260926041930_add_user_to_transaction`, `20261024164500_add_client_tx_id`
- **Database Tests:** **7/7 PASSED** (`IT-DB-001`..`IT-DB-007`)
- **Verified Behaviors:** Health probe (`SELECT 1`), Prisma CRUD, `P2003` foreign key enforcement, `P2002` unique email & `(userId, clientTxId)` enforcement, cascade deletion on `User` delete, data persistence across Express server restarts, and sanitized `503` response on database failure.

---

## 7. Security Integration Findings

- **Password Hashing:** `bcrypt` (cost factor 12) verified in PostgreSQL; plaintext passwords are never stored or returned.
- **JWT & Authorization:** All 11 protected endpoint patterns enforce `401` on missing/invalid/expired JWTs. Cross-user access checks confirm User A receives `403` on User B's `/api/users/:id` and `404` on User B's `/api/transactions/:id`.
- **Input & Query Safety:** Prisma parameterized queries prevented SQL injection payloads (`IT-SEC-003`). CSV export neutralizes `=`, `+`, `-`, `@`, `\t`, `\r` formula-injection prefixes (`IT-EXP-001`).
- **Rate Limiting:** `loginRateLimiter` enforced `429` with `Retry-After` on the 11th failed attempt (`IT-SEC-004`).
- **Frontend Secret Isolation:** Static scan of `frontend/src/` and `frontend/app.json` confirmed `0` backend secrets (`OPENAI_API_KEY`, `JWT_SECRET`, `DATABASE_URL`, `DIRECT_URL`, `sk-`) exist in frontend code.
- **Privacy:** Assistant tests confirmed User A's queries never aggregate User B's transactions, and logs in `integration-test-results/integration-test.log` have connection strings, Bearer tokens, and keys redacted.

---

## 8. Android Integration & Physical-Device Status

### Verified via Code, Manifest, Plugin & Build Artifact Inspection
- **Package ID:** `com.expensetracker.app` verified in [app.json](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/app.json), [app/build.gradle](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/build.gradle), and `output-metadata.json` (`debug` & `release`).
- **Expo Config Plugin:** [withIncomingSms.js](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/plugins/withIncomingSms.js) injects `android.permission.RECEIVE_SMS` and `.SmsReceiver` (`BROADCAST_SMS`, `SMS_RECEIVED`, priority `999`).
- **Native Kotlin Bridge Registration:** [MainApplication.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/MainApplication.kt) registers [SmsDetectionPackage.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/SmsDetectionPackage.kt), exposing both `SmsDetectionModule` and `FileExportModule`.
- **Kotlin SMS Pipeline:** [SmsReceiver.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/SmsReceiver.kt) groups multipart PDUs by sender, checks opt-in via [IncomingSmsStore.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/IncomingSmsStore.kt), persists up to 50 buffered items, and emits `onIncomingSms` when React Native is active.
- **APK Status:** `app-debug.apk` (193 MB, Oct 27) includes `RECEIVE_SMS`, `RECORD_AUDIO`, and `.SmsReceiver`; `app-release.apk` (90 MB, Oct 25) is stale and requires rebuild. (Note: `gradlew` wrapper could not execute inside the sandbox because `~/.gradle/wrapper/dists` is read-only.)

### Physical-Device Scenarios — **NOT TESTED** (`adb devices -l` empty; Redmi 9 / Redmi 9 Prime `07207d030406` unavailable)

| Manual ID | Scenario | Status | Exact Manual Verification Steps |
|---|---|---|---|
| MD-001 | APK Install & Cold Launch on Redmi 9 (`07207d030406`) | **NOT TESTED** | Connect device (`adb devices`), run `adb -s 07207d030406 install -r frontend/android/app/build/outputs/apk/debug/app-debug.apk`, launch app, verify login & dashboard render cleanly. |
| MD-002 | Live `RECEIVE_SMS` Broadcast & Background Drain | **NOT TESTED** | Enable Auto SMS Detection in Settings, grant `RECEIVE_SMS`, background/kill app, send test bank SMS (or `adb emu`/test SIM), reopen app, verify draft appears in Smart Features / SMS Import and is not duplicated. |
| MD-003 | Android Microphone & Speech Recognition (`RECORD_AUDIO`) | **NOT TESTED** | Open Voice Entry screen, grant mic permission, speak `"Spent 250 on lunch today"`, verify interim/final transcript, parsed preview, and save to backend. |
| MD-004 | Android `MediaStore.Downloads` CSV Export & File Open | **NOT TESTED** | Trigger Export Transactions in Profile/Settings, verify toast/alert, open Android Files/Downloads app, open `expense-tracker-transactions-*.csv` in a spreadsheet viewer. |
| MD-005 | Physical Airplane-Mode Offline Sync & App Force-Stop | **NOT TESTED** | Enable Airplane Mode, create 2 transactions, force-stop and reopen app (verify SQLite persistence), disable Airplane Mode, verify auto-sync to backend and zero duplicates. |
| MD-006 | Native Dark Mode Visual Inspection Across Modals | **NOT TESTED** | Switch Appearance to Dark in Settings on Redmi 9, inspect Home, Transactions, Insights, Settings modals (`ChangePasswordModal`, `TransactionDetailModal`), and Auth screens for contrast issues. |

---

## 9. Regression Testing Summary

Executed after the final `autoSmsService.ts` edit:
- **Backend Typecheck (`npx tsc --noEmit`):** **Passed (0 errors)**
- **Frontend Typecheck (`npm run typecheck`):** **Passed (0 errors)**
- **Phase 15 Backend Unit Suite (`backend/src/test/unit/*.test.ts`):** **62/62 Passed** (Line: `83.39%`, Branch: `73.23%`, Function: `92.39%`)
- **Phase 15 Frontend Unit Suite (`frontend/tests/unit/*.test.ts`):** **51/51 Passed** (Line: `83.68%`, Branch: `76.03%`, Function: `86.91%`)
- **Existing Frontend Regression Scripts (`test-voice-parser.ts`, `test-sms-parser.ts`, `test-voice-recognition.ts`, `test-phase14-fixes.ts`):** **87/87 Passed**
- **Phase 15 Fixes Non-Regression Confirmed:** Voice `"day before yesterday"` date ordering (`UT-VOICE-002`, `IT-FE-004`), memory-fallback `isTransactionRecorded` deduplication (`UT-OFFLINE-003`, `IT-FE-002`), and credit-card spend `EXPENSE` classification (`UT-SMS-005`, `IT-FE-003`) all pass.

---

## 10. Remaining Risks & Recommendations for Phase 17

### Remaining Risks
1. **No physical Android device verification** (`07207d030406` disconnected): MIUI/Android background broadcast restrictions, runtime permission dialogs, real microphone audio capture, and real SQLite native C++ module execution on-device remain unverified.
2. **Stale `app-release.apk`** lacks `RECEIVE_SMS` / `.SmsReceiver` until rebuilt.
3. **`FileExportModule.shareCsv()`** lacks a `FileProvider` manifest declaration, risking `FileUriExposedException` on Android 7.0+ if the share sheet flow is invoked.
4. **Native dark-mode gaps** on 3 auth screens and static modal `StyleSheet` definitions.

### Recommendations for Phase 17
1. Connect Redmi 9 / Redmi 9 Prime (`07207d030406`), rebuild release APK (`cd frontend/android && ./gradlew assembleRelease`), and execute `MD-001`–`MD-006`.
2. Add `<provider android:name="androidx.core.content.FileProvider" ...>` and `file_paths.xml` in `AndroidManifest.xml` (via Expo plugin or native config) for `FileExportModule.shareCsv()`.
3. Add `isDark` dynamic style support to `GetStartedScreen`, `LoginScreen`, `RegisterScreen`, and modal components (`ChangePasswordModal`, `EditProfileModal`, `TransactionDetailModal`, etc.).
4. Optionally add `jest` + `@testing-library/react-native` if component-level React Native rendering integration tests are desired in CI.

---

## 11. Generated Artifacts

- [INTEGRATION_TESTING_REPORT.md](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/INTEGRATION_TESTING_REPORT.md)
- [scripts/run-phase16-integration.mjs](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/scripts/run-phase16-integration.mjs)
- [backend/src/test/integration/integrationHelper.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/backend/src/test/integration/integrationHelper.ts)
- [backend/src/test/integration/dbAndEnv.integration.test.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/backend/src/test/integration/dbAndEnv.integration.test.ts)
- [backend/src/test/integration/auth.integration.test.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/backend/src/test/integration/auth.integration.test.ts)
- [backend/src/test/integration/transactions.integration.test.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/backend/src/test/integration/transactions.integration.test.ts)
- [backend/src/test/integration/dashboard.integration.test.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/backend/src/test/integration/dashboard.integration.test.ts)
- [backend/src/test/integration/assistant.integration.test.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/backend/src/test/integration/assistant.integration.test.ts)
- [backend/src/test/integration/exportAndSecurity.integration.test.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/backend/src/test/integration/exportAndSecurity.integration.test.ts)
- [frontend/tests/integration/frontendBackendFlow.integration.test.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/tests/integration/frontendBackendFlow.integration.test.ts)
- [integration-test-results/api-summary.json](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/integration-test-results/api-summary.json)
- [integration-test-results/database-summary.json](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/integration-test-results/database-summary.json)
- [integration-test-results/coverage-summary.json](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/integration-test-results/coverage-summary.json)
- [integration-test-results/backend-integration-results.json](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/integration-test-results/backend-integration-results.json)
- [integration-test-results/backend-integration-junit.xml](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/integration-test-results/backend-integration-junit.xml)
- [integration-test-results/frontend-integration-results.json](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/integration-test-results/frontend-integration-results.json)
- [integration-test-results/frontend-integration-junit.xml](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/integration-test-results/frontend-integration-junit.xml)
- [integration-test-results/integration-test.log](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/integration-test-results/integration-test.log)

