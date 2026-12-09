# NoctOwl — Authentication, Authorization & Navigation Audit

**Date:** 2026-12-09  
**Scope:** NestJS API (`apps/api`), Next.js Web (`apps/web`), Expo React Native Mobile (`apps/mobile`), Prisma/Postgres (`apps/api/prisma/schema.prisma`), Valhalla & PostGIS infrastructure.  
**Initial Target Geography:** Chhatrapati Sambhajinagar (Aurangabad), Maharashtra, India.

---

## 1. Executive Summary

NoctOwl has a solid foundation across phone-OTP authentication, JWT token rotation, trip CRUD, background GPS tracking, geofencing, MapLibre rendering, and Valhalla integration. However:

1. **Authentication vs. Authorization:** The system has only a binary `Role` (`USER` | `ADMIN`) on `User` and a single `Profession` enum field. There is no normalized RBAC (`Permission`, `UserRole`, `RolePermission`, `OccupationProfile`, `UserConsent`), no multi-role support, no onboarding completion gate, no guardian-to-trip sharing/acceptance model, and no permission-based NestJS guards.
2. **Web Auth & Role Experience:** `apps/web` stores JWTs in `localStorage`, has no `middleware.ts`, never calls `/auth/refresh` or `/auth/logout`, hardcodes the entire web app to `Role === 'ADMIN'` (blocking ordinary users), and has a 1-render-cycle flash bug in `(dashboard)/layout.tsx`.
3. **Mobile Token Storage & Onboarding:** `apps/mobile` stores JWTs in plaintext SQLite (`auth` table), does not enforce onboarding for new users, has no role/permission-aware UI, and does not pre-fill existing profile data on `OnboardingScreen`.
4. **Routing & Map Navigation:** `RoutingService.calculateSafeRoute` returns only 2 routes (`recommended` + `shortest`), scores only `recommended` against `AurangabadRiskSegment`, strips Valhalla `maneuvers` / turn-by-turn instructions, has no `Balanced` route or Public Presence & Visibility Intelligence, and lacks configurable scoring weights/versioning. `LiveMapScreen.tsx` has a hardcoded **Bengaluru** fallback (`[77.5946, 12.9716]`), does not render the planned route or start/end markers, and `TripDetailScreen` does not transition into an active turn-by-turn navigation HUD.
5. **Pattern Recognition:** No descriptive journey pattern recognition exists yet.

---

## 2. Detailed Feature Classification

### A. Authentication & Session Management

| Feature | Classification | Exact Files & APIs | Findings |
|---|---|---|---|
| Phone OTP Request & Verify | **Implemented and verified** | `apps/api/src/auth/auth.controller.ts`, `auth.service.ts`, `sms.service.ts`, `phone.util.ts` (`POST /auth/otp/request`, `POST /auth/otp/verify`) | E.164 normalization, HMAC-SHA256 OTP hashing in Redis, `requestId` binding, 5-attempt lockout, rate limiting (`@Throttle`), and webhook/Twilio SMS delivery. |
| JWT Access & Refresh Token Rotation | **Implemented and verified** | `apps/api/src/auth/auth.service.ts`, `auth.tokens.ts`, `jwt.strategy.ts`, `auth.user-state.ts` (`POST /auth/refresh`, `POST /auth/logout`) | Separate `JWT_SECRET` (15m) & `JWT_REFRESH_SECRET` (7d), `typ` claim, `tokenVersion` revocation, Redis-backed bcrypt-digested refresh token rotation. |
| Mobile OTP Login & Token Refresh | **Implemented and verified** | `apps/mobile/src/screens/LoginScreen.tsx`, `src/api/auth.ts`, `src/api/client.ts` | 2-step OTP flow with `requestId` and automatic 401 refresh-and-retry interceptor (`refreshAuthSession`). |
| Mobile Token Storage & Session Restore | **Partially implemented** | `apps/mobile/src/store/authStore.ts`, `src/db/schema.ts`, `src/db/queue.ts` | Persists tokens in **plaintext SQLite** (`auth` table) rather than `expo-secure-store`. `hydrateFromDb()` does not fetch `/users/me` or validate onboarding state. |
| Web Login & Token Storage | **Partially implemented** | `apps/web/src/app/(auth)/login/page.tsx`, `src/hooks/use-auth.ts`, `src/lib/api.ts` | Stores `accessToken` and `refreshToken` in **`window.localStorage`**. Hardcodes `user.role !== "ADMIN"` rejection, blocking common users. |
| Web Refresh, Logout & CSV Export Auth | **Broken** | `apps/web/src/lib/api.ts`, `src/hooks/use-auth.ts` | `REFRESH_STORAGE_KEY` is written but never read; `/auth/refresh` and `/auth/logout` are never called. `exportTripsCsv` bypasses `requestJson` and misses `401` handling. |
| Web Route Protection & Middleware | **Missing** | `apps/web/src/app/(dashboard)/layout.tsx`, `src/app/page.tsx` | No `middleware.ts` / server-side cookie session check. `(dashboard)/layout.tsx` briefly mounts children for 1 render cycle on `isError` / non-admin before `useEffect` redirects. |

### B. Onboarding, Roles, Occupation Profiles & Consent

| Feature | Classification | Exact Files & APIs | Findings |
|---|---|---|---|
| Multi-Step Onboarding Workflow & Resume | **Partially implemented** | `apps/api/src/users/users.controller.ts` (`PATCH /users/me/onboarding`), `apps/mobile/src/screens/OnboardingScreen.tsx`, `apps/mobile/App.tsx` | Mobile has a manual `OnboardingScreen` (profession, gender, home coords), but `App.tsx` lands directly on `TripList` without checking onboarding completion. No web onboarding exists. |
| Multi-Role & Occupation Profiles | **Missing** | `apps/api/prisma/schema.prisma` (`Role` enum, `Profession` enum) | `User` has single `role` (`USER` \| `ADMIN`) and single `profession`. No `Role`, `Permission`, `UserRole`, `RolePermission`, `OccupationProfile`, or `ActiveRole`/journey context models. |
| Dynamic Occupation-Specific Fields | **Missing** | `apps/api/src/users/dto/onboarding.dto.ts`, `apps/mobile/src/screens/OnboardingScreen.tsx` | No dynamic fields for Nurse/Doctor/Hospital Staff (hospital, shift), Security Guard (workplace type, shift), Delivery Partner (platform, work category), Driver (category, vehicle), Student (institution, purpose), or General Commuter. |
| User Consent & Preferences | **Missing** | `apps/api/prisma/schema.prisma` | No `UserConsent` model tracking consent for profile/gender attributes, pattern analysis, guardian location sharing, or safety route preferences. |
| Guardian Relationship & Trip Sharing | **Partially implemented** | `apps/api/src/users/users.controller.ts`, `apps/api/src/escalation/guardian-escalation.service.ts`, `apps/mobile/src/screens/GuardiansScreen.tsx`, `ContactsScreen.tsx` | `GuardianContact` (max 3) and `EmergencyContact` (max 5) are split models. No guardian invite/acceptance workflow or guardian-scoped trip viewing endpoint. `ContactsScreen.tsx` is orphaned in `App.tsx`. |

### C. Authorization & RBAC

| Feature | Classification | Exact Files & APIs | Findings |
|---|---|---|---|
| Admin Role Guard | **Implemented and verified** | `apps/api/src/common/guards/roles.guard.ts`, `roles.decorator.ts`, `apps/api/src/admin/*.controller.ts` | `@UseGuards(JwtAuthGuard, RolesGuard)` + `@Roles(Role.ADMIN)` on all 3 admin controllers. |
| Permission-Based RBAC & Guards | **Missing** | `apps/api/src/common/guards/`, `apps/api/src/common/decorators/` | No `@RequirePermissions(...)` decorator or `PermissionsGuard`. `RolesGuard` only checks single `User.role`. |
| Trip/Zone/Contact Ownership Checks | **Implemented and verified** | `trips.service.ts`, `routing.service.ts`, `tracking.service.ts`, `geofencing.service.ts`, `maps.service.ts`, `notifications.service.ts`, `users.service.ts` | All user-owned resources check `resource.userId === userId` (`ForbiddenException` on mismatch). |
| Guardian Access to Shared Trips | **Missing** | `apps/api/src/trips/`, `apps/api/src/users/` | No endpoint or authorization rule allowing an accepted guardian to view explicitly shared active trips while blocking unaccepted guardians. |
| Validation & Endpoint Hardening Gaps | **Partially implemented** | `apps/api/src/sync/sync.service.ts`, `metrics.controller.ts`, `twilio-webhook.controller.ts`, `routing.controller.ts`, `admin-trips.service.ts` | `SyncService.dispatchAction` skips `validatePayload` for `EMERGENCY` and `HARSH_EVENT`; `GET /metrics` is unauthenticated; `SafeRouteDto` lacks `@IsLatitude`/`@IsLongitude`; `TripsService.updateDestination` doesn't invalidate `RouteCache`. |

### D. Routing, Safety Scoring, Public Presence & Map Navigation

| Feature | Classification | Exact Files & APIs | Findings |
|---|---|---|---|
| Geographic Scope & Validation | **Missing** | `apps/api/src/routing/routing.service.ts`, `apps/mobile/src/screens/LiveMapScreen.tsx` | No Chhatrapati Sambhajinagar boundary validation. `LiveMapScreen.tsx:74` falls back to **Bengaluru** `[77.5946, 12.9716]`; `TripDetailScreen.tsx:317` and `trackingService.ts:141` hardcode Aurangabad fallback. |
| Three Route Alternatives (Shortest, Safety-Prioritized, Balanced) | **Partially implemented** | `apps/api/src/routing/routing.service.ts` (`POST /trips/:tripId/safe-route`), `apps/mobile/src/screens/TripDetailScreen.tsx` | Only generates 2 routes (`recommended` + `shortest`) and only scores `recommended`. No `balanced` route, no risk score/confidence on all alternatives, no Public Presence & Visibility Intelligence. |
| Transparent Configurable Scoring Model | **Partially implemented** | `apps/api/src/routing/routing.service.ts` (`scoreRouteRisk`) | Hardcodes `AurangabadRiskSegment` weights and multipliers inline (`0.05`, `riskLevel * 0.05`, `0.04`) with no stored/versioned configuration or normalized data-confidence/lighting/public-visibility factors. |
| Turn-by-Turn Maneuvers & Active Navigation | **Missing** | `apps/api/src/routing/routing.service.ts`, `apps/mobile/src/screens/LiveMapScreen.tsx`, `TripDetailScreen.tsx` | `fetchValhallaRoute` strips Valhalla `maneuvers` into `{ summary, shape }`. `LiveMapScreen` does not render planned route, start/end markers, maneuver HUD, remaining distance/ETA, or follow-camera toggle. |
| Route Deviation & Replanning | **Partially implemented** | `apps/api/src/tracking/deviation-monitor.service.ts`, `apps/mobile/src/bot/routeDeviation.ts` | Detects deviation (500m server / 250m mobile), emits `trip:deviation`, and triggers escalation, but does **not** automatically or manually replan route alternatives during active navigation. |
| Journey Pattern Recognition | **Missing** | `apps/api/src/`, `apps/mobile/src/` | No explainable descriptive pattern analysis for frequent routes, common journey times, repeated destinations, deviations, or hazards. |
| City Risk & AI Risk Engine | **Partially implemented** | `apps/api/src/city-risk/`, `apps/api/src/ai/`, `apps/ai-service/` | `GET /risk/zones/lookup` and `GET /risk/city-assessment` exist (`city-assessment` returns `INSUFFICIENT_DATA` without CSVs); `POST /trips/:tripId/risk-assess` calls FastAPI deterministic engine, not yet integrated into route scoring. |

---

## 3. Implementation Plan Order

1. **Phase 2–4 (Database, Auth, Onboarding & RBAC):** Non-destructive Prisma schema & migration (`Role`, `Permission`, `UserRole`, `RolePermission`, `OccupationProfile`, `UserConsent`, `GuardianLink`/share fields, `ScoringConfig`) with safe backfill for existing users; NestJS `PermissionsGuard` & `@RequirePermissions`; Web `httpOnly` cookie proxy/session + middleware + common user & admin views; Mobile `expo-secure-store` + onboarding gate + dynamic occupation/role UI + guardian sharing.
2. **Phase 5–6 (Common Route Planning, 3 Alternatives & Public Presence Scoring):** Chhatrapati Sambhajinagar boundary validation; Valhalla route generation with `maneuvers` + up to 3 distinct routes (`shortest`, `safety_prioritized`, `balanced`); versioned configurable scoring model integrating `AurangabadRiskSegment`, lighting, public presence/visibility proxies, emergency proximity, harsh events, and data confidence.
3. **Phase 7–8 (Actual Map Navigation, Replanning & Pattern Recognition):** Remove Bengaluru fallback; render selected + alternative routes, direction/maneuvers HUD, live GPS progress, remaining distance/ETA, deviation-triggered + manual replanning on mobile & web; implement consent-gated explainable descriptive pattern recognition API & UI.
4. **Phase 9 (Integration, Docs & Verification):** Update Swagger/README/API docs, run API unit + e2e tests, Web tsc + Jest, Mobile tsc + Jest, and verify live flows against Docker Compose + Android.
