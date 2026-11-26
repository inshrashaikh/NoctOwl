# External Integrations

**Analysis Date:** 2026-11-27

## APIs & External Services

**Routing (Valhalla):**

- Self-hosted Valhalla routing engine — route and ETA calculation for trips.
  - Client: `@iwpnd/valhalla-ts` (`Valhalla`) constructed in `apps/api/src/routing/routing.module.ts`; `VALHALLA_CLIENT` injection token in `apps/api/src/routing/routing.service.ts`.
  - Endpoint/config: `VALHALLA_URL` (default `http://valhalla:8002` in `apps/api/src/routing/routing.module.ts` and `docker-compose.yml`).
  - Auth: none (internal Docker network).
  - Tiles/config: `infrastructure/routing/valhalla.json`, mounted into the `valhalla` service by `docker-compose.yml`; health check at `/status`.
  - Cache: trimmed route JSON in the Prisma `RouteCache` table, TTL 1 hour (`apps/api/src/routing/routing.service.ts`).

**AI risk scoring (internal FastAPI):**

- Nest API calls the FastAPI risk service for trip/segment assessments.
  - Endpoint: `POST {AI_SERVICE_URL}/risk/assess`, 5-second timeout (`apps/api/src/ai/ai.service.ts`).
  - Payload mapping: camelCase API fields → snake_case Python fields (`speed_kmh`, `road_type`, `is_night`); response `risk_score` + `factors` mapped back and persisted as `RiskAssessment` via Prisma.
  - Auth: none documented; service runs on the internal network (`docker-compose.yml`).
  - Service implementation: `apps/ai-service/app/main.py`, `apps/ai-service/app/routers/risk.py`, `apps/ai-service/app/services/risk_engine.py` (deterministic rules, not an external ML provider).
  - Failure behavior: any HTTP/transport error becomes `ServiceUnavailableException` (`apps/api/src/ai/ai.service.ts`).

**Push notifications (Firebase Cloud Messaging):**

- Emergency notifications are queued in BullMQ and delivered via Firebase Admin Messaging.
  - SDK/Client: `firebase-admin/app` and `firebase-admin/messaging` in `apps/api/src/notifications/fcm.service.ts`.
  - Auth: service account JSON in `FCM_SERVICE_ACCOUNT_JSON` (see `.env.example`); initialized with `cert(...)` at module init. Missing/malformed config disables push and marks notifications FAILED rather than crashing (`apps/api/src/notifications/fcm.service.ts`, `apps/api/src/notifications/notification.processor.ts`).
  - Device tokens: stored on `EmergencyContact.fcmToken` in `apps/api/prisma/schema.prisma`; tokens are collected by priority in the worker.
  - Queue: `emergency-notifications` (`apps/api/src/notifications/notification.service.ts`), backed by Redis/BullMQ (`apps/api/src/app.module.ts`).

**Map tiles (OpenFreeMap):**

- Mobile map style is loaded by MapLibre React Native.
  - Client: `@maplibre/maplibre-react-native` in `apps/mobile/src/screens/LiveMapScreen.tsx`.
  - Endpoint/config: `EXPO_PUBLIC_MAP_STYLE_URL`, default `https://tiles.openfreemap.org/styles/liberty` (`apps/mobile/src/screens/LiveMapScreen.tsx`).
  - Auth: none.

**Realtime client transport (Socket.IO):**

- Mobile connects to the API `/tracking` namespace with JWT handshake auth and joins per-trip rooms.
  - Server: `apps/api/src/realtime/tracking.gateway.ts`; events `trip:join`, `trip:leave`, `trip:location`, `trip:geofence`.
  - Client: `apps/mobile/src/realtime/socketClient.ts` (`socket.io-client`, websocket-only transport, reconnection enabled).
  - Auth: same `JWT_SECRET`-signed access token used by HTTP (`apps/api/src/realtime/tracking.gateway.ts`, `apps/api/src/auth/auth.service.ts`).

**Developer tooling / AI-assisted CI:**

- Headless OpenCode in GitHub Actions uses OpenRouter with a Claude model for PR review and on-demand test generation.
  - Config: `.github/workflows/opencode-review.yml`, `.github/workflows/opencode-tests.yml`, image `infrastructure/opencode/Dockerfile`.
  - Auth: `OPENROUTER_API_KEY` GitHub repository secret; default local model config in `opencode.json`.
- Optional knowledge base MCP (`lancedb-mcp` with an OpenAI-compatible embedding endpoint, e.g. Ollama `nomic-embed-text`) is documented in `AGENTS.md`; it is not configured in `opencode.json`, so `kb_*` tools are not assumed available.

## Data Storage

**Databases:**

- PostgreSQL 16 + PostGIS — `postgis/postgis:16-3.4` in `docker-compose.yml`; extension created by `infrastructure/database/init.sql`.
  - Connection: `DATABASE_URL` (`apps/api/src/prisma/prisma.service.ts`, `apps/api/prisma7.config.ts`, `.env.example`).
  - Client: Prisma 7 `PrismaClient` with `PrismaPg` adapter over a `pg.Pool`; schema `apps/api/prisma/schema.prisma`, migrations `apps/api/prisma/migrations/`.
  - Use: users, contacts, trips, locations, safe zones, geofence events, notifications, risk assessments, route cache. Geofence math uses `@turf/turf` (`apps/api/src/geofencing/geofencing.service.ts`) rather than relying on PostGIS queries.

- Redis 7 — `redis:7-alpine` with AOF enabled in `docker-compose.yml`.
  - Connection: `REDIS_URL`, or `REDIS_HOST` + `REDIS_PORT`; parsing logic in `apps/api/src/app.module.ts` and `apps/api/src/redis/redis.service.ts`.
  - Client: `ioredis` (`apps/api/src/redis/redis.service.ts`) and BullMQ (`apps/api/src/app.module.ts`).
  - Keys/uses: `otp:<phone>` (5-minute OTP), `refresh:<userId>` (hashed refresh token, 7 days) in `apps/api/src/auth/auth.service.ts`; geofence enter/exit state (24-hour TTL) in `apps/api/src/geofencing/geofencing.service.ts`; sync dedupe (7 days) in `apps/api/src/sync/sync.service.ts`; BullMQ queue state.

- Mobile local SQLite — `expo-sqlite`.
  - Files: `apps/mobile/src/db/schema.ts`, `apps/mobile/src/db/migrations.ts`, `apps/mobile/src/db/queue.ts`.
  - Use: offline durable queue and cached auth/trip state; drained by `apps/mobile/src/sync/syncEngine.ts` and `apps/mobile/src/sync/syncScheduler.ts`. Connectivity via `@react-native-community/netinfo`.

**File Storage:**

- MinIO (S3-compatible) is the only object store and is used for database backup artifacts, not application uploads.
  - Service: `minio` in `docker-compose.yml`; CLI upload via `mc`/`mcli` in `infrastructure/scripts/backup.sh`.
  - Connection: `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY`, `BACKUP_S3_SECRET_KEY`, `BACKUP_RETENTION_DAYS` (`docker-compose.yml`, `.env.example`).
  - No application file-upload or signed-URL flow is present.

**Caching:**

- Redis: OTP/refresh sessions, geofence state, sync dedupe (`apps/api/src/redis/redis.service.ts`, `apps/api/src/geofencing/geofencing.service.ts`, `apps/api/src/sync/sync.service.ts`).
- PostgreSQL-backed route cache for Valhalla responses (`apps/api/src/routing/routing.service.ts`).
- Client-side TanStack Query cache in the web app (`apps/web/src/components/providers.tsx`) and Zustand stores in the mobile app (`apps/mobile/src/store/`). No Memcached/other cache service is present.

## Authentication & Identity

**Auth Provider:**

- Custom — no external identity provider (no OAuth/OIDC/SAML integration detected).
  - Implementation: phone OTP request/verify and JWT access/refresh rotation in `apps/api/src/auth/auth.service.ts`; endpoints in `apps/api/src/auth/auth.controller.ts`.
  - Storage: OTP and refresh session in Redis; users in PostgreSQL (`apps/api/prisma/schema.prisma`). Access token TTL 15m, refresh TTL 7d; refresh tokens are SHA-256 pre-hashed then bcrypt-hashed before storage.
  - Guards: `JwtAuthGuard` (`apps/api/src/auth/guards/jwt-auth.guard.ts`), JWT strategy (`apps/api/src/auth/strategies/jwt.strategy.ts`), role guard/decorator (`apps/api/src/common/guards/roles.guard.ts`, `apps/api/src/common/decorators/roles.decorator.ts`).
  - Consumers: web stores tokens in `localStorage` via `apps/web/src/lib/api.ts`; mobile stores them via `apps/mobile/src/store/authStore.ts` with axios interceptor refresh in `apps/mobile/src/api/client.ts`.
  - OTP delivery provider: not detected. `requestOtp` stores the code in Redis and returns only a `requestId`; no SMS/e-mail gateway is wired in `apps/api/src/auth/auth.service.ts` or `apps/api/src/auth/auth.controller.ts`. Never expose OTP values in production responses.

## Monitoring & Observability

**Error Tracking:**

- Sentry 11 — API: `@sentry/node` + `@sentry/nestjs` in `apps/api/src/instrument.ts` and `apps/api/src/app.module.ts`, DSN `SENTRY_DSN_API`, 10% trace sampling, `/health` events filtered.
- Sentry 11 — web: `@sentry/nextjs` in `apps/web/sentry.client.config.ts`, `apps/web/sentry.server.config.ts`, `apps/web/sentry.edge.config.ts`, wired by `apps/web/src/instrumentation.ts` and `withSentryConfig` in `apps/web/next.config.ts`; DSNs `NEXT_PUBLIC_SENTRY_DSN_WEB` (client) and `SENTRY_DSN_WEB` (server/edge).

**Tracing:**

- OpenTelemetry Node SDK with auto-instrumentation and OTLP HTTP exporter in `apps/api/src/otel.ts`; `OTEL_EXPORTER_OTLP_ENDPOINT` sets the collector URL, `OTEL_ENABLED=false` disables it, and tests skip it via `NODE_ENV=test`. Trace IDs are injected into logs in `apps/api/src/logger/winston.logger.ts`.

**Metrics:**

- API: `prom-client` registry with `noctowl_*` HTTP, BullMQ, and emergency-notification metrics (`apps/api/src/metrics/metrics.service.ts`), exposed through `apps/api/src/metrics/metrics.controller.ts` and scraped by `infrastructure/observability/prometheus.yml`.
- AI service: `prometheus-client` counters/histograms in `apps/ai-service/app/metrics.py`, served at `/metrics` (`apps/ai-service/app/main.py`).
- Prometheus, Grafana, datasource and dashboard provisioning in `infrastructure/observability/`; local ports in `docker-compose.dev.yml`.

**Logs:**

- API: Winston JSON logs to console plus `winston-loki` transport at `LOKI_URL` (default `http://loki:3100`) in `apps/api/src/logger/winston.logger.ts`; logs include service and OpenTelemetry trace ID.
- Loki + Promtail: `infrastructure/observability/loki.yml` (filesystem storage, 168h retention) and `infrastructure/observability/promtail.yml` (Docker container logs and `/var/log/*.log`).
- Mobile/web client logging uses `console` (e.g. `apps/mobile/src/api/client.ts`); no client log shipper is configured.

## CI/CD & Deployment

**Hosting:**

- Self-hosted single VM with Docker Compose (`docker-compose.yml` + `docker-compose.prod.yml`), deployed to `/opt/noctowl/`; no cloud PaaS is configured. Images come from GHCR (`docker-compose.prod.yml`).
- `infrastructure/nginx/nginx.conf` is a placeholder returning 503; it is not an active reverse proxy.

**CI Pipeline:**

- GitHub Actions `.github/workflows/ci-cd.yml`: Node 22 + Python 3.12 setup, API install/build/unit tests, web typecheck/lint/tests, AI pytest, backup/restore verification, Trivy image scan, GHCR push, then SSH/scp deploy on `main` pushes.
- Deploy secrets: `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, `GITHUB_TOKEN` (`.github/workflows/ci-cd.yml`, `README.md`).
- Ancillary workflows: ZAP DAST (`.github/workflows/dast-scan.yml`), k6 smoke load test (`.github/workflows/load-test.yml`), OpenCode PR review and test generation (`.github/workflows/opencode-review.yml`, `.github/workflows/opencode-tests.yml`).
- Dependency updates: npm/pip/docker/github-actions via `.github/dependabot.yml`.
- Mobile delivery: EAS build profiles `development`, `preview`, `production` in `apps/mobile/eas.json` with project ID in `apps/mobile/app.json`.

## Environment Configuration

**Required env vars:**

- Database/cache: `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `DATABASE_URL`, `REDIS_URL`, `REDIS_HOST`, `REDIS_PORT` (`docker-compose.yml`, `.env.example`).
- API/security: `PORT`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `WEB_ORIGIN`, `CORS_ORIGINS`, optional `THROTTLE_LIMIT`, `BULLMQ_PREFIX`, `LOG_LEVEL`, `LOG_IN_TEST`, `OTEL_ENABLED`, `USE_REAL_REDIS` (tests) (`apps/api/src/app.module.ts`, `apps/api/src/logger/winston.logger.ts`, `apps/api/test/utils/test-app.ts`).
- Service URLs: `VALHALLA_URL`, `AI_SERVICE_URL`, `LOKI_URL` (`docker-compose.yml`, `apps/api/src/realtime/tracking.gateway.ts`, `apps/api/src/logger/winston.logger.ts`).
- Push/object storage: `FCM_SERVICE_ACCOUNT_JSON`, `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, `MINIO_BUCKET`, `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY`, `BACKUP_S3_SECRET_KEY`, `BACKUP_RETENTION_DAYS` (`.env.example`, `docker-compose.yml`).
- Observability: `SENTRY_DSN_API`, `SENTRY_DSN_WEB`, `NEXT_PUBLIC_SENTRY_DSN_WEB`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `GF_SECURITY_ADMIN_PASSWORD` (`.env.example`, `docker-compose.yml`).
- Clients: `NEXT_PUBLIC_API_URL` (`apps/web/src/lib/api.ts`), `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_MAP_STYLE_URL`, `NOCTOWL_LAN_CLEARTEXT` (`apps/mobile/src/api/client.ts`, `apps/mobile/src/screens/LiveMapScreen.tsx`, `apps/mobile/app.config.js`).
- Deploy/release: `GITHUB_REPOSITORY`, `TAG` (`.env.example`, `docker-compose.prod.yml`), plus GitHub-only secrets listed above and `OPENROUTER_API_KEY`.

**Secrets location:**

- Committed template: `.env.example` only; no `.env` file is present in the repository. Local/production secrets belong in gitignored `.env` files (`README.md`).
- CI/deploy secrets live in GitHub Actions repository secrets; EAS preview env values are in `apps/mobile/eas.json` (non-secret URLs/flags only).
- FCM service account JSON must be supplied only through `FCM_SERVICE_ACCOUNT_JSON`; never commit a service-account file or its contents.

## Webhooks & Callbacks

**Incoming:**

- None. No HTTP webhook receiver endpoints are registered in `apps/api/src/` (the API exposes REST controllers, Swagger at `/api-docs`, Socket.IO at `/tracking`, and `/health` / `/metrics`).

**Outgoing:**

- FCM push delivery via Firebase Admin Messaging (`apps/api/src/notifications/fcm.service.ts`) — provider push, not a webhook.
- API → AI service `POST /risk/assess` (`apps/api/src/ai/ai.service.ts`) and API → Valhalla route requests (`apps/api/src/routing/routing.service.ts`).
- OTLP trace export (`apps/api/src/otel.ts`), Loki log push (`apps/api/src/logger/winston.logger.ts`, `apps/api/src/app.module.ts`), Sentry event submission (`apps/api/src/instrument.ts`, `apps/web/src/instrumentation.ts`), and `mc` backup upload to MinIO/S3 (`infrastructure/scripts/backup.sh`).
- Browser/mobile clients receive Socket.IO room events (`apps/api/src/realtime/tracking.gateway.ts`); these are push events to clients, not server-to-server callbacks.

---

_Integration audit: 2026-11-27_
