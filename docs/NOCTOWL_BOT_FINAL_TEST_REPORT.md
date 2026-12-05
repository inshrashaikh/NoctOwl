# NoctOwl Bot — Final Test & Build Verification Report

**Report date:** 2026-12-03  
**Branch:** `feat/inshra-auth-hardening` (uncommitted, unpushed)  
**Scope:** Automated, functional, offline-logic, safety, and build-readiness testing of NoctOwl Bot in `apps/mobile/`.

---

## 1. Final Pass / Fail / Blocker Summary

| Category | Status | Summary |
| --- | --- | --- |
| **TypeScript Strict Check** | **PASS** | `npx tsc --noEmit` exited `0` (0 errors). |
| **NoctOwl Bot + Mobile Core Jest Suites** | **PASS** | `8/8` suites, `69/69` tests passed (`84.54%` stmts, `76.47%` branches, `76.92%` funcs, `86.29%` lines). |
| **Full Mobile `npx jest` Run** | **PARTIAL FAIL (Pre-existing)** | `8` suites passed (`69` tests), `1` pre-existing suite failed (`src/sync/syncEngine.spec.ts` due to missing `Platform` in its `'react-native'` mock under `jest-expo` 58). |
| **Expo Config & Android Bundle Export** | **PASS** | `expo config --type public` exited `0`; `expo export --platform android` bundled `1,029` modules (`2.6MB` `.hbc`, exit `0`). |
| **Android Native Prebuild Check** | **PASS** | `expo prebuild --platform android --no-install` exited `0`; verified `AndroidManifest.xml` permissions and `<queries>`. |
| **Android Preview APK Build** | **BLOCKED (User Action Required)** | No local Android SDK (`ANDROID_HOME` unset), and EAS CLI is not authenticated (`EXPO_TOKEN_SET=False`, `eas-cli@latest whoami` returned `Not logged in`). **No APK was generated.** |
| **Physical Device / Airplane-Mode Voice & Hardware Tests** | **PENDING** | Real Android 13+ on-device `SpeechRecognizer`, `TextToSpeech` audio, live GPS hardware, and `tel:`/`sms:`/`Share` intents require a physical device after APK installation. |

---

## 2. Tests Executed and Actual Results

### 2.1 TypeScript & Bundling Checks (After Final Edits)

- `cd apps/mobile && npx tsc --noEmit` → **Exit 0** (0 errors).
- `cd apps/mobile && EXPO_NO_TELEMETRY=1 npx expo config --type public` → **Exit 0** (validated `expo-sqlite`, `expo-location`, `expo-speech-recognition`, `./plugins/withNoctOwlIntentQueries`, and `RECORD_AUDIO`).
- `cd apps/mobile && EXPO_NO_TELEMETRY=1 npx expo export --platform android --output-dir <scratch>` → **Exit 0** (`Android Bundled 4604ms index.ts (1029 modules)`, output `_expo/static/js/android/index-b5b185a6221bce52d6e8d02229b0e77a.hbc`, `2.6MB`).
- `cd apps/mobile && EXPO_NO_TELEMETRY=1 npx expo prebuild --platform android --no-install` → **Exit 0** (verified generated `AndroidManifest.xml` and `gradle.properties`; temporary `apps/mobile/android/` removed afterward).

### 2.2 Jest Automated, Functional, Offline & Safety Suites

Command:
`cd apps/mobile && npx jest src/bot src/store src/db src/location --coverage --coverageReporters=text ...`

| Suite | Result | Verified Coverage Areas |
| --- | --- | --- |
| [`src/bot/intentEngine.spec.ts`](../apps/mobile/src/bot/intentEngine.spec.ts) | **PASS** | Lexicon artifact size (`11,496 bytes` <= 50 KB), `trainedMlModel=false`, all 12 intents in English & Hinglish, negation (`"I do not feel safe"`, `"safe nahi lag raha"`, `"Not okay at all"`, `"I am not comfortable"`, `"This is not a false alarm"`, `"driver is not going the right way"`, `"don't share my location"`, `"location mat bhejo"`), bounded fuzzy typos, contextual short replies (`DEVIATION_SAFETY_CHECK`, `ASK_SHARE_LOCATION`), and `UNKNOWN` abstention. |
| [`src/bot/conversationEngine.spec.ts`](../apps/mobile/src/bot/conversationEngine.spec.ts) | **PASS** | Multi-turn route deviation -> traffic explanation -> escalation to `"I feel unsafe"`, wrong-route -> traffic -> scared context, offline vs online emergency confirmation prompts, zero invented guardians when contacts empty, `STOP_VOICE` silent stop, and `UNKNOWN` clarification. |
| [`src/bot/routeDeviation.spec.ts`](../apps/mobile/src/bot/routeDeviation.spec.ts) | **PASS** | Haversine distance, Valhalla `polyline6` decoding, planned-route (`250 m`) & start-to-end corridor (`600 m`) thresholds, missing-geometry `null` abstention, 2-sample consecutive jitter suppression, 3-minute cooldown deduplication, and rejection of stale (> 2 min), out-of-order, and coarse (`accuracy > 100 m`) GPS fixes. |
| [`src/bot/voiceService.spec.ts`](../apps/mobile/src/bot/voiceService.spec.ts) | **PASS** | Android API < 33 refusal (prevents silent cloud fallback), `supportsOnDeviceRecognition=false` refusal, web refusal, mic permission denied/granted, missing offline language pack detection & `androidTriggerOfflineModelDownload`, `requiresOnDeviceRecognition=true` + `EXTRA_PREFER_OFFLINE=true`, `getSupportedLocales` errors, and `expo-speech` TTS speak/stop/empty/error handling. |
| [`src/bot/safetyActions.spec.ts`](../apps/mobile/src/bot/safetyActions.spec.ts) | **PASS** | Never fabricates coordinates when location/permission unavailable; blocks server SOS API when offline; queues server SOS when online and reports real `notificationId`/`status`; opens `tel:112` dialer without claiming call placed; prepares `sms:` with GPS without claiming sent; handles Share sheet shared/cancelled; and never reports success when API, dialer, SMS, or Share fails. |
| [`src/store/botStore.spec.ts`](../apps/mobile/src/store/botStore.spec.ts) | **PASS** | Offline session initialization from cached SQLite contacts without network calls, TTS playback when unmuted, mute toggle & `"Stop speaking"` mute, route deviation alert deduplication, geofence exit prompt, SQLite chat-history restoration, cross-trip deviation isolation, and resilience to SQLite write failures. |
| [`src/db/queue.spec.ts`](../apps/mobile/src/db/queue.spec.ts) | **PASS** | Existing offline queue + new `cached_contacts`, `cached_trip_routes`, and `bot_messages` persistence, `ORDER BY created_at DESC` + chronological reversal, and `clearBotMessagesLocally`. |
| [`src/location/trackingService.spec.ts`](../apps/mobile/src/location/trackingService.spec.ts) | **PASS** | Existing offline SQLite/queue/upload + 2-sample off-route detection notifying `useBotStore`. |

**Coverage Summary (`bot`, `botStore`, `queue`, `trackingService`):**
- Statements: **84.54%** (`bot`: 88.53%, `queue.ts`: 95%, `trackingService.ts`: 78.57%, `botStore.ts`: 65.48%)
- Branches: **76.47%**
- Functions: **76.92%**
- Lines: **86.29%**

### 2.3 Full `npx jest --no-coverage` Run

- **8 passed, 1 failed, 9 total suites (69 passed tests)** — `src/sync/syncEngine.spec.ts` failed with `TypeError: Cannot read properties of undefined (reading 'select')` inside `expo-modules-core/build/Platform.ts` because `syncEngine.spec.ts` mocks `'react-native'` with `{ AppState }` only (pre-existing baseline issue, left untouched).

---

## 3. Bugs Found and Fixes Verified

All audit and testing fixes are reflected in the passing runs above:
1. Added Android 11+ `<queries>` config plugin ([`withNoctOwlIntentQueries.js`](../apps/mobile/plugins/withNoctOwlIntentQueries.js)) so `Linking.canOpenURL('tel:...')` and `Linking.canOpenURL('sms:...')` resolve properly on Android 11+.
2. Fixed negation/cancellation gaps in [`intentEngine.ts`](../apps/mobile/src/bot/intentEngine.ts) and [`intentLexicon.json`](../apps/mobile/src/bot/intentLexicon.json) (`"not a false alarm"`, `"not comfortable"`, `"not going the right way"`, `"don't share my location"`, `"mat bhejo"`).
3. Added GPS staleness (`> 2 min`), monotonic timestamp, and low-accuracy (`> 100 m`) filtering in [`routeDeviation.ts`](../apps/mobile/src/bot/routeDeviation.ts), plus trip-switch/completion cleanup in [`TripDetailScreen.tsx`](../apps/mobile/src/screens/TripDetailScreen.tsx) and [`botStore.ts`](../apps/mobile/src/store/botStore.ts).
4. Fixed `listBotMessagesLocally()` to select `ORDER BY created_at DESC LIMIT ?` then reverse chronologically, and made `cacheContactsLocally()` transactional in [`queue.ts`](../apps/mobile/src/db/queue.ts).
5. Added edge-to-edge bottom safe-area inset + synchronous `startOnDeviceSpeechRecognition` `try/catch` in [`SafetyBotScreen.tsx`](../apps/mobile/src/screens/SafetyBotScreen.tsx) and `flexWrap: 'wrap'` in [`TripListScreen.tsx`](../apps/mobile/src/screens/TripListScreen.tsx).
6. Expanded unit/safety failure tests in [`safetyActions.spec.ts`](../apps/mobile/src/bot/safetyActions.spec.ts), [`voiceService.spec.ts`](../apps/mobile/src/bot/voiceService.spec.ts), and [`botStore.spec.ts`](../apps/mobile/src/store/botStore.spec.ts).

---

## 4. APK Build Status & Required User Action

- **EAS Authentication Check (`npx --yes eas-cli@latest whoami`)**:
  - `EXPO_TOKEN_SET=False`
  - Output: `Not logged in` (`whoami_exit=1`)
- **Local Android SDK Check**: `ANDROID_HOME` and `ANDROID_SDK_ROOT` are unset; no Android SDK or `adb` is installed.
- **APK Status:** **No APK was generated** (`preview` build requires interactive Expo account authentication).
- **Exact Action Required From User to Generate APK:**
  ```powershell
  cd D:\Projects\NoctOwl\apps\mobile
  npx eas-cli@latest login
  npx eas-cli@latest build --platform android --profile preview
  ```

---

## 5. Offline Functionality Verification Boundary

- **Verified Offline in Automated Environment (No Network Calls):**
  - Local intent classification (`intentEngine.ts`), contextual conversation (`conversationEngine.ts`), unknown input clarification, route deviation geometry & jitter/stale filtering (`routeDeviation.ts`), SQLite session message persistence & contact caching logic (`queue.ts`, `botStore.ts`), and offline refusal of `POST /emergency/trigger` (`safetyActions.ts`).
- **NOT Verified Without Physical Android 13+ Device (Do Not Claim Until Tested):**
  - Real Android on-device `SpeechRecognizer` transcription in Airplane Mode (`com.google.android.as`).
  - Offline speech language-pack presence and `androidTriggerOfflineModelDownload()` UI flow.
  - Real Android `TextToSpeech` audio output and hardware audio interruption.
  - Live GPS (`expo-location`) background tracking and real `tel:112`, `sms:`, and `Share` intent launches.

---

## 6. Device Tests Still Pending (Physical Android 13+ Phone)

1. Install the `preview` `.apk` from EAS Build and verify launch + login/contact setup.
2. Verify all 3 navigation entry points (`TripListScreen`, `TripDetailScreen`, `LiveMapScreen`) and edge-to-edge layout.
3. Enable Airplane Mode and test English/Hinglish text chat + SQLite persistence across app restarts.
4. Test tap-to-talk Mic in Airplane Mode (permission prompt on tap, offline pack check/download, live recognition).
5. Test TTS spoken alerts, `Voice On / Muted`, `Stop Speaking` banner, and `"Stop speaking"` command.
6. Test live GPS movement / route deviation alert, `"traffic diversion"` vs `"I feel unsafe"` follow-up.
7. Test `112` header button & inline `Open Dialer (112)` (confirm dialer opens without auto-calling), emergency confirmation, guardian SMS/call, and location-sharing consent dialog.
