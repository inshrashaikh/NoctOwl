# NoctOwl — Safety Architecture & Role Modules

This document summarizes NoctOwl's safety architecture built on NestJS, Prisma/PostgreSQL, Redis/BullMQ, Night Intelligence Map, Collective Route Intelligence, Guardian Escalation, and React Native + Expo offline-sync.

## 1. Common Base Features (Available to Every User Role)

All supported users — commuters, students, night-shift workers, drivers, delivery partners, healthcare staff, and guardians — retain direct access to these 8 core capabilities without role-specific gates:

1. **Night Journey Planning** (`TripDetailScreen`, `LiveMapScreen`, `RoutingService`, `SavedPlace`, origin GPS detection + manual/map/autocomplete fallback, 3 route alternatives, turn-by-turn navigation, deviation confirmation, arrival detection)
2. **Pattern Recognition** (`GET /users/me/patterns`, `personalSafetyTwin`)
3. **Guardian Call & SOS** (`GuardiansScreen`, `NotificationService`, `GuardianEscalationService`, live in-navigation SOS & guardian quick call/SMS)
4. **AI Offline Safety Bot** (`SafetyBotScreen`, offline STT/TTS & local response engine)
5. **Multi-Modal Journey Chain** (`CommuterSafetyService`, `CommonJourneyHub` — `WALK`, `BUS`, `TRAIN_METRO`, `AUTO_CAB`, `ESCORT_LAST_MILE`)
6. **Safe Waiting Intelligence** (`GET /role-modules/commuter/safe-waiting`, `NightIntelligenceService.getSafeHavens`, verified open facilities vs unknown-hours honesty)
7. **Arrival & Rendezvous** (`POST /role-modules/commuter/journeys/:id/confirm`, missed-arrival escalation timer, trusted rendezvous call/SMS)
8. **Collective Route Intelligence** (`CollectiveRouteService`, `GET /maps/intelligence/collective-routes` — consent-based distinct-contributor segment memory separated by time window, decayed over 90 days, k >= 5 privacy threshold, never equating popularity with safety)

## 2. Role-Specific Safety Modules

| Module | `AppRoleCode` Mapping | RBAC Permission | Key Workflows | Reused Infrastructure |
|---|---|---|---|---|
| **Driver Shift Guardian** | `DRIVER`, `DELIVERY_PARTNER` | `role:driver` | 1. Fatigue & Break Intelligence (voluntary check-ins & work intervals)<br>2. Safe Pickup/Drop Intelligence<br>3. Roadside Rescue + guardian coordination | `NightIntelligenceService`, `CommunityReportsService` (`VEHICLE_BREAKDOWN`), `NotificationService`, `GuardianContact`, offline `SyncService` |
| **Hospital Night Guardian** | `NURSE`, `DOCTOR`, `HOSPITAL_STAFF` | `role:healthcare` | 1. Silent SOS & Rapid Response (peer/admin responder dispatch + ack timeout auto-escalation + live location + offline SMS/112)<br>2. Staff Escort & Buddy System (`STAFF_ESCORT` / `BUDDY_WALK` + scheduled night-shift buddy check-ins)<br>3. Confidential Incident Reporting (protected reporter identity, evidence refs, strict RBAC, timestamped audit logs) | `ROLE_SAFETY_TIMERS_QUEUE` BullMQ, `NotificationService`, `GuardianEscalationService` (`WORKPLACE_DURESS`, `HEALTHCARE_BUDDY_MISSED_CHECKIN`), offline `SyncService` |

*There is no Security Guard role or guard-specific feature module, and no Shift Handover Memory in Healthcare.*

## 3. Database & Offline Sync

- **Migration:** [`20261209150000_add_role_based_modules`](../apps/api/prisma/migrations/20261209150000_add_role_based_modules/migration.sql) adds focused relational tables (`DriverShiftSession`, `DriverFatigueCheckIn`, `StaffBuddyRequest`, `WorkplaceDuressAlert`, `HealthcareBuddySession`, `ConfidentialIncidentReport`, `ConfidentialReportAttachment`, `ConfidentialReportAuditLog`, `CommuterJourney`, `CommuterJourneyLeg`, `SavedPlace`, `CollectiveSegmentMemory`, `CollectiveSegmentContributor`), removes `SECURITY_GUARD` from `AppRoleCode`, and seeds `role:driver` and `role:healthcare`.
- **Offline Queue:** `SyncActionType` (`OfflineActionType` on mobile) supports `DRIVER_FATIGUE_CHECKIN`, `HEALTHCARE_SILENT_SOS`, `HEALTHCARE_BUDDY_CHECKIN`, and `COMMUTER_ARRIVAL_CONFIRM` with `clientId` deduplication and server-side RBAC enforcement (`navigation:use` for common arrival confirmation; `role:driver`/`role:healthcare` for role-specific actions) during `/sync/batch` replay.
- **Dashboard Offline Caching:** Dashboards and Saved Places reuse SQLite `cached_night_intelligence` key-value storage (`role_dashboard:*`, `saved_places:cache`).
