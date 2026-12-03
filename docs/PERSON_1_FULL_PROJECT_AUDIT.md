# Person 1 Full Project Audit

**Original Audit Date:** 2026-12-03  
**Last Updated:** 2026-12-03 (Post-P0-Fixes Verification Update)  
**Branch:** `feat/inshra-auth-hardening` (HEAD `3159af7`, uncommitted working-tree changes present)  
**Repository:** `D:\Projects\NoctOwl`  
**Scope:** All Person 1 (Backend + Infrastructure) responsibilities listed in the audit request, checked against the live repository state, including implementation and verification of the three Person 1 P0 backend fixes completed after the initial audit.  
**Method:** Historical baseline audit findings (static repository inspection, read-only DB checks, Step 5 verification) preserved verbatim in substance and supplemented with post-P0 implementation edits (`notification.processor.ts`, `tracking.gateway.ts`, `.github/workflows/ci-cd.yml`, and regression specs), live `noctowl-postgres` rollback-only SQL check, YAML validation, API typecheck, full API unit suite, and targeted real-Redis API E2E runs. No commit or push was performed. No `apps/mobile/` or `apps/web/` files were modified during this Person 1 P0 update.

## Evidence policy

A task is marked **COMPLETE** only when both implementation files and executed test/build/verification evidence matching the current code exist in this audit update (or remain unaffected and valid from the immediately preceding baseline/Step 5 verification). A task with implementation but missing, blocked, or partial verification is **PARTIAL**. A task with no implementation evidence is **MISSING**. A task that could not be assessed because a required source or runtime dependency was unavailable is **BLOCKED**.

### Source-of-truth limitation

The original team work-division PDF was **not found**. Searches covered:

- the whole repository (`**/*.pdf` and all text/markdown/JSON/YAML files);
- `C:\Users\inshr\Downloads`, `C:\Users\inshr\Desktop`, `C:\Users\inshr\Documents`, and `D:\Projects`;
- PDF text extraction with `pypdf` for keyword hits such as `Person 1`, `work division`, `backend`, and `infrastructure`.

The only PDF in the repository is `data/raw/chhatrapati-sambhajinagar/Road Accidents in India - 2024.pdf`, which is a source dataset, not a work-division document. No local PDF contained the team work division. Therefore the responsibility list in the audit request plus `AGENTS.md`, `README.md`, and repository documentation were used as the task list. This traceability gap remains recorded as **BLOCKED** below.

## Evidence collected

### Latest post-P0 verification commands and results (2026-12-03, after all P0 edits)

| Check | Command | Result |
| --- | --- | --- |
| API typecheck | `cd apps/api; npx tsc --noEmit --incremental false` | exit `0` (0 type errors) |
| Full API unit tests | `cd apps/api; npm test -- --runInBand --silent` | **37 suites / 354 tests passed**, `0` snapshots, exit `0` (`13.18 s`) |
| Affected real-Redis API E2E tests | `docker start noctowl-redis`; `REDIS_HOST=localhost USE_REAL_REDIS=true DOTENV_CONFIG_PATH=../../.env node -r dotenv/config node_modules/jest/bin/jest.js --config ./test/jest-e2e.json --runInBand --forceExit src/notifications/notifications.controller.e2e-spec.ts src/realtime/tracking.gateway.e2e-spec.ts`; `docker stop noctowl-redis` | **2 suites / 16 tests passed**, exit `0` (`12.341 s`) |
| CI workflow YAML check | `js-yaml` parse of `.github/workflows/ci-cd.yml` via `apps/api/node_modules/js-yaml` | `YAML_VALID:apps/api/node_modules/js-yaml`, exit `0` |
| CI SQL seed verification | Exact `"User"` and `"Trip"` `INSERT` statements from `.github/workflows/ci-cd.yml:71-72` executed against live `noctowl-postgres` inside `BEGIN; ... ROLLBACK;` via `apps/api/node_modules/pg` | `SQL_ROLLBACK_OK { userRows: 1, tripRows: 1 }`, exit `0` |

*(Note: `--incremental false` was passed to `tsc --noEmit` because the Windows terminal sandbox denies write/delete access on `apps/api/dist/tsconfig.tsbuildinfo` / `apps/api/dist` with `EPERM`.)*

### Historical baseline audit evidence (pre-P0 pass, 2026-12-03)

| Check              | Command                                  | Result                                                                       |
| ------------------ | ---------------------------------------- | ---------------------------------------------------------------------------- |
| API unit tests     | `cd apps/api && npm test -- --runInBand` | **35 suites / 334 tests passed**, exit 0                                     |
| API typecheck      | `cd apps/api && npx tsc --noEmit`        | exit 0                                                                       |
| API build          | `cd apps/api && npm run build`           | exit 0 *(not re-run after P0 edits in sandbox due to `EPERM` on `dist`)*     |
| Read-only DB state | `psql` counts on local `noctowl` DB      | 13 sources, 13 runs, 0 zones, 0 scores, 0 cities, 229 users                  |
| Docker status      | `docker compose ... ps postgres redis`   | `postgres` healthy; `redis` was started for Step 5 e2e and stopped afterward |

### Historical evidence carried from Step 5 verification (unchanged modules)

| Check                  | Command                                                                                                                                                                                                            | Result                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| City-risk unit tests   | `cd apps/api && npx jest src/city-risk --runInBand`                                                                                                                                                                | **4 suites / 31 tests passed** *(also included in latest 37/354 unit run)* |
| City-risk e2e          | `cd apps/api && REDIS_HOST=localhost USE_REAL_REDIS=true node -r dotenv/config node_modules/jest/bin/jest.js --config ./test/jest-e2e.json --runInBand --forceExit src/city-risk/city-risk.controller.e2e-spec.ts` | **3 tests passed**                                                        |
| App controller spec    | `cd apps/api && npx jest src/app.controllers.spec.ts --runInBand`                                                                                                                                                  | **33 tests passed** *(also included in latest 37/354 unit run)*           |
| Provenance idempotency | `node dist/city-risk/provenance/ingest-provenance.cli.js`                                                                                                                                                          | **13 SKIPPED / 0 completed / 0 failed / 0 upserts**; timestamps unchanged |
| Hash verification      | `pypdf`/`Get-FileHash` + DB/registry comparison script                                                                                                                                                             | All 13 file hashes matched registry and DB values                         |

### Locally blocked / unexecuted checks

| Check | Status / Blocker |
| --- | --- |
| Web tests/typecheck/build | `apps/web/node_modules` absent (`Test-Path apps/web/node_modules` = `False`); `jest` and `tsc` are unavailable from that workspace |
| Mobile tests/typecheck & APK/device testing | Out of scope for Person 1 P0 work (`apps/mobile/node_modules` is now present in the working tree from prior mobile work, but mobile suites were not executed in this Person 1 verification pass; EAS APK generation & physical-device testing remain externally blocked/unverified). **Backend unit and E2E tests do not verify APK generation or Android device behavior.** |
| AI service pytest | Active Python environment lacked `fastapi` (`ModuleNotFoundError: No module named 'fastapi'` in initial audit; not re-run in this pass) |
| Full API e2e suite | Only the two P0-affected API E2E suites (`notifications.controller.e2e-spec.ts`, `tracking.gateway.e2e-spec.ts`) were run in the post-P0 pass; remaining E2E suites (e.g., `auth`, `admin`, `trips`, `geofencing`, `redis-throttler`, `security`, `city-risk`) were not re-run post-P0 |
| Post-P0 `npm run build` (`nest build`) | Not run after P0 edits because Windows sandbox blocks `rmdir` on `apps/api/dist` with `EPERM`; type safety post-P0 was verified via `npx tsc --noEmit --incremental false` |
| End-to-end GitHub Actions CI (`backup-restore-test`) | Only local YAML parse + live `noctowl-postgres` rollback seed check ran locally; full `pg_dump`/`pg_restore` pipeline requires Linux `postgresql-client` in GitHub Actions |

### Test residue and secret hygiene (preserved historical findings + update)

- Historical baseline finding: Local `User` count was **224 before Step 5 e2e** and rose to **229** after `authenticateTestUser` created uncleaned test users (`test-app.ts` does not delete users in `afterAll`). Subsequent real-Redis E2E runs (`notifications.controller.e2e-spec.ts` and `tracking.gateway.e2e-spec.ts`) also interact with the local Postgres database via `getTestApp()` / `authenticateTestUser`. The CI seed SQL check itself ran strictly inside `BEGIN; ... ROLLBACK;` and left zero seed rows.
- Preserved security hygiene finding: During Step 4 of an earlier session, a diagnostic `docker exec ... env` command transiently printed the local container `POSTGRES_PASSWORD` in tool output. It was **not written to any file** and no value is reproduced here. Recommendation remains unchanged: rotate the local development PostgreSQL password and update `.env` plus the Postgres/backup container environment.

## Three Completed Person 1 P0 Fixes (Uncommitted on `feat/inshra-auth-hardening`)

1. **FCM `NotificationProcessor` Partial-Delivery & Retry Handling**
   - **Files:** `apps/api/src/notifications/notification.processor.ts`, `apps/api/src/notifications/notification.processor.spec.ts`, `apps/api/src/notifications/notifications.controller.e2e-spec.ts`.
   - **Fix summary:** Exported `RecipientDeliveryOutcome` and `NotificationDeliverySummary`; updated idempotency guard to skip only `DELIVERED` and `ACKNOWLEDGED` (preserving `SENT` for retries); persisted per-recipient outcomes under `metadata.deliveryOutcomes` (with masked `tokenPreview`) and totals under `metadata.deliverySummary`; skipped contacts already marked `DELIVERED` on previous BullMQ attempts; classified partial failures (`deliveredCount > 0 && failedCount > 0`) as `DeliveryStatus.SENT` with `deliveredAt = null` and `failureReason = "Partial delivery: <failedCount> of <total> recipients failed (<firstError>)"` (never `DELIVERED`); preserved BullMQ retry throws on intermediate attempts (`(job.attemptsMade ?? 0) + 1 < job.opts.attempts`) and final persistence when attempts are exhausted (while avoiding unhandled rejections when `job.opts.attempts` is absent, such as `inMemoryQueue`).
   - **Verification:** Covered by `notification.processor.spec.ts` (included in passing 37/354 API unit run) and real-Redis `notifications.controller.e2e-spec.ts` including `"does not mark notification DELIVERED when 1 of 2 contacts fails FCM (partial delivery)"` (passing in 2/16 E2E run).

2. **`TrackingGateway` Socket Termination & CORS Hardening**
   - **Files:** `apps/api/src/realtime/tracking.gateway.ts`, `apps/api/src/realtime/tracking.gateway.spec.ts`, `apps/api/src/realtime/tracking.gateway.e2e-spec.ts`.
   - **Fix summary:** Replaced wildcard/fallback `process.env.WEB_ORIGIN || '*'` gateway CORS config with `validateTrackingCorsOrigin` / `isTrackingCorsOriginAllowed` backed by `getCorsWhitelist()` (stripping `'*'`, allowing non-browser/mobile clients without an `Origin` header); enforced allowed `Origin` headers inside `authenticateSocket()` handshakes (`status: 403, reason: 'Origin not allowed'`); added `resolveConnectedSockets(server)` supporting Socket.IO `Namespace` (`server.sockets instanceof Map`), `server.of('/tracking')?.sockets`, and root `Server` (`server.sockets?.sockets instanceof Map`), and updated `terminateUserSockets()` to use it.
   - **Verification:** Covered by `tracking.gateway.spec.ts` (unit tests for all Socket.IO map shapes, CORS validation, and disallowed `Origin` rejection) and real-Redis `tracking.gateway.e2e-spec.ts` (`"rejects disallowed browser Origin headers and allows whitelisted CORS origins"`).

3. **CI Backup-Restore `"Trip"` SQL Seed Correction**
   - **File:** `.github/workflows/ci-cd.yml` (line 72).
   - **Fix summary:** Corrected `"Trip"` seed columns from invalid `"originLat", "originLng", "destLat", "destLng"` to actual Prisma schema columns `"startLat", "startLon", "endLat", "endLon"`.
   - **Verification:** Validated YAML syntax with `js-yaml` (`YAML_VALID:apps/api/node_modules/js-yaml`) and executed lines 71–72 `"User"` and `"Trip"` `INSERT` statements inside `BEGIN; ... ROLLBACK;` against live `noctowl-postgres` (`SQL_ROLLBACK_OK { userRows: 1, tripRows: 1 }`).

## Status legend

- **COMPLETE** — implementation plus current executed verification evidence.
- **PARTIAL** — implementation exists, but verification is incomplete, stale relative to recent edits, or proven defects/gaps remain.
- **MISSING** — no implementation evidence found.
- **BLOCKED** — could not be assessed because a required source artifact or dependency was unavailable.

## Classification summary

| Status    | Baseline Count | Updated Count | Delta |
| --------- | -------------: | ------------: | ----: |
| COMPLETE  |              4 |             3 |    -1 |
| PARTIAL   |             18 |            19 |    +1 |
| MISSING   |              4 |             4 |     0 |
| BLOCKED   |              4 |             4 |     0 |
| **Total** |         **30** |        **30** | **0** |

*(Note: `#28 API build and typecheck` moved from `COMPLETE` to `PARTIAL` strictly because `npm run build` (`nest build`) has not been re-run after the P0 TypeScript edits due to the Windows sandbox `EPERM` on `apps/api/dist`, whereas `npx tsc --noEmit --incremental false` passed exit `0` after the final edit. `#4`, `#11`, `#16`, `#22`, `#23`, `#24` received updated verification/fix evidence while keeping their strict classification criteria.)*

## Full responsibility matrix

|   # | Responsibility                                                                | Status       | Evidence                                                                                                                                                     | Gaps / notes                                                                                                                                    |
| --: | ----------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
|   1 | Original team work-division PDF traceability                                  | **BLOCKED**  | Repository/local PDF searches; only source-data PDF present                                                                                                  | No work-division PDF found; task list taken from audit request and repo docs                                                                    |
|   2 | Backend API surface (trips, tracking, routing, geofencing, sync, maps, users) | **PARTIAL**  | `apps/api/src/{trips,tracking,routing,geofencing,sync,maps,users}/`; latest API unit run 37/354                                                              | Unbounded lists, racy status/geofence transitions, client-supplied geofence coordinates trusted; see §4.1                                       |
|   3 | Authentication (OTP, JWT, refresh, user state)                                | **PARTIAL**  | `apps/api/src/auth/*`; auth specs passed in 37/354 unit run                                                                                                  | SMS silently no-ops while OTP request reports success; see §4.2                                                                                 |
|   4 | Authorization guards, roles, ownership checks                                 | **PARTIAL**  | `JwtAuthGuard`, `RolesGuard`, `TrackingGateway` CORS + `terminateUserSockets()` fixes; `tracking.gateway.spec.ts` + real-Redis `tracking.gateway.e2e-spec.ts` | **P0-2 FIXED** (`terminateUserSockets` shapes & CORS whitelist); remaining: no global `APP_GUARD`, `trip:leave` ownership, no guardian observer  |
|   5 | Admin users/trips/analytics/CSV export                                        | **PARTIAL**  | `apps/api/src/admin/*`; admin unit specs in 37/354 run                                                                                                       | CSV formula injection, unbounded queries/export, force-end does not notify/broadcast; see §4.3                                                  |
|   6 | Guardian functionality                                                        | **MISSING**  | No `GuardianLink` model, role, route, service, or spec; only `EmergencyContact` exists                                                                       | No consent/link/revocation/observer access; see §4.4                                                                                            |
|   7 | City Risk Engine and `INSUFFICIENT_DATA` behavior                             | **COMPLETE** | `apps/api/src/city-risk/{city-risk.controller.ts,city-risk-engine.service.ts,city-risk.service.ts}`; unit specs in 37/354 run; Step 5 e2e (3/3) & DB check   | Calculated risk is intentionally unavailable by design; see §4.5                                                                                |
|   8 | CSMC provenance ingestion (13 datasets, hashes, D47, idempotency)             | **COMPLETE** | `apps/api/src/city-risk/provenance/*`; provenance unit spec in 37/354 run; Step 5 hash/flag/idempotency verification; 13 sources/runs                        | Local CLI only; no public API endpoint by design; see §4.6                                                                                      |
|   9 | City Knowledge Base                                                           | **MISSING**  | No CKB model, route, service, or data artifact found                                                                                                         | Absent from implementation; see §4.4                                                                                                            |
|  10 | Escalations                                                                   | **MISSING**  | No escalation model, route, service, or spec in `apps/api/src`                                                                                               | Runbooks mention incident escalation, but no product workflow implemented; see §4.4                                                             |
|  11 | FCM push notifications                                                        | **PARTIAL**  | `apps/api/src/notifications/*`; P0-1 per-recipient outcomes, partial=`SENT`, retry preservation; `notification.processor.spec.ts` + real-Redis notifications e2e | **P0-1 FIXED** (partial delivery & retry semantics); remaining: no client-side mobile FCM token SDK / refresh (`ContactsScreen.tsx` manual entry) |
|  12 | FastAPI service and NestJS proxy integration                                  | **PARTIAL**  | `apps/ai-service/app/*`, `apps/api/src/ai/*`, `AI_SERVICE_URL` in compose; `ai.service.spec.ts` in 37/354 run                                                | Local pytest blocked by missing `fastapi`; heuristic scorer, no fallback, no model version; see §4.7                                            |
|  13 | Offline ML model / on-device inference                                        | **MISSING**  | No `.tflite/.onnx/.pt/.pkl/.joblib/.h5` artifacts or ML runtime dependency found                                                                             | Deterministic FastAPI rules only; see §4.8                                                                                                      |
|  14 | Mobile offline queue/sync (adjacent, non-ML)                                  | **PARTIAL**  | `apps/mobile/src/db/{schema.ts,queue.ts}`, `apps/mobile/src/sync/syncEngine.ts`                                                                              | Mobile suite not run in Person 1 pass; queue IDs use `Math.random()`; backend tests do not validate APK/device; see §4.8                        |
|  15 | Docker Compose stack                                                          | **PARTIAL**  | `docker-compose.yml`, `docker-compose.dev.yml`, `docker-compose.prod.yml`, `start.sh`                                                                        | Full stack not started in this audit; prod edge/TLS undefined; see §4.9                                                                         |
|  16 | PostgreSQL / PostGIS / Prisma migrations                                      | **PARTIAL**  | `apps/api/prisma/schema.prisma`, 7 migration directories, `infrastructure/database/init.sql`; live `BEGIN/ROLLBACK` CI seed SQL passed                        | **P0-3 FIXED** in CI workflow; local DB test user residue remains; Linux CI restore pipeline not yet executed in GitHub Actions; see §4.9       |
|  17 | Redis config, throttling, BullMQ queues                                       | **PARTIAL**  | `apps/api/src/redis/*`, `app.module.ts`, `notifications.module.ts`; Redis specs in 37/354; real Redis used in 2 E2E suites (16 tests) + Step 5 city-risk e2e | Full E2E suite (incl. `redis-throttler.e2e-spec.ts`) not run post-P0; see §4.9                                                                  |
|  18 | Valhalla routing integration                                                  | **PARTIAL**  | `infrastructure/routing/valhalla.json`, `apps/api/src/routing/*`, compose healthcheck                                                                        | No routing tiles bundled; no runtime routing verification; see §4.9                                                                             |
|  19 | Backups / MinIO                                                               | **PARTIAL**  | `infrastructure/scripts/{backup.sh,restore.sh,test-restore.sh}`, compose backup service, `docs/runbooks/backup-restore.md`; CI seed SQL fixed                | MinIO healthcheck portability (`bash /dev/tcp`); runtime `minio-client` install in loop; fallback DB password in compose; see §4.9              |
|  20 | Monitoring (Prometheus, Grafana, Sentry, OTEL)                                | **PARTIAL**  | `apps/api/src/metrics/*`, `instrument.ts`, `otel.ts`, `infrastructure/observability/*`, `.github/workflows/ci-cd.yml`                                        | No alert rules/Alertmanager; limited scrape targets; `/metrics` public; `req.path` cardinality risk; see §4.10                                  |
|  21 | Logging (Winston, Loki, Promtail)                                             | **PARTIAL**  | `apps/api/src/logger/winston.logger.ts`, `loki.yml`, `promtail.yml`, `docs/runbooks/incident-response.md`                                                    | Promtail static `service=ai-service` label misattributes Docker logs; see §4.10                                                                 |
|  22 | CI/CD                                                                         | **PARTIAL**  | `.github/workflows/ci-cd.yml` (`Trip` columns fixed + `js-yaml` valid) and 4 other workflows; Trivy gate and deploy job                                     | No E2E job in CI; GitHub Actions `backup-restore-test` not yet triggered remotely; DAST/load manual/signal-only; see §4.10                      |
|  23 | API unit tests and coverage policy                                            | **COMPLETE** | Executed **37 suites / 354 tests passed** (`cd apps/api; npm test -- --runInBand --silent`); `apps/api/jest.config.js:26-33` sets 80% thresholds             | Coverage percentage itself was not measured in this run; see §4.11                                                                              |
|  24 | API e2e tests                                                                 | **PARTIAL**  | Post-P0 real-Redis E2E: **2 suites / 16 tests passed** (`notifications.controller.e2e-spec.ts`, `tracking.gateway.e2e-spec.ts`); Step 5 `city-risk` 3/3       | Full E2E suite not executed post-P0; CI does not run E2E; see §4.11                                                                             |
|  25 | Web tests, typecheck, build                                                   | **BLOCKED**  | `apps/web/package.json` scripts and test files exist                                                                                                         | `apps/web/node_modules` absent (`False`); local `jest`/`tsc` unavailable; see §4.11                                                             |
|  26 | Mobile tests, typecheck & APK/device verification                             | **BLOCKED**  | `apps/mobile/package.json`, `node_modules` present (`True`)                                                                                                  | Not run in Person 1 backend pass; EAS APK generation & physical-device testing externally blocked/incomplete (never inferred from API tests)    |
|  27 | AI service pytest suite                                                       | **BLOCKED**  | `apps/ai-service/tests/{test_risk.py,test_metrics.py,conftest.py}`                                                                                           | Active Python lacks `fastapi` (`ModuleNotFoundError`); not re-run here; see §4.11                                                               |
|  28 | API build and typecheck                                                       | **PARTIAL**  | Post-P0 `npx tsc --noEmit --incremental false` exit `0`; baseline `npm run build` exit `0` pre-P0                                                            | Post-P0 `npm run build` (`nest build`) not re-run due to Windows sandbox `EPERM` on `apps/api/dist`; see §4.11                                  |
|  29 | Documentation and runbooks                                                    | **PARTIAL**  | `README.md`, `AGENTS.md`, `docs/CITY_RISK_ENGINE.md`, `docs/PERSON_1_P0_FIXES_REPORT.md`, `docs/runbooks/*`, `docs/architecture/*`                           | No work-division PDF; CKB/escalations undocumented; doc drift in older notes; see §4.11                                                         |
|  30 | Local dev DB test residue handling                                            | **PARTIAL**  | Baseline `User` count 224 → 229; post-P0 E2E uses local DB test helpers; CI SQL check used `BEGIN/ROLLBACK`                                                  | Test-created DB users remain from `test-app.ts`; Postgres password rotation still recommended                                                   |

## 4. Detailed findings

### 4.1 Backend API surface — PARTIAL

Implemented controllers/services exist under:

- `apps/api/src/trips/` — trip creation/listing/status, route/ETA/map endpoints.
- `apps/api/src/tracking/` — location ingest and ownership checks.
- `apps/api/src/routing/` — Valhalla client, TTL route cache, error mapping.
- `apps/api/src/geofencing/` — safe-zone CRUD and client-triggered checks.
- `apps/api/src/sync/` — offline batch replay.
- `apps/api/src/maps/` — map configuration/data.
- `apps/api/src/users/` — profile and emergency contacts.

Evidence: Latest API unit run covered all services (**37 suites / 354 tests passed**); e2e specs exist for each controller (`*.controller.e2e-spec.ts`).

Proven gaps (historical findings preserved):

- `apps/api/src/trips/trips.service.ts:22-36` — no cross-field validation of times/coordinates; `54-58` unbounded list; `61-89` read-then-update status transition is racy.
- `apps/api/src/geofencing/geofencing.service.ts:145-190` — client-supplied coordinates are trusted; Redis GET/compare/SET is non-atomic; state is written before the event row.
- `apps/api/src/sync/sync.service.ts:103-115` — non-atomic dedupe; `apps/api/src/sync/dto/sync-batch.dto.ts:33-37` has no `@ArrayMaxSize`.
- `apps/api/src/users/users.service.ts:83-104` — emergency-contact max check is count-then-create and raceable.

### 4.2 Authentication and authorization — PARTIAL (P0-2 Socket/CORS fixes applied)

Implemented:

- OTP request/verify with atomic Redis Lua scripts: `apps/api/src/redis/redis.service.ts`.
- HMAC OTP handling and phone normalization: `apps/api/src/auth/sms.service.ts`, `apps/api/src/auth/phone.util.ts`.
- JWT/refresh token handling with `typ`/`ver` claims and hashed refresh tokens: `apps/api/src/auth/auth.tokens.ts`, `apps/api/src/auth/strategies/jwt.strategy.ts`.
- User-state checks (inactive, demoted admin, stale `tokenVersion`): `apps/api/src/auth/auth.user-state.ts:35-55`.
- Per-controller `JwtAuthGuard`; admin controllers add `RolesGuard` + `@Roles(Role.ADMIN)`.
- Global `ValidationPipe` and `ThrottlerGuard` in `apps/api/src/app.module.ts`.
- **[FIXED in P0-2]** `apps/api/src/realtime/tracking.gateway.ts`:
  - `resolveConnectedSockets(server)` supports Socket.IO `Namespace` (`server.sockets instanceof Map`), `server.of('/tracking')?.sockets`, and root `Server` (`server.sockets?.sockets instanceof Map`), ensuring `terminateUserSockets()` disconnects active sockets across runtime shapes.
  - Replaced `process.env.WEB_ORIGIN || '*'` gateway CORS fallback with `validateTrackingCorsOrigin` / `isTrackingCorsOriginAllowed` backed by `getCorsWhitelist()` (`apps/api/src/app.setup.ts`), stripping wildcard `'*'` and allowing non-browser/mobile clients without an `Origin` header.
  - Added explicit `Origin` header enforcement in `authenticateSocket()`, rejecting disallowed `Origin` headers with `403` (`Origin not allowed`).

Evidence: Auth & gateway unit specs passed in the 37/354 API unit run (`tracking.gateway.spec.ts` covers `server.sockets.sockets`, `server.of('/tracking').sockets`, `validateTrackingCorsOrigin`, and disallowed `Origin` rejection); real-Redis `tracking.gateway.e2e-spec.ts` passed in the 2/16 E2E run (including disallowed vs whitelisted `Origin` handshake checks).

Remaining gaps:

- No global `APP_GUARD` auth guard; new controllers are public unless decorated.
- `apps/api/src/auth/sms.service.ts:69-80` silently no-ops when SMS is unconfigured while `AuthService.requestOtp()` still reports success.
- `trip:leave` does not verify ownership (`tracking.gateway.ts`).

### 4.3 Admin and guardian — PARTIAL / MISSING

Admin implementation (`PARTIAL`):

- `apps/api/src/admin/admin-users.controller.ts:31-33` — `JwtAuthGuard + RolesGuard + @Roles(ADMIN)`; role change/deactivate increments `tokenVersion` and terminates sockets (`admin-users.service.ts:108-147`).
- `apps/api/src/admin/admin-trips.controller.ts:29-31` — admin trip list/detail/force-end.
- `apps/api/src/admin/admin-analytics.controller.ts:17-19` — overview, stats, and CSV export.
- Unit specs passed in the 37/354 API unit run (`admin-users.service.spec.ts`, `admin-trips.service.spec.ts`, `admin-analytics.service.spec.ts`).

Remaining gaps:

- `apps/api/src/admin/admin-analytics.service.ts:251-256` — CSV escaping ignores leading `=`, `+`, `-`, `@`; exported `phone` can begin `+`, giving formula injection in spreadsheet apps.
- `admin-analytics.service.ts:18-33` — `activeTripsToday` counts all active trips, not today's; `totalUsers` ignores date range.
- `admin-analytics.service.ts:199-206` — unbounded `findMany`/buffered export.
- `admin-trips.service.ts:95-118` — force-end mutates only the DB row; no owner notification or socket status event.

Guardian (`MISSING`):

- No `GuardianLink` model in `apps/api/prisma/schema.prisma`; roles are only `USER | ADMIN` (`:96-99`).
- No guardian controller, service, DTO, consent flow, revocation, or spec.
- `EmergencyContact` (`:37-50`) is a one-way address book; `notification.processor.ts` sends to the triggering user's emergency contacts, not linked guardian accounts.
- `tracking.gateway.ts` allows only the trip owner into a trip room, so guardians/admins cannot observe a trip without impersonation.

### 4.4 City Knowledge Base and escalations — MISSING

- No City Knowledge Base model, service, controller, route, or data artifact found under `apps/api/src` or in Prisma migrations.
- No escalation model, service, controller, DTO, or workflow found under `apps/api/src`.
- `docs/runbooks/incident-response.md` describes incident escalation as an operational procedure, but that is not an implemented product feature.
- `docs/CITY_RISK_ENGINE.md` documents why CSMC data is provenance-only and does not claim a knowledge base or escalation subsystem.

### 4.5 City Risk Engine — COMPLETE

Files: `apps/api/src/city-risk/city-risk.module.ts`, `city-risk.controller.ts`, `city-risk.service.ts`, `city-risk-engine.service.ts`, `dto/lookup-risk-zone-query.dto.ts`, `dto/city-risk-assessment-query.dto.ts`.

Implemented:

- `GET /risk/zones/lookup` — JWT-guarded PostGIS point-in-polygon lookup with validated lat/lon and optional category/time bucket/day type.
- `GET /risk/city-assessment` — JWT-guarded explainable CSMC baseline; rejects lat-only/lon-only with 400.
- `CityRiskEngineService` deliberately returns `calculatedRisk.available=false`, `status=INSUFFICIENT_DATA`, `score=null`, `level=null`; location requests echo coordinates and set top-level `status=INSUFFICIENT_DATA`.
- D47 is exposed only as an `EXCLUDED` contextual indicator; no crime rate/trend/score is produced.

Evidence:

- `city-risk` unit specs passed in latest 37/354 API unit run (`city-risk.controller.spec.ts`, `city-risk.service.spec.ts`, `city-risk-engine.service.spec.ts`, `provenance-ingestion.service.spec.ts`).
- Historical Step 5 e2e: **3 tests passed** covering 401, 400 validation, unknown-field rejection, city `PARTIAL`, location `INSUFFICIENT_DATA`, and PostGIS DB constraints.
- DB verification: 13 sources/runs, 0 zones/scores/cities, all hashes matched.

Limitation (by design, not a defect): no numeric city or location risk score is produced while verified coordinates/safe spatial evidence are unavailable.

### 4.6 Provenance ingestion — COMPLETE

Files: `apps/api/src/city-risk/provenance/{provenance-ingestion.types.ts,csmc-processed-datasets.registry.ts,provenance-ingestion.service.ts,ingest-provenance.cli.ts}` and `provenance-ingestion.service.spec.ts`.

Implemented:

- 13-dataset registry with stable codes, SHA-256 hashes, expected headers/row counts, use policies, and aggregate eligibility.
- Safety guards: refuses `NODE_ENV=production`, restricts local DB hosts unless explicitly overridden, validates SHA-256/header/row count/use policy, and enforces D47 `EXCLUDE`.
- Idempotency: skip when a matching COMPLETED `PROVENANCE_REGISTRATION` run exists; second in-transaction duplicate check; deterministic `runKey`.
- Metadata forces `scoringEligible=false`, `spatialEligible=false`, `ingestionMode=PROVENANCE_ONLY`.
- No HTTP endpoint; only the local CLI.

Evidence:

- `provenance-ingestion.service.spec.ts` passed in latest 37/354 API unit run.
- Step 5 live verification: 13 sources, 13 COMPLETED runs, 0 FAILED, 0 zones/scores, all file/registry/DB hashes equal, all flags correct, D47 `EXCLUDE` with `excludedFrom` populated.
- Re-run: 13 SKIPPED / 0 completed / 0 failed / 0 upserts; timestamps unchanged.

### 4.7 FastAPI and FCM — PARTIAL (P0-1 FCM partial-delivery & retry fixes applied)

FCM files: `apps/api/src/notifications/{fcm.service.ts,notification.service.ts,notification.processor.ts,notifications.controller.ts,notification-metrics.service.ts}`; specs: `notification.service.spec.ts`, `notification.processor.spec.ts`, `notification-metrics.service.spec.ts`, `notifications.controller.e2e-spec.ts`.

Implemented & fixed:

- JWT routes, Prisma `Notification` lifecycle, BullMQ queue `emergency-notifications`, Firebase Admin send, graceful `FCM not configured` failure, metrics, owner checks.
- **[FIXED in P0-1]** `NotificationProcessor` now:
  - Skips only `DELIVERED` and `ACKNOWLEDGED` in its idempotency check (`SENT` retries remain eligible).
  - Records individual recipient outcomes (`metadata.deliveryOutcomes`, keyed by `contactId || fcmToken`, with masked `tokenPreview`) and totals (`metadata.deliverySummary`), preserving existing metadata keys and skipping contacts already marked `DELIVERED` on previous BullMQ attempts.
  - Marks partial delivery (`deliveredCount > 0 && failedCount > 0`) as `DeliveryStatus.SENT` with `deliveredAt = null` and `failureReason = "Partial delivery: <failedCount> of <total> recipients failed (<firstError>)"` — never marking the notification `DELIVERED`.
  - Throws on failed/partial attempts when BullMQ retries remain (`typeof job.opts?.attempts === 'number'` and `(job.attemptsMade ?? 0) + 1 < job.opts.attempts`), persists final `SENT` or `FAILED` and throws when configured retries are exhausted, and persists cleanly without unhandled rejections when `job.opts?.attempts` is omitted (`inMemoryQueue`).

Evidence: `notification.processor.spec.ts` and `notification.service.spec.ts` passed in 37/354 API unit run; real-Redis `notifications.controller.e2e-spec.ts` passed in 2/16 E2E run (including new partial-delivery E2E test and real BullMQ retry cycle).

Remaining FCM gaps:

- No client-side FCM token acquisition/refresh: mobile still has no push SDK integration and `apps/mobile/src/screens/ContactsScreen.tsx` requires manual token entry.
- Per-recipient outcomes are stored inside `Notification.metadata` JSON rather than dedicated normalized DB rows (functional for recipient tracking, but worth noting if queryable reporting is required later).
- `acknowledgeNotification` allows `PENDING`/`SENT` → `ACKNOWLEDGED`, after which the processor skips delivery.

FastAPI files: `apps/ai-service/app/{main.py,config.py,metrics.py}`, `app/routers/risk.py`, `app/schemas/risk.py`, `app/services/risk_engine.py`; Nest proxy `apps/api/src/ai/*`; wiring `AI_SERVICE_URL` in `docker-compose.yml:93`, `.env.example:44-45`.

Evidence: test files exist (`tests/test_risk.py`, `tests/test_metrics.py`, `ai.service.spec.ts`, `ai.controller.e2e-spec.ts`); `ai.service.spec.ts` passed in latest 37/354 API unit run.

Remaining FastAPI gaps (unchanged):

- Local pytest **BLOCKED** by missing `fastapi` in active Python environment (`ModuleNotFoundError`).
- `risk_engine.py:6-11` explicitly documents fixed rule-based contributions, not trained SHAP values.
- `lat`, `lon`, and `heading` are accepted but unused; timestamps are parsed without timezone normalization and invalid values are silently ignored (`risk_engine.py:35-42`).
- `ai.service.ts:80-87` converts all FastAPI errors to `ServiceUnavailableException`; no retry, circuit breaker, or fallback; `api` does not `depends_on` `ai-service`.
- No model/score version stored in `RiskAssessment`.
- No real cross-service integration test: e2e mocks `HttpService`; FastAPI tests use `TestClient`.

### 4.8 Offline ML — MISSING

- No model artifacts of any common format (`*.tflite`, `*.onnx`, `*.pt`, `*.pth`, `*.pkl`, `*.joblib`, `*.h5`, `*.safetensors`) exist in the repository.
- No ML runtime dependency/import found in web, mobile, API, or AI service; `numpy` is declared in `apps/ai-service/requirements.txt` but unused.
- Mobile offline support is data-only: `apps/mobile/src/db/schema.ts` has `offline_queue`, `trip_locations`, `auth`, plus mobile bot tables/stores added in pre-existing mobile work; `apps/mobile/src/sync/syncEngine.ts` flushes to `/sync/batch`.
- Note on mobile queue/sync: `apps/mobile/src/db/queue.ts` historical finding (`Math.random()` IDs) was not modified in Person 1 scope. Backend tests do not validate mobile sync or offline bot behavior.

### 4.9 Infrastructure — PARTIAL (P0-3 CI SQL seed fix applied)

Docker: `docker-compose.yml`, `docker-compose.dev.yml`, `docker-compose.prod.yml`, `start.sh`, Dockerfiles under `infrastructure/docker/`. Base network is internal; dev override publishes ports; prod override adds restart/resource limits/GHCR images. Full stack was not started in this audit; `noctowl-postgres` is healthy and `noctowl-redis` was started for real-Redis E2E testing and stopped cleanly afterward. Prod edge/TLS is not defined in Compose; `infrastructure/nginx/nginx.conf` is an unwired placeholder returning 503 for `/`.

PostgreSQL: `apps/api/prisma/schema.prisma`, migration directories, `infrastructure/database/init.sql` (PostGIS extension), `apps/api/src/prisma/prisma.service.ts` (pg adapter pool). No applied migration files were modified. **[FIXED in P0-3]** `.github/workflows/ci-cd.yml` line 72 previously seeded `"Trip"` with nonexistent columns `"originLat","originLng","destLat","destLng"`; now corrected to `"startLat", "startLon", "endLat", "endLon"` matching `schema.prisma` and verified inside `BEGIN; ... ROLLBACK;` against live `noctowl-postgres`.

Redis: `apps/api/src/redis/redis.config.ts` supports `REDIS_URL`/`rediss` and strict discrete host/port/password settings; `redis.service.ts` has atomic Lua scripts; `redis-throttler.storage.ts` backs global throttling; `app.module.ts` configures BullMQ. Redis unit specs passed in 37/354 run; real Redis was exercised in 2 E2E suites (16 tests) after setting `REDIS_HOST=localhost`.

Valhalla: `infrastructure/routing/valhalla.json`, `apps/api/src/routing/routing.service.ts`, `@iwpnd/valhalla-ts` client, 1-hour `RouteCache`, compose healthcheck at `/status`. `README.md:38-40` requires placing tiles manually; no tiles are bundled, so runtime routing is unverified.

Backups/MinIO: `infrastructure/scripts/backup.sh`, `restore.sh`, `test-restore.sh`; compose `backup` service; `docs/runbooks/backup-restore.md`. Remaining gaps (after CI seed fix): `docker-compose.yml` installs `minio-client` inside the 24-hour loop, allows a `changeme` DB password fallback for backup, and uses `bash /dev/tcp` in the MinIO healthcheck which may not exist in Chainguard images.

### 4.10 Monitoring, logging, and CI/CD — PARTIAL

Monitoring: `apps/api/src/metrics/{metrics.controller.ts,metrics.service.ts,metrics.middleware.ts}`, `instrument.ts` (Sentry, 10% traces, drops `/health`), `otel.ts` (optional OTLP), `infrastructure/observability/*`, Grafana provisioning/dashboard. Prometheus scrapes only API and AI; no Alertmanager/alert rules; web/Postgres/Redis/MinIO/Valhalla/backup are not scraped. `/metrics` is public and intentionally unthrottled (`test/security.e2e-spec.ts:102-108`); `metrics.middleware.ts:15-19` can use raw `req.path` as a label, creating unbounded cardinality.

Logging: Winston JSON logs with traceId and Loki transport (`apps/api/src/logger/winston.logger.ts`). `promtail.yml:12-22` applies static label `service: ai-service` to all Docker container logs, misattributing API/web/infra logs.

CI/CD: `.github/workflows/ci-cd.yml` runs API build+unit, Web typecheck/lint/tests, AI pytest, backup-restore verification with a PostGIS service (`Trip` seed SQL fixed in P0-3 and YAML validated with `js-yaml`), Trivy `CRITICAL`/`HIGH` gate, GHCR push, and main-branch deploy via SSH. Additional workflows: `dast-scan.yml` (manual ZAP, `fail_action: false`), `load-test.yml` (manual k6), `opencode-review.yml`, `opencode-tests.yml`. Remaining gaps: no E2E job in CI, GitHub Actions `backup-restore-test` pipeline not yet executed remotely, and DAST/load are manual/signal-only.

### 4.11 Tests, build, and documentation — COMPLETE / PARTIAL / BLOCKED

Tests:

- API unit: **COMPLETE** — **37 suites / 354 tests passed** post-P0 (`cd apps/api; npm test -- --runInBand --silent`); `apps/api/jest.config.js:26-33` enforces 80% global branches/functions/lines/statements. Coverage percentage itself was not measured.
- API e2e: **PARTIAL** — Post-P0 real-Redis E2E for P0-affected suites passed (**2 suites / 16 tests passed**: `notifications.controller.e2e-spec.ts` + `tracking.gateway.e2e-spec.ts`), plus historical Step 5 `city-risk.controller.e2e-spec.ts` (**3 tests passed**). Remaining E2E suites were not run post-P0, and CI does not run E2E.
- Web: **BLOCKED** — `apps/web/node_modules` absent (`Test-Path` = `False`); local `jest`/`tsc` unavailable.
- Mobile / APK / physical device: **BLOCKED (in Person 1 scope)** — `apps/mobile/node_modules` is present (`Test-Path` = `True`), but mobile tests/typecheck were not run in this Person 1 backend pass, and EAS APK generation / physical Android device testing remain externally incomplete/blocked. **Passing backend tests do not constitute APK or device verification.**
- AI: **BLOCKED** — pytest collection failed in historical audit because `fastapi` is missing in the active Python environment (not re-run here).

Build / Typecheck:

- API typecheck: **COMPLETE** — `cd apps/api; npx tsc --noEmit --incremental false` exited `0` post-P0.
- API build (`npm run build`): **PARTIAL** — exited `0` in baseline audit prior to P0 edits, not re-run post-P0 because Windows sandbox fails on `rmdir apps/api/dist` with `EPERM`.
- Web/mobile build/typecheck: **BLOCKED** (web missing `node_modules`; mobile unexecuted/APK blocked).

Documentation: **PARTIAL**. Present: `README.md`, `AGENTS.md`, `docs/CITY_RISK_ENGINE.md`, `docs/PERSON_1_P0_FIXES_REPORT.md`, `docs/runbooks/{backup-restore.md,incident-response.md,production-checklist.md,opencode-ci.md}`, `docs/architecture/multi-region.md`, `docs/migration/managed-services.md`, `data/reports/*`, `.planning/codebase/{ARCHITECTURE.md,CONCERNS.md,INTEGRATIONS.md,STACK.md}`. Missing: original work-division PDF, CKB/escalation docs, and some pre-existing drift in older notes.

## 5. Commit history (actual git repository commits)

Verified via `git branch --show-current` (`feat/inshra-auth-hardening`) and `git log -n 20 --oneline`. **No new commits or pushes were made after `3159af7`; all P0 fixes and prior feature work currently reside in the uncommitted working tree.**

```text
3159af7 docs: map existing codebase
2e1d611 feat: add single-command launcher (start.sh) and update mobile config for LAN dev
be6b496 feat(opencode): add advanced commands with shell injection for status, debug and review (M18)
17910a5 feat(opencode): add orchestrator command and Antigravity sync script (M16+M17)
38e595a feat(opencode): add noctowl_test, noctowl_migration_check custom tools and safety hooks (M15)
fbc1db4 feat(opencode): add subagents, skills, and base commands; fix gitignore (M14)
bf9710b chore(opencode): add opencode.json config, AGENTS.md, CI workflows and runbook (M14)
0ed1d96 feat(api): add Swagger OpenAPI documentation
2c35252 docs: add multi-region considerations and production readiness checklist
11a0373 docs: add managed services migration guide
3c60f03 test(load): add k6 smoke, stress, and tracking load tests
fb5d920 chore(web): add Next.js scaffold gitignore, docs, and favicon
5c3caf1 feat(ai,notifications): add FastAPI AI risk engine, API client, and FCM notifications
1169e2e feat(tracking,routing): add GPS tracking engine, Socket.IO gateway, and Valhalla routing
bbc5e18 feat(api): add core NestJS config, Prisma/Redis, health, users, and trips modules
4f19340 chore(infra): add gitignore, dockerignore, and core infrastructure configs
3e8ad68 feat(security): add OWASP ZAP baseline scan and runbooks
fd0b330 chore(ops): add Loki retention and Dependabot automation
67fcc1e feat(backup): add automated pg_dump backups with S3/MinIO and verified restore
1e504b9 feat(ci/cd): add GitHub Actions pipeline with GHCR, Trivy, SSH deploy
```

## 6. Remaining tasks and unresolved blockers

1. **Supply original team work-division PDF** — Source-of-truth mapping remains **BLOCKED** without the authoritative team PDF.
2. **Verify `backup-restore-test` in GitHub Actions (Linux runner)** — CI SQL seed columns are fixed and rollback-verified against `noctowl-postgres`, but end-to-end `pg_dump` / `pg_restore` execution in GitHub Actions remains pending.
3. **Run full API E2E suite, coverage check, and post-P0 `npm run build`** — Only P0-affected E2E suites (2 suites / 16 tests) ran post-P0; full E2E suite, Jest coverage thresholds measurement, and non-sandboxed `npm run build` remain unexecuted.
4. **Resolve remaining Person 1 feature/infra/security gaps (historical items not part of the three P0 fixes):**
   - Product features marked **MISSING**: Guardian linking/consent/observer role (`#6`), City Knowledge Base (`#9`), Escalations (`#10`), Offline ML model (`#13`).
   - High/medium backend gaps: SMS silent no-op when unconfigured (`sms.service.ts`), global `APP_GUARD` & `trip:leave` ownership (`tracking.gateway.ts`), CSV formula injection & unbounded exports (`admin-analytics.service.ts`), admin force-end notification (`admin-trips.service.ts`), racy trip/geofence/contact state transitions, unbounded lists & `@ArrayMaxSize` missing on sync DTO, client-side FCM token SDK acquisition/refresh.
   - Infra & observability gaps: Promtail static `service=ai-service` label, `/metrics` `req.path` cardinality, Prometheus alerting rules/targets, backup loop runtime `minio-client` install & fallback password, MinIO Chainguard healthcheck portability, Valhalla routing tiles & runtime test, TLS/nginx prod edge wiring.
5. **Web, AI, and Mobile/Device checks (externally blocked / separate scope):**
   - Web (`#25`) blocked by missing `apps/web/node_modules`.
   - AI pytest (`#27`) blocked by missing `fastapi` in active Python env.
   - Mobile APK generation & real-device testing (`#26`) remain blocked/unverified pending EAS project authorization and physical Android testing — **backend verification does not test mobile/APK features**.
6. **Database hygiene & secret rotation:**
   - Clean up/isolate local E2E test-user residue (224 → 229 baseline + subsequent E2E runs).
   - Rotate the local dev `POSTGRES_PASSWORD` that was transiently printed during Step 4 diagnostic output.

## 7. Final verification summary

- **P0 scope status:** All three targeted P0 backend fixes (FCM `NotificationProcessor` partial-delivery & BullMQ retry handling, `TrackingGateway` multi-shape socket termination & `getCorsWhitelist()` CORS hardening, and `.github/workflows/ci-cd.yml` `"Trip"` SQL seed column fix) are implemented and verified by API TypeScript typecheck (exit `0`), full API unit tests (**37 suites / 354 tests passed**), real-Redis affected E2E tests (**2 suites / 16 tests passed**), `js-yaml` workflow validation, and a live Postgres `BEGIN; ... ROLLBACK;` seed test (`{ userRows: 1, tripRows: 1 }`).
- **Overall Person 1 status:** Substantially implemented (**3 COMPLETE**, **19 PARTIAL**, **4 MISSING**, **4 BLOCKED** out of 30 tracked areas). No task was marked COMPLETE without current verification evidence matching latest code. Mobile APK/physical-device tests, Web tests/build, AI pytest, GitHub Actions CI execution, and the missing work-division PDF remain open or blocked.
- **Git state:** Working tree remains uncommitted on `feat/inshra-auth-hardening` (`HEAD` `3159af7`); no commits or pushes were performed.
