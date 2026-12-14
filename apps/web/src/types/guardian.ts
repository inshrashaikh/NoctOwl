export type LocationFreshness = "LIVE" | "STALE" | "OFFLINE" | "NOT_SHARING";
export type MemberNavigationStatus =
  | "ACTIVE_NAVIGATION"
  | "LOCATION_SHARING"
  | "COMPLETED"
  | "IDLE";

export interface LinkedMemberLocation {
  lat: number;
  lon: number;
  accuracy: number | null;
  speed: number | null;
  heading: number | null;
  timestamp: string;
}

export interface LinkedMemberTrip {
  id: string;
  title: string | null;
  status: string;
  startTime: string | null;
  startLat: number | null;
  startLon: number | null;
  endLat: number | null;
  endLon: number | null;
  plannedRouteCoords: Array<[number, number]>;
  trailCoords: Array<[number, number]>;
}

export interface LinkedMemberEmergencySummary {
  id: string;
  source: string;
  state: string;
  lat: number | null;
  lon: number | null;
  accuracyMeters: number | null;
  locationCapturedAt: string | null;
  escalatedAt: string | null;
  acknowledgedAt: string | null;
  createdAt: string;
}

export interface LinkedGuardianMember {
  guardianContactId: string;
  ownerUserId: string;
  memberName: string;
  relationship: string | null;
  activeRoleCode: string | null;
  driverSafetyEnabled: boolean;
  vehicleCategory: string | null;
  sharingActive: boolean;
  sharingStatus: LocationFreshness;
  navigationStatus?: MemberNavigationStatus;
  latestLocation: LinkedMemberLocation | null;
  activeTrip: LinkedMemberTrip | null;
  activeEmergency: LinkedMemberEmergencySummary | null;
  linkedAt: string;
}

export interface EmergencyDeliveryRecord {
  id: string;
  channel: "PUSH" | "SMS" | "CALL" | "WEBSOCKET";
  status: string;
  recipientName: string | null;
  targetMasked: string | null;
  failureReason: string | null;
  deliveredAt: string | null;
}

export interface GuardianEmergencyItem {
  id: string;
  ownerUserId: string;
  memberName: string;
  relationship: string | null;
  tripId: string | null;
  source: string;
  state: string;
  confidenceScore: number | null;
  lat: number | null;
  lon: number | null;
  accuracyMeters: number | null;
  locationCapturedAt: string | null;
  escalatedAt: string | null;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  resolutionReason: string | null;
  createdAt: string;
  deliveries: EmergencyDeliveryRecord[];
}

export interface PairingRequestsPayload {
  ownedRequests: Array<{
    id: string;
    codePrefix: string;
    status: string;
    guardianLabel: string | null;
    relationship: string | null;
    expiresAt: string;
    claimedAt: string | null;
    respondedAt: string | null;
  }>;
  claimedRequests: Array<{
    id: string;
    status: string;
    relationship: string | null;
    ownerName: string;
    claimedAt: string | null;
    respondedAt: string | null;
  }>;
}

export interface WsTokenResponse {
  token: string;
  socketUrl: string;
}

export type SafetyZoneLevel =
  | "HIGH_RISK"
  | "MODERATE_RISK"
  | "POSITIVE_INDICATOR"
  | "UNKNOWN_DATA";

export interface WebSafetyZoneFeature {
  id: string;
  name: string;
  zoneLevel: SafetyZoneLevel;
  lat: number;
  lon: number;
  radiusMeters: number;
  severity: string;
  source: string;
  verificationStatus: string;
  explanation: string;
}

export interface WebSafetyMarker {
  id: string;
  name: string;
  category: string;
  layerType: string;
  lat: number;
  lon: number;
  source: string;
  verificationStatus: string;
  address?: string | null;
}

export interface WebSafetyLayersResponse {
  markers: WebSafetyMarker[];
  safetyZones: WebSafetyZoneFeature[];
}
