# Coding Conventions

**Analysis Date:** 2026-11-27

This is a four-service monorepo with deliberately different conventions per service. Treat `AGENTS.md` at the repository root as authoritative, plus the service-level `apps/web/AGENTS.md` and `apps/mobile/AGENTS.md`.

## Naming Patterns

**Files:**

- TypeScript services/controllers/modules: lower-kebab-case with a role suffix — `apps/api/src/trips/trips.service.ts`, `apps/api/src/trips/trips.controller.ts`, `apps/api/src/trips/trips.module.ts`.
- API DTOs: lower-kebab-case ending in `.dto.ts`, in a feature-local `dto/` folder — `apps/api/src/trips/dto/create-trip.dto.ts`, `apps/api/src/sync/dto/sync-batch.dto.ts`.
- API unit tests: co-located `*.spec.ts` — `apps/api/src/trips/trips.service.spec.ts`. E2E tests: co-located `*.e2e-spec.ts` — `apps/api/src/trips/trips.controller.e2e-spec.ts`; shared e2e helpers live under `apps/api/test/utils/`.
- Web: Next.js App Router file conventions under `apps/web/src/app/` — `page.tsx`, `layout.tsx`, `route.ts`, route groups `(dashboard)`, `(auth)`, dynamic segments `[id]`. Non-route code lives in `apps/web/src/components/`, `apps/web/src/hooks/`, `apps/web/src/lib/`, `apps/web/src/types/`. Web specs are co-located `*.spec.ts` / `*.spec.tsx` (`apps/web/src/lib/api.spec.ts`, `apps/web/src/hooks/use-admin-users.spec.tsx`).
- Mobile: Expo Router screens live in `apps/mobile/src/screens/`; supporting code is grouped by concern: `apps/mobile/src/api/`, `apps/mobile/src/db/`, `apps/mobile/src/sync/`, `apps/mobile/src/location/`, `apps/mobile/src/store/`, `apps/mobile/src/realtime/`, `apps/mobile/src/components/`. Tests are co-located `*.spec.ts` / `*.test.ts` (`apps/mobile/src/sync/syncEngine.spec.ts`).
- Python: `snake_case.py` modules grouped as `app/routers/`, `app/schemas/`, `app/services/`; tests are `tests/test_*.py` with `tests/conftest.py`.

**Functions:**

- `camelCase` in TypeScript: `getTrip`, `createTrip`, `flush`, `enqueue`, `calculateRisk` equivalents. React hooks start with `use` (`useAdminUsers`, `useAuthStore`). React components are `PascalCase` (`Button`, `DataTable`, `QueryErrorCard`).
- `snake_case` in Python: `calculate_risk`, `assess_risk`, `metrics_endpoint`.
- API service methods include the entity verb: `createTrip`, `listTrips`, `updateTripStatus`; controller methods mirror them.

**Variables:**

- `camelCase` locals and parameters; `UPPER_SNAKE_CASE` for module constants (`VALID_TRIP_TRANSITIONS` in `apps/api/src/trips/trips.service.ts`, `TOKEN_STORAGE_KEY` in `apps/web/src/lib/api.ts`, `API_BASE_URL` in `apps/mobile/src/api/client.ts`).
- Prisma/SQLite row fields keep their schema spelling in TypeScript interfaces (`occurred_at`, `synced` in `apps/mobile/src/db/queue.ts`). Do not camelCase DB column names in typed row interfaces.
- Type-only imports use `import type` in web/mobile (`apps/web/src/lib/api.ts`, `apps/mobile/src/db/queue.ts`).

**Types:**

- TypeScript strict mode is on in all workspaces (`apps/api/tsconfig.json`, `apps/web/tsconfig.json`, `apps/mobile/tsconfig.json` extends `expo/tsconfig.base`). Do not introduce `any`; use `unknown` plus narrowing. The only `any` occurrences in source are Jest `expect.any(...)` matchers.
- API uses decorators with `emitDecoratorMetadata` and `experimentalDecorators` (`apps/api/tsconfig.json`); wrappers cast mocks with `as unknown as ServiceType` rather than `any` (`apps/api/src/app.controllers.spec.ts`).
- Web types are centralized in `apps/web/src/types/admin.ts`; hook return types are usually inferred from TanStack Query.
- Python functions are fully annotated: `def calculate_risk(req: RiskRequest) -> Tuple[float, List[Dict[str, Union[str, float]]]]:` in `apps/ai-service/app/services/risk_engine.py`. Pydantic models in `apps/ai-service/app/schemas/risk.py` define request/response boundaries.

## Code Style

**Formatting:**

- Prettier via the OpenCode formatter defined in `opencode.json` (`.ts`, `.tsx`, `.js`, `.jsx`, `.json`, `.md`). There is no committed `.prettierrc`; formatting follows Prettier defaults. Do not run formatters manually — OpenCode runs them after write/edit.
- Quote style is workspace-local: API and mobile use single quotes (`apps/api/src/trips/trips.service.ts`, `apps/mobile/src/sync/syncEngine.ts`); web uses double quotes (`apps/web/src/hooks/use-admin-users.ts`). Match the surrounding file.
- Python formatting is `ruff format` via `opencode.json`. Prisma schema formatting uses the API workspace CLI: `npm --prefix apps/api exec -- prisma format` (root `npx prisma` resolves to an incompatible major).

**Linting:**

- Web only: flat ESLint config `apps/web/eslint.config.mjs` using `eslint-config-next/core-web-vitals` and `eslint-config-next/typescript`; run `npm run lint` in `apps/web`. Ignores `.next/**`, `out/**`, `build/**`, `coverage/**`, `next-env.d.ts`.
- Mobile: `apps/mobile/AGENTS.md` requires `npx expo lint` before finishing, but no lint config is committed in `apps/mobile/`; add one with `npx expo lint` before relying on it in CI.
- API/AI: no ESLint or ruff lint config committed; rely on TypeScript strict mode / type hints and the verification commands in `AGENTS.md`.
- Authoritative typechecks: `cd apps/api && npx tsc --noEmit`, `cd apps/web && npx tsc --noEmit`, `cd apps/mobile && npx tsc --noEmit`, `cd apps/ai-service && pyright app/`. OpenCode v2 does not run LSP diagnostics; run these commands before committing.

## Import Organization

**Order:**

1. External/library imports (e.g. `@nestjs/common`, `@prisma/client`, `react`, `@tanstack/react-query`, `axios`).
2. Local imports using relative paths or the workspace alias (API uses relative paths like `../prisma/prisma.service`; web uses `@/...` via `apps/web/tsconfig.json`; mobile uses relative paths like `../store/authStore`).
3. Type-only imports last within their group where the file separates them (e.g. `import type { ... } from "@/types/admin"` in `apps/web/src/hooks/use-admin-users.ts`).

**Path Aliases:**

- Web: `@/*` → `./src/*` (`apps/web/tsconfig.json`); mirrored for Jest in `apps/web/jest.config.js`.
- API: `baseUrl: "./"` in `apps/api/tsconfig.json`, but feature code still imports via relative paths.
- Mobile/AI: no aliases; relative imports.

## Error Handling

**Patterns:**

- API services throw NestJS HTTP exceptions with explicit messages: `NotFoundException('Trip not found')`, `ForbiddenException('You do not have access to this trip')`, `BadRequestException(...)` in `apps/api/src/trips/trips.service.ts`. Do not return ad hoc error objects from services.
- Global filter `apps/api/src/common/filters/all-exceptions.filter.ts` reports 5xx to Sentry via `Sentry.captureException`, logs with `Logger`, and returns a fixed 500 body so stacks never leak. `apps/api/src/common/filters/prisma-exception.filter.ts` maps Prisma codes P2002/P2003/P2025 to 409/400/404.
- API controllers stay thin: validate via DTO decorators (`apps/api/src/trips/dto/create-trip.dto.ts` uses `@IsOptional`, `@IsString`, `@IsLatitude`, `@IsLongitude`) and delegate to services. Route validation belongs in DTOs, not controller conditionals.
- Web uses a custom `ApiError extends Error` carrying `status` and `details`, thrown by `requestJson` in `apps/web/src/lib/api.ts`. Pages catch and surface `err instanceof Error ? err.message : "Fallback message."` (see `apps/web/src/app/(dashboard)/users/page.tsx`). A 401 dispatches a `noctowl:unauthorized` window event and clears stored tokens.
- Mobile catches with `catch (error: unknown)` and logs via `console.warn`, returning safe fallback values instead of throwing across offline boundaries (`apps/mobile/src/sync/syncEngine.ts`, `apps/mobile/src/api/client.ts`, `apps/mobile/src/store/authStore.ts`). Screens often use bare `catch {}` with local error state (`apps/mobile/src/screens/LoginScreen.tsx`).
- Python catches specific exceptions only: `except ValueError as exc: ... raise HTTPException(...) from exc` and `except Exception as exc` in `apps/ai-service/app/routers/risk.py`; `except ValueError: pass` for a bad timestamp in `apps/ai-service/app/services/risk_engine.py`. Never use a bare `except:`.

## Logging

**Framework:** API uses `WinstonLoggerService` (`apps/api/src/logger/winston.logger.ts`) plus NestJS `Logger` in filters; web/mobile use `console.warn` at boundaries; Python uses no structured logger yet.

**Patterns:**

- Winston logs JSON with timestamp, OpenTelemetry `traceId`, and `service: 'api'` metadata; console transport is silent in tests unless `LOG_IN_TEST === 'true'`, and Loki transport is skipped under `NODE_ENV === 'test'` (`apps/api/src/logger/winston.logger.ts`).
- Sentry is initialized in `apps/api/src/instrument.ts` and used for 5xx only in `apps/api/src/common/filters/all-exceptions.filter.ts`. Web Sentry configs are `apps/web/src/sentry.client.config.ts`, `sentry.edge.config.ts`, `sentry.server.config.ts`.
- Never log secrets, OTP values, or full auth tokens. Log status codes and IDs instead (`apps/mobile/src/api/client.ts` logs method, URL, and status).

## Comments

**When to Comment:**

- Use short JSDoc blocks to explain non-obvious contracts, e.g. `AllExceptionsFilter` ("suppresses internal stack traces in production responses") in `apps/api/src/common/filters/all-exceptions.filter.ts` and `RolesGuard` in `apps/api/src/common/guards/roles.guard.ts`.
- Document safe-to-ignore failures: `// Non-fatal if Loki is temporarily unavailable` in `apps/api/src/logger/winston.logger.ts`, `// Ignore JSON parse errors on non-JSON error responses` in `apps/web/src/lib/api.ts`.
- Python module docstrings describe behavior: `apps/ai-service/app/services/risk_engine.py` explains that factors are approximate rule contributions, not SHAP values.

**JSDoc/TSDoc:**

- Sparse; use only where intent is not evident from names. Type signatures and DTO decorators are the primary documentation. API endpoints are documented with `@ApiTags`, `@ApiBearerAuth`, `@ApiOperation`, `@ApiResponse` (`apps/api/src/trips/trips.controller.ts`) and surfaced at `/api-docs` by `apps/api/src/main.ts`.

## Function Design

**Size:** No hard limit; most service methods and hooks stay under ~60 lines. Largest files are tests and feature services (e.g. `apps/api/src/geofencing/geofencing.service.ts` ~292 lines, `apps/web/src/lib/api.ts` ~209 lines). Split when a file mixes unrelated concerns rather than chasing a line count.

**Parameters:**

- API services take `userId` first, then IDs, then DTO/payload: `getTrip(userId, tripId)`, `updateTripStatus(userId, tripId, nextStatus)` in `apps/api/src/trips/trips.service.ts`.
- Where a function has several optional collaborators, use an injected dependencies object: `SyncEngineDependencies` in `apps/mobile/src/sync/syncEngine.ts`; where a function needs a test DB, append an optional `dbOverride` (`apps/mobile/src/db/queue.ts`).
- Python takes a single typed Pydantic request model (`calculate_risk(req: RiskRequest)`).

**Return Values:**

- Return typed promises (`Promise<Trip>`, `Promise<SyncFlushResult>`) or explicit result objects with `flushed`/`skipped`/`errors` rather than throwing for expected offline/partial failures (`apps/mobile/src/sync/syncEngine.ts`).
- Controllers return service results directly; do not wrap in extra envelopes (`apps/api/src/trips/trips.controller.ts`).
- Python handlers return typed Pydantic response models (`RiskResponse` in `apps/ai-service/app/routers/risk.py`).

## Module Design

**Exports:**

- API: one NestJS `@Module()` per feature folder (`apps/api/src/trips/trips.module.ts`, `apps/api/src/notifications/notifications.module.ts`) registered in `apps/api/src/app.module.ts`; export named classes and providers via `exports`.
- Web: named exports for hooks/components/functions; pages use `export default function XPage()`; reusable UI primitives re-export their variants (`apps/web/src/components/ui/button.tsx`).
- Mobile: named function exports in `api/`, `db/`, `sync/`; Zustand stores export a `useXStore` hook (`apps/mobile/src/store/authStore.ts`, `apps/mobile/src/store/tripStore.ts`). Non-route code must stay outside `apps/mobile/src/app/` (Expo Router).
- Python: FastAPI `APIRouter` instance per router module, included with prefix in `apps/ai-service/app/main.py`.

**Barrel Files:**

- Not used. Do not add `index.ts` barrels; import directly from the defining module. Python `__init__.py` files are empty package markers only.

**Cross-cutting rules:**

- Inject `PrismaService` (`apps/api/src/prisma/prisma.service.ts`) into services; never construct a Prisma client in feature code.
- Protect authenticated routes with `JwtAuthGuard` (`apps/api/src/auth/guards/jwt-auth.guard.ts`) and role routes with `@Roles(...)` + `RolesGuard` (`apps/api/src/common/decorators/roles.decorator.ts`, `apps/api/src/common/guards/roles.guard.ts`).
- Use `npx prisma migrate dev` for schema changes and never edit applied migrations (`apps/api/prisma/`). Preview destructive changes with `noctowl_migration_check`.
- Use `npx expo install` for Expo/RN dependencies, never plain `npm add` (`apps/mobile/AGENTS.md`). No hand edits to generated `ios/` or `android/`.
- Git commits are conventional (`feat(module):`, `fix(module):`, `test(module):`, `chore(module):`) and never directly to `main`.

---

_Convention analysis: 2026-11-27_
