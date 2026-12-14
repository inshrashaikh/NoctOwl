import { apiClient } from './client';

export type VehicleCategory =
  | 'CAR'
  | 'MOTORCYCLE'
  | 'AUTO_RICKSHAW'
  | 'OTHER';
export type DriverSensitivityMode = 'STANDARD' | 'CONSERVATIVE';
export type EmergencyEventSource =
  | 'ACCIDENT_SENSOR'
  | 'ROUTE_DEVIATION'
  | 'MANUAL_SOS'
  | 'INACTIVITY';
export type EmergencyEventState =
  | 'DETECTED'
  | 'AWAITING_CONFIRMATION'
  | 'CANCELLED'
  | 'ESCALATED'
  | 'NOTIFIED'
  | 'RESOLVED';

export interface DriverSafetyProfileDto {
  id?: string;
  userId: string;
  enabled: boolean;
  vehicleCategory: VehicleCategory;
  accidentDetectionConsent: boolean;
  emergencyLocationConsent: boolean;
  routeDeviationConsent: boolean;
  confirmationCountdownSec: number;
  sensitivityMode: DriverSensitivityMode;
  primaryGuardianContactId: string | null;
  consentGrantedAt: string | null;
}

export interface DriverSafetyResponse {
  profile: DriverSafetyProfileDto;
  guardians: Array<{
    id: string;
    name: string;
    phone: string;
    relation?: string | null;
    status: string;
    guardianUserId?: string | null;
  }>;
  limitationsNotice: string;
}

export interface EmergencyDeliveryDto {
  id: string;
  channel: 'PUSH' | 'SMS' | 'CALL' | 'WEBSOCKET';
  recipientName?: string | null;
  targetMasked?: string | null;
  status: string;
  failureReason?: string | null;
  deliveredAt?: string | null;
}

export interface EmergencyEventDto {
  id: string;
  userId: string;
  tripId?: string | null;
  source: EmergencyEventSource;
  state: EmergencyEventState;
  confidenceScore?: number | null;
  lat?: number | null;
  lon?: number | null;
  accuracyMeters?: number | null;
  locationCapturedAt?: string | null;
  confirmationDeadlineAt?: string | null;
  escalatedAt?: string | null;
  resolvedAt?: string | null;
  resolutionReason?: string | null;
  createdAt: string;
  deliveries?: EmergencyDeliveryDto[];
}

export interface PairingCodeResponse {
  requestId: string;
  pairingCode: string;
  qrPayload?: string;
  expiresAt: string;
  ttlMinutes: number;
  status: string;
}

export interface LocationSharingStatusDto {
  sharingActive: boolean;
  activeTripId: string | null;
  activeTripTitle: string | null;
  activeTripStatus: string | null;
  autoShareTrips: boolean;
  sharedGuardians: Array<{
    guardianContactId: string;
    name: string;
    relation?: string | null;
    expiresAt?: string | null;
  }>;
  acceptedGuardianCount: number;
}

export interface PairingRequestsResponse {
  ownedRequests: Array<{
    id: string;
    codePrefix: string;
    status: string;
    guardianLabel?: string | null;
    relationship?: string | null;
    expiresAt: string;
    claimedAt?: string | null;
    respondedAt?: string | null;
    guardianName?: string | null;
    guardianPhoneMasked?: string | null;
  }>;
  claimedRequests: Array<{
    id: string;
    status: string;
    relationship?: string | null;
    ownerName: string;
    claimedAt?: string | null;
    respondedAt?: string | null;
  }>;
}

export async function getDriverSafetyProfile(): Promise<DriverSafetyResponse> {
  const { data } = await apiClient.get<DriverSafetyResponse>('/safety/driver-profile');
  return data;
}

export async function saveDriverSafetyProfile(payload: {
  enabled: boolean;
  vehicleCategory: VehicleCategory;
  accidentDetectionConsent: boolean;
  emergencyLocationConsent: boolean;
  routeDeviationConsent?: boolean;
  confirmationCountdownSec?: number;
  sensitivityMode?: DriverSensitivityMode;
  primaryGuardianContactId?: string;
}): Promise<{ profile: DriverSafetyProfileDto; limitationsNotice: string }> {
  const { data } = await apiClient.put<{
    profile: DriverSafetyProfileDto;
    limitationsNotice: string;
  }>('/safety/driver-profile', payload);
  return data;
}

export async function reportEmergencyEvent(payload: {
  source: EmergencyEventSource;
  tripId?: string;
  clientId?: string;
  confidenceScore?: number;
  sensorSummary?: Record<string, unknown>;
  lat?: number;
  lon?: number;
  accuracyMeters?: number;
  locationCapturedAt?: string;
  immediate?: boolean;
  countdownSeconds?: number;
}): Promise<EmergencyEventDto> {
  const { data } = await apiClient.post<EmergencyEventDto>(
    '/safety/emergencies/report',
    payload,
  );
  return data;
}

export async function confirmEmergencySafe(
  eventId: string,
  payload: { reason?: string; note?: string },
): Promise<EmergencyEventDto> {
  const { data } = await apiClient.post<EmergencyEventDto>(
    `/safety/emergencies/${eventId}/confirm-safe`,
    payload,
  );
  return data;
}

export async function escalateEmergencyNow(
  eventId: string,
  payload: {
    lat?: number;
    lon?: number;
    accuracyMeters?: number;
    reason?: string;
  },
): Promise<EmergencyEventDto> {
  const { data } = await apiClient.post<EmergencyEventDto>(
    `/safety/emergencies/${eventId}/escalate`,
    payload,
  );
  return data;
}

export async function resolveEmergencyEvent(
  eventId: string,
  note?: string,
): Promise<EmergencyEventDto> {
  const { data } = await apiClient.post<EmergencyEventDto>(
    `/safety/emergencies/${eventId}/resolve`,
    { note },
  );
  return data;
}

export async function listMyEmergencies(): Promise<EmergencyEventDto[]> {
  const { data } = await apiClient.get<EmergencyEventDto[]>('/safety/emergencies');
  return data;
}

export async function createPairingCode(payload?: {
  guardianLabel?: string;
  ttlMinutes?: number;
}): Promise<PairingCodeResponse> {
  const { data } = await apiClient.post<PairingCodeResponse>(
    '/guardians/pairing-codes',
    payload ?? {},
  );
  return data;
}

export async function listPairingRequests(): Promise<PairingRequestsResponse> {
  const { data } = await apiClient.get<PairingRequestsResponse>(
    '/guardians/pairing-requests',
  );
  return data;
}

export async function respondPairingRequest(
  requestId: string,
  approve: boolean,
  relationship?: string,
): Promise<unknown> {
  const { data } = await apiClient.post(
    `/guardians/pairing-requests/${requestId}/respond`,
    { approve, relationship },
  );
  return data;
}

export async function revokeGuardianLink(
  guardianContactId: string,
): Promise<unknown> {
  const { data } = await apiClient.delete(
    `/guardians/links/${guardianContactId}`,
  );
  return data;
}

export async function shareTripWithGuardianApi(
  tripId: string,
  guardianContactId: string,
  expiresInMinutes?: number,
): Promise<unknown> {
  const { data } = await apiClient.post(`/trips/${tripId}/share`, {
    guardianContactId,
    expiresInMinutes,
  });
  return data;
}

export async function revokeTripShareApi(
  tripId: string,
  guardianContactId: string,
): Promise<unknown> {
  const { data } = await apiClient.delete(
    `/trips/${tripId}/share/${guardianContactId}`,
  );
  return data;
}

export async function getLocationSharingStatus(): Promise<LocationSharingStatusDto> {
  const { data } = await apiClient.get<LocationSharingStatusDto>(
    '/guardians/sharing/status',
  );
  return data;
}

export async function updateAutoSharePreference(
  autoShareTrips: boolean,
): Promise<{ autoShareTrips: boolean }> {
  const { data } = await apiClient.patch<{ autoShareTrips: boolean }>(
    '/guardians/sharing/preference',
    { autoShareTrips },
  );
  return data;
}

export async function startLocationSharingSession(payload?: {
  tripId?: string;
  durationMinutes?: number;
  guardianContactIds?: string[];
}): Promise<{
  tripId: string;
  tripTitle: string | null;
  expiresAt: string;
  sharedWithCount: number;
}> {
  const { data } = await apiClient.post<{
    tripId: string;
    tripTitle: string | null;
    expiresAt: string;
    sharedWithCount: number;
  }>('/guardians/sharing/start', payload ?? {});
  return data;
}

export async function stopLocationSharingSession(
  tripId?: string,
): Promise<{ stoppedCount: number }> {
  const { data } = await apiClient.post<{ stoppedCount: number }>(
    '/guardians/sharing/stop',
    tripId ? { tripId } : {},
  );
  return data;
}
