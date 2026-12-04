# Phase 20 — Incoming Credit SMS Detection Fix Report

**Package:** `com.expensetracker.app` (`versionName: "1.0.0"`, `versionCode: 1`)
**Target Device:** Redmi 9 Prime (`M2004J19C`, `07207d030406`, Android 10 / MIUI)
**Completion Timestamp:** `2026-12-04T12:37+05:30`

---

## 1. Actual Root Cause Analysis (`BUG-001`)

Tracing the full native + frontend SMS pipeline across `SmsReceiver.kt`, `SmsNotificationHelper.kt`, `IncomingSmsStore.kt`, `SmsDetectionModule.kt`, `autoSmsService.ts`, `smsParserService.ts`, and `SmsImportScreen.tsx` revealed multiple combined causes preventing incoming credit SMS detection and notification:

1. **Missing Real-World Credit Indicators in Native Filter & TS Parser (`SmsNotificationHelper.kt` & `smsParserService.ts`):**
   - Both filters missed Indian bank credit shorthands (`\bcr\b` ledger indicator, `"credit of/to/in/into..."`, `"transferred to your (a/c|acct|account|you)"`, `"deposited in/into"`, `"money received"`, `"amount received"`, `"payment received"`, `"refund received"`).
   - Directional UPI credit phrasing containing `"sent"` or `"paid"` (e.g., `"ABC sent you Rs. 450 via UPI"`, `"Rs. 500 paid to you"`) falsely matched `DEBIT_REGEX` (`sent` / `paid`) instead of credit.
2. **Aggressive `!\bdebited\b` Negation Bug:**
   - Both `SmsNotificationHelper.kt` and `smsParserService.ts` evaluated `hasCredit = CREDIT_REGEX... && !\bdebited\b`. Any refund or credit notice mentioning a prior debit (e.g., refund of a previously debited transaction) had `hasCredit` suppressed and fell back to `EXPENSE` or rejection.
3. **Bare Formatted Currency Amounts Rejected (`1,000.00` without `Rs`/`INR`/`₹`):**
   - Both native `AMOUNT_REGEX` and parser `amountRegexes` required `Rs`, `INR`, or `₹` next to the digits, dropping valid bank credit SMS formatted as `"credited with 1,000.00"`.
4. **Incomplete Balance Clause Stripping:**
   - Only `avl|avail|available|total|net|clear bal...` was stripped prior to extraction, leaving `"Closing Bal: Rs ..."`, `"Current Bal: Rs ..."`, `"Updated Bal: Rs ..."`, `"Bal: Rs ..."`, and trailing `"Cr."` inside balance-only messages (e.g., `"available balance is Rs 24,500.00 Cr."`) exposed to amount or credit misclassification.
5. **Credit Source Extraction Bugs (`smsParserService.ts` & `SmsNotificationHelper.kt`):**
   - `"Your account has been credited by Rs.750."` matched `(?:by|from)` onto `"Rs..."`; `"Rs.500 received from ABC via UPI."` lacked `$` / `via` / `through` stop tokens in `creditMatches`.
   - `SmsNotificationHelper.kt` lacked credit-specific notification title/copy (`"Expense Tracker — Money Received"` / `"An incoming transaction was detected. Tap to review."`).
6. **Native Boundary Queue Hygiene (`SmsReceiver.kt`):**
   - `SmsReceiver.kt` previously buffered all SMS broadcasts (including OTPs, promo ads, and non-financial texts) into `IncomingSmsStore` before checking relevance in `showTransactionNotification`. Filtering with `SmsNotificationHelper.isRelevantTransactionSms(body)` before buffering keeps the native queue restricted strictly to relevant debit/credit transactions.
7. **`Unrecognized Amount` Date Fallback in `smsParserService.ts`:**
   - One fallback return branch still used `new Date().toISOString().split('T')[0]` instead of `timeCtx.date` / `dateTime` / `receivedAt`.

---

## 2. Files Modified & Created

### Native Android ([frontend/android/app/src/main/java/com/expensetracker/app/](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/))
- [SmsNotificationHelper.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/SmsNotificationHelper.kt):
  - Added `SmsTransactionKind` (`DEBIT`, `CREDIT`, `NONE`) and `classifyTransactionKind(body)`.
  - Expanded credit & directional UPI/NEFT/IMPS/RTGS/`Cr` rules, card-phrase & `"Credit card payment"` / `"Credit card limit"` guards, payment/collect request guards, full balance-clause stripping (including trailing `Cr`/`Dr`), ambiguous dual-indicator rejection (`NONE`), bare formatted amount support (`1,000.00`), credit merchant guard (`Rs`, `INR`, `NEFT`, `IMPS`, `UPI`, `your`, `a/c`), credit-specific privacy notification copy (`"Expense Tracker — Money Received"`), and pure testable gate `shouldPostTransactionNotification(...)`.
- [SmsReceiver.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/main/java/com/expensetracker/app/SmsReceiver.kt):
  - Enforces `SmsNotificationHelper.isRelevantTransactionSms(body)` prior to buffering into `IncomingSmsStore` so non-transactional messages (OTP, promo, failed, balance-only) never enter the pending queue or notify, while preserving per-sender earliest valid `receivedAt` timestamps for multipart SMS.

### Frontend Parser & Tests
- [smsParserService.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/src/services/smsParserService.ts): Mirrored aligned balance-stripping, card/payment-request guards, credit vs debit classification, ambiguity safety rejection, Indian currency formats (`Rs.1,000`, `Rs 1000`, `INR 1,000.00`, `₹1,000`, `1,000.00`), clean credit source extraction, and consistent `timeCtx` preservation (`date`, `dateTime`, `receivedAt`).
- [phase19SmsNotificationsAndTimestamp.test.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/tests/unit/phase19SmsNotificationsAndTimestamp.test.ts): Updated closure callback typing helper so `tsc --noEmit` passes cleanly with zero errors.
- [SmsNotificationAndTimestampTest.kt](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/src/test/java/com/expensetracker/app/SmsNotificationAndTimestampTest.kt): Expanded native Kotlin JVM unit suite from `7` to `11` tests (covering credit recognition, OTP/promo/failed/limit/balance-Cr/ambiguous rejection, privacy-safe incoming money notification payloads, multipart dedupe, and detection-disabled suppression).
- [phase20CreditSms.test.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/tests/unit/phase20CreditSms.test.ts): Added `4` Phase 20 frontend unit test suites covering Patterns 1–4, UPI/NEFT/IMPS credits, Indian comma & bare amounts, balance exclusion, debit regression, refund/card-limit/card-payment/OTP/promo/failed/ambiguous cases, and `autoSmsService` timestamp + confirmation flow.
- [phase20CreditSms.integration.test.ts](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/tests/integration/phase20CreditSms.integration.test.ts) & [run-phase20-tests.mjs](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/scripts/run-phase20-tests.mjs): Added end-to-end live Express + PostgreSQL 18 test verifying incoming credit SMS -> notification tap -> `SmsImport` review -> `INCOME` parsing -> explicit user confirmation -> exact amount, type, timestamp, deduplication, and dashboard update.

---

## 3. Verification Results (All Executed After Final Edits)

| Suite / Check | Scope | Result |
|---|---|---|
| TypeScript Checks | `frontend` (`tsc --noEmit`) & `backend` (`tsc --noEmit`) | **0 errors** |
| Native Android JVM Unit Tests | `:app:testDebugUnitTest` (`SmsNotificationAndTimestampTest.kt`) | **11/11 passed, 0 failed, 0 skipped** |
| Phase 20 FE Unit & PG Integration | `scripts/run-phase20-tests.mjs` (`4` FE unit + `1` live PG int) | **5/5 passed, 0 failed** |
| Phase 15 Frontend Unit Tests | `tests/unit/*.test.ts` (`autoSmsAndNative`, `smsParser`, etc.) | **51/51 passed, 0 failed** |
| Phase 15 Backend Unit Tests | `src/test/unit/*.test.ts` (`assistant`, `auth`, `dashboard`, `transactions`) | **62/62 passed, 0 failed** |
| Legacy Frontend Regression Scripts | `test-voice-parser`, `test-sms-parser`, `test-voice-recognition`, `test-phase14-fixes` | **87/87 passed** (`9+17+26+35`) |
| Phase 16 Integration Suite | `scripts/run-phase16-integration.mjs` (live PG 18) | **40/40 passed, 0 failed** |
| Phase 17 E2E Suite | `scripts/run-phase17-e2e.mjs` (live PG 18) | **13/13 passed, 0 failed** |
| Phase 18 Bug-Fix Suite | `scripts/run-phase18-tests.mjs` (live PG 18) | **33/33 passed, 0 failed** |
| Phase 19 SMS Notification & Timestamp | `scripts/run-phase19-tests.mjs` (`6` FE unit + `1` live PG int) | **7/7 passed, 0 failed** |

---

## 4. Release APK & Physical Device Verification (`07207d030406`)

- **APK Artifact:** [app-release.apk](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/frontend/android/app/build/outputs/apk/release/app-release.apk) (`90M`, built `Dec 4 12:31`, `:app:assembleRelease` succeeded in `6m 38s`).
- **Decoded APK Manifest (`aapt2 dump xmltree`):**
  - `versionCode=1`, `versionName="1.0.0"`
  - `android.permission.POST_NOTIFICATIONS` & `android.permission.RECEIVE_SMS`
  - `MainActivity` (`launchMode=2` / `singleTask`), `com.expensetracker.app.SmsReceiver` (`BROADCAST_SMS`), and `androidx.core.content.FileProvider` confirmed.
- **Physical Device ADB Checks (`M2004J19C`, `07207d030406`, Android 10 / MIUI):**
  - Installed explicitly to primary user (`--user 0`) via `adb -s 07207d030406 install -r --user 0 app-release.apk` (`Success`, `lastUpdateTime=2026-12-04 12:36:09`).
  - `dumpsys package com.expensetracker.app` confirmed `SmsReceiver` filter registered and `User 0` `RECEIVE_SMS: granted=true`.
  - Cold-start notification launch (`am start -W --user 0 -a com.expensetracker.app.OPEN_SMS_DETECT -n com.expensetracker.app/.MainActivity --es navigateTo SmsImport --es smsId p20_adb_1 --ei notificationId 2020`) succeeded (`Status: ok`, `LaunchState: COLD`, `TotalTime: 730` ms, PID `26640`, `0` `AndroidRuntime:E` / `ReactNativeJS:E` crashes).
- **Manual Carrier / Live Money-Transfer Verification Required on Device:**
  - Live SIM/carrier SMS reception for actual outgoing & incoming UPI/bank transfers, notification tap UI flow on lock/home screen, and dashboard balance update require executing real transactions on Redmi 9 Prime (real telephony broadcasts cannot be forged from non-root `adb`).

---

## 5. Artifacts Generated

- [phase20-test-results/phase20-summary.json](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/phase20-test-results/phase20-summary.json)
- [phase20-test-results/coverage-summary.json](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/phase20-test-results/coverage-summary.json)
- [phase20-test-results/android-unit-junit.xml](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/phase20-test-results/android-unit-junit.xml)
- [phase20-test-results/phase20-fe-unit-junit.xml](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/phase20-test-results/phase20-fe-unit-junit.xml)
- [phase20-test-results/phase20-integration-junit.xml](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/phase20-test-results/phase20-integration-junit.xml)
- [phase20-test-results/phase20.log](file:///home/jaiathiyaa/Desktop/Expense%20Tracker/phase20-test-results/phase20.log)

