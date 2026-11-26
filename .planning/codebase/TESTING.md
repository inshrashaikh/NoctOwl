# Testing Patterns

**Analysis Date:** 2026-11-27

Tests are per-workspace; there is no root test runner. The canonical full-suite sequence is in `.opencode/skills/noctowl-test-suite/SKILL.md` and `.opencode/skills/noctowl-release/SKILL.md`.

## Test Framework

**Runner:**

- API: Jest 29 + `ts-jest`, Node environment. Unit config `apps/api/jest.config.js` (`rootDir: 'src'`, `testRegex: '.*\\.spec\\.ts$'`); E2E config `apps/api/test/jest-e2e.json` (`rootDir: '..'`, `testRegex: '.e2e-spec.ts$'`).
- Web: Jest 30 + `ts-jest`, jsdom environment, `@testing-library/react` / `@testing-library/jest-dom`. Config `apps/web/jest.config.js`, setup `apps/web/jest.setup.ts` (single import of `@testing-library/jest-dom`).
- Mobile: Jest 30 with the `jest-expo` preset (Expo SDK 58). Config `apps/mobile/jest.config.js`; no separate setup file.
- AI service: pytest 8 with `pytest-cov` and FastAPI `TestClient`; no `pytest.ini`/`pyproject.toml` config. Fixtures live in `apps/ai-service/tests/conftest.py`.
- Load tests: Grafana k6 scripts in `tests/load/` (`api-smoke.js`, `api-stress.js`, `tracking-load.js`), documented in `tests/load/README.md`.

**Assertion Library:**

- Jest built-ins (`expect`, `toEqual`, `toHaveBeenCalledWith`, `rejects.toThrow`) plus `@testing-library/jest-dom` matchers in web.
- pytest plain `assert`; FastAPI `check(...)` for k6.

**Run Commands:**

```bash
cd apps/api && npm test                          # unit tests
cd apps/api && npm run test:watch                # watch mode
cd apps/api && npm run test:cov                  # coverage
cd apps/api && USE_REAL_REDIS=true npm run test:e2e   # e2e (needs PostgreSQL + Redis)

cd apps/web && npm test                          # web tests
cd apps/web && npm run test:cov                  # coverage

cd apps/mobile && npm test                       # mobile tests
cd apps/mobile && npm run test:cov               # coverage

cd apps/ai-service && pytest                     # AI tests

k6 run -e BASE_URL=http://localhost:3000 tests/load/api-smoke.js
```

The custom `noctowl_test(suite, e2e?)` tool (`AGENTS.md`) wraps these suites for consistent execution. CI (`.github/workflows/ci-cd.yml`) runs API build + `npm test`, web typecheck/lint/`npm test`, and `pytest`; it does **not** run API e2e, mobile tests, or k6 in the main lint-and-test job (see `.github/workflows/load-test.yml` for load runs).

## Test File Organization

**Location:**

- API: unit specs co-located with source (`apps/api/src/trips/trips.service.spec.ts`, `apps/api/src/common/filters/all-exceptions.filter.spec.ts`); e2e specs also co-located (`apps/api/src/trips/trips.controller.e2e-spec.ts`) plus cross-cutting `apps/api/test/security.e2e-spec.ts`. Shared e2e helpers are in `apps/api/test/utils/test-app.ts`.
- Web/mobile: co-located with the code under test (`apps/web/src/hooks/use-admin-users.spec.tsx`, `apps/mobile/src/db/queue.spec.ts`).
- AI: separate `apps/ai-service/tests/` package with `test_*.py`.

**Naming:**

- API unit: `<feature>.service.spec.ts` / `<name>.filter.spec.ts`; API e2e: `<feature>.controller.e2e-spec.ts` / `security.e2e-spec.ts`. Note `apps/api/jest.config.js` matches only `.spec.ts`, so `*.e2e-spec.ts` files are excluded from the unit suite by their hyphen.
- Web: `<module>.spec.ts` / `<hook>.spec.tsx`. Mobile: `<module>.spec.ts` (some `*.test.ts` is also accepted by config). Python: `test_<module>.py`.

**Structure:**

```
apps/api/
├── src/**/*.spec.ts            # unit (jest.config.js)
├── src/**/*.e2e-spec.ts        # e2e (test/jest-e2e.json)
└── test/utils/test-app.ts      # e2e app factory + mocks
apps/web/src/**/*.spec.{ts,tsx}
apps/mobile/src/**/*.spec.ts
apps/ai-service/tests/{conftest.py,test_*.py}
tests/load/*.js
```

Current counts: 22 API unit spec files, 15 API e2e spec files, 5 web spec files, 3 mobile spec files, 2 Python test files.

## Test Structure

**Suite Organization:**

```typescript
// apps/api/src/auth/auth.service.spec.ts
describe("AuthService", () => {
  let service: AuthService;
  let prisma: { user: { findUnique: jest.Mock; create: jest.Mock } };

  beforeEach(async () => {
    prisma = { user: { findUnique: jest.fn(), create: jest.fn() } };
    const moduleRef = await Test.createTestingModule({
      providers: [AuthService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = moduleRef.get(AuthService);
  });

  describe("verifyOtp", () => {
    it("throws UnauthorizedException when OTP is missing or expired", async () => {
      redis.get.mockResolvedValue(null);
      await expect(
        service.verifyOtp("+911234567890", "123456"),
      ).rejects.toThrow(UnauthorizedException);
    });
  });
});
```

**Patterns:**

- API e2e suites use a shared singleton app: `beforeAll(() => app = await getTestApp())`, `afterAll(() => closeTestApp())` (`apps/api/src/trips/trips.controller.e2e-spec.ts`). External services are overridden once in `apps/api/test/utils/test-app.ts`.
- Web hook tests create a fresh `QueryClient` per test with `retry: false` and a local `Wrapper` (`apps/web/src/hooks/use-admin-users.spec.tsx`), then drive assertions with `renderHook` + `waitFor`.
- Mobile tests construct fake SQLite handles in a `createMockDb()` helper and pass them via the production `dbOverride` parameter (`apps/mobile/src/db/queue.spec.ts`).
- Python tests are independent functions with `-> None` return hints, building fresh Pydantic `RiskRequest` objects per case (`apps/ai-service/tests/test_risk.py`).
- Test names describe observable behavior ("keeps queued location when live upload fails offline", `apps/mobile/src/location/trackingService.spec.ts`), not implementation details.

## Mocking

**Framework:** Jest `jest.fn()` / `jest.mock()`; no `jest.spyOn` conventions observed beyond direct module mocks. Python uses FastAPI `TestClient` with real app instances, no monkeypatch fixtures.

**Patterns:**

```typescript
// apps/web/src/hooks/use-admin-users.spec.tsx
jest.mock("@/lib/api", () => ({
  apiClient: {
    listUsers: jest.fn(),
    getUserDetail: jest.fn(),
  },
}));
const mockedApi = apiClient as jest.Mocked<typeof apiClient>;

beforeEach(() => {
  jest.clearAllMocks();
});
```

```typescript
// apps/mobile/src/location/trackingService.spec.ts
jest.mock('expo-location', () => ({ Accuracy: { High: 4 }, ... }));
jest.mock('../api/tracking', () => ({ ingestLocation: jest.fn() }));
(ingestLocation as jest.Mock).mockRejectedValue(new Error('Network offline'));
```

**What to Mock:**

- API unit tests: `PrismaService`, `RedisService`, `JwtService`, `ConfigService`, queue tokens, Sentry (`jest.mock('@sentry/node', ...)` in `apps/api/src/common/filters/all-exceptions.filter.spec.ts`).
- API e2e: `VALHALLA_CLIENT`, `FcmService`, `HttpService` are always overridden; `RedisService` and the BullMQ queue are replaced in-memory unless `USE_REAL_REDIS === 'true'` (`apps/api/test/utils/test-app.ts`). PostgreSQL is real — tests read/write via `PrismaService`.
- Web: mock `@/lib/api` for hooks, and stub `global.fetch` for API client tests (`apps/web/src/lib/api.spec.ts` saves/restores `global.fetch` in `beforeEach`/`afterAll`).
- Mobile: mock native modules (`expo-location`, `expo-task-manager`, `@react-native-community/netinfo`, `react-native` `AppState`), queue functions, and inject `checkOnline` / `getToken` / `fetchFn` instead of hitting real network.

**What NOT to Mock:**

- Do not mock the unit under test's own logic; mock only its collaborators and native boundaries.
- Do not mock Prisma in e2e tests — the HTTP path must exercise real database constraints/serialization.
- Do not mock `@testing-library/react` render utilities or `QueryClientProvider`.

## Fixtures and Factories

**Test Data:**

```typescript
// apps/api/test/utils/test-app.ts
export function uniquePhone(): string {
  return `+919${randomDigits()}`;
}
export async function authenticateTestUser(nestApp: INestApplication) {
  await request(nestApp.getHttpServer())
    .post("/auth/otp/request")
    .send({ phone })
    .expect(200);
  const otp = await getStoredOtp(phone);
  const verifyRes = await request(nestApp.getHttpServer())
    .post("/auth/otp/verify")
    .send({ phone, otp })
    .expect(200);
  return { ...verifyRes.body, phone };
}
```

`authenticateAdminUser` promotes a fresh user via `PrismaService` before re-authenticating. `getRedisMock`, `getValhallaMock`, `getFcmMock`, and `getAiHttpMock` expose the overridden providers for assertions. The in-memory `InMemoryRedisService` supports get/set with TTL and `setIfNotExists`.

**Location:**

- `apps/api/test/utils/test-app.ts`: app factory, mock providers, auth helpers, unique phone generator.
- Inline factories elsewhere: `createWrapper(client)` in `apps/web/src/hooks/use-admin-users.spec.tsx`; `createMockDb()` in `apps/mobile/src/db/queue.spec.ts`; explicit payload literals in `apps/mobile/src/sync/syncEngine.spec.ts`. No shared fixture directory exists.

## Coverage

**Requirements:**

- API: 80% branches, functions, lines, statements (`apps/api/jest.config.js`), collected from `**/*.service.ts`, `*.processor.ts`, `*.controller.ts`, `*.gateway.ts`, `*.guard.ts`, `*.strategy.ts`, `*.filter.ts`, excluding `prisma/prisma.service.ts`, `redis/redis.service.ts`, and specs. Output: `apps/api/coverage/`.
- Web: 60% statements/functions/lines, 50% branches (`apps/web/jest.config.js`), collected from `src/lib/**/*.ts` and `src/hooks/**/*.ts` only — UI components are outside coverage scope.
- Mobile: 70% all four metrics (`apps/mobile/jest.config.js`), collected from `src/db/**`, `src/sync/**`, `src/location/**`, excluding `schema.ts`, `migrations.ts`, `permissions.ts`.
- AI: `pytest-cov` is installed (`apps/ai-service/requirements.txt`), but no threshold is configured.
- Root `AGENTS.md` summarizes thresholds as API ≥80%, Web ≥60%, Mobile ≥70%; CI does not currently enforce `test:cov`, so run it locally before release.

**View Coverage:**

```bash
cd apps/api && npm run test:cov
cd apps/web && npm run test:cov
cd apps/mobile && npm run test:cov
cd apps/ai-service && pytest --cov=app --cov-report=term-missing
```

## Test Types

**Unit Tests:**

- API service/guard/filter/controller delegation tests using `Test.createTestingModule` or direct construction with cast mocks (`apps/api/src/app.controllers.spec.ts`, `apps/api/src/geofencing/geofencing.service.spec.ts`).
- Web hook and API-client tests with mocked boundaries. Mobile DB/sync/location tests with injected fakes. Python pure-function tests for `calculate_risk` plus validation cases.

**Integration Tests:**

- API e2e specs exercise the full Nest app over HTTP with Supertest (`request(app.getHttpServer())`), real PostgreSQL, mocked Redis/FCM/Valhalla/AI HTTP. They assert auth boundaries (401/403), DTO validation, lifecycle transitions, and error mapping (`apps/api/src/trips/trips.controller.e2e-spec.ts`, `apps/api/test/security.e2e-spec.ts`).
- Python HTTP integration tests use the `client` fixture from `apps/ai-service/tests/conftest.py` to POST to `/risk/assess` and GET `/health` / `/metrics` (`apps/ai-service/tests/test_risk.py`, `apps/ai-service/tests/test_metrics.py`).

**E2E Tests:**

- API e2e as above; requires `USE_REAL_REDIS=true` to exercise real Redis (still requires PostgreSQL). Run from `apps/api` with `npm run test:e2e`.
- No browser E2E framework (Playwright/Cypress) is configured for web; no device E2E harness for mobile beyond Jest/preset mocks.

**Load Tests:**

- k6 scenarios with explicit thresholds: `api-smoke.js` (10 VUs/30s, p95 < 500ms, error rate < 1%), `api-stress.js` (ramp 10→100→200 VUs, p95 < 1000ms, < 5%), `tracking-load.js` (50 VUs, p95 < 300ms, < 1%). Set `THROTTLE_LIMIT=10000` in staging to avoid 429 saturation; export summaries to gitignored `tests/load/results/`.

## Common Patterns

**Async Testing:**

```typescript
// apps/web/src/hooks/use-admin-users.spec.tsx
mockedApi.listUsers.mockResolvedValue(payload);
const { result } = renderHook(() => useAdminUsers({ page: 1 }), {
  wrapper: createWrapper(queryClient),
});
await waitFor(() => expect(result.current.isSuccess).toBe(true));
expect(result.current.data).toEqual(payload);
```

API unit tests use `await expect(service.method(...)).rejects.toThrow(X)`; mobile tests assert offline flows with `await expect(handleLocationSample(...)).resolves.toBeUndefined()` (`apps/mobile/src/location/trackingService.spec.ts`). Python tests are synchronous functions because `TestClient` handles the async app.

**Error Testing:**

```typescript
// apps/api/src/common/filters/all-exceptions.filter.spec.ts
jest.mock("@sentry/node", () => ({ captureException: jest.fn() }));
it("hides internal details for unhandled errors and reports to Sentry", () => {
  filter.catch(new Error("Database password leak"), host);
  expect(statusMock).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
  expect(jsonMock).toHaveBeenCalledWith({
    statusCode: 500,
    error: "Internal Server Error",
    message: "Internal server error",
  });
  expect(Sentry.captureException).toHaveBeenCalledTimes(1);
});
```

E2E error cases assert status codes (401/403/400/404) via Supertest `.expect(...)` and inspect `.body.message` where needed. Python validation tests rely on Pydantic `Field` constraints and FastAPI 400 mapping in `apps/ai-service/app/routers/risk.py`.

**Verification Before Commit:**

```bash
cd apps/api && npm test && USE_REAL_REDIS=true npm run test:e2e
cd apps/web && npm test && npx tsc --noEmit
cd apps/ai-service && pytest
cd apps/mobile && npm test && npx tsc --noEmit
./infrastructure/scripts/test-restore.sh
```

---

_Testing analysis: 2026-11-27_
