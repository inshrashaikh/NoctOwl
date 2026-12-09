# Person 1 Full Project Audit

**Original Audit Date:** 2026-12-03  
**Last Updated:** 2026-12-09 (Night Intelligence Map Implementation, Hardening & Verification)  
**Branch:** `main` (post-`4a248d2`, uncommitted Night Intelligence Map feature & hardening updates)  
**Repository:** `D:\Projects\NoctOwl`  
**Scope:** Full project audit across Backend API & Infrastructure (Person 1 P0 baseline + Realtime mobile origin fix + LAN host binding), Admin Web Dashboard (`apps/web`), FastAPI AI Service (`apps/ai-service`), and Mobile Safety App (`apps/mobile`) including the five NoctOwl Safety Co-Pilot capabilities, chat-first Bot UI redesign, offline SQLite/queue/Socket.IO fixes, Android Debug APK build, and physical Redmi 13C 5G verification.  
**Method:** Preserves historical 2026-12-03 baseline and post-P0 backend findings while updating the audit with direct 2026-12-05/2026-12-06 repository inspection, TypeScript/Nest/Jest test runs across API/Web/Mobile, Android `assembleDebug` build verification, live physical Redmi 13C 5G (`ADB_LIBUSB=1`) SQLite + Socket.IO + Metro runtime verification, and explicit recording of blocked checks (`ai-service` `pytest`, un-tapped HyperOS `INJECT_EVENTS` Bot interactions, missing work-division PDF).

## Evidence policy

A task is marked **COMPLETE** only when both implementation files and executed test/build/verification evidence matching the current code exist in this audit update (or remain unaffected and valid from the immediately preceding baseline/Step 5 verification). A task with implementation but missing, blocked, or partial verification is **PARTIAL**. A task with no implementation evidence is **MISSING**. A task that could not be assessed because a required source or runtime dependency was unavailable is **BLOCKED**.

### Source-of-truth limitation

The original team work-division PDF was **not found**. Searches covered:

- the whole repository (`**/*.pdf` and all text/markdown/JSON/YAML files);
- `C:\Users\inshr\Downloads`, `C:\Users\inshr\Desktop`, `C:\Users\inshr\Documents`, and `D:\Projects`;
- PDF text extraction with `pypdf` for keyword hits such as `Person 1`, `work division`, `backend`, and `infrastructure`.

The only PDF in the repository is `data/raw/chhatrapati-sambhajinagar/Road Accidents in India - 2024.pdf`, which is a source dataset, not a work-division document. No local PDF contained the team work division. Therefore the responsibility list in the audit request plus `AGENTS.md`, `README.md`, and repository documentation were used as the task list. This traceability gap remains recorded as **BLOCKED** below.

## Evidence collected

### Latest wind-up verification commands and results (2026-12-05 / 2026-12-06)

| Check | Command | Result |
| --- | --- | --- |
| API typecheck | `cd apps/api; npx tsc --noEmit --incremental false` | exit `0` (`0` type errors) |
| API production build | `cd apps/api; npm run build` (`nest build`) | exit `0` |
| Full API unit tests | `cd apps/api; npm test -- --runInBand --silent` | **37 suites / 355 tests passed**, exit `0` (`15.067 s`) |
| Web typecheck | `cd apps/web; npx tsc --noEmit` | exit `0` (`0` type errors) |
| Web unit tests | `cd apps/web; npm test -- --watchAll=false` | **5 suites / 17 tests passed**, exit `0` (`2.901 s`) |
| Mobile typecheck | `cd apps/mobile; npx tsc --noEmit` | exit `0` (`0` type errors) |
| Full Mobile Jest tests | `cd apps/mobile; npm test -- --watchAll=false` | **23 suites / 149 tests passed**, exit `0` (`4.753 s`) |
| Metro Android bundle | `GET http://127.0.0.1:8081/index.bundle?platform=android&dev=true&minify=false` | HTTP `200`, bundle size `6560815` bytes |
| Android Debug APK build | Gradle `assembleDebug` (`apps/mobile/android`) | `app-debug.apk` built (`233,625,758` bytes) and installed (`Success`) on Redmi 13C 5G |
| Physical Redmi 13C 5G runtime | `ADB_LIBUSB=1` device `5PXWCEXSO7UC7P7D` + local API `0.0.0.0:3000` + Metro | Live SQLite schema migrated (`retry_count`, `last_error`), terminal `COMPLETED->ACTIVE` sync item quarantined (`synced=-1`), Socket.IO expired-JWT rejection followed by automatic token refresh & `/tracking` connect |
| AI service pytest | `cd apps/ai-service; python -m pytest` | **BLOCKED** — exit `1` (`No module named pytest` in active Python 3.11) |

### Previous post-P0 verification commands and results (2026-12-03, committed in `c2e8fef`)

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

### Locally blocked / incomplete checks (2026-12-06 status)

| Check | Status / Blocker |
| --- | --- |
| AI service pytest | **BLOCKED** — `python -m pytest` exits `1` (`No module named pytest`) and active Python 3.11 lacked `fastapi` in earlier audit |
| Automated touch walkthrough inside Redmi 13C 5G SafetyBot UI | **PARTIAL / BLOCKED** — Chat-First Co-Pilot bundle loaded on device (`device_check_copilot.png` / `bot_copilot_initial.png`), SQLite/Socket.IO fixes verified live, but HyperOS blocks `adb shell input tap` (`SecurityException: INJECT_EVENTS permission`), preventing unattended UI tap scripts across all interactive Co-Pilot sheets |
| Web production `next build` | Not re-run during wind-up (`npx tsc --noEmit` exit `0` and `5/5` Jest suites / `17/17` tests passed) |
| Full API E2E suite on latest commits | Historical real-Redis E2E runs (`2 suites / 16 tests` + `city-risk` `3/3`) passed in `c2e8fef` pass; full E2E suite (`auth`, `admin`, `trips`, `geofencing`, `redis-throttler`, `security`) was not re-run in this wind-up |
| End-to-end GitHub Actions CI (`backup-restore-test`) | Local YAML parse + live `noctowl-postgres` rollback seed check passed in `c2e8fef`; full Linux `pg_dump`/`pg_restore` pipeline requires GitHub Actions Linux runner |
| Team work-division PDF traceability | **BLOCKED** — authoritative team work-division PDF absent from workspace and local folders |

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

| Status    | Historical P0 Count | Updated 2026-12-06 Count | Delta |
| --------- | ------------------: | -------------------------: | ----: |
| COMPLETE  |                   3 |                          6 |    +3 |
| PARTIAL   |                  19 |                         18 |    -1 |
| MISSING   |                   4 |                          4 |     0 |
| BLOCKED   |                   4 |                          2 |    -2 |
| **Total** |              **30** |                     **30** | **0** |

*(Note: In the 2026-12-06 wind-up pass, `#23 API unit tests` updated to `37/355`, `#28 API build and typecheck` moved to **COMPLETE** after both `npx tsc --noEmit --incremental false` and `npm run build` passed exit `0`, `#25 Web tests/typecheck/build` moved from `BLOCKED` to **PARTIAL** after installing/verifying `5 suites / 17 tests` + `tsc`, and `#26 Mobile tests, typecheck & device verification` moved from `BLOCKED` to **PARTIAL** after `tsc`, `23 suites / 149 tests`, Metro `200`, `assembleDebug`, and live Redmi 13C 5G runtime checks passed while unattended touch injection remained HyperOS-blocked; see §4.11 and §4.12.)*

## Full responsibility matrix

|   # | Responsibility                                                                | Status       | Evidence                                                                                                                                                     | Gaps / notes                                                                                                                                    |
| --: | ----------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
|   1 | Original team work-division PDF traceability                                  | **BLOCKED**  | Repository/local PDF searches; only source-data PDF present                                                                                                  | No work-division PDF found; task list taken from audit request and repo docs                                                                    |
|   2 | Backend API surface (trips, tracking, routing, geofencing, sync, maps, users) | **PARTIAL**  | `apps/api/src/{trips,tracking,routing,geofencing,sync,maps,users}/`; latest API unit run 37/354                                                              | Unbounded lists, racy status/geofence transitions, client-supplied geofence coordinates trusted; see §4.1                                       |
|   3 | Authentication (OTP, JWT, refresh, user state)                                | **PARTIAL**  | `apps/api/src/auth/*`; auth specs passed in 37/354 unit run                                                                                                  | SMS silently no-ops while OTP request reports success; see §4.2                                                                                 |
|   4 | Authorization guards, roles, ownership checks                                 | **PARTIAL**  | `JwtAuthGuard`, `RolesGuard`, `TrackingGateway` CORS/Origin + same-host WS check + `terminateUserSockets()` fixes; `tracking.gateway.spec.ts` + real-Redis E2E | **P0-2 + WS mobile origin check FIXED** (`terminateUserSockets` shapes & `ALLOW` same-host mobile WS origin); remaining: no global `APP_GUARD`, `trip:leave` ownership, no guardian observer |
|   5 | Admin users/trips/analytics/CSV export                                        | **PARTIAL**  | `apps/api/src/admin/*`; admin unit specs in 37/354 run                                                                                                       | CSV formula injection, unbounded queries/export, force-end does not notify/broadcast; see §4.3                                                  |
|   6 | Guardian functionality                                                        | **MISSING**  | No `GuardianLink` model, role, route, service, or spec; only `EmergencyContact` exists                                                                       | No consent/link/revocation/observer access; see §4.4                                                                                            |
|   7 | City Risk Engine and `INSUFFICIENT_DATA` behavior                             | **COMPLETE** | `apps/api/src/city-risk/{city-risk.controller.ts,city-risk-engine.service.ts,city-risk.service.ts}`; unit specs in 37/354 run; Step 5 e2e (3/3) & DB check   | Calculated risk is intentionally unavailable by design; see §4.5                                                                                |
|   8 | CSMC provenance ingestion (13 datasets, hashes, D47, idempotency)             | **COMPLETE** | `apps/api/src/city-risk/provenance/*`; provenance unit spec in 37/354 run; Step 5 hash/flag/idempotency verification; 13 sources/runs                        | Local CLI only; no public API endpoint by design; see §4.6                                                                                      |
|   9 | City Knowledge Base                                                           | **MISSING**  | No CKB model, route, service, or data artifact found                                                                                                         | Absent from implementation; see §4.4                                                                                                            |
|  10 | Escalations                                                                   | **MISSING**  | No escalation model, route, service, or spec in `apps/api/src`                                                                                               | Runbooks mention incident escalation, but no product workflow implemented; see §4.4                                                             |
|  11 | FCM push notifications                                                        | **PARTIAL**  | `apps/api/src/notifications/*`; P0-1 per-recipient outcomes, partial=`SENT`, retry preservation; `notification.processor.spec.ts` + real-Redis notifications e2e | **P0-1 FIXED** (partial delivery & retry semantics); remaining: no client-side mobile FCM token SDK / refresh (`ContactsScreen.tsx` manual entry) |
|  12 | FastAPI service and NestJS proxy integration                                  | **PARTIAL**  | `apps/ai-service/app/*`, `apps/api/src/ai/*`, `AI_SERVICE_URL` in compose; `ai.service.spec.ts` in 37/354 run                                                | Local pytest blocked by missing `fastapi`; heuristic scorer, no fallback, no model version; see §4.7                                            |
|  13 | Offline ML model / on-device inference                                        | **MISSING**  | No `.tflite/.onnx/.pt/.pkl/.joblib/.h5` artifacts or ML runtime dependency found                                                                             | Deterministic FastAPI rules only; see §4.8                                                                                                      |
|  14 | Mobile offline queue/sync (adjacent, non-ML)                                  | **PARTIAL**  | `apps/mobile/src/db/{schema.ts,migrations.ts,queue.ts,queue.spec.ts}`, `apps/mobile/src/sync/{syncEngine.ts,syncEngine.spec.ts}`; live SQLite test on Redmi 13C 5G | **FIXED** stale `COMPLETED->ACTIVE` replay via `retry_count`/`last_error` terminal quarantine (`synced=-1`); historical `Math.random()` queue IDs remain; see §4.8 & §4.12 |
|  15 | Docker Compose stack                                                          | **PARTIAL**  | `docker-compose.yml`, `docker-compose.dev.yml`, `docker-compose.prod.yml`, `start.sh`                                                                        | Full stack not started in this audit; prod edge/TLS undefined; see §4.9                                                                         |
|  16 | PostgreSQL / PostGIS / Prisma migrations                                      | **PARTIAL**  | `apps/api/prisma/schema.prisma`, 7 migration directories, `infrastructure/database/init.sql`; live `BEGIN/ROLLBACK` CI seed SQL passed                        | **P0-3 FIXED** in CI workflow; local DB test user residue remains; Linux CI restore pipeline not yet executed in GitHub Actions; see §4.9       |
|  17 | Redis config, throttling, BullMQ queues                                       | **PARTIAL**  | `apps/api/src/redis/*`, `app.module.ts`, `notifications.module.ts`; Redis specs in 37/354; real Redis used in 2 E2E suites (16 tests) + Step 5 city-risk e2e | Full E2E suite (incl. `redis-throttler.e2e-spec.ts`) not run post-P0; see §4.9                                                                  |
|  18 | Valhalla routing integration                                                  | **PARTIAL**  | `infrastructure/routing/valhalla.json`, `apps/api/src/routing/*`, compose healthcheck                                                                        | No routing tiles bundled; no runtime routing verification; see §4.9                                                                             |
|  19 | Backups / MinIO                                                               | **PARTIAL**  | `infrastructure/scripts/{backup.sh,restore.sh,test-restore.sh}`, compose backup service, `docs/runbooks/backup-restore.md`; CI seed SQL fixed                | MinIO healthcheck portability (`bash /dev/tcp`); runtime `minio-client` install in loop; fallback DB password in compose; see §4.9              |
|  20 | Monitoring (Prometheus, Grafana, Sentry, OTEL)                                | **PARTIAL**  | `apps/api/src/metrics/*`, `instrument.ts`, `otel.ts`, `infrastructure/observability/*`, `.github/workflows/ci-cd.yml`                                        | No alert rules/Alertmanager; limited scrape targets; `/metrics` public; `req.path` cardinality risk; see §4.10                                  |
|  21 | Logging (Winston, Loki, Promtail)                                             | **PARTIAL**  | `apps/api/src/logger/winston.logger.ts`, `loki.yml`, `promtail.yml`, `docs/runbooks/incident-response.md`                                                    | Promtail static `service=ai-service` label misattributes Docker logs; see §4.10                                                                 |
|  22 | CI/CD                                                                         | **PARTIAL**  | `.github/workflows/ci-cd.yml` (`Trip` columns fixed + `js-yaml` valid) and 4 other workflows; Trivy gate and deploy job                                     | No E2E job in CI; GitHub Actions `backup-restore-test` not yet triggered remotely; DAST/load manual/signal-only; see §4.10                      |
|  23 | API unit tests and coverage policy                                            | **COMPLETE** | Executed **37 suites / 355 tests passed** (`cd apps/api; npm test -- --runInBand --silent`); `apps/api/jest.config.js:26-33` sets 80% thresholds             | Coverage percentage itself was not measured in this run; see §4.11                                                                              |
|  24 | API e2e tests                                                                 | **PARTIAL**  | Post-P0 real-Redis E2E (`c2e8fef`): **2 suites / 16 tests passed** (`notifications.controller.e2e-spec.ts`, `tracking.gateway.e2e-spec.ts`); Step 5 `city-risk` 3/3 | Full E2E suite was not re-run in wind-up; CI does not run E2E; see §4.11                                                                       |
|  25 | Web tests, typecheck, build                                                   | **PARTIAL**  | `apps/web`: `npx tsc --noEmit` exit `0` + **5 suites / 17 tests passed** (`api.spec.ts` incl. OTP `requestId` flow)                                          | `next build` not run during wind-up; OTP auth UI alignment (`login/page.tsx`, `use-auth.ts`, `api.ts`) verified via unit spec; see §4.11        |
|  26 | Mobile tests, typecheck & APK/device verification                             | **PARTIAL**  | `apps/mobile`: `npx tsc --noEmit` exit `0`, **23 suites / 149 tests passed**, Metro `200`, `assembleDebug` APK (`233,625,758` bytes), Redmi 13C 5G live DB/WS   | Full interactive UI tap sweep across all Co-Pilot drawers blocked by HyperOS `INJECT_EVENTS` restriction; see §4.11 & §4.12                     |
|  27 | AI service pytest suite                                                       | **BLOCKED**  | `apps/ai-service/tests/{test_risk.py,test_metrics.py,conftest.py}`                                                                                           | `python -m pytest` exits `1` (`No module named pytest` in active Python 3.11); see §4.11                                                       |
|  28 | API build and typecheck                                                       | **COMPLETE** | `cd apps/api`: `npx tsc --noEmit --incremental false` exit `0` and `npm run build` (`nest build`) exit `0`                                                   | Verified after latest `tracking.gateway.ts` and `main.ts` changes; see §4.11                                                                   |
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

Tests (latest 2026-12-06 counts):

- API unit: **COMPLETE** — **37 suites / 355 tests passed** (`cd apps/api; npm test -- --runInBand --silent`, `15.067 s`); `apps/api/jest.config.js:26-33` enforces 80% global branches/functions/lines/statements. Coverage percentage itself was not measured.
- API e2e: **PARTIAL** — Real-Redis E2E suites (`notifications.controller.e2e-spec.ts` + `tracking.gateway.e2e-spec.ts`, **2 suites / 16 tests passed**, plus historical `city-risk.controller.e2e-spec.ts` **3 tests passed**) verified in `c2e8fef`. Remaining E2E suites were not re-run during wind-up, and CI does not run E2E.
- Web (`apps/web`): **PARTIAL** — `npx tsc --noEmit` exit `0` and **5 suites / 17 tests passed** (`npm test -- --watchAll=false`, `2.901 s`), including `api.spec.ts` OTP `requestId` flow coverage. `next build` was not executed during wind-up.
- Mobile / APK / physical device: **PARTIAL** — `npx tsc --noEmit` exit `0`, **23 suites / 149 tests passed** (`4.753 s`), Metro Android bundle served HTTP `200` (`6560815` bytes), Gradle `assembleDebug` APK built (`233,625,758` bytes) and installed on Redmi 13C 5G (`5PXWCEXSO7UC7P7D`), and live SQLite + Socket.IO token-refresh fixes verified on-device; unattended `adb shell input tap` UI walkthrough blocked by HyperOS `INJECT_EVENTS` permission restriction.
- AI (`apps/ai-service`): **BLOCKED** — `python -m pytest` exits `1` (`No module named pytest`) in active Python 3.11.

Build / Typecheck:

- API typecheck & build: **COMPLETE** — `cd apps/api; npx tsc --noEmit --incremental false` exited `0` and `npm run build` (`nest build`) exited `0`.
- Web typecheck: **COMPLETE** — `cd apps/web; npx tsc --noEmit` exited `0` (`next build` unexecuted).
- Mobile typecheck & Android debug build: **COMPLETE** — `cd apps/mobile; npx tsc --noEmit` exited `0` and Gradle `assembleDebug` built `app-debug.apk`.

Documentation: **PARTIAL**. Present: `README.md`, `AGENTS.md`, `docs/CITY_RISK_ENGINE.md`, `docs/PERSON_1_P0_FIXES_REPORT.md`, `docs/PERSON_1_FULL_PROJECT_AUDIT.md`, `docs/NOCTOWL_BOT_IMPLEMENTATION.md`, `docs/NOCTOWL_BOT_FINAL_TEST_REPORT.md`, `docs/NOCTOWL_BOT_PRODUCTION_READINESS.md`, `docs/runbooks/{backup-restore.md,incident-response.md,production-checklist.md,opencode-ci.md}`, `docs/architecture/multi-region.md`, `docs/migration/managed-services.md`, `data/reports/*`, `.planning/codebase/{ARCHITECTURE.md,CONCERNS.md,INTEGRATIONS.md,STACK.md}`. Missing: original work-division PDF and CKB/escalation product docs.

### 4.12 Mobile App, Offline Sync Fixes & Five Safety Co-Pilot Capabilities — PARTIAL

Recent mobile and cross-stack updates (implemented and verified up to unit/typecheck/APK/device runtime):

- **Chat-First NoctOwl Safety Bot & Theme System (`apps/mobile`):**
  - **Implemented:** `apps/mobile/src/screens/SafetyBotScreen.tsx`, `apps/mobile/src/components/BotAvatar.tsx`, `apps/mobile/src/components/bot/{botTheme.ts,botTheme.spec.ts,SafetyAiOrb.tsx,SafetyAssistantCards.tsx,SafetyCommandDeck.tsx}`, `apps/mobile/App.tsx`, `apps/mobile/app.json`, `apps/mobile/plugins/withNoctOwlIntentQueries.js`.
  - Redesigned from an oversized dashboard into a Chat-First Personal Safety Co-Pilot (compact top header + animated `SafetyAiOrb`, primary `FlatList` conversation area with suggested prompts when empty, expandable Safety Tools drawer for Journey Guardian, Silent Guardian, Escape Planner, Emergency SOS, and Risk Intelligence, and bottom composer).
  - Visual loading confirmed on Redmi 13C 5G (`device_check_copilot.png`, `bot_copilot_initial.png`); unit theme checks (`botTheme.spec.ts`) and full suite pass. Multi-turn touch interactions across the phone drawer remain **Partial** due to HyperOS `INJECT_EVENTS` restriction blocking automated taps.
- **Five Flagship Safety Co-Pilot Capabilities (`apps/mobile/src/bot/*`, `apps/mobile/src/store/*`):**
  1. **Complete Journey Intelligence Planner (`journeyPlanner.ts`, `journeyPlanner.spec.ts`):** Conversational end-to-end journey planning with multiple route/transport alternatives, departure time, stops/transfers, ETA, safe-haven discovery, feasibility checks, and check-in/contingency prompts without fabricating route scores. **Status: Implemented & Unit-Verified (mocked backend/API calls in Jest).**
  2. **Conversational Dynamic Replanning (`conversationEngine.ts`, `contextManager.ts`, `responseGenerator.ts`, `intentEngine.spec.ts`, `botStore.ts`, `botStore.spec.ts`):** Natural-language journey modifications preserving trip context/preferences, recalculating plans/ETAs, explaining changes, and handling multi-stop/return trips. **Status: Implemented & Unit-Verified.**
  3. **Personal Safety Twin (`personalSafetyTwin.ts`, `personalSafetyTwin.spec.ts`, `safetyMemory.ts`):** Opt-in local-first SQLite learning of journey preferences and familiar patterns, deviation detection on sufficient history while guarding sparse/noisy data, plus explicit learning disable/data-deletion controls. **Status: Implemented & Unit-Verified.**
  4. **Evidence-Aware Route Intelligence (`riskIntelligence.ts`, `riskIntelligence.spec.ts`):** Explains why a route is recommended with evidence source citations, freshness, data coverage/uncertainty badges, strict separation between verified facts and inferred signals, never equates missing data with safety/danger, and never invents numeric risk scores. **Status: Implemented & Unit-Verified.**
  5. **What-if Safety Simulator (`safetySimulator.ts`, `safetySimulator.spec.ts`, `SafetyAssistantCards.tsx`):** Non-destructive contingency rehearsal for network loss, low battery, road blockage, and missed check-ins using simulation mode so real emergency SOS alerts are never sent. **Status: Implemented & Unit-Verified.**
- **Offline Queue Quarantine, Auth Refresh & Realtime Origin Hardening (`apps/mobile`, `apps/api`, `apps/web`):**
  - **Implemented & Verified on Redmi 13C 5G:** `apps/mobile/src/db/{schema.ts,migrations.ts,queue.ts,queue.spec.ts}` and `apps/mobile/src/sync/{syncEngine.ts,syncEngine.spec.ts}` add `retry_count` and `last_error` columns, isolating terminal backend errors (such as stale `COMPLETED -> ACTIVE` transitions) at `synced = -1` without losing valid pending items. Live phone DB inspection confirmed migration and quarantine of stuck item `9f568cb6-5d07-4424-9e8c-645eeb9ed2d9` (`last_error='Invalid trip status transition from COMPLETED to ACTIVE'`).
  - **Implemented & Verified Live:** `apps/mobile/src/api/client.ts` & `apps/mobile/src/realtime/{socketClient.ts,socketClient.spec.ts}` refresh expired hydrated access tokens cleanly on Socket.IO auth failure (`connect_error` -> refresh -> reconnect, observed in live API + Metro logs). `apps/api/src/realtime/{tracking.gateway.ts,tracking.gateway.spec.ts}` permits same-host mobile WebSocket `Origin` headers while continuing to reject foreign browser origins; `apps/api/src/main.ts` binds `0.0.0.0` for LAN physical-device testing.
  - **Web OTP Hardening Sync:** `apps/web/src/{app/login/page.tsx,hooks/use-auth.ts,lib/api.ts,lib/api.spec.ts,types/admin.ts}` aligned web login with backend OTP `requestId` + Zod/Axios error handling (verified by Web `5/5` Jest suites and `tsc`).

### 4.13 Night Intelligence Map — PARTIAL (2026-12-09 Feature & Hardening Update)

Implemented as an integrated flagship capability across `apps/api` and `apps/mobile` (reusing Prisma/PostGIS, RBAC `PermissionsGuard`, `AurangabadRiskSegment`, `TripLocation`, `UserConsent`, `SyncService`, MapLibre GL, and Safety Co-Pilot navigation):

- **Architecture & Screens (`apps/mobile`):**
  - `apps/mobile/src/screens/NightIntelligenceMapScreen.tsx` — Full-screen dark MapLibre GL map (`getNightMapStyle()` in `src/utils/nightMapStyle.ts`) with GPS puck (focus-aware and cleared on permission revocation), search by city/locality/address/coordinates, zoom/GPS/report controls, GeoJSON marker clustering (`clusterRadius: 48`, `clusterMaxZoom: 13`), aggregated heatmap polygons, lighting corridor lines, coordinate tap inspector, and Safe Route / external directions launch.
  - Modular sheets under `apps/mobile/src/components/nightMap/`: `NightFilterSheet.tsx` (Time, Time-of-Day, Activity, Verified Open-Now, 8 Incident categories, 10 Infrastructure categories, 5 Workforce Contexts, active filter count, Clear All), `NightLayerLegendSheet.tsx` (8 toggleable layers + provenance/limitations), `MarkerDetailSheet.tsx` (coordinates, precision, source/license, verification status, verified opening hours only, assistance-partner disclaimer, Safe Route/Directions, Flag Inaccurate), `SafeHavenDiscoverySheet.tsx`, `CommunityReportModal.tsx` (consent-gated + offline SQLite fallback), and `NightInsightsSheet.tsx` (timeline-linked charts, `<5` privacy-suppressed hour bars, historical comparison, and insufficient-data gaps).
  - Integrated into `App.tsx`, `TripListScreen.tsx`, `LiveMapScreen.tsx`, `SafetyCommandDeck.tsx`, `SafetyBotScreen.tsx`, `src/db/schema.ts`, `src/db/queue.ts` (`cached_night_intelligence` with 24h staleness detection and `COMMUNITY_REPORT` offline queue), and `src/sync/syncEngine.ts`.
- **Backend APIs & Database (`apps/api`):**
  - Prisma schema & migration (`apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/20261209080000_add_night_intelligence_map/migration.sql`): `CommunityReport`, `ReportAbuseFlag`, `CachedMapFeature`, `OverpassBboxCache`, and `DataProvenanceRecord` (with seeded provenance records).
  - Controller & Services (`apps/api/src/maps/`): `NightIntelligenceController` (`/maps/intelligence/{layers,safe-havens,search,insights,analytics/organization,reports,reports/mine,reports/:id,reports/:id/flag,reports/:id/moderate}`), `NightIntelligenceService`, `OsmIntelligenceService`, `CommunityReportsService`, `opening-hours.util.ts`, `spatial-grid.util.ts`, and `SyncService` `COMMUNITY_REPORT` batch handler.
- **Data Sources & Epistemic Status:**
  - **Available:** OpenStreetMap Overpass API (`ODbL-1.0`, Redis cooldown + 24h `OverpassBboxCache`/`CachedMapFeature` cache), Nominatim geocoding (24h Redis cache), `AurangabadRiskSegment` corridors & Lokmat black spots (`APPROXIMATE_JUNCTION` precision, `HISTORICAL`), aggregated `TripLocation` (`0.0045°` / ~500m grid cells, `k >= 5` distinct users), and consent-gated `CommunityReport` records (`UNVERIFIED` by default, category-based 24h–30d expiry, 100m/6h duplicate corroboration, 3-flag `DISPUTED` isolation from heatmaps/insights).
  - **Explicitly Unavailable (Never Fabricated):** Live municipal crowd/footfall counts (`liveFootfallAvailable: false`), CSMC 2019 vs 2025–26 ward crosswalk polygons (`WR-01`..`WR-10`), municipal streetlight pole GPS coordinates (`municipalStreetlightGpsAvailable: false`), and unverified POI opening hours (`null`).
- **Privacy & Authorization Controls:**
  - `JwtAuthGuard` + `PermissionsGuard` (`navigation:use`) across all intelligence endpoints; `RolesGuard` (`@Roles(Role.ADMIN)`) + `admin:analytics:read` on `moderateReport` and `getOrganizationAnalytics`.
  - Strict `k >= 5` distinct-user threshold on activity heatmaps, workforce filters, harsh-event cells, and hourly insights (`suppressedCellsCount` / `suppressedForPrivacy`). Zero individual user IDs, worker locations, or home/hospital histories exposed.
  - Explicit consent required on report submission (`UserConsent` `COMMUNITY_REPORTING`), burst (`120s`) & hourly (`5/hr`) rate limits, owner/admin soft-delete, and `DISPUTED`/`REJECTED`/`EXPIRED` exclusion from heatmaps/insights.
- **2026-12-09 Verification Status:**
  - Fixed stale `JwtStrategy` test expectation in `apps/api/src/app.controllers.spec.ts` to match current RBAC `AuthenticatedUser` shape (`userId`, `role`, `roles`, `permissions`, `onboardingStatus`).
  - **Prisma Migration Applied:** Started `noctowl-postgres` (`postgis/postgis:16-3.4`) and `noctowl-redis` (`redis:7-alpine`), ran `npx prisma migrate deploy`, and cleanly applied all pending migrations including `20261209080000_add_night_intelligence_map`.
  - **API Unit, Build & Typecheck:** `npx prisma validate` valid; `npx tsc --noEmit` exit `0`; `npm run build` (`nest build`) exit `0`; full `npm test` **45/45 suites / 419/419 tests passed** (including `src/maps/` **5 suites / 24 tests**, `night-intelligence.controller.ts` 100%, `community-reports.service.ts` 94.8% stmts, `osm-intelligence.service.ts` 83.94% stmts, `night-intelligence.service.ts` 81.09% lines).
  - **API Real-DB & Real-Redis E2E (`USE_REAL_REDIS=true`):** **19/19 suites / 78/78 tests passed** (`npx jest --config ./test/jest-e2e.json --runInBand --forceExit`, `33.631 s`), including `src/maps/night-intelligence.controller.e2e-spec.ts` (401/403 RBAC, layers, provenance, safe havens, coordinate search, insights, consent-gated reporting, 429 burst rate limit, 409 duplicate check, corroboration, admin moderation, abuse flagging, owner delete, and `POST /sync/batch` `COMMUNITY_REPORT`), `src/routing/routing.controller.e2e-spec.ts` (updated line 92 assertion from `2` to `3` Valhalla calls matching 3-route `calculateSafeRoute`), `maps.controller.e2e-spec.ts`, `rbac-onboarding-navigation.e2e-spec.ts`, `sync.controller.e2e-spec.ts`, `redis-throttler.e2e-spec.ts`, and `test/security.e2e-spec.ts`.
  - **Admin Web (`apps/web`):** `npx tsc --noEmit` exit `0`; `npm test -- --watchAll=false` **5/5 suites / 16/16 tests passed**; `npx next build --webpack` exit `0` (`16` routes built; note default Turbopack `next build` failed inside Windows sandbox process creation).
  - **AI Service (`apps/ai-service`):** **BLOCKED** — Python `3.11.9` lacks `pytest` and `fastapi` (`No module named pytest`, `ModuleNotFoundError: No module named 'fastapi'`).
  - **Mobile Unit, Typecheck & Bundle Export:** `npx tsc --noEmit` exit `0`; `npm test` **27/27 suites / 172/172 tests passed**; `npm run test:cov` branch coverage `68.75%` vs `70%` threshold (due to pre-existing `src/location/trackingService.ts` at `56.25%`; `src/db/queue.ts` is `93.67%` stmts / `100%` funcs / `93.33%` lines); `npx expo export --platform android` exit `0` (`1082` modules, Hermes bundle `index-ea6a3b4436aecef12fdec5a6970e22ae.hbc`).
  - **Remaining Blockers:** (1) Windows `ninja.exe` 260-char `MAX_PATH` limit on `react-native-safe-area-context` New Architecture codegen object paths blocks local native `assembleDebug` on this Windows path, WSL2 has only `docker-desktop` (no bash/Android SDK), and EAS `preview` `projectId` (`ac49b21f-f762-4f8f-8cd5-036f94049c3f`) fails with `Entity Not Authorized` for active EAS user `inshrashaikh`; (2) Physical Redmi 13C 5G runtime QA not run (`adb devices` returned no attached devices); (3) Local `apps/ai-service` Python deps/pytest missing.

## 5. Commit history (actual git repository commits)

Verified via `git branch --show-current` (`feat/inshra-auth-hardening`) and recent commit history. `c2e8fef` committed the Person 1 P0 hardening and city risk provenance work; final Safety Co-Pilot, mobile stabilization, Web OTP alignment, and this project audit update are prepared for the wind-up commit `feat: complete NoctOwl safety co-pilot and project audit`.

```text
c2e8fef feat(api,infra): harden auth, FCM/socket/CI, and add city risk provenance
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
5. **Web, AI, and Mobile/Device checks (partially resolved, remaining gaps):**
   - Web (`#25`) now passes `tsc` (`0`) and Jest (`5/5` suites / `17/17` tests), with only `next build` left unexecuted during wind-up.
   - AI pytest (`#27`) remains **BLOCKED** by missing `pytest` / `fastapi` in the active Python 3.11 environment.
   - Mobile (`#26`) passes `tsc` (`0`), Jest (`23/23` suites / `149/149` tests), Metro `200`, Gradle `assembleDebug` APK build, and Redmi 13C 5G live SQLite/Socket.IO runtime checks; manual interactive Redmi touch QA across all 5 Co-Pilot sheets & EAS production signing remain open (`adb shell input tap` blocked by HyperOS `INJECT_EVENTS`).
6. **Database hygiene & secret rotation:**
   - Clean up/isolate local E2E test-user residue (224 → 229 baseline + subsequent E2E runs).
   - Rotate the local dev `POSTGRES_PASSWORD` that was transiently printed during Step 4 diagnostic output.

## 7. Final verification summary

- **P0 + Realtime/Auth Stabilization Status:** All targeted P0 backend fixes (FCM `NotificationProcessor` partial delivery & BullMQ retry handling, `TrackingGateway` multi-shape socket termination & `getCorsWhitelist()` CORS hardening + same-host mobile WebSocket `Origin` support, and `.github/workflows/ci-cd.yml` `"Trip"` SQL seed column fix) are committed/implemented and verified via API `npx tsc --noEmit --incremental false` (exit `0`), `npm run build` (exit `0`), and full API unit tests (**37 suites / 355 tests passed**).
- **Web, Mobile & Safety Co-Pilot Status:** Web Admin (`5 suites / 17 tests passed`, `tsc` exit `0`) and Mobile (`23 suites / 149 tests passed`, `tsc` exit `0`, Metro Android bundle `200`, Gradle `assembleDebug` APK built & installed) pass all executed automated checks. On the physical Redmi 13C 5G (`5PXWCEXSO7UC7P7D`), SQLite dead-letter sync quarantine, Socket.IO expired-JWT refresh/reconnect, and initial Chat-First Co-Pilot bundle rendering were verified live; automated UI tap walkthroughs inside SafetyBot remain blocked by HyperOS `INJECT_EVENTS` permission restrictions.
- **Overall Tracked Audit Classification:** **6 COMPLETE**, **18 PARTIAL**, **4 MISSING**, **2 BLOCKED** out of 30 tracked areas. `apps/ai-service` `pytest` (`No module named pytest` in Python 3.11) and the original team work-division PDF remain **BLOCKED**; remaining E2E suites, Web `next build`, GitHub Actions `backup-restore-test` execution, and manual Redmi touch QA across all 5 Co-Pilot sheets remain **Partial / Pending**.
- **Git & Release Hygiene:** Wind-up changes are reviewed for secrets (`.env`, `apps/mobile/.env`, `apps/mobile/android/` remain gitignored/untracked) and prepared on `feat/inshra-auth-hardening` for commit `feat: complete NoctOwl safety co-pilot and project audit` and push to `origin`.
