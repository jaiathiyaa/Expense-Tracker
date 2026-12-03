# Phase 17: Release Readiness Report — Expense Tracker (`com.expensetracker.app`)

**Report Date:** `2026-12-03 20:25 IST` (`2026-12-03T14:55:03.416Z`)  
**Release Artifact:** `frontend/android/app/build/outputs/apk/release/app-release.apk`  
**Overall Release Status:** **READY FOR PHYSICAL-DEVICE QA SIGN-OFF** *(Automated Unit, Integration, E2E, Release APK Build, and ADB Install/Launch all green; interactive physical-device UI/carrier SMS/Share-Sheet walkthroughs remain manual before public distribution)*

---

## 1. Release Build Artifact Verification

| Property | Verified Value |
| :--- | :--- |
| **Application / Package ID** | `com.expensetracker.app` |
| **Variant** | `release` (`SINGLE` universal APK) |
| **Version Name / Code** | `1.0.0` (`versionCode: 1`) |
| **SDK Levels** | `minSdk: 24`, `targetSdk: 36`, `compileSdk: 37` |
| **Build Timestamp** | `2026-12-03 20:19:45.081924609 +0530` (`BUILD SUCCESSFUL in 4m 49s`) |
| **APK Size** | `90M` (`frontend/android/app/build/outputs/apk/release/app-release.apk`) |
| **Metadata File** | `frontend/android/app/build/outputs/apk/release/output-metadata.json` |
| **JS Bundle / Assets** | `index.android.bundle` (`1439` modules, `38` assets copied, R8 minified) |
| **Signing Config** | `signingConfigs.debug` (per existing `frontend/android/app/build.gradle` — see Production Sign-off Notes below) |

---

## 2. Manifest, Permissions & Native Module Checklist

Verified directly inside the compiled APK using `aapt2 dump xmltree frontend/android/app/build/outputs/apk/release/app-release.apk --file AndroidManifest.xml` and on device via `dumpsys package com.expensetracker.app`:

| Component / Permission | Status | Details |
| :--- | :---: | :--- |
| `android.permission.RECEIVE_SMS` | **VERIFIED** | Present in APK manifest & injected consistently via `frontend/plugins/withIncomingSms.js` |
| `android.permission.RECORD_AUDIO` | **VERIFIED** | Present in APK manifest (`granted=true` on device `07207d030406`) |
| `com.expensetracker.app.SmsReceiver` | **VERIFIED** | Registered with `android.permission.BROADCAST_SMS`, `exported="true"`, `android.provider.Telephony.SMS_RECEIVED` |
| `SmsDetectionPackage` & Native Modules | **VERIFIED** | Linked in `MainApplication.kt`; compiles `SmsDetectionModule.kt` and `FileExportModule.kt` |
| `androidx.core.content.FileProvider` | **VERIFIED** | Added in `AndroidManifest.xml` (`authorities="com.expensetracker.app.provider"`, `exported="false"`, `grantUriPermissions="true"`) |
| `res/xml/file_paths.xml` | **VERIFIED** | Scoped exclusively to `<cache-path name="shared_exports" path="exports/" />` (no broad filesystem exposure) |

---

## 3. Quality Gate Summary (All Runs Executed After Final Code Edit)

| Gate | Scope | Outcome |
| :--- | :--- | :--- |
| **Static Typing** | Frontend & Backend `tsc --noEmit` | **PASS** (`0` errors) |
| **Phase 15 Unit Tests** | Backend (`62/62`) + Frontend (`51/51`) + Legacy Frontend Scripts (`87/87`) | **PASS** (`200/200` total assertions/tests, `0` failed) |
| **Phase 16 Integration** | Isolated PostgreSQL 18 + Live Express API + Frontend Service Flow | **PASS** (`40/40`, `0` failed) |
| **Phase 17 E2E** | User Journeys `E2E-001` – `E2E-013` (incl. OS process restarts & Mock OpenAI) | **PASS** (`13/13`, `0` failed; `75.11%` lines covered) |
| **Phase 16 Defects** | `BUG-IT-002` (FileProvider), `BUG-IT-003` (APK Rebuild), `BUG-IT-004` (Dark Mode) | **FIXED & VERIFIED** |
| **Physical Device Install** | `M2004J19C` / Redmi 9 Prime (`07207d030406`, Android 10 API 29) | **PASS** (`adb install -r Success`, launched PID `26033`, 0 `AndroidRuntime` errors) |

---

## 4. Production Release Caveats & Manual Verification Checklist

Before distributing publicly (Play Store / production rollout):
1. **Release Keystore Signing:** `frontend/android/app/build.gradle` currently assigns `signingConfig signingConfigs.debug` to the `release` buildType. Replace with a dedicated private release keystore before Play Store submission.
2. **Android 10 MIUI Restricted SMS Permission:** On Redmi 9 / MIUI Android 10 (`M2004J19C`), `dumpsys package` shows `android.permission.RECEIVE_SMS` has flag `RESTRICTION_INSTALLER_EXEMPT`. If side-loaded via USB/APK, ensure **Settings -> Apps -> Permissions -> Receive SMS** is granted cleanly when testing live incoming bank SMS detection.
3. **Manual On-Device Smoke Checklist:**
   - [ ] Toggle Dark Mode in Settings -> confirm `GetStarted`, `Login`, `Register`, Dashboard, Insights, Transactions, and all modals render dark palettes cleanly -> kill app and reopen -> confirm dark mode persists.
   - [ ] Trigger CSV Downloads export and CSV Share sheet -> confirm target share app opens cleanly via `content://com.expensetracker.app.provider/shared_exports/...`.
   - [ ] Test Voice Entry microphone dictation (`RECORD_AUDIO`) and verify expense creation.
   - [ ] Send/simulate an incoming bank SMS (with permission enabled) and confirm unconfirmed draft appears without duplicate entries.

