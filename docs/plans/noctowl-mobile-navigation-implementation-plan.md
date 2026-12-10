# NoctOwl — Complete Mobile Navigation System
## Planning, Repository Audit and Implementation Blueprint

**Document Path:** `docs/plans/noctowl-mobile-navigation-implementation-plan.md`  
**Date:** 2026-12-09  
**Target Geography:** Chhatrapati Sambhajinagar (Aurangabad), Maharashtra, India  
**Status:** Planning Blueprint Only — No source code, schema, config, or dependencies modified during this audit.

---

## 1. Executive Summary

NoctOwl already possesses a working NestJS + Prisma + PostgreSQL/PostGIS + Redis + BullMQ + Socket.IO backend, a Next.js 15 web portal (`httpOnly` cookie session), and an Expo React Native Android application with MapLibre (`@maplibre/maplibre-react-native`), `expo-location`, `expo-task-manager`, `expo-sqlite`, and `expo-secure-store`.

However, inspecting actual execution paths across the repository reveals four critical structural gaps blocking true Google-Maps-grade safety navigation:

1. **Valhalla Has Zero Routing Tiles (`P0` Blocker):** `infrastructure/routing/` contains only `valhalla.json`. Live probing of `http://localhost:8002/status` confirms `tileset_last_modified: 0`, and `POST /route` in Chhatrapati Sambhajinagar returns `400 (error_code: 171: No suitable edges near location)`. Until an OpenStreetMap `.osm.pbf` extract covering Chhatrapati Sambhajinagar is compiled into `valhalla_tiles`, Valhalla cannot return routes or turn-by-turn maneuvers.
2. **Mobile Navigation Is Static, Not Turn-by-Turn (`P1`):** `LiveMapScreen.tsx` locks onto `maneuvers[0]`, shows static initial totals (`routeDistanceKm`, `routeEtaMinutes`), lacks smooth GPS marker interpolation, lacks a heading/orientation arrow and map rotation (`bearing`/`pitch`), lacks map-tap destination selection, lacks step advancement and arrival detection, and `handleReplan` calls `calculateSafeRoute(tripId)` without updating the trip origin to the user's current GPS position.
3. **Guardian Live-Journey Integration Is Half-Wired (`P2`):** REST endpoints for `TripShare` and `GuardianInviteStatus` exist, but `TrackingGateway.handleJoinTrip` rejects guardians (`trip.userId !== userId`), `UserDevice.pushToken` is never read by `NotificationProcessor` or `GuardianEscalationService`, `shareTripWithGuardian` does not require `ACCEPTED` invite status, and mobile/web UIs lack guardian invite/share/live-monitoring screens.
4. **Black-Spot & Safety Visualization Is Unverified & Absent on Map (`P2`):** `aurangabad-black-spots.json` contains 34 coarse (2–3 decimal) points—several outside `CHHATRAPATI_SAMBHAJINAGAR_BOUNDS`—without source/date/verification columns, `seed.ts` overwrites coordinates via live Nominatim string search, `MapsController` exposes no safety-layer endpoints, and `LiveMapScreen.tsx` renders zero black-spot, risk-segment, poor-lighting, or emergency-facility layers.

This blueprint details the exact verified repository state and provides a milestone-driven, independently verifiable TODO plan to complete the system without replacing the core stack or inventing mock data.

---

## 2. Current Repository Audit

| Subsystem | Current Status | Exact Files & Evidence |
|---|---|---|
| **Auth & JWT Rotation** | **Implemented** | `apps/api/src/auth/auth.controller.ts`, `auth.service.ts`, `sms.service.ts`, `strategies/jwt.strategy.ts` (`POST /auth/otp/request`, `POST /auth/otp/verify`, `POST /auth/refresh`, `POST /auth/logout`). |
| **RBAC & Onboarding** | **Implemented (with gaps)** | `apps/api/prisma/schema.prisma` (`RoleDefinition`, `Permission`, `RolePermission`, `UserRole`, `OccupationProfile`, `UserConsent`, `TripShare`), `permissions.guard.ts`, `users.controller.ts`, `guardians.controller.ts`. Common user endpoints (`/trips`, `/routing`, `/tracking`, `/maps`) use `JwtAuthGuard` only (not `PermissionsGuard`). |
| **Web Auth & Navigation** | **Implemented (no live socket/guardian UI)** | `apps/web/src/middleware.ts`, `src/app/api/auth/*`, `src/app/api/proxy/[...path]/route.ts`, `src/app/(dashboard)/onboarding/page.tsx`, `src/app/(dashboard)/navigate/page.tsx`. |
| **Mobile Auth & Onboarding** | **Implemented** | `apps/mobile/src/store/authStore.ts` (`expo-secure-store`), `App.tsx` (gates `onboardingStatus !== 'COMPLETED'` to `OnboardingScreen.tsx`), `src/screens/LoginScreen.tsx`. |
| **Valhalla Routing Engine** | **Configured, Missing Tiles (`Broken` at runtime)** | `docker-compose.yml:111-116`, `infrastructure/routing/valhalla.json`. No `.osm.pbf` or `valhalla_tiles/` exists (`tileset_last_modified: 0`). |
| **Route Alternatives & Scoring** | **Implemented in API, Partial in Mobile** | `apps/api/src/routing/routing.service.ts` (`calculateSafeRoute` requests 3 profiles with `directions_type: 'maneuvers'`, `geography.util.ts`, `ScoringConfig`). Mobile `TripDetailScreen.tsx` does not render `balanced` polyline or allow selecting a route alternative. |
| **GPS Background & Offline Sync** | **Implemented** | `apps/mobile/src/location/trackingService.ts` (`10s / 50m` background task), `src/db/schema.ts`, `src/db/queue.ts`, `src/sync/syncEngine.ts`. Lacks foreground high-frequency `watchPositionAsync`, compass heading, `POST_NOTIFICATIONS` runtime prompt, and battery-optimization guidance. |
| **Turn-by-Turn Map Navigation** | **Incomplete / Partial** | `apps/mobile/src/screens/LiveMapScreen.tsx` renders planned polyline, trail, start/end dots, safe zones, and static `maneuvers[0]`. Missing active maneuver progression, remaining distance/ETA, heading arrow, smooth interpolation, map-tap destination, arrival state, and GPS-origin replanning. |
| **Guardian Live Journey** | **Partial (API gaps + Missing UI & WS auth)** | `GuardiansController` + `TripShare` table exist, but `TrackingGateway.handleJoinTrip` (`L384`) blocks guardians, `UserDevice` push tokens are unused, phone normalization on guardian create is missing, and Mobile/Web lack invite/share/monitor UI. |
| **Black Spots & City Risk** | **Partial / Unverified Coordinates** | `infrastructure/seed/aurangabad-black-spots.json` (34 items), `aurangabad-risk-segments.json` (12 synthetic LineStrings), `apps/api/prisma/seed.ts`, `apps/api/src/city-risk/`. `data/processed/chhatrapati-sambhajinagar/` CSVs are absent in workspace; `MapsController` has no safety-layer endpoints. |

---

## 3. Existing Authorization and Gender/Profile Analysis

### Answers to Part 1 Audit Questions

1. **What roles currently exist?**
   - **Account-level binary enum (`Role`):** `USER`, `ADMIN` on `User.role` (`apps/api/prisma/schema.prisma:117-120`).
   - **RBAC multi-role enum (`AppRoleCode`):** `DRIVER`, `DELIVERY_PARTNER`, `NURSE`, `DOCTOR`, `HOSPITAL_STAFF`, `SECURITY_GUARD`, `NIGHT_SHIFT_WORKER`, `STUDENT`, `GENERAL_COMMUTER`, `PASSENGER`, `GUARDIAN`, `ADMIN` (`schema.prisma:450-463`), stored via `RoleDefinition`, `Permission`, `RolePermission`, and `UserRole` (`L485-525`).
   - **Legacy `Profession` enum:** `DELIVERY`, `NURSE`, `WOMEN_SAFETY`, `STUDENT`, `GENERAL` (`schema.prisma:358-364`).

2. **Is gender stored separately from role and occupation?**
   - **Yes.** `User.gender` (`Gender` enum: `MALE`, `FEMALE`, `OTHER`, `PREFER_NOT_TO_SAY` at `schema.prisma:26, 366-371`) is stored independently from `User.role`, `User.activeRoleCode`, `UserRole`, and `OccupationProfile` (`schema.prisma:527-548`).

3. **Are male and female users receiving different experiences or permissions?**
   - **Permissions:** **No.** `RolePermission` mappings in `20261208184152_add_rbac_onboarding_consent_sharing/migration.sql:252-277` grant identical permissions (`navigation:use`, `trips:own`, `sos:trigger`, `patterns:read`) across all non-admin roles regardless of gender.
   - **Experiences:** **No automatic gender branching exists.** A user (of any gender) may opt into `routePreferences.womenFocusedSafety = true` (or legacy `Profession.WOMEN_SAFETY`), which configures Valhalla pedestrian lighting/alley preferences (`routing.service.ts:285-318`).

4. **If gender-specific experiences exist, where are they implemented?**
   - Only as an **explicit opt-in preference** (`routePreferences.womenFocusedSafety`) in `OnboardingDto` (`apps/api/src/users/dto/onboarding.dto.ts:68-86`), `OnboardingScreen.tsx:467-492`, `apps/web/src/app/(dashboard)/onboarding/page.tsx:314-322`, and `RoutingService.calculateSafeRoute` (`apps/api/src/routing/routing.service.ts:282-318`).
   - **Verified absence:** All `apps/mobile/src/bot/*`, `SafetyBotScreen.tsx`, `TripListScreen.tsx`, `TripDetailScreen.tsx`, and `LiveMapScreen.tsx` contain zero checks against `user.gender`.

5. **Are these differences based on explicit product requirements or arbitrary frontend conditions?**
   - Explicit product safety preferences (`preferWellLit`, `preferPublicRoads`, `avoidIsolated`, `womenFocusedSafety`), not arbitrary frontend conditions.

6. **Can a user have multiple roles?**
   - **Yes.** `UserRole` (`@@unique([userId, roleId])`) and `OccupationProfile` (`@@unique([userId, roleCode])`) support multiple roles per user, plus `User.activeRoleCode` and `PATCH /users/me/active-role` (`users.controller.ts:74-83`).
   - **Gap:** `apps/mobile/src/screens/TripListScreen.tsx` and `apps/web/src/app/(dashboard)/navigate/page.tsx` do not yet surface an active-role switcher in the main journey UI (only inside `OnboardingScreen.tsx` / `/onboarding`).

7. **Are common safety and navigation features accessible to all eligible users?**
   - **Yes, with an enforcement gap:** Mobile (`App.tsx`) and Web (`(dashboard)/layout.tsx`) route all users with `onboardingStatus === 'COMPLETED'` to common navigation (`TripList`/`TripDetail`/`LiveMap` and `/navigate`). However, backend controllers (`trips`, `routing`, `tracking`, `maps`, `geofencing`, `notifications`, `ai`, `city-risk`) currently apply only `@UseGuards(JwtAuthGuard)` without `@UseGuards(JwtAuthGuard, PermissionsGuard)` + `@RequirePermissions('navigation:use' | 'trips:own' | 'sos:trigger')`. Thus, an un-onboarded (`NOT_STARTED`) API caller with a valid JWT can still invoke trip/routing APIs directly.

8. **Are backend permissions actually enforced?**
   - **Partially.**
     - `AdminUsersController`, `AdminTripsController`, `AdminAnalyticsController` enforce `JwtAuthGuard + RolesGuard + PermissionsGuard` (`@Roles(Role.ADMIN)` + `@RequirePermissions('admin:*:read')`). Note: admin write routes (`PATCH .../role`, `deactivate`, `activate`, `force-end`) do not declare `:write` override, though `PermissionsGuard` allows `Role.ADMIN`.
     - `UsersController` enforces `@RequirePermissions('driver:tools')`, `'delivery:tools'`, and `'patterns:read'` (plus `UserConsent` check).
     - `GuardiansController` enforces `@RequirePermissions('guardian:view_shared')`.
     - `AdminUsersService.updateUserRole` updates `User.role` without syncing the `UserRole` join table for `ADMIN`.

9. **Can a user manipulate a request and access another user's data?**
   - **REST APIs:** Protected. `JwtStrategy.validate` derives `userId`, `role`, `roles`, `permissions` strictly from DB (`jwt.strategy.ts:41-89`), `UsersService.updateOnboarding` / `switchActiveRole` reject `AppRoleCode.ADMIN` (`403`), and all resource services check `entity.userId !== userId` (`ForbiddenException`).
   - **Minor gap:** `SyncService.dispatchAction` (`apps/api/src/sync/sync.service.ts`) skips `validatePayload` for `EMERGENCY` and `HARSH_EVENT` sync items before passing to service handlers (though `userId` still comes from JWT).

10. **Are guardian permissions implemented correctly?**
    - **Incomplete.**
      - **Working:** `GuardianContact` invite acceptance (`POST /users/me/guardian-invites/:id/respond`) assigns `GUARDIAN` role (`guardian:view_shared`), and `GET /guardians/shared-trips` / `GET /guardians/shared-trips/:tripId` enforce `TripShare.active === true`, `GuardianContact.status === ACCEPTED`, and `expiresAt`.
      - **Broken / Missing:**
        1. `TrackingGateway.handleJoinTrip` (`tracking.gateway.ts:384`) rejects guardians (`trip.userId !== userId`), blocking real-time WebSocket tracking.
        2. `UsersService.shareTripWithGuardian` (`users.service.ts:592-624`) allows creating a `TripShare` even if `guardian.status !== ACCEPTED` and does not backfill `TripShare.guardianUserId` when an invitee later signs up or accepts.
        3. `UsersService.createGuardian` (`L745`) compares raw `dto.phone` instead of normalizing to E.164 (`normalizePhoneToE164`).
        4. `NotificationProcessor` and `GuardianEscalationService` ignore `UserDevice.pushToken` and do not filter `DECLINED`/`REVOKED` guardians.
        5. All secondary trip endpoints (`GET /trips/:id/map/trail`, `markers`, `locations`, `geofence-events`) reject guardians instead of allowing read-only shared-trip access.

---

## 4. Current Map and GPS Implementation Audit

### Mobile (`apps/mobile/src/`)
- **Map SDK:** `@maplibre/maplibre-react-native` (`^11.5.1`). Style URL: `EXPO_PUBLIC_MAP_STYLE_URL` defaulting to `https://tiles.openfreemap.org/styles/liberty` (`LiveMapScreen.tsx:40-42`, `TripDetailScreen.tsx:66-68`).
- **Location Permissions (`src/location/permissions.ts:8-19`):** Requests `requestForegroundPermissionsAsync()`, then `requestBackgroundPermissionsAsync()`. Does **not** request Android 13+ `POST_NOTIFICATIONS` (declared in `app.json:39`) and does **not** warn or handle denied background permission in `startTripTracking()` (`trackingService.ts:131-134`).
- **GPS Collection (`src/location/trackingService.ts:130-189`):** Uses `Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, { accuracy: Accuracy.High, timeInterval: 10000, distanceInterval: 50, foregroundService: ... })`.
  - Saves every fix to SQLite `trip_locations` + `offline_queue`, updates Zustand `useTripStore.latestLocation` and `trail`, runs `RouteDeviationTracker.processLocation`, and posts `POST /trips/:tripId/locations`.
  - `ensureTrackingAlive(tripId)` (`L191-201`) exists but is never scheduled.
  - No high-frequency foreground `Location.watchPositionAsync` (~1–2s / 5m) while actively navigating on `LiveMapScreen`.
  - No `Location.watchHeadingAsync` / magnetometer compass stream for orientation arrow.
- **Hardcoded Fallback Coordinates:**
  - `LiveMapScreen.tsx:44, 198`: `SAMBHAJINAGAR_VIEWPORT = [75.3433, 19.8762]` is used *only* when GPS, trail, device last-known, start marker, and planned route are all unavailable, accompanied by a `"Waiting for GPS fix"` banner. (Bengaluru fallback was already removed.)
  - **Remaining gap:** When GPS permission is denied, `LiveMapScreen.tsx` and `TripDetailScreen.tsx` do not yet offer an interactive **"Pick Starting Point on Map / Search Start Location"** workflow.
- **Route Preview (`TripDetailScreen.tsx:420-505`):**
  - Searches destination via Nominatim (`geocodeAddress`, `apps/mobile/src/api/trips.ts:284-302`).
  - Calls `POST /trips/:tripId/safe-route` (`calculateSafeRoute`).
  - Renders `recommended` (green) and `shortest` (grey dashed) polylines on a small preview map, **omitting the `balanced` polyline on the map**, lacking route-selection state/buttons, and lacking map-tap destination selection.
- **Active Map (`LiveMapScreen.tsx:1-617`):**
  - Renders `safe-zones`, `planned-route`, `trip-trail`, `trip-endpoints`, and `live-marker` (static green circle).
  - Replans on `activeDeviation` (30s cooldown) or `Replan` tap, **but calls `calculateSafeRoute(tripId)` without sending current GPS as the new start coordinate**.

---

## 5. Missing Navigation Capabilities

Comparing current code against Part 2 requirements:

| Requirement | Current State | Missing Capability |
|---|---|---|
| **Live Current Location** | `10s / 50m` background GPS dot | High-frequency foreground GPS (`1–2s / 5m`), smooth marker interpolation, GPS accuracy halo circle, compass/course heading arrow (`icon-rotate`), map rotation (`Camera` `heading` + `pitch`), pan-gesture auto-unfollow (`onRegionIsChanging`) + explicit **Recenter** button, GPS-off / permission-denied recovery UI. |
| **Destination Selection** | Nominatim text search in `TripDetailScreen` | Map-tap / long-press destination & manual start-point picker on MapLibre, Chhatrapati Sambhajinagar search bias (`viewbox` + `bounded=1`), recent/favorite destinations, clear start-to-destination route preview from current live GPS before starting. |
| **Route Alternatives** | API generates up to 3 (`safety_prioritized`, `balanced`, `shortest`); `TripDetailScreen` draws 2 | Interactive 3-route preview rendering all distinct polylines (selected highlighted, unselected dimmed), route selection before `Start Navigation`, persisting the user's chosen alternative (`selectedRouteKind`) in `RouteCache` & SQLite. |
| **Turn-by-Turn Navigation** | `LiveMapScreen` shows static `maneuvers[0]` and total distance/ETA | Active maneuver tracker matching current GPS to `plannedRouteCoords` + maneuver `beginShapeIndex`/`endShapeIndex`, turn icon arrow (left/right/u-turn/roundabout/straight), live **distance to next turn**, live **remaining distance & dynamic ETA**, current speed (`m/s` → `km/h`), road name pill, upcoming maneuver preview, arrival detection (`<= 35m` from destination) + completion prompt, optional spoken voice guidance (`expo-speech`). |
| **Deviation & Replanning** | Detects deviation (250m mobile / 500m server); `handleReplan` reuses original trip start | Client/server threshold alignment, GPS-accuracy gating (ignore fixes with `accuracy > 50m` for turn matching / `> 100m` for deviation), **replanning from current live `(lat, lon)`** (`POST /trips/:tripId/replan`), updating active polyline + maneuvers + ETA + `RouteCache` + guardian live view. |
| **Navigation Lifecycle** | Ad-hoc `PLANNED`/`ACTIVE`/`COMPLETED` states | Explicit client state machine: `IDLE` → `ACQUIRING_LOCATION` → `DESTINATION_SELECTED` → `ROUTE_PREVIEW` → `STARTING` → `NAVIGATING` → `RECALCULATING` → `ARRIVED` / `CANCELLED` + `GPS_UNAVAILABLE` / `NETWORK_UNAVAILABLE` states, background-to-foreground resume, and battery-optimization handling. |

---

## 6. Proposed Navigation Architecture

Reuse the existing stack (**MapLibre + Valhalla + NestJS + PostgreSQL/PostGIS + Socket.IO + Expo Location/TaskManager/SQLite**):

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                    NoctOwl Android App (React Native)                   │
│                                                                         │
│  ┌──────────────────────┐   1-2s FG / 10s BG   ┌──────────────────────┐ │
│  │  NavigationEngine    │◄─────────────────────│   LocationService    │ │
│  │ (State Machine, Step │                      │ (watchPositionAsync  │ │
│  │  Matcher, ETA, Drift │                      │  + watchHeadingAsync │ │
│  │  & Deviation Guard)  │                      │  + BG TaskManager)   │ │
│  └──────────┬───────────┘                      └──────────┬───────────┘ │
│             │                                             │             │
│             ▼                                             ▼             │
│  ┌──────────────────────┐                      ┌──────────────────────┐ │
│  │  MapLibre Navigation │                      │ SQLite Offline Queue │ │
│  │ (3 Routes, Heading   │                      │ + Cached Route/Tiles │ │
│  │  Arrow, Camera Pitch,│                      │ + SyncEngine Flush   │ │
│  │  Safety/BlackSpots)  │                      └──────────┬───────────┘ │
│  └──────────────────────┘                                 │             │
└───────────────────────────────────────────────────────────┼─────────────┘
                                                            │ HTTPS / WSS
┌───────────────────────────────────────────────────────────▼─────────────┐
│                         NestJS Backend (API)                            │
│                                                                         │
│  RoutingController ──► RoutingService ──► Valhalla (:8002, OSM PBF)     │
│        │                     │                                          │
│        │                     ▼                                          │
│        │              Safety & Public Presence Scoring (PostGIS +       │
│        │              AurangabadRiskSegment + SafeZone + ScoringConfig) │
│        ▼                                                                │
│  MapsController (Trail, Markers, Safety Layers, Replan Persistence)     │
│  TrackingService ──► DeviationMonitor ──► TrackingGateway (/tracking)   │
│  GuardiansController / GuardianEscalationService ──► FCM + Twilio       │
└─────────────────────────────────────────────────────────────────────────┘
```

### Key Architectural Decisions
1. **Navigation State Machine (`useNavigationStore` / `NavigationEngine`):** Single source of truth for `status`, `selectedRouteKind`, `activeRoute`, `maneuvers`, `currentManeuverIndex`, `distanceToNextTurnMeters`, `remainingDistanceKm`, `remainingEtaMinutes`, `currentSpeedKmh`, `headingDeg`, `accuracyMeters`, and `followCamera`.
2. **Snap-Along-Route & Step Progression:** On every GPS sample `(lat, lon, accuracy, heading)`:
   - Project point onto `activeRoute` segments (`pointToSegmentMeters`), tracking `closestSegmentIndex` (monotonically biased forward unless off-route) and remaining distance along polyline from `closestSegmentIndex` to destination.
   - Advance `currentManeuverIndex` when `closestPointIndex >= maneuvers[i].endShapeIndex` (or within 25m of maneuver end coordinate).
   - Compute dynamic ETA using smoothed speed (when `speed >= 2 m/s`) blended with Valhalla segment remaining time.
   - Transition to `ARRIVED` when distance to `endLat/endLon <= 35m` (with `accuracy <= 50m`).
3. **Accuracy-Aware Replanning (`POST /trips/:tripId/replan`):**
   - Pass `{ currentLat, currentLon, selectedKind? }` so the server updates the replanning anchor (without overwriting original `trip.startLat`/`trip.startLon` historical origin!) and computes fresh Valhalla routes + maneuvers from the **current position** to `trip.endLat`/`trip.endLon`, updates `RouteCache` with the chosen route, and broadcasts `trip:route_updated` via `TrackingGateway` so monitoring guardians also see the new path and ETA.

---

## 7. Guardian Integration Architecture

To make Guardian monitoring a true end-to-end live journey flow rather than disconnected CRUD:

1. **Pre-Condition & Normalization:**
   - Normalize `GuardianContact.phone` to E.164 on creation (`normalizePhoneToE164`), and link pending `GuardianContact` rows on both `AuthService.findOrCreateUser` (OTP login) and `UsersService.updateOnboarding`.
   - When a guardian accepts an invite (`POST /users/me/guardian-invites/:id/respond`), automatically backfill `TripShare.guardianUserId` for any existing `TripShare` referencing that `guardianContactId` (or require `ACCEPTED` status before sharing, with a clear UI status badge: `PENDING` / `ACCEPTED` / `DECLINED`).
2. **Journey-Start Guardian Selection:**
   - On `TripDetailScreen` / `LiveMapScreen` (and Web `/navigate`), before or during `Start Navigation`, show the user's `ACCEPTED` guardians with checkboxes so the user explicitly picks which guardians monitor *this* trip (`POST /trips/:tripId/share`), and can revoke anytime (`DELETE /trips/:tripId/share/:guardianContactId`).
   - Also allow optional consent-controlled auto-share preference (`UserConsent: 'GUARDIAN_SHARING'`).
3. **Real-Time Socket.IO Authorization (`TrackingGateway`):**
   - Update `handleJoinTrip` to allow joining `trip:{tripId}` when **either** `trip.userId === userId` **or** an active, non-expired `TripShare` exists with `guardianUserId === userId` AND `guardianContact.status === 'ACCEPTED'`.
   - Join guardians to a personal `user:{userId}` room on handshake for `guardian:invite`, `trip:share_started`, and `trip:share_revoked` events.
   - On `revokeTripShare`, `deleteGuardian`, or `TripShare.expiresAt` expiration: emit `trip:share_revoked` to the guardian socket, force `socket.leave(trip:${tripId})`, and stop sending updates.
   - On `PLANNED` → `COMPLETED` / `CANCELLED`: deactivate `TripShare` rows (or stop live location broadcasts while retaining trip summary per `UserConsent`), emit `trip:status_changed` to `trip:{tripId}`, and send trip completion push notification.
4. **Push Notifications (`UserDevice` + FCM):**
   - Register Expo/FCM device token via `POST /users/me/devices` on Mobile login/startup.
   - Update `NotificationProcessor` and `GuardianEscalationService.sendPush` to resolve FCM tokens from **both** linked guardians' `UserDevice.pushToken` (where `GuardianContact.status === ACCEPTED`) and `EmergencyContact.fcmToken` (never sending to `DECLINED`/`REVOKED` guardians).
5. **Guardian Read-Only Trip Endpoints & UI:**
   - Authorize accepted, active-share guardians (read-only) on `GET /guardians/shared-trips/:tripId` (expanded to return `routeCache` polyline, `start`/`end`, `eta`, `latestLocation`, `status`, recent `geofenceEvents`, and `deviation` alerts).
   - Add **Guardian Shared Trips / Live Monitor** screens in both Mobile (`GuardianInvitesScreen` + `GuardianMonitorScreen` reusing MapLibre) and Web (`/guardians` + `/shared-trips/[tripId]`).

---

## 8. Black Spot and Safety Intelligence Architecture

### Current Black-Spot Data Audit (`infrastructure/seed/` & `apps/api/prisma/`)
- **`aurangabad-black-spots.json` (34 entries) & `aurangabad-black-spots.ts`:**
  - Derived from Lokmat Times reporting (`seed.ts:161`), with `name`, `highway` (`NH-52`, `SH-65`, `SH-178`, `NH-752*`), `riskLevel` (3–4), `nightRisk: true`, `accidentCount` (5–11), and `[lon, lat]`.
  - **Limitations verified:** Coordinates are rounded to 2–3 decimal places (~110m–1.1km uncertainty); no `source`, `reportedDate`, `verifiedAt`, or `verificationStatus` fields exist in `AurangabadRiskSegment`; `seed.ts:166-206` runs live Nominatim queries that can alter coordinates unpredictably; and ~6 spots (e.g., Lasur Square, Rotegaon Bridge, Vasadi, Andhaner, Bidkin/Pimpalwadi) lie outside `CHHATRAPATI_SAMBHAJINAGAR_BOUNDS` (`19.65–20.15°N, 75.10–75.65°E`, rural Aurangabad district).
- **`aurangabad-risk-segments.json` (12 entries):** 3-point synthetic `LineString`s across city corridors with `riskLevel` (3–5), `accidentCount`, and `lighting` (`poor`/`none`/`good`), without provenance/date metadata.
- **`CityRiskEngineService` (`apps/api/src/city-risk/`):** Processed CSVs under `data/processed/chhatrapati-sambhajinagar/` are absent from the repo; even when present, CSVs are district/city aggregates without street-level coordinates (`calculatedRisk.available: false`).

### Target Safety Intelligence Architecture
1. **Verified Schema & Provenance (`SafetyHazard` / enriched `AurangabadRiskSegment`):**
   - Never plot unverified Nominatim guesses as exact pinpoints. Add `source`, `sourceDate`, `verificationStatus` (`VERIFIED_CORRIDOR` | `AGGREGATED_DISTRICT` | `USER_REPORTED_PENDING` | `VERIFIED_HAZARD`), `geometryPrecision` (`ROAD_SEGMENT` | `APPROXIMATE_JUNCTION` | `WARD_AGGREGATE`), `category` (`ACCIDENT_PRONE` | `POOR_LIGHTING` | `ROAD_CLOSURE` | `HAZARD` | `EMERGENCY_FACILITY`), and `expiresAt` (for temporary closures/hazards).
   - Seed `aurangabad-black-spots.json` with explicit `source: "Lokmat Times Aurangabad Black Spots"`, `geometryPrecision: "APPROXIMATE_JUNCTION"` (rendering a soft radius/corridor halo rather than a deceptive pinpoint red dot!), and disable nondeterministic Nominatim coordinate overwriting during `seed.ts`.
2. **Map Layer API (`GET /maps/safety-layers`):**
   - Accept viewport bounding box `{ minLat, maxLat, minLon, maxLon }` + layer filter (`accidents`, `lighting`, `hazards`, `closures`, `emergency`).
   - Clamp queries to Chhatrapati Sambhajinagar district/city bounds; return GeoJSON FeatureCollections with `verificationStatus`, `geometryPrecision`, `source`, `dataConfidence`, and **no arbitrary markers** when data is missing.
   - Include verified **Emergency Facilities** (Chhatrapati Sambhajinagar police stations & hospitals—e.g. GMCH/Ghati, MGM, Kamal Nayan Bajaj, Police Commissionerate/Chowkies—ingested from OSM Overpass into a cached PostGIS `SafetyFacility` table rather than querying Overpass from mobile on every render).
3. **Map Visualization & Visual Hierarchy (`LiveMapScreen.tsx`):**
   - **Road Segments:** Colored line overlays (`#EF4444` high-risk, `#F59E0B` moderate, `#A855F7` dashed for poor/no lighting, `#DC2626` X-pattern for road closures).
   - **Approximate Black-Spot Junctions:** Translucent radius circles (e.g., 150m–250m halo) with cluster/zoom visibility rules (`minZoom: 12`) so the map is never cluttered.
   - **Emergency Facilities:** Distinct blue/teal cross & shield symbols (`SafeZone`s + `SafetyFacility`).
   - **Interactive Legend & Layer Filter Drawer:** Toggle individual layers and tap any feature to inspect its `source`, `accidentCount`, `lighting`, and `confidence`.
4. **Public Presence & Visibility Intelligence (Honest Proxies):**
   - Evaluate OSM highway/road class (`primary`/`trunk` vs `residential`/`service`/`track`), commercial/transit POI density (bus stands, railway station, markets from cached OSM extract), lighting tags (`lit=yes/no`), `SafeZone` proximity, and hospital/police proximity.
   - **Never** fabricate real-time crowd density; label output explicitly as `INFRASTRUCTURE_PROXY` with `dataConfidence` (`0..1`), and ensure missing tags lower confidence rather than scoring as `0` risk.

---

## 9. Aurangabad Geographical Data Strategy

1. **Geographic Scope & Bounds:**
   - **City Core Bounds (existing `geography.util.ts`):** `19.65–20.15°N, 75.10–75.65°E`.
   - **District Highway Coverage (recommended secondary ring for NH-52/SH black spots):** `19.45–20.45°N, 74.60–75.95°E` (clearly distinguishing `CITY_CORE` full intelligence from `DISTRICT_CORRIDOR` highway-only coverage).
   - Searches/routes outside supported bounds return `coverage.supported = false` and never fabricate safety scores.
2. **Map Tiles:**
   - Currently `https://tiles.openfreemap.org/styles/liberty` (free OpenStreetMap-based vector tiles, zero API key).
   - **Limitation & Offline Strategy:** OpenFreeMap requires internet connectivity; MapLibre's `OfflineManager` (`@maplibre/maplibre-react-native`) can pre-download a Chhatrapati Sambhajinagar bounding-box vector tile pack (~15–30 MB) for offline navigation resilience.
3. **Geocoding Provider:**
   - Currently Nominatim (`https://nominatim.openstreetmap.org/search`) called directly from `apps/mobile/src/api/trips.ts`.
   - **Policy Risk:** OSM Nominatim's Usage Policy prohibits heavy mobile-client direct requests without caching and enforces 1 req/sec global throttling.
   - **Recommended Architecture:** Proxy destination autocomplete/search through NestJS (`GET /maps/geocode?q=...`) with **Chhatrapati Sambhajinagar bounding-box bias** (`viewbox=75.10,20.15,75.65,19.65&bounded=1`), Redis query caching (24h TTL), local `SafetyFacility`/`SafeZone` landmark instant matching, and reverse geocoding (`GET /maps/reverse-geocode`) for map-tap destination selection.
4. **Valhalla Routing Tiles (CRITICAL):**
   - Download Maharashtra/India OSM extract (e.g., Geofabrik `maharashtra-latest.osm.pbf` or `osmium extract` clipped to `74.5,19.3,76.1,20.6` — only ~15–25 MB!) and compile `valhalla_tiles` + `valhalla_tiles.tar` into `infrastructure/routing/` via `valhalla_build_tiles` Docker script (`infrastructure/scripts/build-valhalla-tiles.sh`).
   - Verify `http://localhost:8002/status` reports `tileset_last_modified > 0` and `POST /route` returns real road geometry and `maneuvers` across Chhatrapati Sambhajinagar.
5. **PostGIS Integration:**
   - Keep `PostgreSQL + PostGIS` (`postgis/postgis:16-3.4`) for `ST_Intersects`, `ST_DWithin`, `City`/`RiskZone` polygons, `AurangabadRiskSegment`, and `SafetyFacility` spatial queries.

---

## 10. Required Database Changes (Prisma & PostGIS)

All changes must be **additive and non-destructive** via `npx prisma migrate dev`:

1. **`RouteCache` (`apps/api/prisma/schema.prisma:110-115`):**
   - Add `selectedKind String @default("safety_prioritized")` (`safety_prioritized` | `balanced` | `shortest`), `alternativesJson Json?` (storing all generated alternatives for instant resume/re-selection), `replanAnchorLat Float?`, `replanAnchorLon Float?` (so replanning updates origin without mutating historical `Trip.startLat`/`startLon`).
2. **`SafetyHazard` / `SafetyFacility` & `AurangabadRiskSegment` Enhancements:**
   - Extend `AurangabadRiskSegment` with optional provenance columns: `source String?`, `sourceDate DateTime?`, `verificationStatus String @default("UNVERIFIED_BASELINE")`, `geometryPrecision String @default("CORRIDOR")`, `category String @default("ACCIDENT_PRONE")`, `active Boolean @default(true)`.
   - Add `SafetyFacility` model (`id`, `name`, `facilityType` (`HOSPITAL` | `POLICE` | `TRANSIT_HUB` | `SAFE_SHELTER`), `lat Float`, `lon Float`, `phone String?`, `address String?`, `is24x7 Boolean @default(true)`, `source String`, `verified Boolean @default(true)`, `createdAt`).
   - Add `RoadReport` model (`id`, `userId`, `tripId?`, `category` (`POOR_LIGHTING` | `HAZARD` | `CLOSURE`), `description String?`, `lat Float`, `lon Float`, `verificationStatus` (`PENDING` | `VERIFIED` | `REJECTED`), `expiresAt DateTime?`, `createdAt`).
3. **`TripShare` & `GuardianContact` Hardening:**
   - Add index on `GuardianContact(phone)` for fast E.164 invite matching on OTP login.
   - Add `lastSharedAt DateTime?` and `autoShare Boolean @default(false)` on `GuardianContact` / `TripShare` if per-trip notification deduplication is needed.
4. **`AdminUsersService.updateUserRole` Sync:**
   - Application-level sync of `UserRole` (`ADMIN`) whenever `User.role` changes (no extra migration needed).

---

## 11. Required API Endpoints and WebSocket Events

### REST Endpoints (NestJS)

| Method & Path | Guard / Permission | Purpose |
|---|---|---|
| `GET /maps/geocode?q=...` | `JwtAuthGuard` | Cached, Sambhajinagar-bounded destination search (Nominatim proxy + local landmarks). |
| `GET /maps/reverse-geocode?lat=&lon=` | `JwtAuthGuard` | Resolve human-readable road/area name when user taps map for start/destination. |
| `GET /maps/safety-layers?minLat=&maxLat=&minLon=&maxLon=&layers=` | `JwtAuthGuard` | Return GeoJSON layers for `AurangabadRiskSegment`, `SafetyFacility`, verified `RoadReport`, and `SafeZone` with provenance & precision metadata. |
| `POST /maps/reports` | `JwtAuthGuard` + `@RequirePermissions('navigation:use')` | Submit user hazard / poor-lighting / closure report (initially `PENDING`, not shown as verified until reviewed). |
| `POST /trips/:tripId/replan` | `JwtAuthGuard` | Replan from `{ currentLat, currentLon, selectedKind? }` (updates `RouteCache`, preserves `Trip.startLat/Lon`, emits `trip:route_updated`). |
| `PATCH /trips/:tripId/selected-route` | `JwtAuthGuard` | Persist user's chosen route alternative (`safety_prioritized` \| `balanced` \| `shortest`) into `RouteCache` before starting navigation. |
| `GET /trips/:tripId/eta` (enhanced) | `JwtAuthGuard` (or accepted guardian) | Return live remaining distance & ETA based on latest `TripLocation` + active `RouteCache` rather than static initial route. |
| `GET /trips/:tripId/map/trail` & `/markers` (enhanced) | `JwtAuthGuard` (Owner OR accepted active `TripShare` guardian) | Allow read-only access for accepted guardians sharing the active trip. |
| `GET /guardians/shared-trips/:tripId` (enhanced) | `JwtAuthGuard`, `PermissionsGuard`, `@RequirePermissions('guardian:view_shared')` | Include `routeCache` polyline, `start`/`end`, `eta`, `latestLocation`, `geofenceEvents`, and recent deviations. |
| All common routes (`/trips`, `/routing`, `/tracking`, `/maps`, `/geofencing`, `/emergency`) | `JwtAuthGuard` + `PermissionsGuard` + `@RequirePermissions(...)` | Enforce backend RBAC permissions (`trips:own`, `navigation:use`, `sos:trigger`) uniformly (with safe E2E helper alignment). |

### Socket.IO Events (`/tracking` Namespace)

| Event | Direction | Authorization / Room | Payload |
|---|---|---|---|
| `trip:join` | Client → Server | Owner OR accepted active `TripShare` guardian | `{ tripId }` |
| `trip:leave` | Client → Server | Authenticated socket | `{ tripId }` |
| `trip:location` | Server → Room | `trip:{tripId}` | `{ tripId, lat, lon, accuracy, speed, heading, remainingKm, etaMinutes, timestamp }` |
| `trip:route_updated` | Server → Room | `trip:{tripId}` | `{ tripId, reason: 'deviation' \| 'manual' \| 'selected', selectedKind, route, etaMinutes, distanceKm }` |
| `trip:deviation` | Server → Room | `trip:{tripId}` | `{ tripId, distance, threshold, lat, lon, timestamp }` |
| `trip:geofence` | Server → Room | `trip:{tripId}` | `{ zoneId, zoneName, eventType, lat, lon, occurredAt }` |
| `trip:status_changed` | Server → Room | `trip:{tripId}` | `{ tripId, status, endedAt? }` |
| `trip:share_revoked` | Server → Guardian | `user:{guardianUserId}` & `trip:{tripId}` | `{ tripId, reason }` (followed by server `client.leave('trip:' + tripId)`) |
| `guardian:invite` | Server → Guardian | `user:{guardianUserId}` | `{ inviteId, ownerName, ownerPhone }` |

---

## 12. Mobile UI/UX Screens and Navigation States

### Navigation State Machine
```text
IDLE ──► ACQUIRING_LOCATION ──► DESTINATION_SELECTED ──► ROUTE_PREVIEW
                                                              │
                                                     [Select Alternative]
                                                              ▼
  GPS_UNAVAILABLE ◄──► NAVIGATING ◄──► STARTING_NAVIGATION ◄──┘
       │                   │ ▲
       │                   ▼ │ [Replan OK]
       │              RECALCULATING
       ▼                   │
  NETWORK_UNAVAILABLE      ├──► ARRIVED (<=35m) ──► Trip Summary / Complete
                           └──► CANCELLED
```

### Key Mobile Screen Upgrades
1. **`TripListScreen.tsx` & `App.tsx`:**
   - Add **Active Role Pill** (allows switching among user's assigned `UserRole`s via `PATCH /users/me/active-role`) and entry cards for **Start Night Navigation**, **Guardian Invites / Shared Trips** (when user has invites or `GUARDIAN` role), **Guardians**, **Contacts**, **Safety Profile**, and **SafetyBot**.
2. **`TripDetailScreen.tsx` (Route Planning & 3-Route Preview):**
   - **Start Location Selector:** Auto-uses live GPS; if GPS permission denied/unavailable, displays clear permission/settings prompt + **"Pick Start on Map / Search Start"** (never silently defaulting to an unrelated city).
   - **Destination Selection:** Search box (Chhatrapati Sambhajinagar-biased `/maps/geocode`) + **"Tap on Map to Select Destination"** mode.
   - **3-Route Map Preview:** Render all distinct polylines (`Safety-Prioritized` `#22C55E`, `Balanced` `#F59E0B`, `Shortest` `#94A3B8`) simultaneously; highlight selected route; allow tapping route cards or polylines to select before starting; persist via `PATCH /trips/:tripId/selected-route`.
   - **Guardian Sharing Selector:** Toggle which `ACCEPTED` guardians monitor this trip (`POST /trips/:tripId/share`) right before tapping **Start Navigation**.
3. **`LiveMapScreen.tsx` (Active Turn-by-Turn Navigation):**
   - **Top Maneuver Banner:** Directional arrow icon (left/right/straight/u-turn/roundabout based on Valhalla `maneuver.type`), primary instruction, road name, and live `distanceToNextTurnMeters`.
   - **Map Canvas:** Smoothly interpolated location marker with heading chevron (`icon-rotate: heading`) + GPS accuracy ring; `Camera` `heading` rotation + `pitch: 45` in follow mode; auto-unfollow on user pan (`onRegionIsChanging`) with floating **Recenter** button; toggleable **Safety Layers** (black-spot halos, poor-lighting segments, emergency facilities, safe zones) + legend pill.
   - **Bottom Navigation Bar:** Dynamic **Remaining Distance**, **Dynamic ETA**, **Current Speed (km/h)**, **Guardian Share Status pill**, **Manual Replan**, **SOS**, and **End / Arrived** action.
4. **Guardian Screens (`GuardiansScreen.tsx`, `GuardianMonitorScreen.tsx`):**
   - Show guardian invite status (`PENDING` / `ACCEPTED` / `DECLINED`) and incoming invites tab (`Accept` / `Decline`).
   - Live monitor map showing protected user's active route, live GPS marker, ETA, deviation/geofence alerts, and SOS indicator—strictly read-only and active only while `TripShare` is valid.

---

## 13. Detailed Prioritized TODO List

### Priority P0 — Blocking Foundational Issues

- **TASK-001 (P0): Build & Mount Chhatrapati Sambhajinagar Valhalla OSM Tiles**
  - **Description:** Provide a reproducible script/pipeline to clip OpenStreetMap Maharashtra data to Chhatrapati Sambhajinagar district (`74.5,19.3,76.1,20.6`) and build `valhalla_tiles` / `valhalla_tiles.tar` for `noctowl-valhalla`.
  - **Files to Inspect:** `docker-compose.yml`, `infrastructure/routing/valhalla.json`, `infrastructure/scripts/`.
  - **Files to Create/Modify:** `infrastructure/scripts/build-valhalla-tiles.sh`, `infrastructure/routing/.gitignore` (ignore large binary `.pbf`/tiles if not committed, or commit small clipped extract).
  - **Backend/Mobile/Web/DB:** None (Infra/Docker).
  - **External Dependencies:** Geofabrik `maharashtra-latest.osm.pbf` + `ghcr.io/valhalla/valhalla:latest` (`valhalla_build_tiles`).
  - **Acceptance Criteria:** `curl http://localhost:8002/status` shows `tileset_last_modified > 0`; `POST http://localhost:8002/route` between Station Road (`19.8606, 75.3112`) and CIDCO N-6 (`19.8794, 75.3665`) returns `200 OK` with road geometry and `maneuvers[]`.
  - **Required Tests:** Live curl / routing smoke test verifying distinct `safety_prioritized`, `balanced`, and `shortest` paths.
  - **Dependencies:** None.

- **TASK-002 (P0): Enforce Backend RBAC Permissions Uniformly & Sync `UserRole` on Admin Changes**
  - **Description:** Apply `PermissionsGuard` + `@RequirePermissions('navigation:use' | 'trips:own' | 'sos:trigger')` across common user controllers (`trips`, `routing`, `tracking`, `maps`, `geofencing`, `notifications`, `ai`, `city-risk`), add `@RequirePermissions('admin:users:write' | 'admin:trips:write')` on admin write handlers, sync `UserRole` (`ADMIN`) inside `AdminUsersService.updateUserRole`, and validate `EMERGENCY` / `HARSH_EVENT` payloads in `SyncService.dispatchAction`.
  - **Files to Inspect:** `apps/api/src/common/guards/permissions.guard.ts`, `apps/api/src/admin/admin-users.service.ts`, `apps/api/src/sync/sync.service.ts`, `apps/api/src/{trips,routing,tracking,maps,geofencing,notifications,ai,city-risk}/*.controller.ts`, `apps/api/test/utils/test-app.ts`.
  - **Files to Modify:** Above controllers, `admin-users.service.ts`, `sync.service.ts`, `test-app.ts` (`authenticateTestUser` helper to complete baseline onboarding when needed so existing E2E tests test real onboarded sessions).
  - **DB Changes:** None.
  - **Acceptance Criteria:** An un-onboarded (`NOT_STARTED`) user receives `403 Forbidden` on protected trip/routing endpoints; `SyncService` rejects malformed `HARSH_EVENT` payloads cleanly; `updateUserRole` updates `UserRole` in sync with `User.role`.
  - **Required Tests:** Unit tests in `sync.service.spec.ts`, `admin-users.service.spec.ts`, and E2E tests in `rbac-onboarding-navigation.e2e-spec.ts`.
  - **Dependencies:** None.

- **TASK-003 (P0): Remove Client/Server Location-Fallback Ambiguities & Enforce Chhatrapati Sambhajinagar Coverage**
  - **Description:** Add manual start-location selection (map tap or search) when GPS permission is denied or disabled; remove any silent fallback behavior; add district-corridor vs city-core coverage metadata in `geography.util.ts`.
  - **Files to Inspect:** `apps/api/src/routing/geography.util.ts`, `apps/mobile/src/screens/LiveMapScreen.tsx`, `apps/mobile/src/screens/TripDetailScreen.tsx`, `apps/mobile/src/location/permissions.ts`.
  - **Files to Modify:** `geography.util.ts`, `LiveMapScreen.tsx`, `TripDetailScreen.tsx`, `permissions.ts`.
  - **Acceptance Criteria:** Denying GPS displays a clear permission-denied banner + `"Open Settings"` + `"Pick Start on Map"` without pretending GPS is active; searching outside bounds displays coverage limitation notice.
  - **Required Tests:** Unit tests for `geography.util.ts`; manual real-device test with GPS permission denied.
  - **Dependencies:** None.

### Priority P1 — Essential Navigation Functionality

- **TASK-004 (P1): Add Cached Chhatrapati Sambhajinagar Geocoding & Reverse-Geocoding API**
  - **Description:** Proxy destination search (`GET /maps/geocode`) and map-tap reverse-geocoding (`GET /maps/reverse-geocode`) through NestJS with Redis 24h caching, Sambhajinagar `viewbox` bias, and local `SafeZone`/`SafetyFacility` instant matches.
  - **Files to Inspect:** `apps/api/src/maps/maps.controller.ts`, `maps.service.ts`, `apps/mobile/src/api/trips.ts`.
  - **Files to Create/Modify:** `apps/api/src/maps/dto/geocode-query.dto.ts`, `maps.controller.ts`, `maps.service.ts`, `apps/mobile/src/api/trips.ts`, `apps/web/src/lib/api.ts`.
  - **External Dependencies:** OSM Nominatim API (rate-limited server-side with `User-Agent` and Redis cache).
  - **Acceptance Criteria:** Mobile & Web search results prioritize Chhatrapati Sambhajinagar landmarks; map-tap resolves road/area name via `/maps/reverse-geocode`.
  - **Required Tests:** `maps.service.spec.ts` (mocked Nominatim + Redis hit/miss).
  - **Dependencies:** TASK-002.

- **TASK-005 (P1): Route Alternative Persistence & Map-Tap Destination / Route Preview**
  - **Description:** Add `selectedKind`, `alternativesJson`, `replanAnchorLat`, `replanAnchorLon` to `RouteCache` via Prisma migration; add `PATCH /trips/:tripId/selected-route`; upgrade `TripDetailScreen.tsx` to support map-tap destination/start selection, draw all up-to-3 distinct route polylines, let the user select an alternative, and navigate to `LiveMapScreen`.
  - **Files to Inspect:** `apps/api/prisma/schema.prisma`, `apps/api/src/routing/routing.service.ts`, `routing.controller.ts`, `apps/mobile/src/screens/TripDetailScreen.tsx`.
  - **Files to Modify:** `schema.prisma` + new migration, `routing.service.ts`, `routing.controller.ts`, `apps/mobile/src/api/trips.ts`, `TripDetailScreen.tsx`, `apps/mobile/src/store/tripStore.ts`.
  - **DB Changes:** Additive columns on `RouteCache`.
  - **Acceptance Criteria:** User can search or tap map for destination, inspect up to 3 genuinely distinct routes (distance, duration, ETA, risk, confidence, lighting/public presence), select one, and start navigation with that exact route cached.
  - **Required Tests:** `routing.service.spec.ts` + E2E test for `PATCH /trips/:tripId/selected-route`.
  - **Dependencies:** TASK-001, TASK-004.

- **TASK-006 (P1): Live High-Frequency GPS, Heading Arrow, Smooth Marker & Camera Rotation**
  - **Description:** Add foreground `Location.watchPositionAsync` (`1–2s / 5m`) + `Location.watchHeadingAsync` (magnetometer/course heading) active during `LiveMapScreen` navigation; request `POST_NOTIFICATIONS` on Android 13+; smoothly interpolate marker position; render directional arrow (`icon-rotate`); enable `Camera` `heading` & `pitch` follow mode with pan-gesture auto-unfollow (`onRegionIsChanging`) and **Recenter** button; render GPS accuracy ring.
  - **Files to Inspect:** `apps/mobile/src/location/trackingService.ts`, `permissions.ts`, `apps/mobile/src/screens/LiveMapScreen.tsx`, `apps/mobile/src/store/tripStore.ts`.
  - **Files to Create/Modify:** `apps/mobile/src/location/navigationLocationService.ts`, `permissions.ts`, `LiveMapScreen.tsx`, `tripStore.ts`.
  - **Acceptance Criteria:** Marker glides smoothly without jarring jumps; map rotates with travel heading; panning unlocks camera and reveals Recenter button; accuracy circle reflects `coords.accuracy`.
  - **Required Tests:** Unit tests for heading/interpolation helper + real-device Android walk/drive test.
  - **Dependencies:** TASK-003.

- **TASK-007 (P1): Turn-by-Turn Navigation Engine, Step Progression, Dynamic ETA & Arrival**
  - **Description:** Build `apps/mobile/src/navigation/navigationEngine.ts` to project GPS onto `plannedRouteCoords`, advance `currentManeuverIndex` using Valhalla `beginShapeIndex`/`endShapeIndex`, compute `distanceToNextTurnMeters`, `remainingDistanceKm`, dynamic `remainingEtaMinutes`, `currentSpeedKmh`, road name, and detect `ARRIVED` (`<= 35m`) + cancellation/completion transitions. Render full Navigation HUD + optional voice cues (`expo-speech`) in `LiveMapScreen.tsx`. Also upgrade backend `GET /trips/:tripId/eta` to compute live remaining ETA from latest `TripLocation`.
  - **Files to Inspect:** `apps/mobile/src/bot/routeDeviation.ts`, `apps/mobile/src/screens/LiveMapScreen.tsx`, `apps/api/src/routing/routing.service.ts`.
  - **Files to Create/Modify:** `apps/mobile/src/navigation/navigationEngine.ts`, `navigationEngine.spec.ts`, `LiveMapScreen.tsx`, `apps/api/src/routing/routing.service.ts`.
  - **Acceptance Criteria:** Turn instructions advance automatically as the user passes maneuvers; distance to next turn and remaining ETA decrement continuously; arrival triggers trip-completion prompt; zero fake maneuvers generated when Valhalla returns none.
  - **Required Tests:** Comprehensive Jest unit tests in `navigationEngine.spec.ts` (step progression, GPS jitter, arrival threshold, speed fallback) + real-device Android test.
  - **Dependencies:** TASK-001, TASK-005, TASK-006.

- **TASK-008 (P1): Accuracy-Gated Route Deviation & Live-Origin Automatic Replanning**
  - **Description:** Add `POST /trips/:tripId/replan` accepting `{ currentLat, currentLon, selectedKind? }` (updating `RouteCache` + `replanAnchorLat/Lon` and broadcasting `trip:route_updated`). Align deviation thresholds (`250m` mobile / `250–350m` server, `accuracy <= 60m` guard, `2–3` consecutive fixes). Wire `LiveMapScreen` & `NavigationEngine` so deviation transitions to `RECALCULATING`, fetches updated route from **current GPS coordinates**, updates polyline/maneuvers/ETA, and informs the user.
  - **Files to Inspect:** `apps/api/src/tracking/deviation-monitor.service.ts`, `apps/api/src/routing/routing.service.ts`, `apps/mobile/src/bot/routeDeviation.ts`, `apps/mobile/src/screens/LiveMapScreen.tsx`.
  - **Files to Create/Modify:** `routing.controller.ts`, `routing.service.ts`, `deviation-monitor.service.ts`, `routeDeviation.ts`, `LiveMapScreen.tsx`.
  - **Acceptance Criteria:** Deliberately taking a wrong turn triggers `RECALCULATING`, draws new polyline starting from current GPS, updates turn instructions and ETA, and resists GPS drift (`accuracy > 60m`). Manual `Replan` also uses current GPS.
  - **Required Tests:** `deviation-monitor.service.spec.ts`, `routeDeviation.spec.ts`, E2E test for `POST /trips/:tripId/replan`, real-device wrong-turn test.
  - **Dependencies:** TASK-007.

### Priority P2 — Guardian Integration and Safety Visualization

- **TASK-009 (P2): Guardian Trip-Share Authorization, Phone Normalization & WebSocket Rooms**
  - **Description:** Normalize guardian phone numbers to E.164 on `createGuardian`; link & backfill `TripShare.guardianUserId` on login/onboarding/accept; enforce `guardian.status === ACCEPTED` on `shareTripWithGuardian`; allow accepted active-share guardians to join `trip:{tripId}` in `TrackingGateway` and read `/trips/:tripId/map/trail` & `/markers` & `/eta`; emit `trip:share_revoked` & evict guardian sockets on revoke/completion; wire `UserDevice.pushToken` into `NotificationProcessor` & `GuardianEscalationService` (excluding `DECLINED`/`REVOKED` guardians).
  - **Files to Inspect:** `apps/api/src/users/users.service.ts`, `apps/api/src/auth/auth.service.ts`, `apps/api/src/realtime/tracking.gateway.ts`, `apps/api/src/maps/maps.service.ts`, `apps/api/src/notifications/notification.processor.ts`, `apps/api/src/escalation/guardian-escalation.service.ts`.
  - **Files to Modify:** All above + `apps/api/src/routing/routing.service.ts` (`getEta` guardian check).
  - **DB Changes:** Index on `GuardianContact(phone)` via Prisma migration.
  - **Acceptance Criteria:** Accepted guardian with active `TripShare` receives live `trip:location`, `trip:route_updated`, `trip:deviation`, `trip:status_changed`, and FCM pushes; unaccepted/revoked guardian gets `403` / `WsException('Forbidden')` and is evicted immediately on revoke.
  - **Required Tests:** `tracking.gateway.spec.ts`, `guardian-escalation.service.spec.ts`, `rbac-onboarding-navigation.e2e-spec.ts`.
  - **Dependencies:** TASK-002.

- **TASK-010 (P2): Guardian Journey-Sharing & Live Monitoring UI (Mobile & Web)**
  - **Description:** Add Guardian API client methods in Mobile (`apps/mobile/src/api/users.ts`) and Web (`apps/web/src/lib/api.ts`); register device push token (`POST /users/me/devices`); show invite status & incoming invite accept/decline in Mobile `GuardiansScreen.tsx`; add guardian selection checkboxes on `TripDetailScreen` / `LiveMapScreen` + Web `/navigate`; create Mobile `GuardianMonitorScreen.tsx` and Web `/guardians` + `/shared-trips/[tripId]` live map/status pages using Socket.IO `/tracking`; add active-role switcher pill on `TripListScreen` and `/navigate`.
  - **Files to Inspect:** `apps/mobile/App.tsx`, `src/screens/GuardiansScreen.tsx`, `TripListScreen.tsx`, `TripDetailScreen.tsx`, `apps/web/src/components/layout/sidebar.tsx`, `apps/web/src/app/(dashboard)/navigate/page.tsx`.
  - **Files to Create/Modify:** Mobile `GuardianMonitorScreen.tsx`, `App.tsx`, `GuardiansScreen.tsx`, `TripDetailScreen.tsx`, `TripListScreen.tsx`, `src/api/users.ts`; Web `sidebar.tsx`, `src/app/(dashboard)/guardians/page.tsx`, `src/app/(dashboard)/shared-trips/[tripId]/page.tsx`, `src/lib/api.ts`.
  - **Acceptance Criteria:** User selects guardian(s) when starting trip; guardian accepts invite, opens live monitor, sees route/ETA/location/deviation updates, and loses live feed the moment user revokes or ends trip.
  - **Required Tests:** Mobile `users.spec.ts`, Web Jest + `tsc --noEmit`, real-device 2-account live test.
  - **Dependencies:** TASK-009.

- **TASK-011 (P2): Verified Safety Layers, Black Spots, Emergency Facilities & Map Legend**
  - **Description:** Add provenance/precision/verification columns to `AurangabadRiskSegment`, create `SafetyFacility` & `RoadReport` Prisma models, remove live Nominatim coordinate mutation in `seed.ts` (tag existing Lokmat black spots as `APPROXIMATE_JUNCTION` with source metadata and clean coordinates outside district bounds), ingest Chhatrapati Sambhajinagar OSM hospitals/police/transit into `SafetyFacility`, implement `GET /maps/safety-layers` + `POST /maps/reports`, and render filterable road-risk, black-spot halo, poor-lighting, closure, and emergency-facility layers + interactive legend on `LiveMapScreen.tsx` & Web `/navigate`.
  - **Files to Inspect:** `apps/api/prisma/schema.prisma`, `apps/api/prisma/seed.ts`, `infrastructure/seed/aurangabad-black-spots.json`, `aurangabad-risk-segments.json`, `apps/api/src/maps/maps.controller.ts`, `apps/mobile/src/screens/LiveMapScreen.tsx`.
  - **Files to Create/Modify:** `schema.prisma` + migration, `seed.ts`, `infrastructure/seed/aurangabad-facilities.json`, `maps.controller.ts`, `maps.service.ts`, `LiveMapScreen.tsx`.
  - **DB Changes:** Additive `SafetyFacility`, `RoadReport`, and provenance fields on `AurangabadRiskSegment`.
  - **Acceptance Criteria:** Black spots render as approximate hazard halos (never fake pinpoints) with source/accident metadata on tap; layers are filterable; missing data does not show fake markers.
  - **Required Tests:** `maps.service.spec.ts`, E2E test for `/maps/safety-layers` bounding-box & invalid-coordinate rejection.
  - **Dependencies:** TASK-001, TASK-004.

### Priority P3 — Reliability, Offline Resilience & Real-Device Verification

- **TASK-012 (P3): Background Navigation Reliability, Offline Tile Pack & Watchdog**
  - **Description:** Wire `ensureTrackingAlive(tripId)` into `App.tsx` / `LiveMapScreen` AppState resume; add Android battery-optimization status check & user guidance (`Intent` / alert when restricted); integrate MapLibre `OfflineManager` to download Chhatrapati Sambhajinagar base tiles (`19.65–20.15°N, 75.10–75.65°E`); cache `trailData` / `safeZones` / `maneuvers` in SQLite so active navigation survives mid-trip network loss and flushes queued locations on reconnect.
  - **Files to Inspect:** `apps/mobile/src/location/trackingService.ts`, `apps/mobile/src/db/schema.ts`, `queue.ts`, `apps/mobile/src/sync/syncEngine.ts`, `syncScheduler.ts`, `apps/mobile/app.json`.
  - **Files to Modify:** `trackingService.ts`, `schema.ts` / `migrations.ts`, `queue.ts`, `LiveMapScreen.tsx`.
  - **Acceptance Criteria:** Screen lock, app backgrounding (15+ min), and airplane-mode toggle do not drop navigation state, queued locations flush cleanly on reconnect without duplicates, and cached map + maneuvers stay usable offline.
  - **Required Tests:** `syncEngine.spec.ts`, `queue.spec.ts`, real-device Android background/lock/offline field test.
  - **Dependencies:** TASK-007, TASK-008.

- **TASK-013 (P3): Public Presence & OSM Infrastructure Enrichment + Real-Device Field Verification**
  - **Description:** Enrich `RoutingService.scoreRouteRisk` (`publicPresence`) with queried `SafetyFacility` proximity, `AurangabadRiskSegment` lighting/corridor attributes, and Valhalla maneuver road classes (distinct from congestion); execute the full real-device Android test matrix in Chhatrapati Sambhajinagar across all acceptance criteria.
  - **Files to Inspect:** `apps/api/src/routing/routing.service.ts`, `apps/api/src/city-risk/city-risk.service.ts`.
  - **Files to Modify:** `routing.service.ts`, `routing.service.spec.ts`, `docs/TESTING_RUNBOOK.md` (optional test log).
  - **Acceptance Criteria:** All 3 route alternatives show distinct transparent factor breakdowns (`accidentRisk`, `verifiedHazard`, `lightingDeficiency`, `publicVisibility`, `emergencyAccessBonus`, `dataConfidence`) and all real-device checks pass.
  - **Required Tests:** Full API unit + E2E suite, Web `tsc` + Jest, Mobile `tsc` + Jest, and physical Android USB/field checklist.
  - **Dependencies:** TASK-008, TASK-010, TASK-011, TASK-012.

---

## 14. Milestone-Wise Implementation Plan

| Milestone | Scope | Tasks | Exit Criteria |
|---|---|---|---|
| **M0 — Audit** *(Completed)* | Repository audit of Auth/RBAC, Gender, Valhalla, Maps, GPS, Black Spots | Audit Document (`this blueprint`) | All 17 sections documented from verified file inspection. |
| **M1 — Mapping & Routing Foundation** | Valhalla Sambhajinagar OSM tiles, RBAC backend enforcement, Geocoding proxy, Coverage & GPS fallback guards | TASK-001, TASK-002, TASK-003, TASK-004 | Valhalla routes + maneuvers work for Chhatrapati Sambhajinagar; RBAC enforced on API; zero fake location fallbacks. |
| **M2 — Destination Selection & 3-Route Preview** | Map-tap + search destination/start, `RouteCache` selected route persistence, 3-route UI preview | TASK-005 | User sees up to 3 distinct routes with risk/confidence/lighting and selects one before starting. |
| **M3 — Live Turn-by-Turn Navigation** | High-freq GPS, heading arrow, camera rotation, smooth interpolation, step progression, dynamic ETA & arrival | TASK-006, TASK-007 | Smooth live navigation HUD advancing maneuvers in real time until arrival. |
| **M4 — Deviation & Automatic Replanning** | Accuracy-gated deviation detection + `POST /trips/:tripId/replan` from current GPS + Socket `trip:route_updated` | TASK-008 | Wrong turn automatically recalculates route, maneuvers, and ETA from current GPS. |
| **M5 — Guardian-Linked Active Trips** | Phone normalization, WS `trip:join` guardian auth, `UserDevice` FCM pushes, instant revoke eviction, Mobile & Web monitor UI | TASK-009, TASK-010 | User picks guardians at trip start; accepted guardian monitors live route/location/alerts and stops receiving on revoke/end. |
| **M6 — Black Spots & Safety Map Layers** | Provenance-tagged `AurangabadRiskSegment`, `SafetyFacility` (hospitals/police), `RoadReport`, `/maps/safety-layers`, filterable legend | TASK-011 | Verified corridors, approximate black-spot halos, lighting, and emergency facilities render cleanly with filters. |
| **M7 — Reliability & Offline Handling** | `ensureTrackingAlive` watchdog, battery-optimization prompt, MapLibre offline region pack, SQLite route/maneuver cache | TASK-012 | Backgrounded, screen-locked, and offline trips survive and sync cleanly on reconnect. |
| **M8 — Integration & Real-Device Testing** | Public Presence refinement + full automated test suites + physical Android device field test in Chhatrapati Sambhajinagar | TASK-013 | All automated tests and real-device test cases pass with zero regressions. |

---

## 15. Testing and Acceptance Criteria

### Automated Test Matrix (Backend, Web, Mobile)
Every test case below must have automated unit/E2E coverage (plus real-device verification where hardware/OS behavior is involved):

| Scenario | Layer(s) | Verification Method |
|---|---|---|
| **GPS permission denied / GPS disabled** | Mobile | Unit test (`permissions.ts` / `LiveMapScreen`) + Real-device: denies location, verifies `"Open Settings"` & manual start picker (no Bengaluru/fake GPS). |
| **Poor GPS accuracy (`> 60m` / `> 100m`)** | Mobile + API | `navigationEngine.spec.ts` & `routeDeviation.spec.ts`: noisy/low-accuracy samples do not trigger false turn advance or deviation replanning. |
| **GPS updates delayed / Duplicate location events** | Mobile + API | `tracking.service.spec.ts` & `syncEngine.spec.ts`: stale/duplicate timestamps handled idempotently; Redis 1s throttle respected; offline queue deduplicates/retries cleanly. |
| **Destination outside supported coverage** | API + Mobile + Web | `routing.service.spec.ts` & `rbac-onboarding-navigation.e2e-spec.ts`: `coverage.supported === false`, `riskScore === null`, `dataConfidence === 0`, clear UI limitation notice. |
| **No route available (Valhalla 400/422/timeout)** | API + Mobile | `routing.service.spec.ts`: maps Valhalla no-route to `422`, falls back to `RouteCache` only if cached (`fallback: true`), or shows clear retry UI without fabricating a straight line. |
| **Multiple route alternatives (`1–3`)** | API + Mobile + Web | `routing.service.spec.ts` & `TripDetailScreen`: deduplicates identical Valhalla shapes, renders distinct `safety_prioritized` / `balanced` / `shortest` curves. |
| **Navigation in progress, wrong turn, deviation, auto-replan** | Mobile + API | `navigationEngine.spec.ts`, `deviation-monitor.service.spec.ts`, E2E `POST /trips/:tripId/replan`: step advances on shape index, wrong turn triggers `RECALCULATING`, route updates from current GPS. |
| **App backgrounded & Screen locked** | Mobile (Real Device) | Real-device Android test: start navigation, lock screen for 10+ min, walk/drive >500m, verify foreground notification stays active and trail/locations persist. |
| **Network disconnected & restored** | Mobile + API | Real-device airplane-mode test + `syncEngine.spec.ts`: cached map & maneuvers remain visible offline, locations queue in SQLite, `flush()` uploads batch on reconnect. |
| **Guardian disconnected, permission revoked, trip completed** | API + WS + Mobile + Web | `rbac-onboarding-navigation.e2e-spec.ts` & `tracking.gateway.spec.ts`: unaccepted guardian gets `403`/WS `Forbidden`; `DELETE /trips/:id/share/:gid` emits `trip:share_revoked` and kicks socket; `COMPLETED` stops live location sharing. |
| **Invalid black spot coordinates & missing safety data** | API + Mobile | `maps.service.spec.ts`: rejects out-of-bounds/invalid GeoJSON, marks unverified/sparse segments with low `dataConfidence` (`< 0.5`) rather than zero risk. |

### Real-Device Android Testing Protocol (Mandatory)
Simulators and browsers are **insufficient** for Android background location, Doze mode, OEM battery savers (e.g., ColorOS/Realme UI, MIUI, OneUI), and magnetometer heading. Before sign-off:
1. Install signed release/dev APK via USB (`adb install -r`) on physical Android device (`RMX5004` / realme P1 Speed 5G or equivalent Android 13+ device) connected to Docker dev backend.
2. Execute a real outdoor 1–3 km route in Chhatrapati Sambhajinagar (or GPS-walk test):
   - Verify permission prompts (Foreground Location, Background "Allow all the time", `POST_NOTIFICATIONS`), plus denied-permission manual start recovery.
   - Verify map-tap & search destination selection, 3-route comparison, guardian selection, and live start.
   - Lock screen for 5–10 minutes while moving; verify foreground notification persists and Web/second-phone Guardian Monitor receives live location updates + route updates.
   - Deliberately deviate >300m from the chosen route; verify automatic replanning from current position and guardian deviation alert.
   - Toggle Airplane Mode for 2 minutes mid-trip, then restore Wi-Fi/5G; verify SQLite queue flushes all buffered points seamlessly.
   - Complete trip (`Arrived` / `End`) and verify guardian live feed terminates immediately.

---

## 16. External Dependencies, Limitations and Risks

| Dependency / Risk | Current State | Impact & Mitigation |
|---|---|---|
| **Valhalla OSM Tiles (`maharashtra-latest.osm.pbf`)** | Missing in `infrastructure/routing/` | **Critical blocker** for real routing & maneuvers. Mitigate in TASK-001 via `build-valhalla-tiles.sh` clipping OSM extract to Chhatrapati Sambhajinagar district (~20 MB). |
| **OSM Nominatim Rate Limits** | Called directly from mobile | **Medium risk** of HTTP 429 blocking destination search. Mitigate in TASK-004 by proxying via NestJS + 24h Redis cache + local landmark search. |
| **OpenFreeMap Tile Server (`tiles.openfreemap.org`)** | Online only, free public tier | Requires internet unless offline pack cached. Mitigate in TASK-012 using MapLibre `OfflineManager` for Chhatrapati Sambhajinagar bounds. |
| **Black-Spot Coordinate Precision** | 2–3 decimal rounded JSON + Nominatim guesses | Cannot honestly draw exact pinpoint crash markers. Mitigate in TASK-011 by tagging `APPROXIMATE_JUNCTION` precision and rendering corridor/radius halos with clear source attribution. |
| **City-Risk Processed CSVs** | Absent in `data/processed/chhatrapati-sambhajinagar/` | `GET /risk/city-assessment` returns `INSUFFICIENT_DATA`. Routing does not depend on those CSVs (uses `AurangabadRiskSegment` + PostGIS), and absence must be surfaced honestly. |
| **FCM & Twilio Credentials** | Empty in dev `.env` | Dev SMS OTP works via `noctowl-dev-sms`; live push & SMS/voice calls require valid `FCM_SERVICE_ACCOUNT_JSON` and `TWILIO_*` secrets in `.env`. |
| **Android OEM Background Throttling** | Realme/OPPO ColorOS aggressive Doze | Can kill background JS timers or GPS if battery optimization is active. Mitigate in TASK-012 with `foregroundService` notification, `ensureTrackingAlive` watchdog, and battery-exemption prompt. |

---

## 17. Recommended Implementation Order

Execute strictly in dependency order:
1. **TASK-001** (Build Valhalla Sambhajinagar OSM tiles — unlocks real routing & maneuvers immediately).
2. **TASK-002 + TASK-003** (Finish backend RBAC permission guards, sync validation, and manual start-location / coverage guards).
3. **TASK-004 + TASK-005** (Geocoding proxy, `RouteCache` alternative persistence, map-tap destination, 3-route preview).
4. **TASK-006 + TASK-007** (Foreground GPS/heading/interpolation/camera rotation + `NavigationEngine` turn-by-turn HUD & arrival).
5. **TASK-008** (Accuracy-gated deviation + `POST /trips/:tripId/replan` from current live GPS).
6. **TASK-009 + TASK-010** (Guardian WebSocket `trip:join`, `UserDevice` FCM pushes, instant revoke eviction, Mobile & Web guardian live-monitor UI).
7. **TASK-011** (Verified safety layers, `SafetyFacility`, `RoadReport`, `/maps/safety-layers`, filterable map legend).
8. **TASK-012 + TASK-013** (Background watchdog, offline MapLibre tiles, Public Presence enrichment, full automated + real-device Android field verification).

---

## 18. Implementation Status & Updated TODO Checklist (2026-12-10)

| Task ID | Scope | Status | Verified Notes |
|---|---|---|---|
| **TASK-001** | Build & mount Chhatrapati Sambhajinagar Valhalla OSM tiles | **Done** | `infrastructure/routing/sambhajinagar.osm.pbf` compiled into `valhalla_tiles/`; `noctowl-valhalla` healthy (`tileset_last_modified > 0`). |
| **TASK-002** | Backend RBAC enforcement & Admin UserRole sync | **Partial / Open** | `NightIntelligenceController` and `UsersController` enforce `PermissionsGuard`; `trips`/`routing`/`tracking` controllers use `JwtAuthGuard`. |
| **TASK-003** | Manual origin fallback & Sambhajinagar coverage bounds | **Done** | `geography.util.ts` enforces bounds; `TripDetailScreen.tsx` & `LiveMapScreen.tsx` handle denied/unavailable GPS + Settings shortcut + manual search/map-tap. |
| **TASK-004** | Cached Sambhajinagar search (`Nominatim` + local POIs) | **Done** | `GET /maps/intelligence/search` (`OsmIntelligenceService.searchPlaces`) + `import-osm-pbf-pois.py` importing 783 real OSM POIs (`438` Hospitals, `64` Clinics, `15` Police, `13` Pharmacies, `106` Petrol Pumps, `84` Bus Stops, `25` Rail Stations). |
| **TASK-005** | 3-route preview & route selection | **Done** | `POST /trips/:tripId/safe-route` & `POST /trips/:tripId/select-route`; `TripDetailScreen.tsx` previews `safety_prioritized`, `balanced`, `shortest` with Night/Light map toggle. |
| **TASK-006** | High-freq GPS, heading arrow, camera follow & rotation | **Done** | Fixed duplicate GPS watcher loop in `LiveMapScreen.tsx`; `1.5s / 3m` watch + `watchHeadingAsync` + `user-arrow` symbol rotation + camera `pitch`/`bearing` + pan-to-unfollow + Recenter button + circular SafeZone conversion. |
| **TASK-007** | Turn-by-turn engine, dynamic ETA, smoothed speed & arrival | **Done** | `navigationProgress.ts` handles Valhalla maneuvers, maneuver arrows, remaining distance/ETA, EMA smoothed `km/h` speed, accuracy-gated arrival, and Completed Trip summary/map view. |
| **TASK-008** | Deviation detection & `POST /trips/:tripId/replan` | **Done** | Added `POST /trips/:tripId/replan` preserving original `trip.startLat`/`startLon`; `LiveMapScreen.tsx` performs accuracy-gated (`<= 65m`) auto-replan + manual replan. |
| **TASK-009 / 010** | Guardian WS `trip:join` auth & live monitor screen | **Open (Next)** | `GuardiansScreen.tsx` & `TripShare` APIs exist; live `GuardianMonitorScreen.tsx` and WebSocket guardian room check remain planned. |
| **TASK-011** | Night Map toggle, POI icons, black spot halos & layer controls | **Done (Superseded by TASK-014..016)** | Persistent `useMapSettingsStore` (`light` default <-> `night` vector/Carto fallback); `OsmIntelligenceService` fixed. Colored road lines in `SafetyMapLayers.tsx` require replacement with circular safety zones. |
| **TASK-012 / 013** | Offline tile pack & real-device endurance QA | **In Progress** | SQLite route/intelligence cache + USB APK build verified; MapLibre `OfflineManager` and extended Doze soak tests remain open. |
| **TASK-014** | Circular Safety/Risk/Unknown Zones & Enhanced OSM Coverage | **Done** | Replaced colored road lines (`safety-lighting-segments`) & grid squares with zoom-scaled circular geo zones (`HIGH_RISK`, `MODERATE_RISK`, `POSITIVE_INDICATOR`, `UNKNOWN_DATA`) in `NightIntelligenceService` + `SafetyMapLayers.tsx` + `SafetyZoneDetailSheet.tsx`; expanded `import-osm-pbf-pois.py` to 823 Sambhajinagar OSM POIs. |
| **TASK-015** | Unified Map Filters (Safety, Emergency, Infrastructure, Labels) | **Done** | Upgraded `mapSettingsStore.ts` + `MapLayerControlSheet.tsx` into grouped Light/Night filters (`Safety`, `Emergency`, `Infrastructure`, `Display` + labels toggle + Clear/Reset) persisted across theme switches. |
| **TASK-016** | Voice-Guided Turn Navigation & Hardened Auto-Rerouting | **Done** | Created `voiceGuidance.ts` (`expo-speech` deduplicated turn/reroute/arrival cues + mute toggle) & `OffRouteMonitor` (`<= 55m` GPS accuracy gate, `2` consecutive fixes `>= 3s`, `25s` cooldown) wired into `LiveMapScreen.tsx`. |
| **TASK-017** | Home Screen Simplification & Hamburger Navigation Drawer | **Done** | Decluttered `TripListScreen.tsx` (Menu, instant SOS, Active Trip resume, Start Journey / Explore Map, All/Active/Completed tabs) + created `AppDrawer.tsx` organizing Account, Journeys, Safety, Map & Application. |
| **TASK-018** | Full Light Theme Extension & Safe-Area / Anti-Overlap Audit | **Done** | Wrapped `App.tsx` with `SafeAreaProvider`; converted `LoginScreen`, `OnboardingScreen`, `GuardiansScreen`, `ContactsScreen`, `RoleDashboardScreen` (+ role cards), `SafetyBotScreen` (+ bot cards), and `nightMap/*` sheets to `LIGHT_UI_THEME` with `useSafeAreaInsets` & `flexWrap` at `360x800 dp`. |

---

## 19. Second-Pass Audit Report: Circular Zones, Navigation Voice, Drawer & Light Theme (2026-12-10)

### What Currently Works
- Valhalla local routing (`3` route alternatives + `POST /trips/:tripId/replan`), PostgreSQL + PostGIS `CachedMapFeature` (`783` Sambhajinagar OSM POIs), `AurangabadRiskSegment` (`46` rows: `12` urban LineStrings + `34` highway Point black spots), `NightIntelligenceService`, Light/Night map vector style toggle (`useMapSettingsStore`), clustered POI icons (`SafetyMapLayers`), turn-by-turn GPS/heading tracking & completed-trip visualization (`LiveMapScreen`, `TripDetailScreen`).

### Root Causes & Remaining Gaps Identified
1. **Colored Safety Lines on Map (`SafetyMapLayers.tsx`):** `NightIntelligenceService` exports `lightingCoverage.segments` from the `12` seeded `LineString` corridors, and `SafetyMapLayers.tsx` renders them as red/amber/green `LineLayer` strokes (`safety-lighting-segments`) alongside square polygon grid cells (`safety-activity-cells`, `safety-incident-cells`).
2. **Sparse Inner-City Circular Safety Zones & No Unknown-Data Overlay:** `34` black spots are mainly outer highway points (`20` outside `CHHATRAPATI_SAMBHAJINAGAR_BOUNDS`), leaving central Sambhajinagar sparse; positive safety anchors (verified emergency + 24x7 POI clusters, `lit=yes` ways) and explicit `UNKNOWN_DATA` areas (avoiding "missing data = safe") are not visualized as circular zones; OSM PBF `bus_station` (`21`), `public_transport=station` (`51`), `fire_station`/`community_centre` were not yet imported. Real `highway=street_lamp` coverage in Sambhajinagar OSM remains tiny (`2` nodes + `5` `lit=yes` ways) and zero `CommunityReport` records exist in DB — documented honestly.
3. **Missing Voice Turn Guidance & Reroute Hardening:** `expo-speech ~58.0.4` is installed in `apps/mobile/package.json` but unused by `LiveMapScreen.tsx`; deviation detection on `LiveMapScreen.tsx` relies only on `useTripStore.activeDeviation` (not also listening for server `trip:deviation` / showing explicit reroute notification), and accuracy/noise tolerance needs strict unit-tested gating (`<= 55m` + consecutive fixes).
4. **Cluttered Home Screen & Overlapping Floating Controls (`360x800 dp` Android):** `TripListScreen.tsx` crowds 8 action buttons into `actionRow`; `LiveMapScreen.tsx` `bottomPanel` (`bottom: 14`) and `NightIntelligenceMapScreen.tsx` `bottomDock` (`bottom: 14`) lack `useSafeAreaInsets().bottom` clearance above Android system navigation; `rightRail` (`bottom: 158`) can collide with tall HUD panels; `RoleDashboardScreen.tsx` `commonRow` (5 buttons without `flexWrap`) and `SafetyCommandDeck.tsx` `copilotRow` (4 chips without `flexWrap`) squeeze labels on `360 dp` screens.
5. **Inconsistent Dark Theme on Remaining Screens:** `LoginScreen`, `OnboardingScreen` (also uses `'☑'`/`'☐'` text checkboxes), `GuardiansScreen`, `ContactsScreen`, `RoleDashboardScreen` (+ `components/roles/*`), `SafetyBotScreen` (+ `components/bot/*`), and `components/nightMap/{NightFilterSheet, NightLayerLegendSheet, SafeHavenDiscoverySheet, NightInsightsSheet, CommunityReportModal}` still render hardcoded `#040814`–`#0F172A` dark surfaces instead of `LIGHT_UI_THEME`.

### Target Files & Services
- **Backend / Seed:** `infrastructure/scripts/import-osm-pbf-pois.py`, `apps/api/src/maps/night-intelligence.types.ts`, `apps/api/src/maps/night-intelligence.service.ts`, `apps/api/src/maps/night-intelligence.service.spec.ts`.
- **Mobile Store & Map Components:** `apps/mobile/src/store/mapSettingsStore.ts`, `apps/mobile/src/utils/nightMapStyle.ts`, `apps/mobile/src/utils/navigationProgress.ts`, `apps/mobile/src/location/voiceGuidance.ts`, `apps/mobile/src/components/map/SafetyMapLayers.tsx`, `apps/mobile/src/components/map/MapFilterSheet.tsx`, `apps/mobile/src/components/navigation/AppDrawer.tsx`, `apps/mobile/src/components/nightMap/*`.
- **Mobile Screens & Navigation:** `apps/mobile/App.tsx`, `LiveMapScreen.tsx`, `NightIntelligenceMapScreen.tsx`, `TripListScreen.tsx`, `TripDetailScreen.tsx`, `LoginScreen.tsx`, `OnboardingScreen.tsx`, `GuardiansScreen.tsx`, `ContactsScreen.tsx`, `RoleDashboardScreen.tsx`, `SafetyBotScreen.tsx`, `components/roles/*`, `components/bot/*`.

---

## 20. Third-Pass Common-Features Stabilization & Wireless LAN Report (2026-12-10)

### 1. Root Causes Fixed
1. **Explore Safety Map Crash & Lag (`NightIntelligenceMapScreen` / `SafetyMapLayers`):**
   - Native MapLibre expression violation: `safety-zone-circle-fill` / `halo` nested `['interpolate', ['linear'], ['zoom'], ...]` inside `['*', ['coalesce', ['get', 'radiusScale'], 1], ...]` and `'circle-opacity'` used `['min', 0.34, ['*', ...]]`; fixed using pure root-level zoom `interpolate` expressions (`safety-zone-unknown-fill` + `safety-zone-circle-fill`) and JS-level night opacity selection.
   - `onRegionDidChange` -> `setZoomLevel` triggering `[zoomLevel]` in `loadIntelligence` `useCallback` caused continuous API re-fetches and `GeoJSONSource` supercluster rebuilds on every pan/zoom frame, worsened by `preferredFramesPerSecond={60}` and un-memoized `SafetyMapLayers` props; fixed with `750m` fetch hysteresis, `zoomLevelRef`, `React.memo(SafetyMapLayers)`, capped `260` markers, defensive `onPress` guards, and `mountedRef`/`fetchSeqRef` async unmount guards.
2. **USB Loopback Lock-In (`start.sh`, `authStore.ts`, `client.ts`, Android Manifest):**
   - `start.sh` previously forced `MOBILE_API_URL=http://127.0.0.1:3000` whenever `USB_TUNNEL_ACTIVE=true`, and `authStore.hydrateFromDb()` preserved stale `127.0.0.1` from SQLite over non-loopback `EXPO_PUBLIC_API_URL`. Fixed so Wi-Fi LAN (`http://192.168.1.7:3000`) stays primary unless `NOCTOWL_USE_USB_API=true`, REST/Socket URLs stay synced (`getSocketBaseUrl()`), `network_security_config.xml` restricts production builds to HTTPS (`NOCTOWL_PROD_HTTPS=true`), and `docs/plans/wifi-lan-dev-setup.md` documents zero-USB LAN usage.
3. **Interactive Hamburger Drawer & Dedicated Destination Markers:**
   - Replaced emoji/plain drawer text with vector `DrawerGlyphIcon` badges, non-clickable `SectionHeading` dividers, `ChevronRightIcon` nav cues, and active/pressed state styling (`AppDrawer.tsx`).
   - Added dedicated `destination-pin.png` symbol markers (`icon-anchor: 'bottom'`) with destination name labels on `NightIntelligenceMapScreen`, `TripDetailScreen`, and `LiveMapScreen` (preserving across Light/Night themes).

### 2. Remaining Milestones (Out of Scope for Current Pass)
- **Guardian Module (`TASK-009 / 010`):** Guardian dashboard, invite workflows, and live monitoring remain paused until separate product requirements are provided (existing Guardian code preserved intact).
- **Offline Tile Pack & Background Doze Soak (`TASK-012 / 013`):** MapLibre `OfflineManager` tile pack download and multi-hour OEM Doze tests remain planned.

---

## 21. Fourth-Pass Navigation Restoration, Marker Optimization & Expandable Route Preview (2026-12-10)

### Root Causes Fixed
1. **Cluttered Safety Spots (`SafetyMapLayers.tsx`, `nightIntelligence.ts`):** `safety-zone-circle-fill` (`24–60 px` radius) and `safety-zone-unknown-fill` (`24–58 px` radius) rendered unclustered across Chhatrapati Sambhajinagar. Added zoom-level clustering on `safety-zone-circles` (`clusterMaxZoom={12}`, `clusterRadius={38}`), compact zoom-scaled radii (`5–22 px`), lighter fill opacity, and preserved all geographic zone coordinates and detail inspection.
2. **Missing New Trip & Live Navigation Entry Points (`TripListScreen.tsx`, `AppDrawer.tsx`, `NavIcons.tsx`, `App.tsx`):** Commit `3113579` renamed `+ New Trip` to `Start Journey` and omitted explicit `New Trip` and `Live Navigation` links from the hamburger drawer and `ACTIVE`/`PLANNED` trip cards. Restored `+ New Trip` and `Live Navigation` on both Home (`TripListScreen`), the interactive Drawer (`AppDrawer` `JOURNEYS` section), and per-card action pills (`Live Navigation`, `Route Details`, `Route Preview`).
3. **Locked Preview Map (`TripDetailScreen.tsx`):** `mapContainer` (`260 px` inside `ScrollView`) had declarative `center`/`zoom` snapping on re-renders and lacked zoom/expand controls. Replaced declarative camera lock with `initialViewState` + `fitBounds`, disabled parent `ScrollView` during map touch, added inline `+`/`-`/Recenter controls, auto-loaded Route Preview alternatives with ETA clock times, and built an unobstructed fullscreen Expanded Map overlay (`BackHandler` supported) with alternative switching and direct **Start Navigation**.
4. **Live Navigation Guardrails (`LiveMapScreen.tsx`):** Removed `preferredFramesPerSecond={60}` lock and added accidental-exit confirmation unless `arrivedAtDestination` is reached.

### Updated Status Checklist
- `[x]` Compact clustered Red / Orange / Green safety-zone spots
- `[x]` Restored `+ New Trip` and `Live Navigation` flows across Home, Drawer, and Trip cards
- `[x]` Expandable, pinch/pan-enabled fullscreen Route Preview map (`TripDetailScreen`)
- `[x]` Explicit Stage A -> B -> C -> D -> E Google Maps-style navigation workflow (`New Trip` -> `Route Preview` -> `Start Navigation` -> `GPS + Rerouting` -> `Completed Journey`)
