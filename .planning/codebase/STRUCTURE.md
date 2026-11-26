# Codebase Structure

**Analysis Date:** 2026-11-27

## Directory Layout

```text
NoctOwl/
├── apps/                          # Four independently buildable applications
│   ├── api/                       # NestJS 11 core API, Prisma 7 schema + migrations
│   │   ├── prisma/                # schema.prisma, migrations/, prisma7.config.ts
│   │   ├── src/                   # Bootstrap + feature slices + infrastructure adapters
│   │   │   ├── admin/             # Admin analytics/trips/users (controller+service+dto)
│   │   │   ├── ai/                # AI proxy to FastAPI
│   │   │   ├── auth/              # OTP/JWT, guards/, strategies/, dto/
│   │   │   ├── common/            # decorators/, filters/, guards/
│   │   │   ├── geofencing/        # Safe zones, Turf geometry, geofence events
│   │   │   ├── health/            # /health
│   │   │   ├── logger/            # Winston + Loki logger
│   │   │   ├── maps/              # Trip trail & markers
│   │   │   ├── metrics/           # Prometheus controller/middleware/service (global)
│   │   │   ├── notifications/     # FCM, BullMQ queue producer/worker, dto/
│   │   │   ├── prisma/            # Global PrismaService/Module
│   │   │   ├── realtime/          # Socket.IO /tracking gateway
│   │   │   ├── redis/             # Global ioredis wrapper
│   │   │   ├── routing/           # Valhalla client token + route cache
│   │   │   ├── sync/              # Offline batch ingestion and dedupe
│   │   │   ├── tracking/          # Location ingest & reads
│   │   │   ├── trips/             # Trip lifecycle
│   │   │   └── users/             # Profile & emergency contacts
│   │   └── test/                  # E2E config, security.e2e-spec.ts, utils/test-app.ts
│   ├── web/                       # Next.js 16 App Router admin console
│   │   └── src/
│   │       ├── app/               # Route tree (route groups in parentheses)
│   │       │   ├── (auth)/login/  # Login screen
│   │       │   ├── (dashboard)/   # Guarded shell + dashboard/trips/users/analytics
│   │       │   └── api/health/    # Web health Route Handler
│   │       ├── components/        # charts/, layout/, ui/ (shadcn-style), shared
│   │       ├── hooks/             # TanStack Query hooks (use-*.ts)
│   │       ├── lib/               # api.ts, query-keys.ts, utils.ts (+ specs)
│   │       └── types/             # admin.ts view models
│   ├── ai-service/                # FastAPI deterministic risk engine
│   │   ├── app/
│   │   │   ├── routers/           # risk.py (POST /risk/assess)
│   │   │   ├── schemas/           # Pydantic request/response models
│   │   │   ├── services/          # risk_engine.py
│   │   │   ├── config.py          # Settings
│   │   │   └── metrics.py         # Prometheus registry/metrics endpoint
│   │   └── tests/                 # pytest tests (test_*.py)
│   └── mobile/                    # Expo ~58 / React Native client
│       ├── App.tsx                # Navigation root, socket + scheduler wiring
│       ├── index.ts               # Expo entry registration
│       ├── app.config.js, app.json, eas.json
│       └── src/
│           ├── api/               # Axios client + auth/trips/tracking/geofencing calls
│           ├── components/        # Shared presentational components
│           ├── db/                # SQLite schema, migrations, offline queue
│           ├── location/          # Permissions + background location task
│           ├── realtime/          # Socket.IO client singleton
│           ├── screens/           # Login, trip list/detail, live map, contacts
│           ├── store/             # Zustand auth/trip stores
│           └── sync/              # Sync engine + scheduler
├── infrastructure/
│   ├── database/init.sql          # PostgreSQL init script
│   ├── docker/                    # api.Dockerfile, web.Dockerfile, ai.Dockerfile
│   ├── nginx/nginx.conf           # Reverse proxy config (not wired in Compose)
│   ├── observability/             # Prometheus, Loki, Promtail, Grafana provisioning
│   ├── opencode/Dockerfile        # CI OpenCode image
│   ├── routing/valhalla.json      # Valhalla tile config
│   └── scripts/                   # backup.sh, restore.sh, test-restore.sh, sync-agents.sh
├── docs/
│   ├── architecture/multi-region.md
│   ├── migration/managed-services.md
│   └── runbooks/                  # backup-restore, incident-response, production-checklist, opencode-ci
├── tests/load/                    # k6 smoke/stress/tracking scripts + results/
├── .github/workflows/             # ci-cd, dast-scan, load-test, opencode-review, opencode-tests
├── .opencode/                     # agents/, commands/, skills/, tools/, plugins/
├── .planning/codebase/            # GSD codebase analysis documents
├── docker-compose.yml             # Base stack (internal network)
├── docker-compose.dev.yml         # Host port publishing override
├── docker-compose.prod.yml        # GHCR images + resource limits
├── AGENTS.md                      # Cross-tool project rules
└── README.md                      # Setup, ports, CI/CD and operations overview
```

Excluded from exploration: `node_modules/`, `.git/`, `.next/`, `__pycache__/`, lockfiles (present in `apps/api/` and `apps/web/`), and `.env*` contents.

## Directory Purposes

**`apps/api/`:**

- Purpose: Single deployable NestJS HTTP/WebSocket service.
- Contains: Application source, Prisma schema/migrations, Jest configs, E2E harness.
- Key files: `apps/api/src/main.ts`, `apps/api/src/app.module.ts`, `apps/api/prisma/schema.prisma`, `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/jest.config.js`, `apps/api/test/jest-e2e.json`.

**`apps/api/src/`:**

- Purpose: Vertical feature slices plus shared infrastructure.
- Contains: `<feature>.module.ts`, `<feature>.controller.ts`, `<feature>.service.ts`, `dto/`, co-located `*.spec.ts` and `*.e2e-spec.ts`.
- Key files: `apps/api/src/app.setup.ts` (Helmet/CORS/body limits), `apps/api/src/common/filters/all-exceptions.filter.ts`, `apps/api/src/prisma/prisma.service.ts`.

**`apps/api/prisma/`:**

- Purpose: Database schema and immutable applied migrations.
- Contains: `schema.prisma`, timestamped migration folders (`20261124000000_init`, `20261124200119_m4_geofencing`, `20261125000000_m2_tracking_routing`, `20261125000100_m3_notifications_risk`, `20261125060841_m5_user_active`), `prisma7.config.ts`, `migration_lock.toml`.
- Never edit an applied migration; generate a new one via `npx prisma migrate dev` from `apps/api/`.

**`apps/web/`:**

- Purpose: Admin/operations console, not the traveler-facing app.
- Contains: App Router pages, TanStack Query hooks, reusable UI primitives, Sentry configs.
- Key files: `apps/web/src/app/(dashboard)/layout.tsx`, `apps/web/src/lib/api.ts`, `apps/web/src/lib/query-keys.ts`, `apps/web/src/types/admin.ts`, `apps/web/next.config.ts`, `apps/web/eslint.config.mjs`.

**`apps/ai-service/`:**

- Purpose: Stateless FastAPI scoring service; no database access.
- Contains: `app/main.py`, `app/routers/risk.py`, `app/schemas/risk.py`, `app/services/risk_engine.py`, `app/metrics.py`, `tests/`.
- Key files: `apps/ai-service/requirements.txt`, `apps/ai-service/Dockerfile`, `apps/ai-service/README.md`.

**`apps/mobile/`:**

- Purpose: Offline-first traveler client with background location and live map.
- Contains: Navigation root, screens, SQLite queue, sync engine, Zustand stores, socket client.
- Key files: `apps/mobile/App.tsx`, `apps/mobile/src/db/schema.ts`, `apps/mobile/src/db/queue.ts`, `apps/mobile/src/sync/syncEngine.ts`, `apps/mobile/src/location/trackingService.ts`, `apps/mobile/jest.config.js`.

**`infrastructure/`:**

- Purpose: Container images, infra configs, observability definitions, backup tooling.
- Contains: `docker/`, `observability/`, `scripts/`, `database/`, `routing/`, `nginx/`, `opencode/`.
- Key files: `infrastructure/docker/api.Dockerfile`, `infrastructure/observability/prometheus.yml`, `infrastructure/scripts/backup.sh`.

**`docs/`:**

- Purpose: Human-facing architecture decisions, migration notes, operational runbooks.
- Key files: `docs/architecture/multi-region.md`, `docs/runbooks/backup-restore.md`, `docs/runbooks/production-checklist.md`.

**`tests/load/`:**

- Purpose: k6 load scenarios outside application test suites.
- Key files: `tests/load/api-smoke.js`, `tests/load/api-stress.js`, `tests/load/tracking-load.js`, `tests/load/README.md`.

**`.opencode/`:**

- Purpose: Tool-specific agent/command/skill definitions and custom tools.
- Key files: `.opencode/agents/orchestrator.md`, `.opencode/tools/noctowl_test.ts`, `.opencode/skills/noctowl-test-suite/SKILL.md`.
- Antigravity mirror is described in `AGENTS.md` via `.agents/`; that directory is absent in this checkout.

## Key File Locations

**Entry Points:**

- `apps/api/src/main.ts`: Nest bootstrap, Swagger, port binding.
- `apps/ai-service/app/main.py`: FastAPI app and route registration.
- `apps/web/src/app/layout.tsx` + `apps/web/src/app/(dashboard)/layout.tsx`: root and guarded admin shells.
- `apps/mobile/index.ts` + `apps/mobile/App.tsx`: Expo registration and navigation root.

**Configuration:**

- `docker-compose.yml`, `docker-compose.dev.yml`, `docker-compose.prod.yml`: service topology and overrides.
- `.env.example`: environment template (no secrets); real `.env` is gitignored and must not be read into docs.
- `apps/api/tsconfig.json` (strict, CommonJS, `outDir: ./dist`), `apps/web/tsconfig.json` (strict, `@/*` → `./src/*`), `apps/mobile/tsconfig.json` (extends `expo/tsconfig.base`).
- `apps/api/prisma/prisma7.config.ts`, `apps/web/next.config.ts`, `apps/mobile/app.config.js`, `opencode.json`.

**Core Logic:**

- `apps/api/src/app.module.ts`: module registry and global providers.
- `apps/api/src/sync/sync.service.ts`: offline action dispatcher/idempotency.
- `apps/api/src/geofencing/geofencing.service.ts`: safe-zone rules and EXIT alerts.
- `apps/api/src/notifications/notification.processor.ts`: FCM delivery worker.
- `apps/api/src/routing/routing.service.ts`: Valhalla route caching.
- `apps/ai-service/app/services/risk_engine.py`: risk formula.

**Testing:**

- `apps/api/jest.config.js`, `apps/api/test/jest-e2e.json`, `apps/api/test/utils/test-app.ts`.
- `apps/web/jest.config.js`, `apps/web/jest.setup.ts`.
- `apps/mobile/jest.config.js`.
- `apps/ai-service/tests/conftest.py`, `apps/ai-service/tests/test_risk.py`, `apps/ai-service/tests/test_metrics.py`.
- `tests/load/` for k6 scripts.

## Naming Conventions

**Files:**

- API: `kebab-case.ts` with role suffixes — `trips.service.ts`, `tracking.controller.ts`, `jwt-auth.guard.ts`, `create-trip.dto.ts`, `all-exceptions.filter.ts`; tests are co-located as `*.spec.ts` (unit) or `*.e2e-spec.ts` (HTTP).
- Web: `kebab-case.tsx/ts` — `use-admin-users.ts`, `query-keys.ts`, `data-table.tsx`; Next.js pages are always `page.tsx`, layouts `layout.tsx`, route handler `route.ts`.
- Mobile: `kebab-case.ts` for logic (`syncEngine.ts` and `socketClient.ts` are camelCase exceptions), PascalCase for screens and components (`TripDetailScreen.tsx`, `StatusBadge.tsx`).
- AI service: `snake_case.py` modules — `risk_engine.py`, `test_metrics.py`; packages include `__init__.py`.
- Infrastructure: `kebab-case` scripts and configs (`test-restore.sh`, `promtail.yml`); Dockerfiles are named `<service>.Dockerfile` under `infrastructure/docker/`.

**Directories:**

- API features: lowercase singular (`auth/`, `trips/`, `geofencing/`) with `dto/` subfolder.
- Web routes: lowercase (`dashboard/`, `trips/`, `analytics/`); route groups use parentheses (`(auth)`, `(dashboard)`); dynamic segments use brackets (`[id]`).
- Web components: lowercase category folders (`ui/`, `layout/`, `charts/`).
- Mobile: lowercase capability folders (`api/`, `db/`, `location/`, `realtime/`, `screens/`, `store/`, `sync/`).
- Python: lowercase package folders (`app/routers/`, `app/schemas/`, `app/services/`, `tests/`).

## Where to Add New Code

**New API Feature (e.g. `reports`):**

- Module/service/controller: `apps/api/src/reports/reports.module.ts`, `reports.service.ts`, `reports.controller.ts`.
- DTOs: `apps/api/src/reports/dto/`.
- Guards/decorators: reuse `apps/api/src/common/` and `apps/api/src/auth/guards/`.
- Register the module in `apps/api/src/app.module.ts` imports array.
- Unit tests: `apps/api/src/reports/reports.service.spec.ts`; HTTP tests: `apps/api/src/reports/reports.controller.e2e-spec.ts` (use `apps/api/test/utils/test-app.ts`).
- Database changes: edit `apps/api/prisma/schema.prisma` and generate a migration in `apps/api/prisma/migrations/`; never hand-edit an applied migration.

**New Admin Web Page:**

- Route: `apps/web/src/app/(dashboard)/<feature>/page.tsx`; nested detail route: `apps/web/src/app/(dashboard)/<feature>/[id]/page.tsx`.
- Data access: add methods to `apps/web/src/lib/api.ts` and query keys to `apps/web/src/lib/query-keys.ts`.
- Hooks: `apps/web/src/hooks/use-<feature>.ts` with `useQuery`/`useMutation`.
- Types: extend `apps/web/src/types/admin.ts` (keep field names aligned with API responses).
- UI primitives: `apps/web/src/components/ui/`; composed widgets: `apps/web/src/components/`.
- Tests: co-locate `*.spec.tsx` next to hooks/components.

**New Mobile Screen:**

- Implementation: `apps/mobile/src/screens/<Name>Screen.tsx`, registered in `apps/mobile/App.tsx` `RootStackParamList` and `<Stack.Navigator>`.
- API calls: add to `apps/mobile/src/api/`; shared state: `apps/mobile/src/store/`; offline actions: extend `OfflineActionType` in `apps/mobile/src/db/queue.ts` and `SyncActionType` in `apps/api/src/sync/dto/sync-batch.dto.ts` together.
- Tests: `apps/mobile/src/<area>/<name>.spec.ts`.

**New AI Endpoint / Rule:**

- Route: `apps/ai-service/app/routers/<feature>.py`, registered with prefix in `apps/ai-service/app/main.py`.
- Schema: `apps/ai-service/app/schemas/<feature>.py`; logic: `apps/ai-service/app/services/<feature>_engine.py`; tests: `apps/ai-service/tests/test_<feature>.py`.

**New Infrastructure Service:**

- Compose service in `docker-compose.yml`; expose ports only in `docker-compose.dev.yml`; add image/resources in `docker-compose.prod.yml`.
- Dockerfile in `infrastructure/docker/<service>.Dockerfile`; CI build matrix in `.github/workflows/ci-cd.yml`.
- Observability config in `infrastructure/observability/`; Grafana dashboards in `infrastructure/observability/grafana/dashboards/`.

**Utilities:**

- API shared helpers/decorators/filters: `apps/api/src/common/`.
- Web shared helpers: `apps/web/src/lib/utils.ts`; mobile database helpers: `apps/mobile/src/db/queue.ts`.
- Cross-app duplication is currently avoided by keeping shared contracts small; there is no root `packages/` workspace.

## Special Directories

**`.planning/codebase/`:**

- Purpose: GSD-generated architecture/stack/conventions/concerns analysis consumed by planning commands.
- Generated: Yes (by `/gsd-map-codebase`).
- Committed: Yes — it lives inside the repo and is not in `.gitignore`.

**`apps/api/prisma/migrations/`:**

- Purpose: Immutable, timestamped SQL migrations.
- Generated: Yes (`prisma migrate dev`).
- Committed: Yes; applied migrations must not be edited.

**`apps/web/.next/` / `apps/api/dist/` / `node_modules/`:**

- Purpose: Build/install artifacts.
- Generated: Yes.
- Committed: No (gitignored).

**`tests/load/results/`:**

- Purpose: k6 output artifacts; contains only `.gitkeep` in this checkout.
- Generated: Yes.
- Committed: Placeholder only.

**`infrastructure/routing/`:**

- Purpose: Valhalla tiles and `valhalla.json`; tiles are supplied by the operator (see `README.md`).
- Generated: No.
- Committed: Config is committed; tile data is not present.

**`.env*`:**

- Purpose: Environment configuration template `.env.example` is committed; real `.env` files are gitignored and intentionally not inspected.

---

_Structure analysis: 2026-11-27_
