# Person 1 P0 Backend Fixes Report

**Date:** 2026-12-03  
**Branch:** `feat/inshra-auth-hardening` (uncommitted working-tree changes)  
**Scope:** Person 1 (Backend + Infrastructure Lead) — three P0 fixes only

---

## 1. Files Changed

### Application & Test Files
- [notification.processor.ts](file:///D:/Projects/NoctOwl/apps/api/src/notifications/notification.processor.ts)
- [notification.processor.spec.ts](file:///D:/Projects/NoctOwl/apps/api/src/notifications/notification.processor.spec.ts)
- [notifications.controller.e2e-spec.ts](file:///D:/Projects/NoctOwl/apps/api/src/notifications/notifications.controller.e2e-spec.ts)
- [tracking.gateway.ts](file:///D:/Projects/NoctOwl/apps/api/src/realtime/tracking.gateway.ts)
- [tracking.gateway.spec.ts](file:///D:/Projects/NoctOwl/apps/api/src/realtime/tracking.gateway.spec.ts)
- [tracking.gateway.e2e-spec.ts](file:///D:/Projects/NoctOwl/apps/api/src/realtime/tracking.gateway.e2e-spec.ts)
- [ci-cd.yml](file:///D:/Projects/NoctOwl/.github/workflows/ci-cd.yml)

### Report Artifact
- [PERSON_1_P0_FIXES_REPORT.md](file:///D:/Projects/NoctOwl/docs/PERSON_1_P0_FIXES_REPORT.md)

*(No `apps/mobile/` or `apps/web/` files were modified. No Prisma migration files were modified.)*

---

## 2. Bugs Fixed

### P0-1: FCM `NotificationProcessor` Partial-Delivery & Retry Handling
- **Files:** [notification.processor.ts](file:///D:/Projects/NoctOwl/apps/api/src/notifications/notification.processor.ts), [notification.processor.spec.ts](file:///D:/Projects/NoctOwl/apps/api/src/notifications/notification.processor.spec.ts), [notifications.controller.e2e-spec.ts](file:///D:/Projects/NoctOwl/apps/api/src/notifications/notifications.controller.e2e-spec.ts)
- **Root Causes Fixed:**
  - Previously, any notification with at least one successful recipient could be treated as `DELIVERED`, hiding partial delivery failures and losing per-recipient outcomes.
  - BullMQ retry attempts could re-send to already-delivered contacts or misclassify intermediate vs exhausted attempts.
- **Changes:**
  - Exported `RecipientDeliveryOutcome` and `NotificationDeliverySummary` types.
  - Updated the idempotency guard in `NotificationProcessor.process()` so only `DELIVERED` and `ACKNOWLEDGED` short-circuit processing (`SENT` remains eligible for retry).
  - Recorded per-recipient delivery outcomes in `metadata.deliveryOutcomes` (keyed by `contactId || fcmToken`, including masked `tokenPreview`) and totals in `metadata.deliverySummary`, preserving existing `metadata` fields and skipping contacts already marked `DELIVERED` on previous BullMQ attempts.
  - Handled partial delivery (`deliveredCount > 0 && failedCount > 0`) by setting `status = DeliveryStatus.SENT`, `deliveredAt = null`, and `failureReason = "Partial delivery: <failedCount> of <total> recipients failed (<firstError>)"` — never marking the notification `DELIVERED`.
  - Preserved BullMQ retry semantics: when `typeof job.opts?.attempts === 'number'` and `(job.attemptsMade ?? 0) + 1 < job.opts.attempts`, throws `Error` so BullMQ retries with backoff (`PENDING` retained on intermediate total failure, `SENT` retained on intermediate partial failure); when attempts are exhausted (`configuredAttempts !== null`), persists final `SENT` (partial) or `FAILED` (total) and throws so BullMQ moves the job to the failed queue; when `job.opts?.attempts` is omitted (e.g., `test-app.ts` `inMemoryQueue`), persists final status without causing unhandled rejections.
- **Regression Tests Added/Updated:**
  - Unit tests in `notification.processor.spec.ts` covering per-recipient `metadata`, partial delivery remaining `SENT` and throwing for BullMQ retry, skipping already-delivered contact `c1` on subsequent attempt, and intermediate-retry vs final-attempt `FAILED` behavior.
  - Real-Redis E2E test in `notifications.controller.e2e-spec.ts` (`"does not mark notification DELIVERED when 1 of 2 contacts fails FCM (partial delivery)"`) and retry polling adjustments (`pollStatusUntilSettled` wait `100 * 100ms`, `15000ms` test timeout).

### P0-2: `TrackingGateway` Socket Termination & CORS Whitelist
- **Files:** [tracking.gateway.ts](file:///D:/Projects/NoctOwl/apps/api/src/realtime/tracking.gateway.ts), [tracking.gateway.spec.ts](file:///D:/Projects/NoctOwl/apps/api/src/realtime/tracking.gateway.spec.ts), [tracking.gateway.e2e-spec.ts](file:///D:/Projects/NoctOwl/apps/api/src/realtime/tracking.gateway.e2e-spec.ts)
- **Root Causes Fixed:**
  - `@WebSocketGateway` used permissive wildcard/env fallback CORS (`process.env.WEB_ORIGIN || '*'`) instead of the shared CORS whitelist.
  - `terminateUserSockets()` did not reliably handle the Socket.IO server/namespace socket map layouts across runtime configurations, and disallowed browser `Origin` headers needed explicit handshake enforcement beyond Engine.IO header omission.
- **Changes:**
  - Imported `getCorsWhitelist` from `../app.setup`.
  - Added exported `isTrackingCorsOriginAllowed(origin)` and `validateTrackingCorsOrigin(origin, callback)` allowing `!origin` (non-browser/mobile clients) or whitelisted origins from `getCorsWhitelist()`, stripping wildcard `'*'`.
  - Replaced `@WebSocketGateway` `cors.origin` with `{ origin: validateTrackingCorsOrigin, credentials: true }`.
  - Added `Origin` header validation in `authenticateSocket()`, rejecting disallowed `Origin` headers with `{ ok: false, message: 'Forbidden', authError: { status: 403, reason: 'Origin not allowed' } }`.
  - Added `resolveConnectedSockets(server)` supporting Socket.IO `Namespace` (`server.sockets instanceof Map`), `server.of('/tracking')?.sockets`, and root `Server` (`server.sockets?.sockets instanceof Map`), and updated `terminateUserSockets()` to use it.
- **Regression Tests Added/Updated:**
  - Unit tests in `tracking.gateway.spec.ts` verifying `server.sockets.sockets`, `server.of('/tracking').sockets`, `validateTrackingCorsOrigin`, and disallowed `Origin` rejection in `handleConnection`.
  - Real-Redis E2E test in `tracking.gateway.e2e-spec.ts` (`"rejects disallowed browser Origin headers and allows whitelisted CORS origins"`).

### P0-3: CI Backup Restore `"Trip"` SQL Seed Column Names
- **File:** [ci-cd.yml](file:///D:/Projects/NoctOwl/.github/workflows/ci-cd.yml)
- **Root Cause Fixed:**
  - The `backup-restore-test` job seed step inserted into `"Trip"` using nonexistent columns `"originLat", "originLng", "destLat", "destLng"` instead of the Prisma schema column names `"startLat", "startLon", "endLat", "endLon"`.
- **Changes:**
  - Updated `.github/workflows/ci-cd.yml` line 72 `INSERT INTO "Trip"` statement to use `(id, "userId", "startLat", "startLon", "endLat", "endLon", status, "createdAt", "updatedAt")`.

---

## 3. Checks & Tests Executed

All checks below ran after all P0 code changes were in place:

1. **API TypeScript Check**
   - Command: `cd apps/api; npx tsc --noEmit --incremental false`
   - Result: Exited with code `0` (0 type errors).
   - Note: `--incremental false` avoids a Windows sandbox `EPERM` write error on `apps/api/dist/tsconfig.tsbuildinfo`.

2. **Full API Unit Test Suite**
   - Command: `cd apps/api; npm test -- --runInBand --silent`
   - Result: Exited with code `0` — `Test Suites: 37 passed, 37 total`, `Tests: 354 passed, 354 total` (`Snapshots: 0 total`, `Time: 13.18 s`).

3. **Affected Real-Redis API E2E Suites**
   - Command: started `noctowl-redis`, ran `REDIS_HOST=localhost USE_REAL_REDIS=true DOTENV_CONFIG_PATH=../../.env node -r dotenv/config node_modules/jest/bin/jest.js --config ./test/jest-e2e.json --runInBand --forceExit src/notifications/notifications.controller.e2e-spec.ts src/realtime/tracking.gateway.e2e-spec.ts`, then stopped `noctowl-redis`.
   - Result: Exited with code `0` — `Test Suites: 2 passed, 2 total`, `Tests: 16 passed, 16 total` (`Time: 12.341 s`).

4. **CI Workflow YAML & SQL Verification**
   - YAML parse via `apps/api/node_modules/js-yaml` against `.github/workflows/ci-cd.yml`: `YAML_VALID:apps/api/node_modules/js-yaml` (exit `0`).
   - Exact CI `"User"` and `"Trip"` `INSERT` statements from lines 71–72 of `.github/workflows/ci-cd.yml` executed against live `noctowl-postgres` inside `BEGIN; ... ROLLBACK;` via `pg` + `dotenv`: `SQL_ROLLBACK_OK { userRows: 1, tripRows: 1 }` (exit `0`).

---

## 4. Remaining Blockers & Scope Notes

- **CI workflow runner not executed locally:** `.github/workflows/ci-cd.yml` `backup-restore-test` (`pg_dump` / `pg_restore` in Ubuntu service containers) requires a GitHub Actions runner / Linux Postgres client workflow run to exercise end-to-end in CI.
- **Full API E2E suite scope:** Only the two E2E suites directly covering the P0 fixes (`notifications.controller.e2e-spec.ts` and `tracking.gateway.e2e-spec.ts`) were run in this verification pass; the rest of `apps/api` E2E specs were not run here.
- **NestJS `npm run build` (`nest build`) in sandbox:** Not run outside sandbox because Windows sandbox blocks `rmdir` on `apps/api/dist`; type safety was verified with `npx tsc --noEmit --incremental false`.
- **Pre-existing dirty working tree & remaining Person 1 items:** Uncommitted edits from earlier tasks (both mobile bot work and other API/web changes) remain in the working tree; no commits or pushes were made, and non-P0 Person 1 audit items remain out of scope for this P0 batch.
