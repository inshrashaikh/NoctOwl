# Technology Stack

**Analysis Date:** 2026-11-27

## Languages

**Primary:**

- TypeScript 5.x — all Node/React surfaces. API pins `typescript` `^5.7.0` in `apps/api/package.json`; web pins `^5` in `apps/web/package.json`; mobile pins `~6.0.3` in `apps/mobile/package.json`.
- Python 3.12 — AI risk service, declared by `infrastructure/docker/ai.Dockerfile` (`python:3.12-slim`) and CI `actions/setup-python` in `.github/workflows/ci-cd.yml`; dependencies in `apps/ai-service/requirements.txt`.
- SQL — schema and migrations in `apps/api/prisma/schema.prisma` and `apps/api/prisma/migrations/`; database bootstrap in `infrastructure/database/init.sql`.

**Secondary:**

- JavaScript (ES modules) — k6 load script `tests/load/api-smoke.js` and Nest/Next/Jest config files (`apps/api/jest.config.js`, `apps/web/jest.config.js`, `apps/mobile/jest.config.js`, `apps/web/next.config.ts`).
- Shell (`sh`/`bash`) — backup/restore and agent-sync scripts under `infrastructure/scripts/`, plus `start.sh`.
- YAML — Compose files (`docker-compose.yml`, `docker-compose.dev.yml`, `docker-compose.prod.yml`), GitHub Actions in `.github/workflows/`, and observability configs under `infrastructure/observability/`.

## Runtime

**Environment:**

- Node.js: production containers use `node:20-alpine` (`infrastructure/docker/api.Dockerfile`, `infrastructure/docker/web.Dockerfile`); CI uses Node 22 (`.github/workflows/ci-cd.yml`). API type definitions target Node 22 (`@types/node` `^22.0.0` in `apps/api/package.json`) and web targets Node 20 (`@types/node` `^20` in `apps/web/package.json`). Keep this version skew in mind when reproducing container-only behavior; CI is authoritative for checks.
- Python 3.12 for the AI service (`infrastructure/docker/ai.Dockerfile`, `.github/workflows/ci-cd.yml`).
- Docker Engine + Docker Compose v2 is the baseline runtime for the full stack (`README.md`). The base network `noctowl-net` is `internal: true`; `docker-compose.dev.yml` flips it to `false` and publishes ports for host/device access.
- Expo client runtime: `expo` `~58.0.26`, `react-native` `0.88.1`, `react` `19.3.0` in `apps/mobile/package.json`; builds and signing are handled by EAS (`apps/mobile/eas.json`).

**Package Manager:**

- npm with committed per-service `package-lock.json` files: `apps/api/package-lock.json`, `apps/web/package-lock.json`, `apps/mobile/package-lock.json`. There is no root workspace manifest; install per app (`npm ci` in CI).
- pip with `apps/ai-service/requirements.txt` (no lockfile detected).
- Bun is used only for the OpenCode CI image (`infrastructure/opencode/Dockerfile` uses `oven/bun:1` and `bun install -g`).

## Frameworks

**Core:**

- NestJS 11 + Prisma 7 + PostgreSQL/PostGIS — `apps/api/`; bootstrap in `apps/api/src/main.ts`, module graph in `apps/api/src/app.module.ts`, database access in `apps/api/src/prisma/prisma.service.ts`.
- Next.js 16.4.6 (App Router, `output: "standalone"`) + React 19.3.0 — `apps/web/`; config in `apps/web/next.config.ts`, routes under `apps/web/src/app/`.
- Expo SDK 58 + React Native 0.88.1 — `apps/mobile/`; current navigation uses `@react-navigation/native` and `@react-navigation/native-stack` from `apps/mobile/App.tsx`, with screens in `apps/mobile/src/screens/`.
- FastAPI (`>=0.115.0`) + Uvicorn (`>=0.32.0`) + Pydantic 2 — `apps/ai-service/`; app in `apps/ai-service/app/main.py`, routes in `apps/ai-service/app/routers/risk.py`, schemas in `apps/ai-service/app/schemas/risk.py`.

**Testing:**

- Jest 29 + ts-jest 29 — API unit tests; config `apps/api/jest.config.js`. E2E Jest config is `apps/api/test/jest-e2e.json`; Supertest 7 is used in `apps/api/test/utils/test-app.ts`.
- Jest 30 + ts-jest 29 + `jest-environment-jsdom` + Testing Library — web; config `apps/web/jest.config.js`, setup `apps/web/jest.setup.ts`.
- jest-expo 58 + Jest 30 — mobile; config `apps/mobile/jest.config.js`.
- pytest 8.3+ with pytest-cov — AI service, e.g. `apps/ai-service/tests/test_risk.py`.
- k6 — manual load smoke tests via `tests/load/api-smoke.js` and `.github/workflows/load-test.yml`.
- OWASP ZAP baseline — manual DAST workflow `.github/workflows/dast-scan.yml` with rules `.zap/rules.tsv`.

**Build/Dev:**

- Nest CLI 11 (`apps/api/package.json` scripts `build`, `start:dev`); Prisma CLI 7 (`apps/api/prisma7.config.ts`, `prisma:migrate`).
- Next.js build with Turbopack CSS via `@tailwindcss/turbopack` and Tailwind CSS 4.3.3 (`apps/web/next.config.ts`, `apps/web/package.json`).
- Expo CLI/EAS (`apps/mobile/package.json` scripts, `apps/mobile/eas.json`); continuous native generation (no committed `ios/`/`android/` directories).
- Multi-stage, non-root Dockerfiles: `infrastructure/docker/api.Dockerfile`, `infrastructure/docker/web.Dockerfile`, `infrastructure/docker/ai.Dockerfile`.
- GitHub Actions for build/test/scan/push/deploy in `.github/workflows/ci-cd.yml`; Dependabot in `.github/dependabot.yml`.

## Key Dependencies

**Critical:**

- `@prisma/client` / `prisma` `^7.0.0`, `@prisma/adapter-pg` `^7.0.0`, `pg` `^8.13.0` — Prisma 7 driver-adapter access to PostgreSQL; see `apps/api/src/prisma/prisma.service.ts` and `apps/api/prisma/schema.prisma`. PostGIS is enabled by `infrastructure/database/init.sql`.
- `ioredis` `^5.4.1`, `bullmq` `^6.7.10`, `@nestjs/bullmq` `^12.0.2` — OTP/refresh/session state, geofence state, sync dedupe, and the emergency notification worker (`apps/api/src/redis/redis.service.ts`, `apps/api/src/notifications/notification.processor.ts`).
- `@nestjs/jwt` `^11.0.0`, `@nestjs/passport` `^11.0.0`, `passport-jwt` `^4.0.1`, `bcrypt` `^5.1.1` — custom phone OTP login and token rotation in `apps/api/src/auth/auth.service.ts`.
- `class-validator` `^0.14.1`, `class-transformer` `^0.5.1`, `@nestjs/throttler` `^6.8.0`, `helmet`, `@nestjs/swagger` — global validation/rate limiting/security/docs configured in `apps/api/src/app.module.ts`, `apps/api/src/app.setup.ts`, and `apps/api/src/main.ts`.
- `@iwpnd/valhalla-ts` `^1.0.29` and `@turf/turf` `^7.4.0` — Valhalla routing client and geospatial polygon/distance math; see `apps/api/src/routing/routing.module.ts` and `apps/api/src/geofencing/geofencing.service.ts`.
- `@nestjs/axios` `^12.0.2` + `axios` `^1.21.1` — outbound HTTP to the AI service (`apps/api/src/ai/ai.service.ts`).
- `@nestjs/websockets` / `@nestjs/platform-socket.io` `^11.2.11` and `socket.io` `^4.8.4` — realtime `/tracking` namespace (`apps/api/src/realtime/tracking.gateway.ts`), consumed by `apps/mobile/src/realtime/socketClient.ts`.
- `firebase-admin` `^14.5.1` — Firebase Cloud Messaging in `apps/api/src/notifications/fcm.service.ts`.
- `@tanstack/react-query` `^5.108.4`, `@tanstack/react-table` `^8.21.3`, `recharts` `^3.11.1`, `lucide-react` `^1.80.0` — web data fetching, tables, and charts; hooks in `apps/web/src/hooks/`, charts in `apps/web/src/components/charts/`.
- `class-variance-authority` `^0.7.1`, `clsx` `^2.1.1`, `tailwind-merge` `^3.7.1` — shadcn-style UI primitives in `apps/web/src/components/ui/`; helpers in `apps/web/src/lib/utils.ts`. No Radix packages are declared; the primitives are local components.
- `expo-sqlite` `~58.0.18`, `expo-location` `~58.0.22`, `expo-task-manager` `~58.0.14`, `@react-native-community/netinfo` `12.0.1`, `@maplibre/maplibre-react-native` `^11.5.1`, `zustand` `^5.1.0` — offline queue, background location, connectivity, maps, and state in `apps/mobile/src/db/`, `apps/mobile/src/location/`, and `apps/mobile/src/store/`.
- `fastapi`, `uvicorn[standard]`, `pydantic>=2.9.0`, `numpy>=2.1.0`, `httpx>=0.27.0`, `prometheus-client>=0.21.0` — `apps/ai-service/requirements.txt`. The current risk engine in `apps/ai-service/app/services/risk_engine.py` is deterministic rule-based Python, not a trained ML model.

**Infrastructure:**

- PostgreSQL + PostGIS 16 (`postgis/postgis:16-3.4`) and Redis 7 (`redis:7-alpine`) — `docker-compose.yml`.
- MinIO (`cgr.dev/chainguard/minio:latest`), Valhalla (`ghcr.io/valhalla/valhalla:latest`) — `docker-compose.yml`; routing config `infrastructure/routing/valhalla.json`.
- Prometheus, Loki, Promtail, Grafana images — `docker-compose.yml` with configs in `infrastructure/observability/`.
- `postgres:16-alpine` backup container running `infrastructure/scripts/backup.sh` on a daily loop — `docker-compose.yml`.
- GHCR images `ghcr.io/<repo>/api`, `/web`, `/ai-service` — `.github/workflows/ci-cd.yml` and `docker-compose.prod.yml`.
- Trivy image scanning blocks `CRITICAL`/`HIGH` findings before push — `.github/workflows/ci-cd.yml`.

## Configuration

**Environment:**

- Environment variables are loaded by `@nestjs/config` (`ConfigModule.forRoot({ isGlobal: true })` in `apps/api/src/app.module.ts`) and read through `ConfigService` or `process.env`. The only committed template is `.env.example`; no `.env` file is present in the repository.
- Web build/runtime config: `NEXT_PUBLIC_API_URL` is baked at Docker build time via `ARG` in `infrastructure/docker/web.Dockerfile` and also provided at runtime in `docker-compose.yml`; Sentry DSNs via `SENTRY_DSN_WEB` / `NEXT_PUBLIC_SENTRY_DSN_WEB` in `apps/web/sentry.client.config.ts`, `apps/web/sentry.server.config.ts`, and `apps/web/sentry.edge.config.ts`.
- Mobile config: `EXPO_PUBLIC_API_URL` in `apps/mobile/src/api/client.ts`, `EXPO_PUBLIC_MAP_STYLE_URL` in `apps/mobile/src/screens/LiveMapScreen.tsx`, and `NOCTOWL_LAN_CLEARTEXT` in `apps/mobile/app.config.js`; EAS env/profile config in `apps/mobile/eas.json`.
- AI service config is a frozen dataclass in `apps/ai-service/app/config.py` (`AI_SERVICE_NAME`, `AI_SERVICE_VERSION`, `LOG_LEVEL`).
- Compose layering: base `docker-compose.yml` (internal network), `docker-compose.dev.yml` (host ports + external network), `docker-compose.prod.yml` (images from GHCR, restart policies, resource limits). Deploy all commands with both files as shown in `README.md`.

**Build:**

- TypeScript strict mode is enabled in `apps/api/tsconfig.json`, `apps/web/tsconfig.json`, and `apps/mobile/tsconfig.json`; API targets ES2023/CommonJS, web uses bundler resolution with `@/*` → `./src/*`.
- Prisma schema/config: `apps/api/prisma/schema.prisma`, `apps/api/prisma7.config.ts`, migrations under `apps/api/prisma/migrations/`. Generate with `npm run prisma:generate`; create schema changes with `npm run prisma:migrate` (`apps/api/package.json`). Never edit an applied migration.
- Nest build output: `dist/` (`apps/api/nest-cli.json`, `apps/api/tsconfig.build.json`). Web standalone output: `.next/standalone` (`apps/web/next.config.ts`).
- Test configs: `apps/api/jest.config.js`, `apps/api/test/jest-e2e.json`, `apps/web/jest.config.js`, `apps/mobile/jest.config.js`; AI tests use pytest defaults with `apps/ai-service/tests/conftest.py`.
- Formatter/LSP config in `opencode.json`: Prettier for TS/JS/JSON/MD, `ruff` for Python, Prisma 7 CLI via `npm --prefix apps/api exec -- prisma format`. Automatic formatting is handled by the agent tooling; do not run formatters manually after edits.

## Platform Requirements

**Development:**

- Docker + Compose v2 for the full stack, Node 22 for CI parity, Python 3.12 for the AI service, npm for per-service installs (`README.md`, `.github/workflows/ci-cd.yml`).
- Local endpoints after `docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build`: API `http://localhost:3000`, web `http://localhost:3002`, AI `http://localhost:8000`, Valhalla `http://localhost:8002`, Grafana `http://localhost:3001`, Prometheus `http://localhost:9090`, Loki `http://localhost:3100` (`README.md`, `docker-compose.dev.yml`).
- Valhalla tiles must be provisioned under `infrastructure/routing/` before real routing works (`README.md`, `infrastructure/routing/valhalla.json`).
- Mobile development uses `npx expo start`/`npx expo run:*` and EAS for device builds; Android cleartext for LAN preview is opt-in via `NOCTOWL_LAN_CLEARTEXT` (`apps/mobile/app.config.js`, `apps/mobile/eas.json`).

**Production:**

- Single VM running Docker + Compose v2, with files deployed to `/opt/noctowl/` and a populated gitignored `.env`; CI deploys via SSH (`README.md`, `.github/workflows/ci-cd.yml`).
- Base compose network is internal; expose only the intended edge with an external proxy/load balancer. `infrastructure/nginx/nginx.conf` is an M0 placeholder that returns 503, not the active production edge.
- Mobile releases go through EAS build/submit (`apps/mobile/eas.json`); Web/API/AI images are pulled from GHCR (`docker-compose.prod.yml`).
- Service resource limits are declared in `docker-compose.prod.yml` (e.g. Valhalla 2 CPU / 4 GB, API 1 CPU / 1 GB).

---

_Stack analysis: 2026-11-27_
