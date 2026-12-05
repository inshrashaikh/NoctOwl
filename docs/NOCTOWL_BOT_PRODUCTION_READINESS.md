# NoctOwl Bot — Production-Readiness Audit Report

**Audit date:** 2026-12-03  
**Scope:** `apps/mobile/` (Expo SDK 58 / React Native 0.88.1) and NoctOwl Bot modules (`src/bot/`, `src/store/botStore.ts`, `src/screens/SafetyBotScreen.tsx`, `src/db/`, `src/location/`, `plugins/`, `app.json`).  
**Verdict:** **CONDITIONAL PASS (Code & Prebuild Verified; Device/Gradle APK Verification Pending)** — All verified code, manifest, intent-negation, GPS-jitter/stale-fix, and SQLite persistence issues found during the audit were fixed and re-tested. Live Android hardware/emulator airplane-mode execution remains blocked by missing local Android SDK/device tooling.

---

## 1. Issues Found and Fixed

| # | Area | Verified Issue | Fix Applied |
| --- | --- | --- | --- |
| 1 | **Android 11+ `tel:` / `sms:` Package Visibility** | `safetyActions.ts` calls `Linking.canOpenURL('tel:...')` and `Linking.canOpenURL('sms:...')`. Inspecting React Native's `IntentModule.kt` confirmed `canOpenURL` calls `intent.resolveActivity(packageManager)`, which returns `null` (`false`) on Android 11+ (API 30+) unless `<queries>` declares `tel`, `sms`, and `smsto` schemes in `AndroidManifest.xml`. Neither `app.json` nor existing plugins emitted those `<queries>`. | Created Expo config plugin [`apps/mobile/plugins/withNoctOwlIntentQueries.js`](../apps/mobile/plugins/withNoctOwlIntentQueries.js) and registered it in [`apps/mobile/app.json`](../apps/mobile/app.json). Verified generated `AndroidManifest.xml` via `expo prebuild --platform android --no-install` contains `<queries>` for `tel` (`ACTION_VIEW` + `ACTION_DIAL`), `sms` (`ACTION_VIEW`), and `smsto` (`ACTION_SENDTO`). |
| 2 | **Intent Negation & Refusal Edge Cases** | In `intentEngine.ts`, `"This is not a false alarm"` matched `"false alarm"` (`FALSE_ALARM`), `"driver is not going the right way"` lacked `"wrong"` and misclassified, `"I am not comfortable"` missed negative-safety override, and `"don't share my location"` / `"location mat bhejo"` triggered `SHARE_LOCATION` instead of cancelling. | Added `NOT_FALSE_ALARM_PATTERNS`, `ACTION_CANCEL_PATTERNS`, expanded `NEGATIVE_SAFETY_PATTERNS` (`not comfortable`), and added `"not going the right way"` / `"sahi rasta nahi"` / `"location bhej do"` to [`intentLexicon.json`](../apps/mobile/src/bot/intentLexicon.json) (now **11,496 bytes** / ~11.2 KB, <= 50 KB). Added regression tests in [`intentEngine.spec.ts`](../apps/mobile/src/bot/intentEngine.spec.ts). |
| 3 | **Route Deviation Stale / Low-Accuracy / Out-of-Order GPS Fixes** | `RouteDeviationTracker.processLocation()` did not filter out stale cached locations, duplicate/out-of-order timestamps, or coarse cell-tower fixes (`accuracy > 100 m`), and `MapLocationPoint` did not forward `accuracy`. Also switching or stopping trips in `TripDetailScreen.tsx` could retain stale `activeDeviation` / `plannedRouteCoords`. | Added `MAX_LOCATION_AGE_MS` (2 min), `MAX_GPS_ACCURACY_METERS` (100 m), and monotonic timestamp checks in [`routeDeviation.ts`](../apps/mobile/src/bot/routeDeviation.ts); forwarded `sample.accuracy` and reset tracker on `stopTripTracking()` in [`trackingService.ts`](../apps/mobile/src/location/trackingService.ts); cleared stale trip deviation/route state on trip change/completion in [`TripDetailScreen.tsx`](../apps/mobile/src/screens/TripDetailScreen.tsx) and matched `tripId` in [`botStore.ts`](../apps/mobile/src/store/botStore.ts). |
| 4 | **SQLite Message Truncation Order & Contact Cache Atomicity** | `listBotMessagesLocally()` queried `ORDER BY created_at ASC LIMIT ?`, which would drop the newest messages once a session exceeded 100 messages. `cacheContactsLocally()` ran `DELETE` + `INSERT`s outside a transaction. | Updated `listBotMessagesLocally()` to query `ORDER BY created_at DESC LIMIT ?` and `.reverse()` in [`queue.ts`](../apps/mobile/src/db/queue.ts); wrapped `cacheContactsLocally()` in `db.withTransactionAsync` when available (with fallback for mock DBs). Updated [`queue.spec.ts`](../apps/mobile/src/db/queue.spec.ts). |
| 5 | **Android Edge-to-Edge Bottom Inset & Narrow-Screen Action Row** | Prebuild showed `edgeToEdgeEnabled=true` in generated `gradle.properties`, meaning `SafetyBotScreen` bottom input bar could collide with the Android navigation bar. `TripListScreen`'s 4-button `actionRow` lacked `flexWrap: 'wrap'` on narrow screens. Also `handleMicPress` lacked a synchronous `try/catch` around `startOnDeviceSpeechRecognition`. | Applied `SafeAreaInsetsContext` bottom padding to `inputBar` and added `try/catch` around `startOnDeviceSpeechRecognition` in [`SafetyBotScreen.tsx`](../apps/mobile/src/screens/SafetyBotScreen.tsx); enabled `flexWrap: 'wrap'` with `minHeight: 44` in [`TripListScreen.tsx`](../apps/mobile/src/screens/TripListScreen.tsx). |

---

## 2. Expo SDK & Native Build Status

- **Expo SDK & Native Package Versions**:
  - `expo`: `~58.0.26`, `react-native`: `0.88.1`
  - `expo-speech`: `~58.0.4` (verified compatible with SDK 58 by `npx expo-doctor`; includes `TTS_SERVICE` `<queries>` in its native `AndroidManifest.xml`).
  - `expo-speech-recognition`: `^58.1.2` (verified compatible with SDK 58 by `npx expo-doctor`; declares `ExpoSpeechRecognitionModule` via `expo-module-gradle-plugin`).
- **`npx expo-doctor` Results** (`18/20` passed; `2` pre-existing project warnings unrelated to NoctOwl Bot):
  1. Pre-existing `app.json` + `app.config.js` static object export warning (`app.config.js` reads `./app.json` via `require('./app.json')` rather than receiving `({ config })`).
  2. Pre-existing minor/patch version drift on `expo` (`58.0.26` vs `~58.1.1`), `expo-location` (`58.0.22` vs `~58.0.24`), `expo-task-manager` (`58.0.14` vs `~58.0.15`), `jest-expo` (`58.0.15` vs `~58.0.16`).
- **Native Prebuild Check (`npx expo prebuild --platform android --no-install`)**:
  - **Passed** (`exit 0`). Generated `android/app/src/main/AndroidManifest.xml`, `android/build.gradle`, `android/app/build.gradle`, and `android/gradle.properties` (`newArchEnabled=true`, `hermesEnabled=true`, `edgeToEdgeEnabled=true`). Temporary `apps/mobile/android/` directory was removed afterward to preserve Continuous Native Generation.
  - Note: Prebuild emitted advisory notice `android: userInterfaceStyle: Install expo-system-ui in your project to enable this feature` (non-fatal; pre-existing in `app.json`).
- **Full APK / Gradle Compilation**:
  - **Not run** on this machine because `ANDROID_HOME` / `ANDROID_SDK_ROOT` and the Android SDK are not installed. Must be built via `eas build --profile development --platform android` or an Android Studio environment.

---

## 3. Offline Voice Verification Status

- **Code-Level Audit of `expo-speech-recognition` (`ExpoSpeechService.kt` & `ExpoSpeechRecognitionModule.kt`)**:
  - `voiceService.ts` rejects Android API `< 33` (`Build.VERSION_CODES.TIRAMISU`), ensuring `ExpoSpeechService.kt` always calls `SpeechRecognizer.createOnDeviceSpeechRecognizer(reactContext)` rather than `SpeechRecognizer.createSpeechRecognizer(reactContext)` (which could use network recognition on API <= 32).
  - `voiceService.ts` requires `supportsOnDeviceRecognition() === true`, requests `RECORD_AUDIO` only when the user taps the microphone, verifies a matching locale exists in `getSupportedLocales({}).installedLocales`, and passes `requiresOnDeviceRecognition: true` plus `androidIntentOptions: { EXTRA_PREFER_OFFLINE: true }`.
  - Missing offline packs are surfaced with a **Download Offline Voice Pack** button (`androidTriggerOfflineModelDownload({ locale })`) with **zero silent cloud fallback**.
- **Hardware / Airplane-Mode Status**:
  - **NOT YET VERIFIED ON DEVICE OR EMULATOR.** Offline STT, offline language pack availability, and Android TTS audio playback require testing on an Android 13+ physical device or emulator with Wi-Fi and mobile data disabled. Therefore, **full offline voice operation on real hardware is not claimed until verified on a device.**

---

## 4. Security & Safety-Action Findings

- **No Cloud AI / No Secret Exposure**: Intent classification (`intentEngine.ts` + `intentLexicon.json`) and response generation (`conversationEngine.ts`) run 100% locally with zero external LLM calls and no hardcoded secrets.
- **Explicit Consent & Confirmation**:
  - `TRIGGER_EMERGENCY_API`: Requires `Alert.alert` confirmation before calling `POST /emergency/trigger`. When offline, refuses the API call and directs the user to `112` dialer or offline SMS.
  - `CONFIRM_SHARE_SMS` / `SMS_GUARDIAN`: Requires `Alert.alert` confirmation displaying contact name, phone number, and real GPS coordinates (or `"GPS coordinates unavailable"` — never fabricated) before opening `sms:<phone>?body=...`. Reports `"Review and tap Send in your messaging app"` (never claims sent).
  - `CONFIRM_SHARE_SYSTEM`: Requires `Alert.alert` confirmation before opening Android's `Share.share` sheet.
  - `DIAL_EMERGENCY_112` & `CALL_GUARDIAN`: Open `tel:` in the Android Phone dialer (which requires user tap to place the call; `CALL_PHONE` permission is intentionally not requested). Header `112` button remains unblocked at all times.
- **No Unrelated Edits**: Pre-existing branch modifications in `apps/mobile/src/api/auth.ts` and `apps/mobile/src/screens/LoginScreen.tsx` were left untouched.

---

## 5. Test & Build Results (After Final Edits)

| Check | Command | Result |
| --- | --- | --- |
| TypeScript Strict Check | `cd apps/mobile && npx tsc --noEmit` | **Passed** (`exit 0`, 0 errors) |
| Mobile Bot, Store, DB & Location Suites | `cd apps/mobile && npx jest src/bot src/store src/db src/location --coverage --coverageReporters=text ...` | **Passed**: **8/8 suites, 66/66 tests** |
| Line / Branch Coverage (`bot`, `botStore`, `queue`, `trackingService`) | Same Jest command | **81.96% Stmts / 73.22% Branches / 74.35% Funcs / 83.54% Lines** |
| Expo Config & Plugin Validation | `cd apps/mobile && EXPO_NO_TELEMETRY=1 npx expo config --type public` | **Passed** (`exit 0`) |
| Android Hermes JS Bundle Export | `cd apps/mobile && EXPO_NO_TELEMETRY=1 npx expo export --platform android` | **Passed** (`exit 0`, 1,029 modules bundled in 5,315 ms, `2.6MB` `.hbc`) |
| Android Prebuild Manifest/Gradle Gen | `cd apps/mobile && EXPO_NO_TELEMETRY=1 npx expo prebuild --platform android --no-install` | **Passed** (`exit 0`) |
| Pre-existing `syncEngine.spec.ts` | Baseline `npm test` | **Pre-existing failure** (mocks `'react-native'` without `Platform` under `jest-expo` 58; left untouched) |

---

## 6. Remaining Blockers

1. **No Android SDK / Emulator on Host**: Native Gradle compilation (`eas build --profile development --platform android` or `./gradlew assembleDebug`) and physical/emulator airplane-mode testing of on-device STT (`com.google.android.as`), offline language packs, TTS, `tel:112`, and `sms:` composer intents cannot run on this machine.
2. **Pre-existing `syncEngine.spec.ts` Mock**: `apps/mobile/src/sync/syncEngine.spec.ts` fails under `jest-expo` 58 when `npm test` runs all suites because its `'react-native'` mock omits `Platform` (needed by `expo-modules-core`).
3. **Optional Advisory**: Installing `expo-system-ui` if `userInterfaceStyle: "dark"` should configure the native root background color during prebuild (`expo-doctor` / `prebuild` advisory), and updating `app.config.js` to export `({ config }) => ...` to silence `expo-doctor`'s config warning.
