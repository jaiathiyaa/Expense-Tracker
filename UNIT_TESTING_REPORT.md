# Phase 15: Comprehensive Unit Testing Report — Expense Tracker

## Section 1: Project Testing Summary

- **Project Name:** Expense Tracker (React Native / Expo TypeScript Frontend + Node.js / Express / Prisma / PostgreSQL Backend)
- **Testing Phase:** Phase 15 — Comprehensive Unit Testing
- **Date and Time of Execution:** 2026-12-03 19:18:29 +05:30
- **Test Framework & Runtime:**
  - **Runtime:** Node.js `v24.21.0` built-in test runner (`node:test` + `node:assert/strict`) with native V8 code coverage (`--experimental-test-coverage`) and built-in JUnit XML (`--test-reporter=junit`) + custom JSON reporter ([scripts/test-json-reporter.mjs](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/scripts/test-json-reporter.mjs)).
  - **Backend TypeScript Execution:** `ts-node` (`10.9.2`) with `TS_NODE_FILES=true`.
  - **Frontend TypeScript Execution & Native Mocks:** `tsx` loader (`4.23.15` from local npx cache) + Node `module.registerHooks` & `Module._load` mock preload ([frontend/tests/setupMocks.mjs](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/tests/setupMocks.mjs)) mocking `react-native`, `expo-sqlite`, `expo-secure-store`, `@react-native-community/netinfo`, and `expo-speech-recognition`.
  - **Note on Jest / Vitest:** Inspection of `frontend/package.json` and `backend/package.json` confirmed neither Jest, React Native Testing Library, nor Vitest is installed in the repository; existing tests used standalone `tsx` and `ts-node` scripts. Per project constraints ("Use existing testing libraries and configuration wherever possible. Do not install unnecessary testing dependencies"), Node.js `v24.21.0`'s built-in `node:test` runner and native V8 coverage were used without adding external test packages.
- **Testing Scope:** Isolated unit testing of authentication, middleware, rate limiting, health check, transaction validation & management, dashboard & analytics calculations, CSV export & formula-injection protection, SMS parser, automatic SMS detection, offline SQLite/memory queue & sync, AI financial assistant (NLP, LLM grounding/validation, context, deterministic query math), dark/light theme & settings storage, voice parser & voice recognition, API client services, and general formatting/grouping/category/insights utilities. All external dependencies (Prisma/PostgreSQL, OpenAI API, `fetch`, `bcrypt`, SQLite, SecureStore, NetInfo, React Native native bridges, Speech Recognition) were mocked.

---

## Section 2: Testing Inventory

### Modules Inspected

- **Backend (`backend/src/`):**
  - Controllers: `auth.controller.ts`, `transaction.controller.ts`, `dashboard.controller.ts`, `assistant.controller.ts`, `user.controller.ts`, `health.controller.ts`
  - Services: `assistantContextService.ts`, `assistantLlmService.ts`, `assistantNlpService.ts`, `assistantQueryService.ts`
  - Middleware & Lib: `authMiddleware.ts`, `rateLimiter.ts`, `lib/prisma.ts`
  - Routes & Entrypoints (excluded from isolated unit tests / left for integration phase): `app.ts`, `index.ts`, `routes/*.route.ts`, `types/express.d.ts`
- **Frontend (`frontend/src/`):**
  - Utilities: `utils/transactionValidation.ts`, `utils/formatters.ts`, `utils/categories.ts`, `utils/dateGrouping.ts`, `utils/insightsHelpers.ts`
  - Services: `services/smsParserService.ts`, `services/autoSmsService.ts`, `services/nativeSmsModule.ts`, `services/offlineStorage.ts`, `services/offlineTransactionService.ts`, `services/syncService.ts`, `services/nativeExportModule.ts`, `services/voiceParserService.ts`, `services/voiceRecognitionService.ts`, `services/settingsStorage.ts`, `services/authStorage.ts`, `services/authService.ts`, `services/transactionService.ts`, `services/dashboardService.ts`, `services/insightsService.ts`, `services/assistantService.ts`
  - Theme & API: `theme/index.ts`, `api/config.ts`, `api/types.ts`
  - UI/Navigation/Context (inspected; UI component/screen rendering excluded from unit-only phase): `context/AuthContext.tsx`, `context/SettingsContext.tsx`, `screens/*.tsx`, `components/**/*.tsx`, `navigation/*.tsx`

### Existing Tests Discovered

- **Backend Integration Scripts (untouched; require live Neon PostgreSQL database, unreachable in offline sandbox):**
  - [runOfflineSyncTests.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/backend/src/test/runOfflineSyncTests.ts)
  - [runAiAssistantTests.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/backend/src/test/runAiAssistantTests.ts)
  - [runLlmIntegrationTests.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/backend/src/test/runLlmIntegrationTests.ts)
  - [runGroundedAssistantTests.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/backend/src/test/runGroundedAssistantTests.ts)
  - [runPhase4ContextTests.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/backend/src/test/runPhase4ContextTests.ts)
  - [runProductionFixTests.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/backend/src/test/runProductionFixTests.ts)
- **Frontend Standalone Unit Scripts (untouched; all 87 assertions verified passing):**
  - [test-voice-parser.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/test-voice-parser.ts) — 9/9 passed
  - [test-sms-parser.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/test-sms-parser.ts) — 17/17 passed
  - [test-voice-recognition.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/test-voice-recognition.ts) — 26/26 passed
  - [test-phase14-fixes.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/test-phase14-fixes.ts) — 35/35 passed

### New Unit Test Suites Added

- **Test Infrastructure:**
  - [scripts/test-json-reporter.mjs](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/scripts/test-json-reporter.mjs) — Node `node:test` JSON & coverage reporter
  - [frontend/tests/setupMocks.mjs](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/tests/setupMocks.mjs) — React Native & Expo module mock hook
  - [frontend/tests/unit/node-test.d.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/tests/unit/node-test.d.ts) — TypeScript ambient declarations for `node:test` and `node:assert/strict`
  - [backend/src/test/unit/testHelpers.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/backend/src/test/unit/testHelpers.ts) — Express Request/Response mock helpers
- **Backend Unit Test Files (`backend/src/test/unit/`):**
  - [auth.test.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/backend/src/test/unit/auth.test.ts) — 22 unit tests (`UT-AUTH-001`..`UT-AUTH-022`)
  - [transactions.test.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/backend/src/test/unit/transactions.test.ts) — 16 unit tests (`UT-TRANSACTION-001`..`UT-TRANSACTION-014`, `UT-EXPORT-001`..`UT-EXPORT-002`)
  - [dashboard.test.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/backend/src/test/unit/dashboard.test.ts) — 8 unit tests (`UT-DASHBOARD-001`..`UT-DASHBOARD-008`)
  - [assistant.test.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/backend/src/test/unit/assistant.test.ts) — 16 unit tests (`UT-AI-001`..`UT-AI-016`)
- **Frontend Unit Test Files (`frontend/tests/unit/`):**
  - [validationAndUtils.test.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/tests/unit/validationAndUtils.test.ts) — 8 unit tests (`UT-TRANSACTION-015`..`UT-TRANSACTION-016`, `UT-UTIL-001`..`UT-UTIL-006`)
  - [smsParser.test.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/tests/unit/smsParser.test.ts) — 14 unit tests (`UT-SMS-001`..`UT-SMS-014`)
  - [autoSmsAndNative.test.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/tests/unit/autoSmsAndNative.test.ts) — 8 unit tests (`UT-SMS-015`..`UT-SMS-022`)
  - [offlineStorageAndSync.test.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/tests/unit/offlineStorageAndSync.test.ts) — 7 unit tests (`UT-OFFLINE-001`..`UT-OFFLINE-007`)
  - [exportThemeVoiceAndApi.test.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/tests/unit/exportThemeVoiceAndApi.test.ts) — 14 unit tests (`UT-EXPORT-003`..`UT-EXPORT-006`, `UT-THEME-001`..`UT-THEME-003`, `UT-VOICE-001`..`UT-VOICE-004`, `UT-AUTH-023`..`UT-AUTH-024`, `UT-UTIL-007`)

---

## Section 3: Test Case Details

All 113 `node:test` unit tests executed in the final verification run are listed below, corresponding 1:1 to `unit-test-results/backend-results.json` (62 tests) and `unit-test-results/frontend-results.json` (51 tests).

| Test ID | Module | Test Case | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|
| UT-AI-001 | backend/assistantContextService | Stores, retrieves, and clears user context, ignoring GREETING and UNKNOWN | Context saved only for analytical intents and cleared on demand | Returned null for GREETING/UNKNOWN; saved and cleared analytical context | Passed |
| UT-AI-002 | backend/assistantContextService | Expires stale context after TTL | `getContext` returns `null` after TTL expiration | Expired context returned `null` | Passed |
| UT-AI-003 | backend/assistantQueryService | `roundToCents` and `sumAmounts` eliminate IEEE 754 floating-point drift | `roundToCents(1.005)=1.01`, `sumAmounts([0.1,0.2])=0.3` | Exact decimal values returned without drift | Passed |
| UT-AI-004 | backend/assistantQueryService | `resolveDateRange` deterministically resolves all presets | Accurate UTC start/end bounds for today, yesterday, this_week, last_week, this_month, last_month, this_year, and fallback | All date boundaries and labels matched expectations | Passed |
| UT-AI-005 | backend/assistantQueryService | `resolveSpecificMonth` handles full/abbreviated months and rejects invalid names | Valid months return range; invalid month returns `null` | `January 2026` returned `2026-01-31` end; `smarch` returned `null` | Passed |
| UT-AI-006 | backend/assistantQueryService | `getTotalExpenses`, `getTotalIncome`, `getTopCategories`, and comparisons compute deterministic values from mocked Prisma | Totals, percentages, and `INCREASED` trend computed accurately | `{total:4500.5,count:4}`, `{total:25000,count:1}`, 60%/40%, +50% | Passed |
| UT-AI-007 | backend/assistantLlmService | `validateStructuredIntent` normalizes valid payloads and rejects unsupported intents | Invalid payloads throw; valid fields normalized and limit clamped to 20 | Threw on unsupported intent/non-object; normalized category and limit=20 | Passed |
| UT-AI-008 | backend/assistantLlmService | `verifyGroundedPhrasing` accepts verified figures and rejects hallucinated or missing numbers | Accepts matching `en-IN` figures; rejects foreign/missing/empty text | Accepted verified string; rejected `99999`, missing sum, and empty text | Passed |
| UT-AI-009 | backend/assistantLlmService | `extractIntent` and `phraseGroundedAnswer` use mocked OpenAI client and fall back safely on error | Valid LLM intent returned; hallucinated phrasing triggers fallback template | Extracted `TOTAL_EXPENSE`; fell back to template on hallucination | Passed |
| UT-AI-010 | backend/assistantNlpService | `classifyIntent` maps greetings, expenses, income, comparisons, and unknown queries | Correct intent, datePreset, limit, and category extracted | All 12 test phrases classified accurately | Passed |
| UT-AI-011 | backend/assistantNlpService | `classifyIntent` resolves follow-up queries using active conversation context | Inherits intent/timeframe when context exists; returns `UNKNOWN` without context | Resolved timeframe/category follow-ups; returned `UNKNOWN` when null | Passed |
| UT-AI-012 | backend/assistantNlpService | `processQuery` executes deterministic totals in regex fallback mode without network | Returns `TOTAL_EXPENSE` with `total=2450`, `count=5`, `source=regex_fallback` | Returned deterministic INR-formatted response with expected metadata | Passed |
| UT-AI-013 | backend/assistant.controller | `chatWithAssistant` validates auth, message type, empty string, 500-char limit, and valid greeting | 401 unauth, 400 invalid/empty/>500 chars, 200 valid greeting | All status codes and validation errors matched | Passed |
| UT-AI-014 | backend/assistant.controller | `resetAssistantContext` requires auth and returns success on authenticated call | 401 unauth, 200 `{success:true}` when authenticated | Returned 401 and 200 `{success:true}` | Passed |
| UT-AI-015 | backend/assistantNlpService | `executeIntent` formats deterministic responses for INCOME, CATEGORY, TOP_CATEGORIES, LARGEST, COMPARISONS, AVERAGE_DAILY, GREETING & UNKNOWN | All intent handlers return formatted templates and structured `data` | All 10 intent templates and payloads matched expectations | Passed |
| UT-AI-016 | backend/assistantQueryService | Covers `getCategorySpending`, `getLargestExpenses`, `getWeeklyComparison`, `getAverageDailySpending` & `this_week`/`last_week` presets | Sanitized category query, largest list, `NO_CHANGE` weekly trend, daily avg=70 | All query results and `days=10`, `avgDaily=70` verified | Passed |
| UT-AUTH-001 | backend/auth.controller | Rejects registration when name is empty or whitespace | HTTP 400 with required error message | Returned 400 with `"Name and email are required..."` | Passed |
| UT-AUTH-002 | backend/auth.controller | Rejects registration when email is missing or non-string | HTTP 400 | Returned 400 | Passed |
| UT-AUTH-003 | backend/auth.controller | Rejects registration when password is shorter than 8 characters | HTTP 400 with 8-character message | Returned 400 with `"at least 8 characters"` | Passed |
| UT-AUTH-004 | backend/auth.controller | Rejects registration with 409 when normalized email already exists | HTTP 409 conflict | Email lowercased/trimmed and returned 409 | Passed |
| UT-AUTH-005 | backend/auth.controller | Creates user with normalized email and hashed password on valid input | HTTP 201 with trimmed name, lowercased email, bcrypt hash | Created user `u1` with mocked hash and returned 201 | Passed |
| UT-AUTH-006 | backend/auth.controller | Rejects login with empty email or password | HTTP 400 | Returned 400 | Passed |
| UT-AUTH-007 | backend/auth.controller | Rejects login with 401 when user does not exist | HTTP 401 `"Invalid email or password."` | Returned 401 with expected error | Passed |
| UT-AUTH-008 | backend/auth.controller | Rejects login with 401 when password comparison returns false | HTTP 401 | Returned 401 | Passed |
| UT-AUTH-009 | backend/auth.controller | Issues signed JWT token and user payload on valid login | HTTP 200 with verifiable JWT containing `userId` | Verified JWT `decoded.userId === 'u-42'` and user object | Passed |
| UT-AUTH-010 | backend/auth.controller | Returns 500 if `JWT_SECRET` is not configured during login | HTTP 500 | Returned 500 | Passed |
| UT-AUTH-011 | backend/auth.controller | `getMe` returns 401 when unauthenticated, 404 when missing, 200 when found | 401 / 404 / 200 | Returned 401, 404, and 200 with user payload | Passed |
| UT-AUTH-012 | backend/auth.controller | `updateProfile` validates name, email format, uniqueness and updates cleanly | 400 invalid inputs, 409 conflict, 200 normalized update | All validation, conflict, and update cases passed | Passed |
| UT-AUTH-013 | backend/auth.controller | `changePassword` validates length, difference, current password, and updates hash | 400 on invalid/same/wrong password; 200 with new hash | Verified hashed password updated on valid change | Passed |
| UT-AUTH-014 | backend/auth.controller | `deleteAccount` requires password confirmation and deletes user on match | 400 missing/wrong password; 200 deletes user | Verified user deletion called with `u1` and 200 returned | Passed |
| UT-AUTH-015 | backend/authMiddleware | Rejects missing or malformed Authorization header with 401 | HTTP 401, `next()` not called | Returned 401, `nextCalled === false` | Passed |
| UT-AUTH-016 | backend/authMiddleware | Rejects invalid or tampered JWT token with 401 | HTTP 401, `next()` not called | Returned 401, `nextCalled === false` | Passed |
| UT-AUTH-017 | backend/authMiddleware | Rejects JWT token missing `userId` claim with 401 | HTTP 401, `next()` not called | Returned 401, `nextCalled === false` | Passed |
| UT-AUTH-018 | backend/authMiddleware | Populates `req.user` and calls `next()` for valid JWT token | `req.user.id === 'user-99'` and `next()` invoked | `nextCalled === true` and `req.user.id === 'user-99'` | Passed |
| UT-AUTH-019 | backend/user.controller | `getUserById` enforces ownership (403) and returns user on match (200) | 403 cross-user, 200 own profile | Returned 403 and 200 | Passed |
| UT-AUTH-020 | backend/user.controller | `updateUserById` enforces ownership and trims/lowercases fields | HTTP 200 with trimmed name and lowercased email | Returned `Bob` and `bob@test.com` | Passed |
| UT-AUTH-021 | backend/rateLimiter | `rateLimiter` blocks requests exceeding max and clears on reset | Allows first 2, blocks 3rd with 429 + `Retry-After`, allows after `reset()` | Blocked 3rd with 429 and resumed after reset | Passed |
| UT-AUTH-022 | backend/health.controller | Health controller returns 200 healthy on DB ok and 503 unhealthy on DB error | 200 healthy / 503 unhealthy without leaking DB URL | Returned 200 and sanitized 503 | Passed |
| UT-DASHBOARD-001 | backend/dashboard.controller | `getDashboardSummary` returns 401 when user is unauthenticated | HTTP 401 | Returned 401 | Passed |
| UT-DASHBOARD-002 | backend/dashboard.controller | `getDashboardSummary` calculates `totalIncome`, `totalExpenses`, and `balance` accurately | `{totalIncome:75000.5, totalExpenses:23450.25, balance:51550.25}` | Exact calculated summary returned | Passed |
| UT-DASHBOARD-003 | backend/dashboard.controller | `getDashboardSummary` handles empty dataset by returning zero totals and balance | `{totalIncome:0, totalExpenses:0, balance:0}` | Returned zeroed summary | Passed |
| UT-DASHBOARD-004 | backend/dashboard.controller | `getCategoryBreakdown` aggregates expenses by category and converts amounts to numbers | Numeric category totals including `null` category | Returned `[{category:'Food & Dining',total:1250.75},{category:null,total:300}]` | Passed |
| UT-DASHBOARD-005 | backend/dashboard.controller | `getMonthlySummary` returns 6-month zero-padded summary with monthly income, expenses, and balance | 6 months returned; current month sums income=50000, expenses=2000, balance=48000 | Returned 6 months with exact monthly arithmetic | Passed |
| UT-DASHBOARD-006 | backend/dashboard.controller | `getAnalytics` rejects missing, malformed, or inverted date ranges with 400 | HTTP 400 for all invalid query sets | Returned 400 for all 4 invalid queries | Passed |
| UT-DASHBOARD-007 | backend/dashboard.controller | `getAnalytics` computes daily analytics, category aggregation, topMerchants, and excludes INCOME from spending | `totalSpending=1200`, `largestExpense=550`, `count=3`, `prevTotal=800`, 4 days | All summary, category, merchant, and time-series values matched | Passed |
| UT-DASHBOARD-008 | backend/dashboard.controller | `getAnalytics` selects weekly granularity for 32-93 day ranges and monthly for >93 day ranges | `week` for 61 days; `month` (12 buckets) for 365 days | Returned `week` and `month` with 12 time-series entries | Passed |
| UT-TRANSACTION-001 | backend/transaction.controller | `createTransaction` rejects unauthenticated create request with 401 | HTTP 401 | Returned 401 | Passed |
| UT-TRANSACTION-002 | backend/transaction.controller | `createTransaction` rejects missing title, amount, or type with 400 | HTTP 400 | Returned 400 | Passed |
| UT-TRANSACTION-003 | backend/transaction.controller | `createTransaction` rejects invalid transaction type with 400 | HTTP 400 | Returned 400 | Passed |
| UT-TRANSACTION-004 | backend/transaction.controller | `createTransaction` rejects zero, negative, and NaN amounts with 400 | HTTP 400 for `0`, `-50`, `'not-a-number'` | All 3 returned 400 | Passed |
| UT-TRANSACTION-005 | backend/transaction.controller | Returns existing transaction (200) on idempotent `clientTxId` match | HTTP 200 returning existing transaction via `x-idempotency-key` | Returned existing record with 200 | Passed |
| UT-TRANSACTION-006 | backend/transaction.controller | Handles `P2002` race condition by returning existing record | HTTP 200 returning existing record after `P2002` error | Returned existing record with 200 | Passed |
| UT-TRANSACTION-007 | backend/transaction.controller | Creates transaction with trimmed fields and decimal precision (201) | HTTP 201 with trimmed strings and `349.75` numeric amount | Saved trimmed values and returned 201 | Passed |
| UT-TRANSACTION-008 | backend/transaction.controller | `getAllTransactions` validates page, limit, order, sortBy, type, and date range bounds | HTTP 400 for all 8 invalid filter/pagination combinations | All 8 returned 400 | Passed |
| UT-TRANSACTION-009 | backend/transaction.controller | `getAllTransactions` returns paginated metadata accurately | `total=25, page=2, limit=10, totalPages=3, hasNextPage=true, hasPrevPage=true` | Returned exact pagination object | Passed |
| UT-TRANSACTION-010 | backend/transaction.controller | `getTransactionById` returns 404 when missing and 200 when owned | 404 / 200 | Returned 404 and 200 | Passed |
| UT-TRANSACTION-011 | backend/transaction.controller | `updateTransactionById` returns 404 if not owned/found and 200 when updated | 404 when `count=0`; 200 when `count=1` | Returned 404 and 200 with updated title | Passed |
| UT-TRANSACTION-012 | backend/transaction.controller | `deleteTransactionById` returns 404 when missing and 200 on deletion | 404 when `count=0`; 200 when `count=1` | Returned 404 and 200 | Passed |
| UT-TRANSACTION-013 | backend/transaction.controller | `deleteTransactionByRange` validates date order and returns `deletedCount` | 400 inverted dates; 200 `{deletedCount:4}` | Returned 400 and `{deletedCount:4}` | Passed |
| UT-TRANSACTION-014 | backend/transaction.controller | `getTransactionsByDateRange` and `getTransactionsByType` validate and return results | 400 missing dates; 200 filtered array | Returned 400 and 200 array | Passed |
| UT-EXPORT-001 | backend/transaction.controller | `exportTransactionsCsv` exports headers, escapes quotes/commas/newlines, and blocks formula injection | RFC-4180 CSV with `'` prefix on `=`, `+`, `@` and proper Content-Type/Disposition headers | Headers and sanitized rows matched specification | Passed |
| UT-EXPORT-002 | backend/transaction.controller | Empty transaction list exports header row only | HTTP 200 with `'ID,Date,Title,Type,Category,Amount,Description'` | Returned header-only CSV | Passed |
| UT-SMS-015 | frontend/autoSmsService | Ignores incoming SMS and returns empty unconfirmed list when user session is disabled/logged out | Does not save draft; returns `[]` | `saved === false`, `list === []` | Passed |
| UT-SMS-016 | frontend/autoSmsService | Drains valid pending SMS, generates ref-based `clientTxId`, saves unconfirmed draft, clears native buffer, and notifies subscribers | `clientTxId='sms_user-1_REF998877'`, `amount=450`, buffer cleared, listener notified | Draft saved, cleared `['native-1']`, listener invoked | Passed |
| UT-SMS-017 | frontend/autoSmsService | Uses deterministic fallback `clientTxId` when reference number is absent | `clientTxId='sms_u9_ADAXISBK_250_00_20261023'` | Generated exact fallback key | Passed |
| UT-SMS-018 | frontend/autoSmsService | Rejects OTP/invalid SMS and skips duplicate `clientTxId` without saving | 0 drafts saved; native buffer still cleared | `savedRecords.length === 0`, cleared `['otp-1','dup-1']` | Passed |
| UT-SMS-019 | frontend/autoSmsService | Handles native drain failure gracefully without throwing | Resolves without throwing unhandled error | Resolved cleanly | Passed |
| UT-SMS-020 | frontend/autoSmsService | `confirmTransaction` creates offline/synced tx with overrides, removes draft, and handles missing target | Returns `false` for missing id; creates tx with overrides and deletes draft | Returned `false` then `true`; created overridden payload and deleted `unconf-1` | Passed |
| UT-SMS-021 | frontend/autoSmsService | `discardTransaction` and `clearAll` invoke `offlineStorage` cleanup | Calls `deleteUnconfirmedSmsTransaction` and `clearAllUnconfirmedSms` | Called with `'id-5'` and `'u-clear'` | Passed |
| UT-SMS-022 | frontend/nativeSmsModule | Reports unsupported gracefully on non-Android platforms and handles Android native mocks | Unsupported on web; supported & subscribes to `onIncomingSms` on mocked Android | Returned unsupported on web; received `'live-1'` on Android mock | Passed |
| UT-EXPORT-003 | frontend/nativeExportModule | `sanitizeCsvCell` neutralizes `=`, `+`, `-`, `@`, tab, and carriage return formula prefixes | Prepends `'` on dangerous prefixes; leaves safe text/empty untouched | All 7 cases matched | Passed |
| UT-EXPORT-004 | frontend/nativeExportModule | `formatCsvCell` escapes commas, double quotes, and newlines | Wraps in quotes and doubles internal `"` | All 3 escaping cases matched | Passed |
| UT-EXPORT-005 | frontend/nativeExportModule | `generateCsvContent` creates header, rows, empty dataset, and `getDefaultFileName` formats date | CRLF CSV header + rows; empty header-only; `expense-tracker-transactions-YYYY-MM-DD.csv` | Exact CSV output and filename pattern verified | Passed |
| UT-EXPORT-006 | frontend/nativeExportModule | `saveCsvToDownloads` rejects empty content and delegates on mocked Android native module | Rejects empty string; returns native success on Android mock | Rejected empty; returned `{success:true, fileName:'custom.csv'}` | Passed |
| UT-THEME-001 | frontend/theme | `lightColors` and `darkColors` contain complete matching palette keys | Identical key sets; `NavigationLightTheme.dark=false`, `NavigationDarkTheme.dark=true` | All palette keys and navigation theme flags matched | Passed |
| UT-THEME-002 | frontend/theme | `applyThemeMode` mutates `theme.colors` and toggles mocked DOM attributes/style tag | Sets dark/light colors, `data-theme`, `dark-theme` class, and style element | Applied and reverted DOM & palette properties accurately | Passed |
| UT-THEME-003 | frontend/settingsStorage | `settingsStorage` persists and loads currency, appearance (`light`/`dark`/`system`), notifications, and autoSms using mocked SecureStore | Returns defaults initially; persists updated values | All 4 settings persisted and retrieved accurately | Passed |
| UT-VOICE-001 | frontend/voiceParserService | Parses numeric and spoken-word expense/income transcripts accurately | Extracts amount, type, and category for numeric, spoken-word, and salary transcripts | Lunch ₹250, Movie ₹500, Salary ₹45000 INCOME parsed | Passed |
| UT-VOICE-002 | frontend/voiceParserService | `extractDate` handles `yesterday` and `day before yesterday` accurately | `yesterday` = today-1d; `day before yesterday` = today-2d | Returned `2026-12-02` and `2026-12-01` (fixed BUG-001) | Passed |
| UT-VOICE-003 | frontend/voiceParserService | Rejects empty, missing-amount, and non-financial voice transcripts | `isValid=false` with appropriate `missingFields`; `extractAmount=null` | Empty/missing-amount rejected; fallback title `'Expense'` | Passed |
| UT-VOICE-004 | frontend/voiceRecognitionService | `voiceRecognitionService` handles Expo Go fallback and Web Speech API lifecycle | Expo Go returns guidance error; Web Speech delivers final transcript and resets state | Expo Go error verified; Web final `'Paid 200 for lunch'` delivered | Passed |
| UT-AUTH-023 | frontend/authStorage | `authStorage` saves, reads, and clears token via mocked SecureStore | Stores, retrieves, and deletes token | Saved, read `'jwt-token-abc'`, cleared to `null` | Passed |
| UT-AUTH-024 | frontend/authService | `authService` normalizes email/name on login and surfaces `ApiError` on 401 | Trims/lowercases email while preserving password; throws `ApiError(401)` | Normalized `'user@example.com'`, preserved `'Secret'`, threw `ApiError(401)` | Passed |
| UT-UTIL-007 | frontend/apiServices | `transactionService`, `dashboardService`, `insightsService`, and `assistantService` build URLs/headers and handle errors | Correct query params, endpoints, and parsed JSON responses | All service URLs and response payloads verified | Passed |
| UT-OFFLINE-001 | frontend/offlineStorage | `generateClientTxId` produces unique idempotency keys with `tx_` prefix | Unique strings starting with `tx_` | Generated distinct `tx_...` identifiers | Passed |
| UT-OFFLINE-002 | frontend/offlineStorage | `pendingToTransactionItem` normalizes pending record with `syncStatus` and `syncError` | Maps `clientTxId` to `id` and preserves status/error | Mapped `id='tx_1'`, `syncStatus='failed'`, `syncError='Network timeout'` | Passed |
| UT-OFFLINE-003 | frontend/offlineStorage | Memory-fallback `offlineStorage` orders pending queue FIFO, updates retry/status, reconciles, and checks recorded state | FIFO order `tx_a` then `tx_b`; retryCount=1 on fail; reconciled in cache; `isTransactionRecorded=true` | All FIFO, retry, reconciliation, and dedupe checks passed (fixed BUG-002) | Passed |
| UT-OFFLINE-004 | frontend/offlineStorage | Mocked SQLite mode initializes tables and executes queries for pending, cached, profile, and unconfirmed SMS | Creates schema tables and maps SQL rows cleanly | Schema SQL executed; rows mapped for pending, profile, and recorded check | Passed |
| UT-OFFLINE-005 | frontend/offlineTransactionService | `mergeAndDeduplicate` prioritizes pending over matching cached records | Pending item overrides matching `clientTxId`; sorted by date desc | Returned 2 items with pending item first | Passed |
| UT-OFFLINE-006 | frontend/offlineTransactionService | `createTransaction` saves offline when token is null and syncs online when connected | Offline returns `isOffline=true, syncStatus='pending'`; online returns `synced` | Verified both offline and online creation paths | Passed |
| UT-OFFLINE-007 | frontend/syncService | `syncService` handles empty queue, successful sync, 401 auth pause, and failed retry transitions | Unauth error, empty queue no-op, partial fail marks `failed`, `retryFailed` clears queue | All sync state transitions verified | Passed |
| UT-SMS-001 | frontend/smsParserService | Parses HDFC Bank debit SMS with merchant, amount, date, account hint, and ref | EXPENSE, 450, Swiggy, Food & Dining, `2026-10-23`, `HDFC **1234`, HIGH | All fields matched | Passed |
| UT-SMS-002 | frontend/smsParserService | Parses SBI Bank debit SMS with Ref No and comma-separated amount | EXPENSE, 1200.5, Amazon, Shopping, `239048`, `SBI **4321` | All fields matched | Passed |
| UT-SMS-003 | frontend/smsParserService | Parses ICICI UPI debit SMS and strips VPA handle | EXPENSE, 350, Food & Dining, `2026-10-23` | All fields matched | Passed |
| UT-SMS-004 | frontend/smsParserService | Parses Axis Bank card spend SMS | EXPENSE, 620, Starbucks, `AXIS **9012` | All fields matched | Passed |
| UT-SMS-005 | frontend/smsParserService | Parses Credit Card spent SMS as EXPENSE (not INCOME) | EXPENSE, 850 | Returned `EXPENSE`, 850 (fixed BUG-003) | Passed |
| UT-SMS-006 | frontend/smsParserService | Parses generic UPI payment SMS and extracts reference number | EXPENSE, 150, `Chai Point`, `2394820938` | All fields matched | Passed |
| UT-SMS-007 | frontend/smsParserService | Detects salary credit and refund credit as INCOME | Salary 45000 INCOME (`Salary`); Refund 299 INCOME (`Other`) | Both income messages parsed accurately | Passed |
| UT-SMS-008 | frontend/smsParserService | Rejects OTP, verification code, promotional, failed, cancelled, and balance-only SMS | `isValid=false` for all 6 non-transaction messages | All 6 rejected | Passed |
| UT-SMS-009 | frontend/smsParserService | Disentangles preceding available balance from actual debit amount | Extracts 350 (not 50000 balance) | Extracted 350 and `Zomato` | Passed |
| UT-SMS-010 | frontend/smsParserService | Handles empty, malformed, unknown sender, and unicode whitespace SMS safely | Empty/malformed invalid; unicode NBSP/ZWSP parsed cleanly | All empty/malformed rejected; unicode SMS parsed 275.5 | Passed |
| UT-SMS-011 | frontend/smsParserService | Identifies bank hint from sender ID when body omits bank name | `accountHint='HDFC Alert'`, `Entertainment` | Matched `HDFC Alert` and `Entertainment` | Passed |
| UT-SMS-012 | frontend/smsParserService | `guessCategory` maps expense and income categories accurately | Maps Bills, Health, Housing, Education, Personal Care, Freelance, Investments | All 7 category mappings matched | Passed |
| UT-SMS-013 | frontend/smsParserService | `parseBatchSms` splits multiple messages and handles empty batch | Empty -> `[]`; 2-chunk batch -> 2 parsed transactions | Returned `[]` and 2 items (450, 1200) | Passed |
| UT-SMS-014 | frontend/smsParserService | `flagDuplicates` marks matching transactions and ignores invalid or unmatched ones | First flagged `true`, second `false`, invalid `undefined` | Exact duplicate flags applied | Passed |
| UT-TRANSACTION-015 | frontend/transactionValidation | Accepts valid expense and income form inputs with decimal precision | `isValid=true`, empty errors, `parsedAmount=450.75` | Validated cleanly with `450.75` | Passed |
| UT-TRANSACTION-016 | frontend/transactionValidation | Rejects empty title, 1-char title, zero/negative/excessive amount, invalid type, missing category, and invalid date | `isValid=false` with field-specific errors and `parsedAmount=0` on invalid amount | All invalid fields caught with expected errors | Passed |
| UT-UTIL-001 | frontend/formatters | Formats INR with Lakhs/Crores grouping, USD with standard thousands, JPY with 0 decimals, and handles NaN/negative/sign | `₹12,34,567.50`, `-₹450.00`, `+₹450.00`, `$1,234,567.89`, `¥1,501`, `₹0.00` | All 6 currency formats matched | Passed |
| UT-UTIL-002 | frontend/formatters | `setActiveCurrencyCode` ignores unsupported codes and updates `formatINR` | Switches to USD; ignores `'XYZ_FAKE'` | Currency stayed `'USD'` and formatted `$100.00` | Passed |
| UT-UTIL-003 | frontend/formatters | `getTimeOfDayGreeting` returns valid greeting and `formatTransactionDate` formats Today, Yesterday, older, and invalid dates | Valid greeting; `Today, ...`, `Yesterday, ...`, raw string for invalid date | All greeting and date cases matched | Passed |
| UT-UTIL-004 | frontend/categories | `getCategoryDefinition` matches case-insensitively and provides fallback for unknown categories | Exact match on `'food & dining'`; custom fallback icons for EXPENSE/INCOME | Matched `'food'` and custom fallbacks | Passed |
| UT-UTIL-005 | frontend/dateGrouping | `groupTransactionsByDate` groups Today, Yesterday, historical dates, and invalid dates cleanly | 4 groups (`Today`, `Yesterday`, historical, `Other Transactions`); `[]` for empty | All 4 groups and empty input matched | Passed |
| UT-UTIL-006 | frontend/insightsHelpers | `todayUTC`, `getPeriodBounds`, `formatChartLabel`, `percentageChange`, `clampPct`, and `selectAxisLabels` work across edge cases | Valid UTC bounds, formatted labels, null/isNew/delta %, clamped %, sparse axis labels | All helper assertions passed | Passed |

*(Legacy Frontend Standalone Regression Scripts also executed and passing: `test-voice-parser.ts` 9/9, `test-sms-parser.ts` 17/17, `test-voice-recognition.ts` 26/26, `test-phase14-fixes.ts` 35/35 — 87/87 assertions passed.)*

---

## Section 4: Test Execution Summary

| Metric | Result |
|---|---|
| Total tests executed (`node:test` unit suite) | 113 (62 Backend + 51 Frontend) |
| Passed | 113 |
| Failed | 0 |
| Skipped | 0 |
| Pass percentage (`Passed / Total Executed × 100`) | 100.00% |
| Statement coverage | N/A separately (Node.js V8 `--experimental-test-coverage` reports Line, Branch, and Function coverage; see Line coverage below) |
| Branch coverage | 74.95% combined (1,089 / 1,453) — Backend: 73.23%, Frontend: 75.96% |
| Function coverage | 87.90% combined (436 / 496) — Backend: 92.39%, Frontend: 86.88% |
| Line coverage | 83.47% combined (7,272 / 8,712) — Backend: 83.39%, Frontend: 83.52% |

**Skipped-Test Counting Rule:** Pass percentage is computed as `Passed / Total Executed × 100`. Skipped tests (0 in this phase) are tracked separately and excluded from the `Total Executed` denominator if any exist; in this run `Skipped = 0`, so `113 / 113 × 100 = 100.00%`. Note that the 6 existing backend files in `backend/src/test/run*.ts` were not executed as unit tests because they are HTTP/PostgreSQL integration tests requiring live database connectivity (blocked in sandbox and out of unit-test scope).

---

## Section 5: Failed Test Details

During the initial run of the new frontend unit test suite, **3 tests failed** and revealed genuine production bugs (listed below and in Section 6). After fixing the root causes in production source code and re-running all suites, **0 failures remain**.

### Failure 1 (Resolved)
- **Test ID:** `UT-VOICE-002`
- **Module:** `frontend/src/services/voiceParserService.ts`
- **Failure Reason:** `extractDate('Paid 100 day before yesterday')` returned yesterday's date (`2026-12-02`) instead of two days ago (`2026-12-01`).
- **Error Message:** `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal: + actual '2026-12-02' - expected '2026-12-01'`
- **Root Cause:** `if (lower.includes('yesterday'))` preceded `if (lower.includes('day before yesterday'))`, short-circuiting because `'day before yesterday'` contains the substring `'yesterday'`.
- **Fix Applied:** Reordered the conditional in `extractDate` ([voiceParserService.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/services/voiceParserService.ts#L308-L316)) to check `'day before yesterday'` before `'yesterday'`.
- **Final Status:** **Passed**

### Failure 2 (Resolved)
- **Test ID:** `UT-OFFLINE-003`
- **Module:** `frontend/src/services/offlineStorage.ts`
- **Failure Reason:** `offlineStorage.isTransactionRecorded('u_mem', 'tx_a')` returned `false` in memory-fallback mode even though `'tx_a'` was stored in `pendingTransactions` (and later in `cachedTransactions`).
- **Error Message:** `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal: false !== true`
- **Root Cause:** `savePendingTransaction` keyed `memoryStore.pendingTransactions` by `record.clientTxId`, whereas `isTransactionRecorded` looked up `${userId}:${clientTxId}` and omitted checking `memoryStore.cachedTransactions`.
- **Fix Applied:** Updated `isTransactionRecorded` memory-fallback branch ([offlineStorage.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/services/offlineStorage.ts#L683-L691)) to look up `pendingTransactions.get(clientTxId)` verifying `userId`, and check `cachedTransactions` by `userId` and `clientTxId`.
- **Final Status:** **Passed**

### Failure 3 (Resolved)
- **Test ID:** `UT-SMS-005`
- **Module:** `frontend/src/services/smsParserService.ts`
- **Failure Reason:** `'Rs 850.00 spent on HDFC Credit Card ending 5678 at Swiggy on 23-10-2026.'` was classified as `INCOME` instead of `EXPENSE`.
- **Error Message:** `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal: + actual 'INCOME' - expected 'EXPENSE'`
- **Root Cause:** `hasCredit` matched `\bcredit\b` inside `"Credit Card"` while only excluding `\bdebited\b`, not `"spent"` / `"paid"` or card noun phrases.
- **Fix Applied:** Stripped `\bcredit\s+(?:card|limit|line|score)\b` before testing `hasCredit` in `parseSingleSms` ([smsParserService.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/services/smsParserService.ts#L340-L343)).
- **Final Status:** **Passed**

---

## Section 6: Bugs Discovered

| Bug ID | Description | Severity | Affected Module | Reproduction Steps | Fix Status |
|---|---|---|---|---|---|
| BUG-001 | `extractDate()` checks `'yesterday'` before `'day before yesterday'`, causing `"day before yesterday"` voice transcripts to resolve to `today - 1 day` instead of `today - 2 days`. | Medium | [voiceParserService.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/services/voiceParserService.ts#L308-L316) | Call `extractDate('Paid 100 day before yesterday')`. | **Fixed & Verified** |
| BUG-002 | `offlineStorage.isTransactionRecorded()` memory-fallback queried `pendingTransactions` with key `${userId}:${clientTxId}` instead of `clientTxId` and did not check `cachedTransactions`, causing duplicate detection to return `false` on web/memory fallback. | High | [offlineStorage.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/services/offlineStorage.ts#L683-L691) | Save a pending transaction in memory-fallback mode (`Platform.OS === 'web'`) and call `isTransactionRecorded(userId, clientTxId)`. | **Fixed & Verified** |
| BUG-003 | `parseSingleSms()` matched `\bcredit\b` inside `"Credit Card"`, misclassifying `"spent on HDFC Credit Card"` SMS alerts as `INCOME` instead of `EXPENSE`. | High | [smsParserService.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/services/smsParserService.ts#L340-L343) | Call `parseSingleSms('Rs 850.00 spent on HDFC Credit Card ending 5678 at Swiggy on 23-10-2026.')`. | **Fixed & Verified** |

---

## Section 7: Coverage Gaps

### Module-Level Coverage Observed (V8 Coverage)

- **Backend (`83.39%` lines, `73.23%` branches, `92.39%` functions):**
  - `assistantQueryService.ts`: 99.76% lines / 73.33% branches / 100.00% functions
  - `health.controller.ts`: 100.00% lines / 75.00% branches / 100.00% functions
  - `rateLimiter.ts`: 96.67% lines / 77.78% branches / 75.00% functions (interval cleanup callback not triggered in unit test)
  - `assistantLlmService.ts`: 91.04% lines / 72.88% branches / 90.00% functions (`getClient()` OpenAI constructor branch with real env API key uncovered)
  - `dashboard.controller.ts`: 90.10% lines / 81.94% branches / 94.44% functions (error-catch 500 branches)
  - `auth.controller.ts`: 89.83% lines / 80.33% branches / 100.00% functions (500 catch blocks)
  - `authMiddleware.ts`: 87.50% lines / 81.82% branches / 100.00% functions (`JWT_SECRET` missing 500 branch)
  - `assistantContextService.ts`: 82.50% lines / 77.78% branches / 71.43% functions (`MAX_SESSIONS=5000` eviction loop not hit)
  - `transaction.controller.ts`: 79.62% lines / 72.64% branches / 100.00% functions (500 catch blocks, missing date/type validation branches in legacy helpers)
  - `assistant.controller.ts`: 78.75% lines / 85.00% branches / 100.00% functions (30-req/min rate limit 429 branch & 500 catch)
  - `assistantNlpService.ts`: 67.17% lines / 64.71% branches / 71.43% functions (zero-count empty template branches & `enableLlmPhrasing` branch inside `executeIntent`)
  - `user.controller.ts`: 63.37% lines / 38.46% branches / 100.00% functions (`P2025` / `P2002` Prisma known error branches)
  - **Excluded from backend unit coverage:** `app.ts`, `index.ts`, `routes/*.route.ts` (Express app wiring & route registration belong to HTTP integration testing).

- **Frontend (`83.52%` lines, `75.96%` branches, `86.88%` functions):**
  - `categories.ts`, `dateGrouping.ts`, `transactionValidation.ts`: 100.00% lines / 100.00% functions
  - `theme/index.ts`: 98.15% lines / 92.00% branches / 100.00% functions
  - `voiceParserService.ts`: 97.31% lines / 85.19% branches / 100.00% functions
  - `smsParserService.ts`: 97.09% lines / 87.27% branches / 91.67% functions
  - `insightsHelpers.ts`: 96.32% lines / 89.19% branches / 100.00% functions
  - `formatters.ts`: 94.44% lines / 85.45% branches / 95.24% functions
  - `settingsStorage.ts`: 92.05% lines / 78.13% branches / 100.00% functions
  - `dashboardService.ts`, `insightsService.ts`, `autoSmsService.ts`, `authStorage.ts`, `syncService.ts`: 81.37%–89.01% lines
  - `nativeSmsModule.ts`, `nativeExportModule.ts`, `transactionService.ts`, `assistantService.ts`, `authService.ts`: 69.66%–78.87% lines (timeout/AbortError, `shareCsv`, `deleteTransaction`, `updateProfile`, `changePassword`, `deleteAccount` HTTP wrapper branches)
  - `offlineTransactionService.ts`: 67.33% lines / 78.95% branches (401 during `createTransaction` and `getTransactions` online/offline pagination branches)
  - `offlineStorage.ts`: 66.99% lines / 58.14% branches (several SQLite `db` error catch blocks and `cacheTransactions`/`reconcilePendingWithServer` SQL branches)
  - `voiceRecognitionService.ts`: 65.02% lines / 48.33% branches (native `ExpoSpeechRecognitionModule` event-listener error/nomatch/end branches)
  - **Excluded from unit-only scope:** React Native `.tsx` screens, components, navigation stacks, and React Context providers (`App.tsx`, `AuthContext.tsx`, `SettingsContext.tsx`, `screens/*.tsx`, `components/**/*.tsx`), which require component/UI integration testing.

---

## Section 8: Commands Executed

1. **Backend TypeScript Typecheck & Unit Test Suite (with V8 coverage, JSON & JUnit XML output):**
   ```bash
   cd backend && npx tsc --noEmit && TS_NODE_FILES=true node -r ts-node/register --test --experimental-test-coverage --test-coverage-include="src/**/*.ts" --test-coverage-exclude="src/test/**" --test-reporter=spec --test-reporter-destination=stdout --test-reporter=junit --test-reporter-destination=../unit-test-results/backend-junit.xml --test-reporter=../scripts/test-json-reporter.mjs --test-reporter-destination=../unit-test-results/backend-results.json src/test/unit/*.test.ts
   ```
   - **Exit Code:** `0` (`tsc --noEmit`: 0 errors; `node:test`: 62 passed, 0 failed, 0 skipped; Line coverage: 83.39%, Branch: 73.23%, Function: 92.39%).

2. **Frontend TypeScript Typecheck & Unit Test Suite (with V8 coverage, JSON & JUnit XML output):**
   ```bash
   cd frontend && npm run typecheck && node --import ./tests/setupMocks.mjs --import ~/.npm/_npx/fd45a72a545557e9/node_modules/tsx/dist/loader.mjs --test --experimental-test-coverage --test-coverage-include="src/**/*.ts" --test-coverage-exclude="tests/**" --test-reporter=spec --test-reporter-destination=stdout --test-reporter=junit --test-reporter-destination=../unit-test-results/frontend-junit.xml --test-reporter=../scripts/test-json-reporter.mjs --test-reporter-destination=../unit-test-results/frontend-results.json tests/unit/*.test.ts
   ```
   - **Exit Code:** `0` (`tsc --noEmit`: 0 errors; `node:test`: 51 passed, 0 failed, 0 skipped; Line coverage: 83.52%, Branch: 75.96%, Function: 86.88%).

3. **Existing Frontend Regression Scripts:**
   ```bash
   TSX=~/.npm/_npx/fd45a72a545557e9/node_modules/.bin/tsx; cd frontend && $TSX test-voice-parser.ts && $TSX test-sms-parser.ts && $TSX test-voice-recognition.ts && $TSX test-phase14-fixes.ts
   ```
   - **Exit Code:** `0` (9/9 + 17/17 + 26/26 + 35/35 = 87/87 assertions passed).

4. **Combined Coverage Summary Generation:**
   - Generated [unit-test-results/coverage-summary.json](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/unit-test-results/coverage-summary.json) from `backend-results.json` and `frontend-results.json`.

---

## Section 9: Final Assessment

- **Unit Testing Status:** **PASSED** — All 113 `node:test` unit tests (62 backend + 51 frontend) and all 87 existing frontend regression assertions passed after the final edits, with `tsc --noEmit` passing cleanly in both `backend` and `frontend`.
- **Remaining Failures:** None (`0` failed, `0` skipped).
- **Coverage Limitations:**
  - Node.js built-in V8 coverage does not report a separate statement percentage (Line, Branch, and Function coverage are measured instead).
  - React Native `.tsx` screens, components, and contexts (`AuthContext.tsx`, `SettingsContext.tsx`) and Express route wiring (`app.ts`, `routes/*.ts`) were outside the pure unit-testing scope.
  - Existing backend integration scripts (`backend/src/test/run*.ts`) depend on a live Neon PostgreSQL instance, which is unreachable in the offline sandbox.
- **Recommended Next Testing Phase:** Phase 16 — Integration & Component Testing (Express route integration tests with a local test PostgreSQL instance / Docker DB, and React Native Testing Library component/screen tests once `jest` / `jest-expo` and `@testing-library/react-native` are installed).

