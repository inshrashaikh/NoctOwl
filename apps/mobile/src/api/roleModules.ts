import { apiClient } from './client';
import type { SafeHavenItemDto } from './nightIntelligence';

export type DriverShiftStatus = 'ACTIVE' | 'ON_BREAK' | 'ENDED';
export type DriverFatigueAction =
  | 'CHECK_IN'
  | 'BREAK_START'
  | 'BREAK_END'
  | 'SHIFT_END';

export interface DriverCheckInRecord {
  id: string;
  action: DriverFatigueAction;
  fatigueScore: number;
  symptoms: string[];
  advisory: string;
  notes: string | null;
  recordedAt: string;
}

export interface DriverShiftSession {
  id: string;
  status: DriverShiftStatus;
  vehicleLabel: string | null;
  startedAt: string;
  lastBreakStartedAt: string | null;
  totalBreakMinutes: number;
  recommendedRestAt: string;
  endedAt: string | null;
  checkIns?: DriverCheckInRecord[];
}

export interface DriverWorkInterval {
  totalElapsedMinutes: number;
  breakMinutes: number;
  activeWorkMinutes: number;
  restDueNow: boolean;
  recommendedRestAt: string;
}

export interface DriverTrustedContact {
  id: string;
  name: string;
  phone: string;
  relation: string | null;
  priority: number;
}

export interface DriverDashboardData {
  activeSession: DriverShiftSession | null;
  workInterval: DriverWorkInterval | null;
  recentSessions: DriverShiftSession[];
  trustedContacts: DriverTrustedContact[];
}

export interface PickupDropEvaluation {
  evaluatedAt: string;
  point: { lat: number; lon: number; label: string };
  coverage: {
    withinPrimaryCityBounds: boolean;
    cityName: string;
  };
  epistemicNote: string;
  summary: {
    nearbySafeHavensCount: number;
    nearbyRoadHazardsCount: number;
    nearbyTransitCount: number;
    lightingProxySegmentsCount: number;
    litSegmentCount: number;
  };
  nearestSafeHavens: SafeHavenItemDto[];
  nearbyHazards: Array<{ id: string; name: string; category: string }>;
}

export interface RoadsideRescueResult {
  report: { id: string; description: string; createdAt: string };
  reportNotice: string;
  emergencyNotificationId: string | null;
  nearbyAssistance: SafeHavenItemDto[];
  trustedContacts: Array<{
    id: string;
    name: string;
    phone: string;
    relation: string | null;
  }>;
}

export interface StaffBuddyRequestItem {
  id: string;
  requesterId: string;
  accepterId: string | null;
  requestType: 'STAFF_ESCORT' | 'BUDDY_WALK';
  workplaceName: string;
  originLabel: string;
  destinationLabel: string;
  meetupNote: string | null;
  departureWindowStart: string;
  departureWindowEnd: string;
  status:
    | 'OPEN'
    | 'ASSIGNED'
    | 'ACKNOWLEDGED'
    | 'ACCEPTED'
    | 'IN_PROGRESS'
    | 'COMPLETED'
    | 'CANCELLED';
  requester?: { id: string; name: string | null };
  accepter?: { id: string; name: string | null } | null;
}

export interface WorkplaceDuressAlertItem {
  id: string;
  userId?: string;
  workplaceName: string;
  locationLabel: string;
  lat?: number | null;
  lon?: number | null;
  locationUpdatedAt?: string | null;
  silentMode: boolean;
  ackTimeoutSeconds: number;
  ackDeadlineAt: string;
  notifiedResponderIds?: string[];
  status: 'ACTIVE' | 'ACKNOWLEDGED' | 'ESCALATED' | 'RESOLVED' | 'FALSE_ALARM';
  responderName: string | null;
  createdAt: string;
}

export interface HealthcareBuddySessionItem {
  id: string;
  workplaceName: string;
  shiftLabel: string;
  buddyContactName: string | null;
  buddyContactPhone: string | null;
  checkInIntervalMinutes: number;
  graceMinutes: number;
  status: 'ACTIVE' | 'OVERDUE' | 'ESCALATED' | 'ENDED';
  nextCheckInDueAt: string;
  lastCheckInAt: string | null;
  missedCount: number;
}

export type ConfidentialIncidentCategory =
  | 'HARASSMENT'
  | 'THREATS'
  | 'ASSAULT'
  | 'UNSAFE_SITUATION'
  | 'STALKING_INTRUSION'
  | 'WORKPLACE_RETALIATION'
  | 'OTHER';

export type EvidenceAttachmentType =
  | 'PHOTO_REF'
  | 'AUDIO_REF'
  | 'DOCUMENT_REF'
  | 'WITNESS_REF';

export interface ConfidentialIncidentItem {
  id: string;
  referenceCode: string;
  workplaceName: string;
  locationArea: string;
  category: ConfidentialIncidentCategory;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  description: string;
  isAnonymous: boolean;
  status: 'SUBMITTED' | 'ACKNOWLEDGED' | 'UNDER_REVIEW' | 'ESCALATED' | 'RESOLVED';
  escalatedToTarget: string | null;
  resolutionNote: string | null;
  attachments: Array<{
    id: string;
    attachmentType: EvidenceAttachmentType;
    label: string;
    referenceValue: string;
    sha256Checksum: string | null;
  }>;
  auditLogs: Array<{
    id: string;
    actorRole: string;
    action: string;
    note: string | null;
    createdAt: string;
  }>;
  createdAt: string;
}

export interface HealthcareDashboardData {
  workplaceName: string;
  duressAlerts: WorkplaceDuressAlertItem[];
  escortRequests: StaffBuddyRequestItem[];
  activeBuddySession: HealthcareBuddySessionItem | null;
  buddySecondsUntilDue: number | null;
  myConfidentialReports: ConfidentialIncidentItem[];
  trustedContacts: DriverTrustedContact[];
}

export type TransitLegMode =
  | 'WALK'
  | 'BUS'
  | 'TRAIN_METRO'
  | 'AUTO_CAB'
  | 'ESCORT_LAST_MILE';

export type TransitLegStatus =
  | 'PENDING'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'DELAYED';

export interface CommuterLegItem {
  id: string;
  orderIndex: number;
  mode: TransitLegMode;
  fromLabel: string;
  toLabel: string;
  status: TransitLegStatus;
}

export interface CommuterJourneyItem {
  id: string;
  title: string;
  originLabel: string;
  destinationLabel: string;
  rendezvousPoint: string | null;
  expectedArrivalAt: string;
  checkInGraceMinutes: number;
  status:
    | 'PLANNED'
    | 'ACTIVE'
    | 'ARRIVED'
    | 'OVERDUE'
    | 'ASSISTANCE_REQUESTED'
    | 'CANCELLED';
  arrivedAt: string | null;
  legs: CommuterLegItem[];
}

export interface SafeWaitingEvaluation {
  evaluatedAt: string;
  center: { lat: number; lon: number; radiusMeters: number };
  epistemicNote: string;
  summary: {
    verifiedOpenCount: number;
    totalWaitingOptionsCount: number;
    transitStopsCount: number;
    nearbyHazardsCount: number;
  };
  waitingSpots: SafeHavenItemDto[];
  transitPoints: Array<{ id: string; name: string; category: string }>;
  nearbyHazards: Array<{ id: string; name: string; category: string }>;
}

export interface CommuterDashboardData {
  activeJourney: CommuterJourneyItem | null;
  recentJourneys: CommuterJourneyItem[];
  trustedContacts: DriverTrustedContact[];
}

// ---------- DRIVER ----------

export async function fetchDriverDashboard(): Promise<DriverDashboardData> {
  const res = await apiClient.get<DriverDashboardData>(
    '/role-modules/driver/dashboard',
  );
  return res.data;
}

export async function startDriverShift(input: {
  vehicleLabel?: string;
  plannedShiftHours?: number;
}) {
  const res = await apiClient.post('/role-modules/driver/shift/start', input);
  return res.data;
}

export async function recordDriverFatigueCheckIn(input: {
  sessionId?: string;
  action: DriverFatigueAction;
  fatigueScore: number;
  symptoms?: string[];
  notes?: string;
  clientId?: string;
}) {
  const res = await apiClient.post(
    '/role-modules/driver/fatigue-check-in',
    input,
  );
  return res.data;
}

export async function evaluatePickupDrop(input: {
  lat: number;
  lon: number;
  label?: string;
}): Promise<PickupDropEvaluation> {
  const res = await apiClient.post<PickupDropEvaluation>(
    '/role-modules/driver/pickup-drop-check',
    input,
  );
  return res.data;
}

export async function triggerRoadsideRescue(input: {
  lat: number;
  lon: number;
  issueSummary: string;
  consentGranted: boolean;
  notifyGuardians?: boolean;
}): Promise<RoadsideRescueResult> {
  const res = await apiClient.post<RoadsideRescueResult>(
    '/role-modules/driver/roadside-rescue',
    input,
  );
  return res.data;
}

// ---------- HEALTHCARE (Silent SOS, Escorts & Buddy, Confidential Reports) ----------

export async function fetchHealthcareDashboard(): Promise<HealthcareDashboardData> {
  const res = await apiClient.get<HealthcareDashboardData>(
    '/role-modules/healthcare/dashboard',
  );
  return res.data;
}

export async function triggerWorkplaceDuress(input: {
  workplaceName?: string;
  locationLabel: string;
  lat?: number;
  lon?: number;
  silentMode?: boolean;
  ackTimeoutSeconds?: number;
  clientId?: string;
}): Promise<{
  alert: WorkplaceDuressAlertItem;
  respondersNotifiedCount: number;
  honestFallbackNotice?: string | null;
}> {
  const res = await apiClient.post('/role-modules/healthcare/duress', input);
  return res.data;
}

export async function updateDuressLocation(
  alertId: string,
  lat: number,
  lon: number,
): Promise<WorkplaceDuressAlertItem> {
  const res = await apiClient.patch<WorkplaceDuressAlertItem>(
    `/role-modules/healthcare/duress/${alertId}/location`,
    { lat, lon },
  );
  return res.data;
}

export async function respondDuressAlert(
  id: string,
  action: 'ACKNOWLEDGE' | 'RESOLVE' | 'FALSE_ALARM',
  resolutionNote?: string,
): Promise<WorkplaceDuressAlertItem> {
  const res = await apiClient.patch<WorkplaceDuressAlertItem>(
    `/role-modules/healthcare/duress/${id}`,
    { action, resolutionNote },
  );
  return res.data;
}

export async function createEscortOrBuddyRequest(input: {
  requestType?: 'STAFF_ESCORT' | 'BUDDY_WALK';
  workplaceName?: string;
  originLabel: string;
  destinationLabel: string;
  meetupNote?: string;
  departureWindowMinutes?: number;
}): Promise<StaffBuddyRequestItem> {
  const res = await apiClient.post<StaffBuddyRequestItem>(
    '/role-modules/healthcare/escorts',
    input,
  );
  return res.data;
}

export async function respondEscortOrBuddyRequest(
  id: string,
  action: 'ASSIGN' | 'ACKNOWLEDGE' | 'ACCEPT' | 'START' | 'COMPLETE' | 'CANCEL',
): Promise<StaffBuddyRequestItem> {
  const res = await apiClient.patch<StaffBuddyRequestItem>(
    `/role-modules/healthcare/escorts/${id}`,
    { action },
  );
  return res.data;
}

export async function startHealthcareBuddySession(input: {
  workplaceName?: string;
  shiftLabel: string;
  buddyContactName?: string;
  buddyContactPhone?: string;
  checkInIntervalMinutes?: number;
  graceMinutes?: number;
}): Promise<HealthcareBuddySessionItem> {
  const res = await apiClient.post<HealthcareBuddySessionItem>(
    '/role-modules/healthcare/buddy-sessions/start',
    input,
  );
  return res.data;
}

export async function recordHealthcareBuddyCheckIn(input: {
  sessionId: string;
  clientId?: string;
}) {
  const res = await apiClient.post(
    '/role-modules/healthcare/buddy-sessions/check-in',
    input,
  );
  return res.data;
}

export async function endHealthcareBuddySession(sessionId: string) {
  const res = await apiClient.post(
    `/role-modules/healthcare/buddy-sessions/${sessionId}/end`,
  );
  return res.data;
}

export async function createConfidentialIncident(input: {
  workplaceName?: string;
  locationArea: string;
  lat?: number;
  lon?: number;
  category: ConfidentialIncidentCategory;
  severity?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  description: string;
  isAnonymous?: boolean;
  attachments?: Array<{
    attachmentType: EvidenceAttachmentType;
    label: string;
    referenceValue: string;
    sha256Checksum?: string;
  }>;
}): Promise<ConfidentialIncidentItem> {
  const res = await apiClient.post<ConfidentialIncidentItem>(
    '/role-modules/healthcare/incidents',
    input,
  );
  return res.data;
}

export async function escalateConfidentialIncident(
  id: string,
  escalatedToTarget?: string,
  note?: string,
): Promise<ConfidentialIncidentItem> {
  const res = await apiClient.post<ConfidentialIncidentItem>(
    `/role-modules/healthcare/incidents/${id}/escalate`,
    { escalatedToTarget, note },
  );
  return res.data;
}

// ---------- COMMON BASE: MULTI-MODAL JOURNEY & SAFE WAITING ----------

export async function fetchCommuterDashboard(): Promise<CommuterDashboardData> {
  const res = await apiClient.get<CommuterDashboardData>(
    '/role-modules/commuter/dashboard',
  );
  return res.data;
}

export async function createCommuterJourney(input: {
  title: string;
  originLabel: string;
  destinationLabel: string;
  rendezvousPoint?: string;
  expectedArrivalMinutes?: number;
  checkInGraceMinutes?: number;
  legs: Array<{
    mode: TransitLegMode;
    fromLabel: string;
    toLabel: string;
    notes?: string;
  }>;
}): Promise<CommuterJourneyItem> {
  const res = await apiClient.post<CommuterJourneyItem>(
    '/role-modules/commuter/journeys',
    input,
  );
  return res.data;
}

export async function updateCommuterLegStatus(
  journeyId: string,
  legId: string,
  status: TransitLegStatus,
): Promise<CommuterJourneyItem> {
  const res = await apiClient.patch<CommuterJourneyItem>(
    `/role-modules/commuter/journeys/${journeyId}/legs/${legId}`,
    { status },
  );
  return res.data;
}

export async function evaluateSafeWaiting(
  lat: number,
  lon: number,
  radiusMeters: number = 1500,
): Promise<SafeWaitingEvaluation> {
  const res = await apiClient.get<SafeWaitingEvaluation>(
    '/role-modules/commuter/safe-waiting',
    { params: { lat, lon, radiusMeters } },
  );
  return res.data;
}

export async function confirmCommuterArrival(
  journeyId: string,
  outcome: 'ARRIVED' | 'ASSISTANCE_REQUESTED',
  assistanceNote?: string,
  clientConfirmId?: string,
) {
  const res = await apiClient.post(
    `/role-modules/commuter/journeys/${journeyId}/confirm`,
    { outcome, assistanceNote, clientConfirmId },
  );
  return res.data;
}
