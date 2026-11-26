# Codebase Concerns

**Analysis Date:** 2026-11-27

## Tech Debt

**OTP delivery pipeline is absent; UI expects a field the API never returns:**

- Issue: `AuthService.requestOtp()` generates a 6-digit code and stores it in Redis but never sends it via SMS/email and returns only `{ requestId }`. The admin UI still renders a `Dev code` hint from `result.otp`, and `AuthRequestOtpResponse` declares `otp?: string`, so the hint is permanently empty and the documented dev login flow requires reading Redis directly.
- Files: `apps/api/src/auth/auth.service.ts:28-39`, `apps/api/src/auth/auth.controller.ts:31-39`, `apps/web/src/app/(auth)/login/page.tsx:46`, `apps/web/src/app/(auth)/login/page.tsx:132-136`, `apps/web/src/types/admin.ts:16-20`, `tests/load/README.md:33-37`
- Impact: No production (or normal local) sign-in path exists for web admin or mobile; QA/load scripts depend on privileged Redis access.
- Fix approach: Add a pluggable OTP sender (SMS provider in production, dev-only echo gated by `NODE_ENV`), then align the web type/UI and API contract. Keep `AGENTS.md:136` rule intact: never return OTP in production responses.

**Production ingress is a placeholder and the prod stack has no published ports:**

- Issue: The only nginx config returns `503 "not yet deployed (M0 foundation)"`, is not referenced by any Compose file, and the base network is `internal: true`; `docker-compose.prod.yml` adds no ports or reverse-proxy service.
- Files: `infrastructure/nginx/nginx.conf:1-31`, `docker-compose.yml:217-221`, `docker-compose.dev.yml:51-54`, `docker-compose.prod.yml:1-144`, `docs/runbooks/production-checklist.md:7`
- Impact: A production `docker compose up` deploys services that cannot be reached from the internet; the HTTPS/TLS checklist item cannot be satisfied.
- Fix approach: Add an `nginx` (or Caddy) service to the base/prod Compose files with 80/443 bindings, TLS automation, and proxy routes to `web:3000`, `api:3000`, `/tracking` WebSocket upgrade, and keep the internal network for backends.

**Single refresh-token slot per user and no web refresh flow:**

- Issue: Refresh tokens are stored under one Redis key `refresh:${userId}`; every login/rotation overwrites the previous session. The web client stores a refresh token but clears all tokens and redirects on any 401 instead of refreshing, while mobile refreshes from several interceptor instances without a single-flight guard.
- Files: `apps/api/src/auth/auth.service.ts:119-152`, `apps/api/src/auth/auth.service.ts:182-184`, `apps/web/src/lib/api.ts:44-56`, `apps/web/src/lib/api.ts:89-97`, `apps/web/src/hooks/use-auth.ts:56-64`, `apps/mobile/src/api/client.ts:31-52`
- Impact: Second-device login silently logs out the first; concurrent 401s can invalidate each other's rotated tokens; admins are forced to re-login every 15 minutes.
- Fix approach: Key refresh hashes by `jti`/device and add a shared, single-flight refresh client for both web and mobile.

**Socket.IO cannot scale past one API replica:**

- Issue: `TrackingGateway` broadcasts only to in-process rooms; the required Redis adapter is documented as a future step but not implemented.
- Files: `apps/api/src/realtime/tracking.gateway.ts:143-163`, `docs/migration/managed-services.md:72`
- Impact: Multi-replica deployment silently drops `trip:location` and `trip:geofence` events for clients attached to other instances.
- Fix approach: Attach `@socket.io/redis-adapter` before increasing API replicas, or pin sticky sessions with documented limits.

**AI risk scoring is a deterministic heuristic, not a trained model:**

- Issue: `calculate_risk()` sums hand-picked constants (night, speed, road type, hour) and labels them "approximate rule contributions, not trained SHAP values"; invalid timestamps are swallowed with `pass`, silently omitting the late-night factor.
- Files: `apps/ai-service/app/services/risk_engine.py:6-47`, `apps/ai-service/app/schemas/risk.py:10-17`, `apps/ai-service/tests/test_risk.py:1-143`
- Impact: Safety scores are not validated against real incidents; malformed timestamps produce quietly degraded scores.
- Fix approach: Validate timestamp parsing explicitly, add versioned model artifacts with offline evaluation metrics, and expose score provenance.

**Metrics labels can explode in cardinality:**

- Issue: `MetricsMiddleware` falls back to raw `req.path` when no route template is available (404s and unmatched paths), and that value is used directly as a Prometheus `route` label.
- Files: `apps/api/src/metrics/metrics.middleware.ts:15-26`, `apps/api/src/metrics/metrics.service.ts:30-43`
- Impact: Scanner traffic and UUID-rich paths create unbounded time series and can exhaust Prometheus/API memory.
- Fix approach: Normalize unknown paths to `unmatched` and cap/allow-list label values.

**Offline queue IDs use `Math.random()`:**

- Issue: The `generateId()` helper emits UUID-shaped strings from a non-cryptographic PRNG; these IDs are the sync dedupe keys.
- Files: `apps/mobile/src/db/queue.ts:28-34`, `apps/api/src/sync/sync.service.ts:103-115`
- Impact: Low but nonzero collision risk can cause a queued action to be skipped or mis-attributed.
- Fix approach: Use `crypto.randomUUID()` (available in Expo SDK 58) for id generation.

**Infrastructure images pinned to `latest`:**

- Issue: `postgres`, `valhalla`, `prometheus`, `loki`, `promtail`, `grafana`, `minio`, and `postgres:16-alpine` backup jobs use floating tags while application images use SHA-tagged GHCR builds.
- Files: `docker-compose.yml:3`, `docker-compose.yml:36-38`, `docker-compose.yml:93`, `docker-compose.yml:147`, `docker-compose.yml:155-166`, `docker-compose.yml:189`, `docker-compose.yml:202`, `infrastructure/scripts/backup.sh` consumer in `docker-compose.yml:165-179`
- Impact: Stacks are not reproducible; a upstream `latest` change can break `init.sql`, Loki retention, or Grafana provisioning without a repo change.
- Fix approach: Pin explicit minor versions and bump via Dependabot/dependabot.yml.

## Known Bugs

**CI backup/restore job inserts trips with columns that do not exist:**

- Issue: The seed SQL uses `originLat`, `originLng`, `destLat`, `destLng`; the Prisma schema and initial migration define `startLat`, `startLon`, `endLat`, `endLon`.
- Files: `.github/workflows/ci-cd.yml:72`, `apps/api/prisma/schema.prisma:59-62`, `apps/api/prisma/migrations/20261124000000_init/migration.sql:51-63`
- Impact: `backup-restore-test` fails at the seed step on every run, blocking `build-and-push` and all deploys from `main`.
- Fix approach: Update the seed to the current column names (or use Prisma seed) and add a quick local `psql` verification step.

**Notification marked DELIVERED after the first successful contact:**

- Issue: The processor iterates all FCM tokens, sets status `SENT` and then `DELIVERED` as soon as any one send succeeds; later failures only log, and the BullMQ retry is skipped because a repeated job sees terminal status.
- Files: `apps/api/src/notifications/notification.processor.ts:39-48`, `apps/api/src/notifications/notification.processor.ts:103-152`, `apps/api/src/notifications/notification.service.ts:111-122`
- Impact: Emergency alerts can be reported as fully delivered when most contacts never received them — the highest-impact correctness risk in a safety product.
- Fix approach: Track per-contact delivery rows, mark `DELIVERED` only when all enabled contacts succeed (or explicitly record partial delivery), and let retries resume failed recipients.

**`activeTripsToday` counts all active trips regardless of date:**

- Issue: Overview analytics uses `trip.count({ where: { status: ACTIVE } })` with no time bound while other metrics are range-filtered.
- Files: `apps/api/src/admin/admin-analytics.service.ts:18-33`
- Impact: Dashboard KPI misleads operators during incidents and capacity planning.
- Fix approach: Apply the resolved `from`/`to` window (or `createdAt`/`startTime >= start of day`) to the count.

**Geofence transitions are non-atomic and have no hysteresis:**

- Issue: `prevState` is read from Redis, compared, then written in separate awaits; state expires after 24h; there is no dead-band around the boundary.
- Files: `apps/api/src/geofencing/geofencing.service.ts:28`, `apps/api/src/geofencing/geofencing.service.ts:160-175`, `apps/api/src/geofencing/geofencing.service.ts:224-248`
- Impact: Concurrent checks (e.g. offline replay plus live check) can emit duplicate `ENTER`/`EXIT` events and duplicate emergency notifications; GPS jitter causes alert storms; TTL expiry causes a spurious `EXIT`.
- Fix approach: Use an atomic Lua get/set (or Redis lock) for state transitions, add hysteresis distance/threshold, and derive state from persisted events rather than expiring keys.

**Deactivated users keep working access tokens:**

- Issue: `JwtStrategy.validate()` trusts `sub`/`role` from the JWT without checking `User.active` or the current role; deactivation is enforced only at OTP verification and refresh.
- Files: `apps/api/src/auth/strategies/jwt.strategy.ts:23-28`, `apps/api/src/auth/auth.service.ts:71-73`, `apps/api/src/auth/auth.service.ts:112-114`, `apps/api/src/admin/admin-users.service.ts`
- Impact: A deactivated (or demoted) admin retains ADMIN access for up to 15 minutes; protected routes rely on the stale token role.
- Fix approach: Load the user in `validate()` (with short caching) or add a global guard that checks `active`/role per request.

**Sync path bypasses throttling and timestamp freshness checks:**

- Issue: Offline actions are dispatched with `{ skipThrottle: true, allowStaleTimestamp: true }`, and `SyncBatchDto` has no maximum array length.
- Files: `apps/api/src/sync/sync.service.ts:139-151`, `apps/api/src/sync/dto/sync-batch.dto.ts:33-38`, `apps/api/src/tracking/tracking.service.ts:137-165`
- Impact: A client can replay arbitrarily old coordinates and write unlimited location rows in one request, defeating the 1/sec ingest guard and inflating storage.
- Fix approach: Enforce `@ArrayMaxSize`, cap staleness for offline events (e.g. 24h), and throttle or batch-synchronize at the server rather than skipping checks.

**Web login displays a dead `Dev code` hint:**

- Issue: `result.otp` is never populated by `POST /auth/otp/request`, but the login page renders it whenever present.
- Files: `apps/web/src/app/(auth)/login/page.tsx:23`, `apps/web/src/app/(auth)/login/page.tsx:44-46`, `apps/web/src/types/admin.ts:19`
- Impact: Misleading UX; if a server is ever patched to return OTP without environment gating, the UI will happily disclose it in production.
- Fix approach: Remove the hint or gate both API and UI behind an explicit non-production flag with tests.

**Trip status transitions are check-then-write:**

- Issue: `updateTripStatus()` reads the trip, validates the transition, then updates without a conditional `where` on the expected status.
- Files: `apps/api/src/trips/trips.service.ts:61-89`
- Impact: Concurrent sync and user requests can both pass validation and apply conflicting transitions.
- Fix approach: Use a conditional update (`updateMany` with `status: trip.status`) and retry/validate affected count.

## Security Considerations

**WebSocket CORS defaults to wildcard with credentials:**

- Issue: The gateway uses `origin: process.env.WEB_ORIGIN || '*'` together with `credentials: true`, and Compose defaults `WEB_ORIGIN` to `*`.
- Files: `apps/api/src/realtime/tracking.gateway.ts:35-41`, `docker-compose.yml:78`, `.env.example` (presence only; template not quoted)
- Impact: Any origin can connect to `/tracking` with a stolen token and join rooms; production may inherit the wildcard if the variable is unset.
- Fix approach: Reuse `getCorsWhitelist()` from `apps/api/src/app.setup.ts:5-18`, reject wildcards in production, and keep `credentials: true` only with explicit origins.

**OTP has no attempt counter and is stored in plaintext:**

- Issue: Only per-IP rate limits (5 requests/min) exist; there is no per-phone/per-request failed-attempt cap, and the code is stored as plain JSON in Redis with AOF enabled.
- Files: `apps/api/src/auth/auth.service.ts:28-59`, `apps/api/src/auth/auth.controller.ts:41-49`, `apps/api/src/app.module.ts:59-67`, `docker-compose.yml:24`
- Impact: Brute-force attempts are bounded only by IP rotation; a Redis/AOF compromise yields usable codes.
- Fix approach: Hash OTP with a keyed digest, add `attempts` counter with lockout after 3-5 failures, and bind verification to `requestId`.

**Emergency alert payload is attacker-controlled text sent to contacts:**

- Issue: `TriggerEmergencyDto` accepts arbitrary `title`, `body`, and `metadata` from the authenticated user; the processor forwards them verbatim to FCM.
- Files: `apps/api/src/notifications/dto/trigger-emergency.dto.ts:10-27`, `apps/api/src/notifications/notification.processor.ts:94-109`, `apps/mobile/src/screens/ContactsScreen.tsx:94-100`
- Impact: A compromised account can phish its emergency contacts; FCM device tokens are manually pasted and stored unencrypted.
- Fix approach: Use fixed templates with allow-listed variables, rate-limit emergency triggers, and encrypt or tokenize stored FCM tokens.

**Health probes do not check dependencies:**

- Issue: `GET /health` always returns `{ status: 'ok' }` without testing PostgreSQL, Redis, AI service, or Valhalla.
- Files: `apps/api/src/health/health.controller.ts:8-14`, `docker-compose.yml:85-90`
- Impact: Compose healthchecks, runbook steps (`docs/runbooks/incident-response.md:38-42`), and any LB probe report healthy during downstream outages.
- Fix approach: Add a lightweight dependency check endpoint (or separate `/ready`) with timeouts and no throttle bypass for probes.

**Default credentials and permissive defaults remain in infra config:**

- Issue: Grafana defaults to `admin`/`admin`; CORS falls back to localhost origins; backup credentials default to `minioadmin`/`changeme` when absent.
- Files: `docker-compose.yml:79`, `docker-compose.yml:172-177`, `docker-compose.yml:204-205`, `docs/runbooks/production-checklist.md:6-10`, `docs/runbooks/production-checklist.md:12`
- Impact: A partial production env file can expose dashboards or misconfigure backups; checklist items remain unchecked.
- Fix approach: Fail startup in production when security-critical vars are unset and add a CI config assertion for the prod Compose file.

**Security scanning is advisory only:**

- Issue: The DAST workflow is `workflow_dispatch` only, starts with placeholder `.env` defaults, and sets `fail_action: false`.
- Files: `.github/workflows/dast-scan.yml:3-10`, `.github/workflows/dast-scan.yml:19-30`, `.zap/rules.tsv`
- Impact: Security regressions never block a release; the production checklist item is unverifiable.
- Fix approach: Schedule weekly scans against staging and fail the job on new high-risk findings with documented exceptions.

## Performance Bottlenecks

**Geofence checks perform sequential Redis + DB round trips per zone:**

- Issue: For every active zone, `checkGeofence()` awaits a Redis read, optional write, an event insert, and possibly an alert enqueue inside a `for` loop.
- Files: `apps/api/src/geofencing/geofencing.service.ts:154-219`, `apps/api/src/geofencing/geofencing.service.ts:197-206`
- Impact: Latency grows linearly with safe-zone count; sync replays amplify the cost.
- Fix approach: Batch Redis `MGET`/`MSET`, use PostGIS or indexed bounding-box prefiltering, and enqueue alerts in one call.

**Admin analytics loads whole tables into application memory:**

- Issue: Trip stats, risk distribution, notification stats, and CSV export use `findMany()` with no pagination or DB-side aggregation.
- Files: `apps/api/src/admin/admin-analytics.service.ts:63-114`, `apps/api/src/admin/admin-analytics.service.ts:117-143`, `apps/api/src/admin/admin-analytics.service.ts:145-194`, `apps/api/src/admin/admin-analytics.service.ts:196-232`
- Impact: Dashboards and exports degrade as trip/location volume grows; CSV export can exhaust the API's 1 GB production memory limit (`docker-compose.prod.yml:42-49`).
- Fix approach: Use Prisma `groupBy`/`aggregate`, date-bucket SQL, and streaming/paginated CSV output.

**One DB insert per GPS point with no retention policy:**

- Issue: Every ingest writes a `TripLocation` row, geofence events and risk assessments are appended, and no cleanup job or partitioning exists.
- Files: `apps/api/src/tracking/tracking.service.ts:81-96`, `apps/api/prisma/schema.prisma:72-84`, `apps/api/prisma/schema.prisma:142-184`
- Impact: Unbounded table growth degrades PostGIS queries and inflates backups; the 1/sec throttle still allows ~86k rows/trip/day.
- Fix approach: Add TTL/retention jobs, range partitioning by `timestamp`, and downsampling for old trails.

**Prometheus cardinality from unmatched routes (see Tech Debt):**

- Issue: Raw `req.path` labels for 404s create a new series per distinct URL.
- Files: `apps/api/src/metrics/metrics.middleware.ts:15-26`, `apps/api/src/metrics/metrics.service.ts:30-43`
- Impact: Scraper/scanner traffic and client typos can grow TSDB memory without bound.
- Fix approach: Map unmatched paths to a constant label.

**Mobile sync drains only 100 queued actions per 30-second tick:**

- Issue: `getPending(100)` and a fixed 30s scheduler mean a 10,000-item backlog takes ~50 minutes to clear, with no priority ordering for emergency-related actions.
- Files: `apps/mobile/src/sync/syncEngine.ts:64`, `apps/mobile/src/sync/syncScheduler.ts:5-12`, `apps/api/src/sync/dto/sync-batch.dto.ts:33-38`
- Impact: Stale location trails and trip status changes arrive long after reconnect; batch size cannot be tuned server-side.
- Fix approach: Drain in a loop with bounded batches, prioritize TRIP_STATUS/GEOFENCE_CHECK, and expose a configurable batch size.

## Fragile Areas

**`apps/api/src/sync/sync.service.ts`:**

- Files: `apps/api/src/sync/sync.service.ts:95-127`, `apps/api/src/sync/dto/sync-batch.dto.ts:1-38`
- Why fragile: Sequential dedupe check then dispatch then set is racy; per-action validation is duplicated from controller DTOs; failures are returned as free-text reasons.
- Safe modification: Preserve `clientId` idempotency semantics, add concurrency tests before changing dedupe, and keep action payload classes in sync with the DTOs.
- Test coverage: `apps/api/src/sync/sync.service.spec.ts` covers happy paths but not concurrent duplicate batches or oversized payloads.

**`apps/api/src/geofencing/geofencing.service.ts`:**

- Files: `apps/api/src/geofencing/geofencing.service.ts:141-248`
- Why fragile: Geometry validation is hand-rolled for polygons but bypassed for circles; Turf calls assume well-formed GeoJSON; state and alerting are coupled in one method.
- Safe modification: Keep `validateZoneGeometryOrCircle()` ahead of every write, avoid changing event semantics without migrating existing Redis state keys, and test both circle and polygon zones.
- Test coverage: `apps/api/src/geofencing/geofencing.service.spec.ts` exists; no concurrent-transition or TTL-expiry test.

**`apps/api/src/auth/auth.service.ts` / `apps/api/src/realtime/tracking.gateway.ts`:**

- Files: `apps/api/src/auth/auth.service.ts:28-184`, `apps/api/src/realtime/tracking.gateway.ts:56-141`
- Why fragile: OTP, refresh, role, and socket auth each implement slightly different trust checks; a change to one path can silently weaken another.
- Safe modification: Centralize token verification and user-status checks, and update `apps/api/src/auth/auth.service.spec.ts`, `apps/api/src/auth/auth.controller.e2e-spec.ts`, and `apps/api/src/realtime/tracking.gateway.e2e-spec.ts` together.
- Test coverage: Good unit coverage; no multi-device refresh, deactivated-token, or cross-replica room tests.

**`apps/api/src/notifications/notification.processor.ts`:**

- Files: `apps/api/src/notifications/notification.processor.ts:25-163`
- Why fragile: Status is mutated mid-loop and used as an idempotency guard on retry; any new recipient type changes the delivery accounting.
- Safe modification: Introduce per-recipient records before changing `DeliveryStatus` transitions; keep metric calls in all terminal branches.
- Test coverage: `apps/api/src/notifications/notification.processor.spec.ts` asserts current single-success behavior, so a correctness fix will require intentional test updates.

**`infrastructure/scripts/*.sh` and CI deploy steps:**

- Files: `infrastructure/scripts/backup.sh`, `infrastructure/scripts/restore.sh`, `infrastructure/scripts/test-restore.sh`, `.github/workflows/ci-cd.yml:64-81`, `.github/workflows/ci-cd.yml:159-182`
- Why fragile: Shell scripts depend on implicit env defaults and `latest` CLI images; CI seeds bypass Prisma; deploy runs migrations after container restart with no explicit rollback on failure.
- Safe modification: Validate env at script entry, pin tool images, and keep raw SQL seeds aligned with `apps/api/prisma/schema.prisma`.

## Scaling Limits

**Single VM / single replica topology:**

- Current capacity: One API container (1 CPU / 1 GB), one PostgreSQL (2 CPU / 2 GB), one Redis (0.5 CPU / 512 MB), one AI service, one Valhalla instance.
- Limit: `docs/migration/managed-services.md:79-84` recommends managed HA beyond ~10,000 DAU or 65% sustained DB CPU; `docs/architecture/multi-region.md:40-45` defers multi-region until p95 > 200ms. No socket adapter means even 2 API replicas break realtime delivery.
- Scaling path: Add Redis adapter and managed Postgres/Redis, then stateless replicas behind a load balancer; use read replicas for `apps/api/src/admin/admin-analytics.service.ts` queries.

**Database connections and telemetry growth:**

- Current capacity: `PrismaPg` opens a `pg.Pool` per API process with no explicit `max` or `connection_limit` (`apps/api/src/prisma/prisma.service.ts:17-23`).
- Limit: Horizontal API scaling multiplies connections; unbounded `TripLocation`/`GeofenceEvent`/`RiskAssessment` rows enlarge dumps and slow admin queries.
- Scaling path: Configure pool sizing and PgBouncer/transaction pooling per `docs/migration/managed-services.md:28`, add partitioning and retention, then revisit read replicas.

**Batch sync and backlog:**

- Current capacity: 100 actions per request, one request per 30s scheduler tick, 1 MB JSON body limit.
- Limit: Offline-heavy fleets accumulate multi-hour backlogs; geofence alerts can be delayed well beyond their usefulness.
- Scaling path: Adaptive batching with priority lanes and server-side rate budgets.

## Dependencies at Risk

**Floating infrastructure images:**

- Risk: `:latest` tags for Postgres, MinIO, Valhalla, Prometheus, Loki, Promtail, and Grafana; no digest pinning.
- Impact: Silent breaking changes in DB init, routing config, or log retention with no code change.
- Migration plan: Pin versions in `docker-compose.yml` and bump deliberately via `.github/dependabot.yml`.

**Fast-moving framework versions:**

- Risk: `apps/web/package.json:22-24` pins Next 16.4.6 / React 19.3.0 and `apps/mobile/package.json:11-19` pins Expo 58 / React Native 0.88.1 / TypeScript 6.0.3; both `apps/web/AGENTS.md` and `apps/mobile/AGENTS.md` warn that training-data APIs are unreliable.
- Impact: Upgrade churn and subtle API breakage; CI must catch mismatches that local caches hide.
- Migration plan: Read versioned docs before upgrades, run `npx expo-doctor`, and keep `npm ci` lockfiles authoritative.

**Valhalla client internals:**

- Risk: `apps/api/src/routing/routing.service.ts:13-17` imports types from `@iwpnd/valhalla-ts/dist/types`, a package-internal path.
- Impact: A minor dependency update can break the API build without a public API change.
- Migration plan: Prefer public exports, or isolate the client behind `ValhallaClient` (already done at `apps/api/src/routing/routing.service.ts:21-27`) and pin the version.

**Prisma 7 generator/CLI split:**

- Risk: AGENTS.md notes root-level `npx prisma` resolves to an incompatible major; the workspace CLI must be used via `apps/api`.
- Impact: Migration/format commands run from the wrong directory can fail or create invalid migrations.
- Migration plan: Standardize all scripts and CI on `npm --prefix apps/api exec -- prisma ...` and rely on the safety hook for applied migrations.

## Missing Critical Features

**OTP delivery to end users:**

- Problem: No SMS/email provider, no dev echo path that actually fires (see Tech Debt). `apps/mobile/src/screens/LoginScreen.tsx:31` tells users to check connectivity when a code never arrives.
- Blocks: Any real admin or rider authentication.

**Automatic FCM token registration:**

- Problem: `expo-notifications` is not a dependency; `apps/mobile/src/screens/ContactsScreen.tsx:94-100` asks users to paste a token manually.
- Blocks: Emergency alerts reaching contacts without manual setup; `docs/runbooks/incident-response.md:3-17` cannot be exercised end-to-end.

**Production-reachable ingress and TLS:**

- Problem: nginx is an M0 placeholder and prod Compose exposes no ports.
- Blocks: All external traffic and the HTTPS checklist item.

**Alerting rules and on-call automation:**

- Problem: `infrastructure/observability/prometheus.yml` has only scrape configs — no `rule_files`, alert rules, or Alertmanager — while `docs/runbooks/production-checklist.md:23` requires 5xx/DB/queue-depth alerts.
- Blocks: Proactive incident detection; only Grafana dashboards exist.

**Dependency-aware readiness and graceful degradation:**

- Problem: `/health` is static; AI service failures surface as 503 only on assess requests; no circuit breaker or cached fallback score.
- Blocks: Safe load balancing and accurate incident triage.

**Data retention and cleanup jobs:**

- Problem: No scheduled pruning for location trails, geofence events, risk assessments, or old sync dedupe keys beyond per-key TTLs.
- Blocks: Predictable DB/backup growth and long-term performance.

## Test Coverage Gaps

**API e2e and security tests are not in CI:**

- What's not tested: `apps/api/src/**/*.e2e-spec.ts` (including `apps/api/test/security.e2e-spec.ts`) is excluded from `npm test` by `apps/api/jest.config.js:5` and CI only runs `npm test` at `.github/workflows/ci-cd.yml:30`.
- Files: `apps/api/test/jest-e2e.json`, `apps/api/package.json:17-19`, `.github/workflows/ci-cd.yml:29-36`
- Risk: CORS, Helmet, throttling, validation, and full auth/flow regressions ship unnoticed.
- Priority: High — add `USE_REAL_REDIS=true npm run test:e2e` with Postgres/Redis services to CI.

**Coverage thresholds are configured but never enforced in CI:**

- What's not tested: `npm test` is used instead of `npm run test:cov`, so the 80% API / 60% web / 70% mobile thresholds are inert.
- Files: `apps/api/jest.config.js:26-33`, `apps/web/jest.config.js:26-33`, `apps/mobile/jest.config.js:13-20`, `.github/workflows/ci-cd.yml:29-36`
- Risk: Coverage can silently regress below documented standards.
- Priority: High.

**Mobile suite never runs in CI:**

- What's not tested: All `apps/mobile/src/**/*.spec.ts` files.
- Files: `.github/workflows/ci-cd.yml:15-37`, `apps/mobile/package.json:37-39`
- Risk: Offline queue, sync engine, and background location regressions are only caught locally.
- Priority: High.

**Web auth/login UI is untested:**

- What's not tested: `apps/web/src/app/(auth)/login/page.tsx`, `apps/web/src/app/(dashboard)/layout.tsx`, and `apps/web/src/hooks/use-auth.ts` have no spec files; only `use-admin-*`, `lib/api`, `query-keys`, and `utils` are covered.
- Files: `apps/web/src/hooks/`, `apps/web/src/app/(auth)/login/`, `apps/web/src/app/(dashboard)/layout.tsx`
- Risk: The dead `Dev code` path and 401 redirect behavior are unverified.
- Priority: Medium.

**Concurrency and failure-mode tests are missing:**

- What's not tested: Concurrent geofence transitions, partial FCM delivery, multi-device token rotation, oversized sync batches, and repeated DAST findings.
- Files: `apps/api/src/geofencing/geofencing.service.spec.ts`, `apps/api/src/notifications/notification.processor.spec.ts`, `apps/api/src/auth/auth.service.spec.ts`, `apps/api/src/sync/sync.service.spec.ts`, `.github/workflows/dast-scan.yml:30`
- Risk: The most safety-critical defects in this document can pass all current tests.
- Priority: High.

**AI service tests cover only rule arithmetic:**

- What's not tested: Invalid timestamp handling, Pydantic boundary validation, and metric behavior under errors.
- Files: `apps/ai-service/tests/test_risk.py`, `apps/ai-service/tests/test_metrics.py`, `apps/ai-service/app/routers/risk.py:20-27`
- Risk: Silent score degradation is undetectable.
- Priority: Medium.

---

_Concerns audit: 2026-11-27_
