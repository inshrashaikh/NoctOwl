<!-- refreshed: 2026-11-27 -->

# Architecture

**Analysis Date:** 2026-11-27

## System Overview

```text
┌───────────────────────────────────────────────────────────────────────────────┐
│                              CLIENTS                                         │
│  Expo mobile (`apps/mobile/App.tsx`)   Next.js admin (`apps/web/src/app/`)    │
│  offline SQLite + Socket.IO            TanStack Query + REST client          │
└──────────────┬───────────────────────────────────┬───────────────────────────┘
               │ REST / WebSocket                  │ REST (admin endpoints)
               ▼                                   ▼
┌───────────────────────────────────────────────────────────────────────────────┐
│                  NESTJS CORE API (`apps/api/src/`)                            │
│  bootstrap: `main.ts`, `app.setup.ts`, `app.module.ts`                        │
│  feature slices: auth, users, trips, tracking, sync, realtime, routing,       │
│                  ai, notifications, geofencing, maps, admin                   │
│  cross-cutting: `common/`, `metrics/`, `logger/`, `instrument.ts`, `otel.ts`  │
└──────┬────────────────┬────────────────┬────────────────┬────────────────────┘
       │ Prisma 7       │ ioredis/BullMQ │ HTTP           │ Socket.IO
       ▼                ▼                ▼                ▼
┌───────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────────────────┐
│ PostgreSQL +  │ │ Redis /      │ │ FastAPI AI   │ │ Valhalla routing service │
│ PostGIS       │ │ BullMQ queue │ │ `apps/ai-    │ │ `infrastructure/routing/`│
│ `apps/api/    │ │ `apps/api/   │ │ service/app/ │ │ tiles from `/data`       │
│ prisma/...`   │ │ src/redis/`  │ │ main.py`     │ └──────────────────────────┘
└───────┬───────┘ └──────┬───────┘ └──────────────┘
        │                │
        ▼                ▼
┌───────────────────────────────────────────────────────────────────────────────┐
│  OPS / OBSERVABILITY: Prometheus + Loki + Promtail + Grafana (`infrastructure/│
│  observability/`), Sentry SDKs, daily pg_dump backups (`infrastructure/      │
│  scripts/backup.sh`) to MinIO/S3                                              │
└───────────────────────────────────────────────────────────────────────────────┘
```

Deployment topology is defined by `docker-compose.yml` (internal-only `noctowl-net` bridge), with `docker-compose.dev.yml` publishing host ports and making the network non-internal, and `docker-compose.prod.yml` pinning GHCR images plus CPU/memory limits. CI/CD lives in `.github/workflows/ci-cd.yml`.

## Component Responsibilities

| Component        | Responsibility                                                                                                                                   | File                                                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| API bootstrap    | Creates Nest app, Winston logger, Swagger UI (`/api-docs`), shutdown hooks, listens on `PORT` (default 3000)                                     | `apps/api/src/main.ts`                                                                                        |
| HTTP setup       | Helmet CSP, 1 MB JSON/urlencoded bodies, `CORS_ORIGINS` allowlist                                                                                | `apps/api/src/app.setup.ts`                                                                                   |
| Root module      | Registers all feature modules, global throttling/validation/filters, `MetricsMiddleware` for `*`                                                 | `apps/api/src/app.module.ts`                                                                                  |
| Auth             | OTP over Redis (5 min), JWT access (15m) / refresh (7d, bcrypt-hashed in Redis), Passport JWT guard                                              | `apps/api/src/auth/auth.service.ts`, `apps/api/src/auth/guards/jwt-auth.guard.ts`                             |
| Users            | Profile and emergency-contact CRUD                                                                                                               | `apps/api/src/users/users.service.ts`                                                                         |
| Trips            | Trip lifecycle (`PLANNED`/`ACTIVE`/`COMPLETED`/`CANCELLED`)                                                                                      | `apps/api/src/trips/trips.service.ts`                                                                         |
| Tracking         | Timestamp-validated, Redis-throttled location ingest and recent-location reads                                                                   | `apps/api/src/tracking/tracking.service.ts`                                                                   |
| Sync             | Batched offline actions with per-user Redis dedupe (7-day TTL) and per-action validation                                                         | `apps/api/src/sync/sync.service.ts`                                                                           |
| Realtime         | Socket.IO `/tracking` namespace, JWT handshake auth, `trip:<id>` rooms, location/geofence broadcasts                                             | `apps/api/src/realtime/tracking.gateway.ts`                                                                   |
| Geofencing       | Safe-zone geometry (GeoJSON polygon or circle via Turf), ENTER/EXIT state in Redis, events + EXIT alerts                                         | `apps/api/src/geofencing/geofencing.service.ts`                                                               |
| Routing          | Valhalla route/ETA with 1-hour `RouteCache` in Postgres                                                                                          | `apps/api/src/routing/routing.service.ts`                                                                     |
| AI proxy         | Calls FastAPI `/risk/assess`, persists `RiskAssessment` rows                                                                                     | `apps/api/src/ai/ai.service.ts`                                                                               |
| Notifications    | Persists notification, enqueues BullMQ `emergency-notifications` job; worker fans out via FCM                                                    | `apps/api/src/notifications/notification.service.ts`, `apps/api/src/notifications/notification.processor.ts`  |
| Maps             | Trip trail (≤5000 points) and map markers for owner                                                                                              | `apps/api/src/maps/maps.service.ts`                                                                           |
| Admin            | Paginated user/trip listings, role changes, deactivation, force-end, analytics/CSV export                                                        | `apps/api/src/admin/admin.module.ts`                                                                          |
| AI service       | Deterministic rule-based risk scoring (0–1), Pydantic contract, Prometheus counters                                                              | `apps/ai-service/app/services/risk_engine.py`, `apps/ai-service/app/routers/risk.py`                          |
| Mobile client    | React Navigation stack, background location, local SQLite queue, 30 s sync scheduler, socket store updates                                       | `apps/mobile/App.tsx`, `apps/mobile/src/location/trackingService.ts`, `apps/mobile/src/sync/syncScheduler.ts` |
| Admin web client | Next.js App Router routes, route-group auth guard, TanStack Query hooks, typed REST client                                                       | `apps/web/src/app/(dashboard)/layout.tsx`, `apps/web/src/hooks/`, `apps/web/src/lib/api.ts`                   |
| Data model       | Prisma 7 models/enums for User, Profile, EmergencyContact, Trip, TripLocation, RouteCache, Notification, RiskAssessment, SafeZone, GeofenceEvent | `apps/api/prisma/schema.prisma`                                                                               |

## Pattern Overview

**Overall:** Feature-sliced modular monolith (NestJS) with thin controllers, injectable services, DTO validation at the edge, and explicit infrastructure adapters; two independent client apps plus one stateless Python microservice.

**Key Characteristics:**

- Every API feature is a vertical slice directory (`<feature>.module.ts`, `<feature>.controller.ts`, `<feature>.service.ts`, `dto/`) under `apps/api/src/`.
- Infrastructure concerns are global providers or injected tokens: `PrismaModule`, `RedisModule`, `MetricsModule` are `@Global()`; Valhalla is supplied via `VALHALLA_CLIENT` token (`apps/api/src/routing/routing.module.ts`).
- Ownership is checked in services (`trip.userId !== userId` → `ForbiddenException`), not in controllers — see `apps/api/src/tracking/tracking.service.ts:118`, `apps/api/src/ai/ai.service.ts:95`, `apps/api/src/maps/maps.service.ts:110`.
- Mobile is offline-first: write locally, enqueue, flush opportunistically; server deduplicates by `clientId` (`apps/api/src/sync/sync.service.ts:104`).
- Side effects are decoupled: socket broadcasts are fire-and-forget calls from services, emergency deliveries go through BullMQ.

## Layers

**Client Layer:**

- Purpose: Trip UX, emergency contacts, maps, admin operations UI.
- Location: `apps/mobile/src/screens/`, `apps/web/src/app/`.
- Contains: Screens/pages, components, client stores, API clients.
- Depends on: `apps/mobile/src/api/`, `apps/mobile/src/store/`, `apps/web/src/lib/api.ts`, `apps/web/src/hooks/`.
- Used by: End users (mobile) and operations staff (web).

**API Edge / Transport Layer:**

- Purpose: Request validation, authn/authz, throttling, error normalization, metrics.
- Location: `apps/api/src/main.ts`, `apps/api/src/app.setup.ts`, `apps/api/src/app.module.ts`, `apps/api/src/common/`.
- Contains: Global validation pipe (`whitelist`, `forbidNonWhitelisted`, `transform`), `ThrottlerGuard`, `APP_FILTER` filters, `@CurrentUser()`/`@Roles()` decorators, `RolesGuard`.
- Depends on: Nest platform-express, helmet, class-validator, Sentry.
- Used by: All HTTP controllers.

**Feature / Domain Layer:**

- Purpose: Business rules for trips, locations, safe zones, risk, alerts, analytics.
- Location: `apps/api/src/<feature>/`.
- Contains: Controllers (route definitions), services (rules), DTO classes.
- Depends on: Global infrastructure providers, other exported services (`TrackingService`, `TripsService`, `GeofencingService`, `NotificationService`).
- Used by: Other feature services through Nest module exports (e.g. `SyncModule` imports tracking/trips/geofencing in `apps/api/src/sync/sync.module.ts`).

**Infrastructure Adapter Layer:**

- Purpose: Talk to Postgres, Redis, external HTTP services, queues, logs.
- Location: `apps/api/src/prisma/`, `apps/api/src/redis/`, `apps/api/src/routing/routing.module.ts`, `apps/api/src/ai/ai.service.ts`, `apps/api/src/notifications/fcm.service.ts`, `apps/api/src/logger/winston.logger.ts`.
- Contains: `PrismaService` (Prisma 7 `PrismaPg` adapter over `pg.Pool`), `RedisService` (ioredis), Valhalla client factory, FCM admin SDK wrapper, Winston + Loki transport.
- Depends on: `ConfigService` environment values only; never construct clients inside feature services.
- Used by: All domain services.

**AI Service Layer:**

- Purpose: Stateless risk scoring independent of the API.
- Location: `apps/ai-service/app/main.py` → `app/routers/risk.py` → `app/services/risk_engine.py`.
- Contains: FastAPI app, Pydantic schemas in `apps/ai-service/app/schemas/risk.py`, Prometheus metrics in `apps/ai-service/app/metrics.py`.
- Depends on: Request payload only (no DB, no Redis).
- Used by: `AiService` in the core API via `AI_SERVICE_URL` (default `http://ai-service:8000`).

**Persistence / External Layer:**

- Purpose: Durable state, cache, queue, routing tiles, backups.
- Location: `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/`, `infrastructure/database/init.sql`, `infrastructure/routing/valhalla.json`, MinIO (backup service in `docker-compose.yml`).
- Contains: PostGIS-enabled PostgreSQL 16, Redis 7, daily backups to MinIO/S3.

## Data Flow

### Primary Request Path — Live Location Ingest

1. Background task samples GPS and calls `handleLocationSample` (`apps/mobile/src/location/trackingService.ts:53`); it writes to SQLite (`apps/mobile/src/db/queue.ts:98`) and enqueues a `LOCATION` action (`apps/mobile/src/db/queue.ts:36`), then attempts `ingestLocation` through `apps/mobile/src/api/tracking.ts`.
2. If online, `POST /trips/:tripId/locations` reaches `TrackingController` (`apps/api/src/tracking/tracking.controller.ts:36`) where `JwtAuthGuard` and global DTO validation run.
3. `TrackingService.ingestLocation` verifies trip ownership and `ACTIVE` status, validates timestamp skew, applies a 1 s Redis throttle key `tracking:throttle:<tripId>:<userId>`, and writes `TripLocation` via Prisma (`apps/api/src/tracking/tracking.service.ts:41`).
4. `TrackingGateway.broadcastLocation` emits `trip:location` to room `trip:<tripId>` (`apps/api/src/realtime/tracking.gateway.ts:143`).
5. Mobile `socketClient` receives the event and updates `useTripStore`, consumed by `apps/mobile/src/screens/LiveMapScreen.tsx`.

### Offline Sync Path

1. `startSyncScheduler` flushes every 30 s, on reconnect, and on app foreground (`apps/mobile/src/sync/syncScheduler.ts:7`).
2. `flush` reads ≤100 pending items, posts `{ actions }` to `/sync/batch`, and marks successful IDs synced (`apps/mobile/src/sync/syncEngine.ts:37`).
3. `SyncController` → `SyncService.processBatch` checks `sync:dedupe:<userId>:<clientId>` in Redis (TTL 7 days), validates each payload with class-validator, then dispatches to `TrackingService`, `TripsService`, or `GeofencingService` (`apps/api/src/sync/sync.service.ts:95`).
4. Errors are returned per `clientId` so the mobile client retains only failed rows; synced rows older than 7 days are deleted.

### Geofence Alert Path

1. `POST /trips/:tripId/geofence-check` → `GeofencingController` (`apps/api/src/geofencing/geofencing.controller.ts:76`).
2. `GeofencingService.checkGeofence` loads active zones, uses Turf `booleanPointInPolygon`/`distance`, compares with Redis key `geofence:state:<tripId>:<zoneId>` (24 h TTL), and writes `GeofenceEvent` on ENTER/EXIT (`apps/api/src/geofencing/geofencing.service.ts:141`).
3. EXIT additionally calls `NotificationService.enqueueGeofenceAlert`; all transitions emit `trip:geofence` over Socket.IO.
4. The worker `NotificationProcessor` loads emergency contacts ordered by priority, sends via `FcmService`, and persists `PENDING` → `SENT` → `DELIVERED`/`FAILED` with metrics (`apps/api/src/notifications/notification.processor.ts:25`).

### Risk Assessment Path

1. `POST /trips/:tripId/risk-assess` (`apps/api/src/ai/ai.controller.ts:32`) → `AiService.assessTripRisk` verifies ownership and chooses coordinates from DTO or trip start (`apps/api/src/ai/ai.service.ts:90`).
2. `AiService.assessRisk` posts snake_case JSON to `${AI_SERVICE_URL}/risk/assess` with a 5 s timeout; transport failures become `ServiceUnavailableException` (`apps/api/src/ai/ai.service.ts:55`).
3. FastAPI `assess_risk` runs `calculate_risk` (baseline + night + speed + road type + late-hour contributions, capped at 1.0) and records Prometheus counters/histogram (`apps/ai-service/app/routers/risk.py:10`).
4. The API saves a `RiskAssessment` row and returns score, factors, and `assessedAt`.

### Admin Dashboard Path

1. `apps/web/src/app/(dashboard)/layout.tsx` checks local token and `GET /users/me`, redirecting non-admin users to `/login`.
2. Pages call hooks in `apps/web/src/hooks/` (e.g. `useAdminUsers`) that use query keys from `apps/web/src/lib/query-keys.ts` and `apiClient` from `apps/web/src/lib/api.ts`.
3. `apiClient` attaches the bearer token from localStorage, builds query strings, raises `ApiError`, and dispatches a `noctowl:unauthorized` window event on HTTP 401.
4. API admin controllers (`apps/api/src/admin/`) apply `JwtAuthGuard` + `@Roles(Role.ADMIN)` and query Prisma directly; mutations invalidate the affected query keys.

**State Management:**

- Server state: TanStack Query on web; no Redux on web.
- Mobile state: Zustand stores `useAuthStore` (`apps/mobile/src/store/authStore.ts`, hydrates from SQLite) and `useTripStore` (`apps/mobile/src/store/tripStore.ts`, receives socket updates).
- Server-side short-lived state lives in Redis (OTP, refresh-token hash, throttle, sync dedupe, geofence transition state); durable state lives in Postgres.

## Key Abstractions

**NestJS Global Infrastructure Modules:**

- Purpose: Inject services anywhere without repeating imports.
- Examples: `apps/api/src/prisma/prisma.module.ts`, `apps/api/src/redis/redis.module.ts`, `apps/api/src/metrics/metrics.module.ts`.
- Pattern: `@Global()` + exported provider.

**Injection Tokens for External Clients:**

- Purpose: Swap real clients for test doubles without touching services.
- Examples: `VALHALLA_CLIENT` (`apps/api/src/routing/routing.service.ts:21`, factory in `apps/api/src/routing/routing.module.ts`), `EMERGENCY_NOTIFICATIONS_QUEUE` (`apps/api/src/notifications/notification.service.ts:13`).
- Pattern: `Symbol` token + `useFactory`; e2e harness overrides them in `apps/api/test/utils/test-app.ts:124`.

**Offline Action Contract:**

- Purpose: One shape for all queued mobile mutations.
- Examples: `SyncActionDto`/`SyncActionType` (`apps/api/src/sync/dto/sync-batch.dto.ts`), `OfflineActionType` (`apps/mobile/src/db/queue.ts:4`).
- Pattern: Discriminated union by `type` with `clientId` idempotency key and `occurredAt`.

**Ownership Guard Pattern:**

- Purpose: Prevent cross-user trip/zone/notification access.
- Examples: `findOwnedTrip` in `apps/api/src/tracking/tracking.service.ts`, `apps/api/src/routing/routing.service.ts`, `apps/api/src/maps/maps.service.ts`; `findOwnedZone` in `apps/api/src/geofencing/geofencing.service.ts`.
- Pattern: Private helper loads row, throws `NotFoundException`/`ForbiddenException` before mutation.

**Route Groups as Auth Boundaries (Web):**

- Purpose: Share a client-side auth shell for all admin pages.
- Examples: `apps/web/src/app/(dashboard)/layout.tsx`, `apps/web/src/app/(auth)/login/page.tsx`.
- Pattern: Next.js layout guards descendants; route groups do not appear in URLs.

## Entry Points

**Core API:**

- Location: `apps/api/src/main.ts:9`
- Triggers: `npm run start:dev` locally; `node dist/main.js` inside container after `prisma migrate deploy` (`docker-compose.yml:82`).
- Responsibilities: Bootstrap Nest, configure middleware, expose Swagger at `/api-docs`, listen on port.

**AI Service:**

- Location: `apps/ai-service/app/main.py:7`
- Triggers: Uvicorn in `infrastructure/docker/ai.Dockerfile`; health at `/health`, metrics at `/metrics`, scoring at `POST /risk/assess`.
- Responsibilities: Stateless FastAPI app with router include.

**Admin Web:**

- Location: `apps/web/src/app/layout.tsx`, `apps/web/src/app/page.tsx`, `apps/web/src/app/(dashboard)/layout.tsx`.
- Triggers: `next dev`/`next start`; served on host port 3002 in dev (`docker-compose.dev.yml:35`).
- Responsibilities: Root provider shell, login redirect, admin chrome.

**Mobile App:**

- Location: `apps/mobile/index.ts`, `apps/mobile/App.tsx:25`.
- Triggers: Expo entry (`expo start`, EAS builds via `apps/mobile/eas.json`).
- Responsibilities: Hydrate auth, connect socket, start sync scheduler, choose auth/authenticated stack.

**E2E Harness:**

- Location: `apps/api/test/utils/test-app.ts:92`
- Triggers: `npm run test:e2e` with `apps/api/test/jest-e2e.json`.
- Responsibilities: Build `AppModule`, override Redis/BullMQ/Valhalla/FCM/AI HTTP, expose `getTestApp()` helper.

## Architectural Constraints

- **Threading / concurrency:** Node.js single event loop per API container; blocking work is avoided by delegating to BullMQ workers (same process, separate queue consumer) and background location tasks on mobile. FastAPI `assess_risk` is `async def` but the engine itself is synchronous CPU-light rule evaluation.
- **Global state:** Module-level mutable state includes `flushInFlight` in `apps/mobile/src/sync/syncEngine.ts:35` and `activeTrackedTripId` in `apps/mobile/src/location/trackingService.ts:20`; singletons `socketClient` (`apps/mobile/src/realtime/socketClient.ts:54`) and the cached Nest `app` in `apps/api/test/utils/test-app.ts:86`.
- **Circular imports:** No source-level circular import chains detected. Module-level cycles are avoided by one-way feature imports (`SyncModule` → Tracking/Trips/Geofencing; `GeofencingModule` → Notifications/Realtime; `TrackingModule` → Realtime).
- **Network isolation:** Base and prod Compose networks are `internal: true` (`docker-compose.yml:217`); only the dev override publishes ports and sets `internal: false`.
- **Runtime versions in tree:** API NestJS 11 / Prisma 7 / TypeScript 5.7 (`apps/api/package.json`), web Next 16.4.6 / React 19.3 (`apps/web/package.json`), mobile Expo ~58 / React Native 0.88.1 (`apps/mobile/package.json`). Root `AGENTS.md` still describes Next.js 15; follow the installed package versions.
- **Navigation convention drift:** `apps/mobile/AGENTS.md` prescribes Expo Router with `src/app/` files, but the implemented app uses React Navigation with `apps/mobile/App.tsx` and `apps/mobile/src/screens/`. Add screens under `src/screens/` and register them in `App.tsx` unless migrating deliberately.
- **Single-region deployment:** `docs/architecture/multi-region.md` explicitly defers multi-region; scale via regional replicas only after documented latency/residency triggers.

## Anti-Patterns

### Duplicated Ownership Checks

**What happens:** The same `trip.findUnique` + `userId` comparison is reimplemented in `apps/api/src/tracking/tracking.service.ts`, `apps/api/src/routing/routing.service.ts`, `apps/api/src/maps/maps.service.ts`, `apps/api/src/ai/ai.service.ts`, and `apps/api/src/notifications/notification.service.ts`.
**Why it's wrong:** Divergence in one service can expose another user's trip; authorization rules change in multiple files.
**Do this instead:** Extract a shared ownership helper/guard under `apps/api/src/common/` and call it from each service; keep the existing exception types (`NotFoundException` / `ForbiddenException`).

### Client/Server Contract Drift

**What happens:** Web admin types declare `originLat`/`originLng`/`destLat`/`destLng` in `apps/web/src/types/admin.ts:62`, while `apps/api/prisma/schema.prisma:59` and `apps/api/src/admin/admin-trips.service.ts:37` return `startLat`/`startLon`/`endLat`/`endLon`. The web trips page renders `originLat` (`apps/web/src/app/(dashboard)/trips/page.tsx:89`).
**Why it's wrong:** Rendered coordinates can be `undefined` even when the API returns valid data; the type file silently diverges from the server contract.
**Do this instead:** Derive web admin types from a shared contract or map API fields to view-model fields in `apps/web/src/lib/api.ts` before components consume them.

### Direct External Calls Inside Domain Services

**What happens:** `apps/api/src/ai/ai.service.ts` calls the FastAPI service with `HttpService` directly, while Valhalla is correctly abstracted behind `VALHALLA_CLIENT` (`apps/api/src/routing/routing.module.ts`).
**Why it's wrong:** Tests must override `HttpService` globally (`apps/api/test/utils/test-app.ts:131`) instead of a narrow port, and URL/timeout policy is mixed with domain logic.
**Do this instead:** Introduce a tokenized `AI_CLIENT` provider mirroring `VALHALLA_CLIENT` and keep `AiService` dependent on that interface.

## Error Handling

**Strategy:** Global exception filters normalize HTTP responses; services throw Nest `HttpException` subclasses with domain messages; external failures are translated at the adapter boundary.

**Patterns:**

- `AllExceptionsFilter` (`apps/api/src/common/filters/all-exceptions.filter.ts`) maps `HttpException`, malformed JSON (400), oversized payload (413), and unknown errors (500); 5xx goes to Sentry and never exposes stack traces.
- `PrismaExceptionFilter` (`apps/api/src/common/filters/prisma-exception.filter.ts`) translates Prisma errors such as unique-constraint violations.
- AI HTTP failures become `ServiceUnavailableException` (`apps/api/src/ai/ai.service.ts:80`); Valhalla timeout/request errors map to `GatewayTimeoutException`/`BadGatewayException` in `apps/api/src/routing/routing.service.ts`.
- Per-item sync failures are collected into `SyncBatchResult.errors` instead of failing the whole batch (`apps/api/src/sync/sync.service.ts:116`).
- BullMQ delivery failures update `Notification.failureReason`/`status` rather than throwing out of the worker (`apps/api/src/notifications/notification.processor.ts:154`).
- FastAPI catches `ValueError` → 400 and other exceptions → generic 500 (`apps/ai-service/app/routers/risk.py:20`).

## Cross-Cutting Concerns

**Logging:** API uses `WinstonLoggerService` (`apps/api/src/logger/winston.logger.ts`) injected in `apps/api/src/main.ts`, with Loki transport and trace IDs from OpenTelemetry; feature services use Nest `Logger`; mobile/web use `console.warn` at client boundaries.

**Validation:** Global `ValidationPipe` with whitelist/forbidNonWhitelisted/transform (`apps/api/src/app.module.ts:103`); DTOs in each `dto/` directory; sync payloads re-validated manually with `plainToInstance` + `validate` (`apps/api/src/sync/sync.service.ts:182`); FastAPI uses Pydantic bounds (`apps/ai-service/app/schemas/risk.py`).

**Authentication:** OTP/refresh flow in `apps/api/src/auth/auth.service.ts`; `JwtAuthGuard` via Passport; `@Roles(Role.ADMIN)` + `RolesGuard` for admin endpoints; Socket.IO handshakes verify JWT directly in `apps/api/src/realtime/tracking.gateway.ts:56`.

**Observability:** `MetricsMiddleware` records every HTTP route (`apps/api/src/metrics/metrics.middleware.ts`); Prometheus scrapes `/metrics` on API and AI service; Sentry initialized via `apps/api/src/instrument.ts` and `apps/web/src/instrumentation.ts`; Grafana provisioning in `infrastructure/observability/grafana/provisioning/`.

---

_Architecture analysis: 2026-11-27_
