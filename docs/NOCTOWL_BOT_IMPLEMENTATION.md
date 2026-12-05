# NoctOwl Bot — Offline AI Passenger Safety Assistant Implementation

**Status:** Implemented in `apps/mobile/` (TypeScript + Expo SDK 58).  
**Offline AI Type:** Deterministic lexical/rule + contextual fallback engine (`trainedMlModel: false`). No synthetic dataset was fabricated and no trained ML weights exist.

---

## 1. Architecture and Component Flow

NoctOwl Bot is integrated directly into the existing Expo React Native application (`apps/mobile/`) alongside the existing SQLite offline queue, Zustand stores, background location tracking service, Socket.IO client, and backend API clients.

### Component Flow

```text
User (Text / Tap-to-Talk Mic / Quick Actions)
   │
   ▼
SafetyBotScreen (apps/mobile/src/screens/SafetyBotScreen.tsx)
   ├── Voice Input ──► voiceService.ts (expo-speech-recognition, requiresOnDeviceRecognition=true)
   ├── Voice Output ──► voiceService.ts (expo-speech TTS, mute/unmute, Stop Speaking)
   ├── Safety Actions ──► safetyActions.ts (Confirm dialogs -> 112 Dialer / Offline SMS / Share / API SOS)
   └── Conversation State ──► useBotStore (apps/mobile/src/store/botStore.ts)
                                  ├── intentEngine.ts + intentLexicon.json (<= 50 KB)
                                  ├── conversationEngine.ts (multi-turn context + empathy + consent prompts)
                                  └── queue.ts (SQLite persistence: bot_messages, cached_contacts, cached_trip_routes)

Background GPS & Realtime Events
   ├── trackingService.ts ──► RouteDeviationTracker (routeDeviation.ts) ──► useTripStore + useBotStore.notifyRouteDeviation()
   └── socketClient.ts (trip:geofence EXIT) ──► useBotStore.notifyGeofenceExit()
```

### Navigation Entry Points

- `App.tsx`: Registers `SafetyBot: { tripId?: string } | undefined` in `RootStackParamList`.
- `TripListScreen.tsx`: Adds **Safety Bot** button in the top action bar for immediate access even without an active trip.
- `TripDetailScreen.tsx`: Adds **Ask NoctOwl Bot (Offline Assistant)** button (and highlights active deviation distance when detected).
- `LiveMapScreen.tsx`: Adds a floating **NoctOwl Bot** button and an interactive **Route deviation detected** banner that opens the bot directly.

---

## 2. Intent Detection Approach & Model Artifact Honesty

### Is a Trained ML Model Used?

**No.** As established in [`docs/OFFLINE_ML_FEASIBILITY_REPORT.md`](./OFFLINE_ML_FEASIBILITY_REPORT.md), the repository contains no labeled passenger-safety conversation dataset. In accordance with NoctOwl's anti-fabrication policy, no synthetic training set was generated and no trained ML classifier is claimed.

Instead, NoctOwl Bot uses a **transparent deterministic local lexical + contextual fallback engine** (`apps/mobile/src/bot/intentEngine.ts` + `apps/mobile/src/bot/intentLexicon.json`), explicitly marked with:

```json
{
  "engineType": "deterministic-lexical-fallback",
  "trainedMlModel": false
}
```

### How Intent Classification Works

1. **Normalization & Tokenization**: Lowercases text, standardizes apostrophes, strips punctuation, and tokenizes words.
2. **Contextual Short-Reply Resolution**: When `pendingQuestion` is active (e.g., `DEVIATION_SAFETY_CHECK`, `SAFETY_CHECK`, `ASK_SHARE_LOCATION`, `ASK_CONTACT_GUARDIAN`, `ASK_EMERGENCY`), short replies (`yes`, `no`, `haan`, `nahi`, `not okay`) resolve against the active prompt unless the user gives a specific reason such as `"traffic"` or `"diversion"`.
3. **Weighted Phrase & Keyword Scoring**: Scores exact multi-word n-grams and single-token keywords in both **English** and **Hinglish** across all 12 supported intents:
   - `WRONG_ROUTE` (`"wrong way"`, `"galat rasta"`, `"ulta ja raha"`, ...)
   - `ROUTE_DEVIATION` (`"different road"`, `"traffic diversion"`, `"alag road"`, `"doosra rasta"`, ...)
   - `FEELING_UNSAFE` (`"I feel unsafe"`, `"scared"`, `"dar lag raha"`, `"safe nahi"`, ...)
   - `SUSPICIOUS_DRIVER` (`"driver is drunk"`, `"locked the doors"`, `"staring"`, `"peeke chala"`, `"ghoor raha"`, ...)
   - `EMERGENCY` (`"SOS"`, `"call 112"`, `"police"`, `"bachao"`, `"kidnap"`, ...)
   - `SHARE_LOCATION` (`"share my location"`, `"location bhejo"`, `"coordinates"`, ...)
   - `CONTACT_GUARDIAN` (`"contact guardian"`, `"call my mom"`, `"ghar pe call"`, `"mummy ko call"`, ...)
   - `FEELING_UNCOMFORTABLE` (`"uncomfortable"`, `"uneasy"`, `"ajeeb lag raha"`, `"ghabrahat"`, ...)
   - `SAFETY_ADVICE` (`"what should I do"`, `"safety tips"`, `"kya karu"`, `"kaise safe rahu"`, ...)
   - `FALSE_ALARM` (`"false alarm"`, `"I am safe"`, `"sab theek hai"`, `"galti se"`, ...)
   - `GENERAL_CONVERSATION` (`"hello"`, `"namaste"`, `"who are you"`, `"shukriya"`, ...)
   - `STOP_VOICE` (`"stop speaking"`, `"mute"`, `"chup raho"`, `"awaaz band"`, ...)
4. **Negation & Priority Safety Guards**: Negative safety phrases (`"not safe"`, `"do not feel safe"`, `"safe nahi"`, `"not okay"`) boost `FEELING_UNSAFE` and suppress `FALSE_ALARM`. Ties break by safety priority (`EMERGENCY` > `STOP_VOICE` > `FEELING_UNSAFE` > `SUSPICIOUS_DRIVER` ...).
5. **Bounded Fuzzy Matching**: Uses Levenshtein edit distance (<= 1 for >= 5 chars, <= 2 for >= 8 chars) on key safety roots for minor spelling/STT variations (`"uncomfrtable"`, `"emergncy"`).
6. **Abstention (`UNKNOWN`)**: Inputs below the confidence threshold (`1.6`) return `UNKNOWN` with a clarification prompt instead of inventing an answer.

### Model / Lexicon Artifact Size

- Artifact: `apps/mobile/src/bot/intentLexicon.json`
- Measured size: **11,321 bytes (~11.06 KB)** — well under the **50 KB** limit.

---

## 3. Offline Voice Recognition & Text-to-Speech

### Voice Input (`expo-speech-recognition`)

Implemented in `apps/mobile/src/bot/voiceService.ts` and `apps/mobile/src/screens/SafetyBotScreen.tsx`, configured in `apps/mobile/app.json` (`RECORD_AUDIO` permission and `androidSpeechServicePackages`: `com.google.android.as`, `com.google.android.googlequicksearchbox`):

- **On-Demand Permission**: `RECORD_AUDIO` is requested only when the user taps the `Mic` button (`ExpoSpeechRecognitionModule.requestPermissionsAsync()`).
- **Strict On-Device Enforcement (No Cloud Fallback)**:
  1. Rejects Android API levels below **33 (Android 13)** because `SpeechRecognizer.createOnDeviceSpeechRecognizer` is gated on Android 13+ in `expo-speech-recognition`'s `ExpoSpeechService.kt` (older versions could fall back to network speech services).
  2. Checks `ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()`.
  3. Calls `ExpoSpeechRecognitionModule.getSupportedLocales({})` and verifies a matching locale exists in `installedLocales`.
  4. If the offline pack is missing, does **not** call `start()`, displays an actionable banner, and offers a **Download Offline Voice Pack** button (`androidTriggerOfflineModelDownload({ locale })`).
  5. Calls `start()` with `requiresOnDeviceRecognition: true` and `androidIntentOptions: { EXTRA_PREFER_OFFLINE: true }`.
- **UI States**: Displays live `listening` state with interim transcript + `Cancel` button, `processing` state, and explicit error/unavailable banners.

### Offline Language Availability & Limitations

- Requires **Android 13+ (API 33+)** with an installed on-device speech pack (e.g., `en-US` or `en-IN` via Android System Intelligence `com.google.android.as`).
- Hinglish / mixed-Hindi voice recognition depends on whether the user has downloaded `en-IN` / `hi-IN` offline packs on their Android device; Hinglish text typing always works 100% offline.
- **Hardware Verification Limitation**: Live airplane-mode speech recognition and TTS audio output have **not** been tested on a physical Android device or emulator in this environment (no Android SDK/emulator is installed on the host machine).

### Text-to-Speech (`expo-speech`)

- Uses Android's built-in TTS engine via `expo-speech` (`Speech.speak`, `Speech.stop`, `Speech.isSpeakingAsync`, `Speech.getAvailableVoicesAsync`).
- Automatically speaks bot replies and urgent alerts (route deviation, geofence exit, emergency guidance) when unmuted.
- Supports header **Voice On / Muted** toggle, **Stop Speaking** banner button while speaking, and the voice/text `"Stop speaking"` command (`STOP_VOICE` intent, which immediately stops TTS and mutes without speaking aloud).

---

## 4. Route Deviation Awareness

Implemented in `apps/mobile/src/bot/routeDeviation.ts` and connected to `trackingService.ts`, `LiveMapScreen.tsx`, `TripDetailScreen.tsx`, and `botStore.ts`:

- **Real Route & GPS Data**:
  - When `LiveMapScreen` or `TripDetailScreen` fetches `getTripTrail(tripId)`, if Valhalla route geometry (`route.trip.legs[].shape`) is returned, it is decoded from `polyline6` (`1e-6`), stored in `useTripStore.plannedRouteCoords`, and cached locally in SQLite (`cached_trip_routes`) for offline use.
  - When no Valhalla polyline is cached offline, `evaluateRouteDeviation()` falls back to the trip's real `startLat/startLon` -> `endLat/endLon` corridor if present, or returns `null` when coordinates are absent (never inventing coordinates).
- **Deviation Rules & Deduplication**:
  - Cross-track Haversine point-to-segment thresholds: **250 m** for decoded planned routes (`source: 'planned_route'`), **600 m** for start-to-end corridor estimates (`source: 'corridor_estimate'`).
  - Requires **2 consecutive off-route samples** (`CONSECUTIVE_SAMPLES_REQUIRED = 2`) to filter single-sample GPS jitter.
  - Enforces a **3-minute cooldown** (`DEVIATION_COOLDOWN_MS = 180_000`) and tracks `notifiedDeviationIds` in `useBotStore` to prevent duplicate alerts.
- **Non-Alarmist Conversation Flow**:
  - Detected deviations prompt calmly: *"Your vehicle appears to have moved about X meters away from the planned route. Is everything okay?"* with **"I'm Safe (Traffic / Detour)"** and **"I Feel Unsafe"** actions, distinguishing a route deviation from a confirmed safety incident.
  - Also listens to Socket.IO `trip:geofence` `EXIT` events via `socketClient.ts` to trigger a check-in prompt.

---

## 5. Emergency, Trusted Contacts & Location Sharing Integration

Implemented in `apps/mobile/src/bot/safetyActions.ts`:

- **Trusted Contacts**: Uses existing `GET /users/me/contacts` (`listContacts`) when online and caches contacts in SQLite (`cached_contacts`) so NoctOwl Bot can still display real guardians offline. Never invents contacts when none exist (offers navigation to `ContactsScreen` or `112`).
- **Online NoctOwl SOS**: When online and confirmed via `Alert.alert`, calls existing `POST /emergency/trigger` (`triggerEmergency`) with real GPS coordinates in `metadata` and reports the actual `notificationId` and `status` (`PENDING`). When offline, explicitly informs the user the server is unreachable and surfaces offline cellular actions instead.
- **Offline Cellular Actions**:
  - **Open Dialer (`tel:112` or `tel:<guardian>`)**: Opens the Android phone dialer and accurately states *"Tap Call in the dialer to place the call"* (never claims a call was placed).
  - **Prepare Offline SMS (`sms:<phone>?body=...`)**: Requires confirmation (`Alert.alert`) showing the real GPS coordinates (or `"GPS coordinates unavailable"` if none), opens Android's SMS app pre-filled with coordinates and map link, and states *"Review and tap Send in your messaging app"* (never claims an SMS was sent).
  - **Device Share Sheet (`Share.share`)**: Requires explicit consent before opening the Android share sheet.
- **Unblocked Emergency Access**: A dedicated **112** button in the chat header opens the dialer immediately without waiting for bot processing.

---

## 6. Storage Impact

- **Added npm packages**: `expo-speech` (`~58.0.4`), `expo-speech-recognition` (`^58.1.2`).
- **Offline AI lexicon**: `apps/mobile/src/bot/intentLexicon.json` (~11.1 KB).
- **Local SQLite tables** (added via `CREATE TABLE IF NOT EXISTS` in `apps/mobile/src/db/schema.ts`, no backend Prisma schema changes):
  - `cached_contacts` — caches user's saved emergency contacts for offline access.
  - `cached_trip_routes` — caches Valhalla `routeData` JSON per `trip_id` for offline deviation checks.
  - `bot_messages` — persists current session chat history locally.

---

## 7. Verification & Test Results

*Exact results from commands run after final code edits:*

- **TypeScript strict check** (`cd apps/mobile && npx tsc --noEmit`): **Passed** (exit code 0, 0 errors).
- **Jest unit & integration suites** (`cd apps/mobile && npx jest src/bot src/store src/db src/location --coverage --coverageReporters=text ...`):
  - **8 passed, 8 total** (`intentEngine.spec.ts`, `conversationEngine.spec.ts`, `routeDeviation.spec.ts`, `voiceService.spec.ts`, `safetyActions.spec.ts`, `botStore.spec.ts`, `queue.spec.ts`, `trackingService.spec.ts`)
  - **65 passed, 65 total** tests
  - Coverage across `src/bot`, `src/store/botStore.ts`, `src/db/queue.ts`, `src/location/trackingService.ts`: **81.36% statements / 72.78% branches / 73.68% functions / 82.99% lines** (above the >=70% mobile threshold).
- **Expo config & plugin evaluation** (`cd apps/mobile && EXPO_NO_TELEMETRY=1 npx expo config --type public`): **Passed** (exit code 0; validated `expo-sqlite`, `expo-location`, and `expo-speech-recognition` plugins and `RECORD_AUDIO` permission).
- **Android Metro Hermes bundle export** (`cd apps/mobile && EXPO_NO_TELEMETRY=1 npx expo export --platform android --output-dir ...`): **Passed** (exit code 0; bundled 1,029 modules in 11,017 ms into `2.6MB` `.hbc` bundle).
- **Hardware/Emulator offline test**: Not executed (Android SDK / emulator not present on host).

---

## 8. Remaining Blockers

1. **Android Native APK Build & Device/Emulator Verification**: The build host does not have `ANDROID_HOME` / Android SDK / emulator installed (`Test-Path $env:LOCALAPPDATA\Android\Sdk` is `False`). Native Gradle compilation (`npx expo prebuild --platform android` / EAS build) and live airplane-mode testing of Android on-device `SpeechRecognizer` + `TextToSpeech` + `tel:` / `sms:` intents must be run on an Android 13+ physical device or EAS development build.
2. **Pre-existing `syncEngine.spec.ts` Failure**: Existing `apps/mobile/src/sync/syncEngine.spec.ts` fails in `jest-expo` 58 because it mocks `'react-native'` with `{ AppState }` only, omitting `Platform`, which `expo-modules-core/build/Platform.ts` accesses when `axios` triggers `expo/winter/fetch`. Left untouched to avoid altering unrelated existing test suites.
