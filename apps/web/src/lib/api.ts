import type {
  GuardianEmergencyItem,
  LinkedGuardianMember,
  PairingRequestsPayload,
  WebSafetyLayersResponse,
  WsTokenResponse,
} from "@/types/guardian";
import type {
  AdminTrip,
  AdminTripDetail,
  AdminUser,
  AdminUserDetail,
  AnalyticsOverview,
  AppRoleCode,
  AuthRequestOtpResponse,
  AuthVerifyResponse,
  CurrentUser,
  DateRangeFilters,
  ListTripsFilters,
  ListUsersFilters,
  NotificationDeliveryStatsResponse,
  PaginatedResponse,
  RiskBucketItem,
  Role,
  TripStatsResponse,
} from "@/types/admin";

export function getApiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000";
}

export class ApiError extends Error {
  readonly status: number;
  readonly details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

function buildQueryString(
  params: Record<string, string | number | undefined>,
): string {
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      searchParams.set(key, String(value));
    }
  }
  const query = searchParams.toString();
  return query ? `?${query}` : "";
}

async function requestUrl<T>(
  url: string,
  options: RequestInit & { skipAuthRedirect?: boolean } = {},
): Promise<T> {
  const { skipAuthRedirect, headers, ...rest } = options;

  const mergedHeaders = new Headers(headers);
  if (!mergedHeaders.has("Content-Type") && rest.body) {
    mergedHeaders.set("Content-Type", "application/json");
  }

  const response = await fetch(url, {
    ...rest,
    credentials: "include",
    headers: mergedHeaders,
  });

  if (response.status === 401 && !skipAuthRedirect) {
    if (
      typeof window !== "undefined" &&
      !window.location.pathname.startsWith("/login")
    ) {
      window.dispatchEvent(new Event("noctowl:unauthorized"));
    }
  }

  if (!response.ok) {
    let message = `Request failed with status ${response.status}`;
    let details: unknown;
    try {
      const errorBody = (await response.json()) as {
        message?: string | string[];
      };
      details = errorBody;
      if (Array.isArray(errorBody.message)) {
        message = errorBody.message.join(", ");
      } else if (typeof errorBody.message === "string") {
        message = errorBody.message;
      }
    } catch {
      // Ignore JSON parse errors on non-JSON error responses
    }
    throw new ApiError(message, response.status, details);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

function requestProxy<T>(
  path: string,
  options: RequestInit & { skipAuthRedirect?: boolean } = {},
): Promise<T> {
  return requestUrl<T>(`/api/proxy${path}`, options);
}

export interface SafeRouteManeuver {
  instruction: string;
  lengthKm: number;
  timeSeconds: number;
  type: number;
  streetNames?: string[];
}

export interface SafeRouteAlternative {
  tripId: string;
  kind?: "safety_prioritized" | "balanced" | "shortest";
  label?: string;
  distanceKm: number;
  etaMinutes: number;
  recommended?: boolean;
  riskScore?: number | null;
  dataConfidence?: number;
  scoringVersion?: string;
  riskFactors?: string[];
  blackSpotsOnRoute?: number;
  publicPresence?: {
    method: string;
    visibilityScore: number;
    lightingSummary: string;
    safeZonesNearby: number;
    limitation: string;
  };
  legs: Array<{
    summary: { length: number; time: number };
    shape: string;
    maneuvers?: SafeRouteManeuver[];
  }>;
}

export interface SafeRouteResponse {
  tripId: string;
  recommended: SafeRouteAlternative;
  shortest: SafeRouteAlternative;
  balanced?: SafeRouteAlternative;
  alternatives: SafeRouteAlternative[];
  coverage: {
    supported: boolean;
    city: string;
    limitationNotice?: string;
  };
  riskScore: number;
  dataConfidence: number;
  scoringVersion: string;
  riskFactors: string[];
  blackSpotsOnRoute?: number;
}

export const apiClient = {
  requestOtp(phone: string): Promise<AuthRequestOtpResponse> {
    return requestUrl<AuthRequestOtpResponse>("/api/auth/otp/request", {
      method: "POST",
      body: JSON.stringify({ phone }),
      skipAuthRedirect: true,
    });
  },

  verifyOtp(
    phone: string,
    otp: string,
    requestId: string,
  ): Promise<AuthVerifyResponse> {
    return requestUrl<AuthVerifyResponse>("/api/auth/otp/verify", {
      method: "POST",
      body: JSON.stringify({ phone, otp, requestId }),
      skipAuthRedirect: true,
    });
  },

  refreshSession(): Promise<{ refreshed: boolean }> {
    return requestUrl<{ refreshed: boolean }>("/api/auth/refresh", {
      method: "POST",
      skipAuthRedirect: true,
    });
  },

  logout(): Promise<{ success: boolean }> {
    return requestUrl<{ success: boolean }>("/api/auth/logout", {
      method: "POST",
      skipAuthRedirect: true,
    });
  },

  getMe(): Promise<CurrentUser> {
    return requestProxy<CurrentUser>("/users/me");
  },

  updateOnboarding(payload: Record<string, unknown>): Promise<CurrentUser> {
    return requestProxy<CurrentUser>("/users/me/onboarding", {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  switchActiveRole(roleCode: AppRoleCode): Promise<CurrentUser> {
    return requestProxy<CurrentUser>("/users/me/active-role", {
      method: "PATCH",
      body: JSON.stringify({ roleCode }),
    });
  },

  getJourneyPatterns(): Promise<{
    consentRequired: boolean;
    message?: string;
    disclaimer?: string;
    patterns: {
      totalTripsAnalyzed: number;
      commonDepartureHours: Array<{ window: string; tripCount: number }>;
      frequentDestinations: Array<{
        lat: number;
        lon: number;
        count: number;
        sampleTitle?: string | null;
      }>;
      totalHarshEvents: number;
      harshBreakdown: Record<string, number>;
    } | null;
  }> {
    return requestProxy("/users/me/patterns");
  },

  listUserTrips(): Promise<
    Array<{
      id: string;
      title: string | null;
      status: string;
      startLat: number | null;
      startLon: number | null;
      endLat: number | null;
      endLon: number | null;
      createdAt: string;
    }>
  > {
    return requestProxy("/trips");
  },

  createTrip(payload: {
    title?: string;
    startLat?: number;
    startLon?: number;
    endLat?: number;
    endLon?: number;
  }): Promise<{ id: string }> {
    return requestProxy("/trips", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  calculateSafeRoute(
    tripId: string,
    destination?: { endLat: number; endLon: number },
  ): Promise<SafeRouteResponse> {
    return requestProxy<SafeRouteResponse>(`/trips/${encodeURIComponent(tripId)}/safe-route`, {
      method: "POST",
      body: destination ? JSON.stringify(destination) : undefined,
    });
  },

  triggerEmergency(
    tripId?: string,
    coords?: { lat?: number; lon?: number },
  ): Promise<{ id?: string; notificationId?: string; state?: string; status?: string }> {
    return requestProxy("/safety/emergencies/report", {
      method: "POST",
      body: JSON.stringify({
        source: "MANUAL_SOS",
        immediate: true,
        ...(tripId ? { tripId } : {}),
        ...(typeof coords?.lat === "number" ? { lat: coords.lat } : {}),
        ...(typeof coords?.lon === "number" ? { lon: coords.lon } : {}),
      }),
    });
  },

  listUsers(
    filters: ListUsersFilters = {},
  ): Promise<PaginatedResponse<AdminUser>> {
    const query = buildQueryString({
      page: filters.page,
      limit: filters.limit,
      search: filters.search,
      role: filters.role || undefined,
      sortOrder: filters.sortOrder,
    });
    return requestProxy<PaginatedResponse<AdminUser>>(`/admin/users${query}`);
  },

  getUserDetail(id: string): Promise<AdminUserDetail> {
    return requestProxy<AdminUserDetail>(
      `/admin/users/${encodeURIComponent(id)}`,
    );
  },

  updateUserRole(id: string, role: Role): Promise<AdminUser> {
    return requestProxy<AdminUser>(
      `/admin/users/${encodeURIComponent(id)}/role`,
      {
        method: "PATCH",
        body: JSON.stringify({ role }),
      },
    );
  },

  deactivateUser(id: string): Promise<AdminUser> {
    return requestProxy<AdminUser>(
      `/admin/users/${encodeURIComponent(id)}/deactivate`,
      { method: "PATCH" },
    );
  },

  listTrips(
    filters: ListTripsFilters = {},
  ): Promise<PaginatedResponse<AdminTrip>> {
    const query = buildQueryString({
      page: filters.page,
      limit: filters.limit,
      status: filters.status || undefined,
      userId: filters.userId,
      from: filters.from,
      to: filters.to,
    });
    return requestProxy<PaginatedResponse<AdminTrip>>(`/admin/trips${query}`);
  },

  getTripDetail(id: string): Promise<AdminTripDetail> {
    return requestProxy<AdminTripDetail>(
      `/admin/trips/${encodeURIComponent(id)}`,
    );
  },

  forceEndTrip(id: string): Promise<AdminTrip> {
    return requestProxy<AdminTrip>(
      `/admin/trips/${encodeURIComponent(id)}/force-end`,
      { method: "PATCH" },
    );
  },

  getAnalyticsOverview(range: DateRangeFilters = {}): Promise<AnalyticsOverview> {
    const query = buildQueryString({ from: range.from, to: range.to });
    return requestProxy<AnalyticsOverview>(`/admin/analytics/overview${query}`);
  },

  getTripStats(range: DateRangeFilters = {}): Promise<TripStatsResponse> {
    const query = buildQueryString({ from: range.from, to: range.to });
    return requestProxy<TripStatsResponse>(`/admin/analytics/trips${query}`);
  },

  getRiskDistribution(range: DateRangeFilters = {}): Promise<RiskBucketItem[]> {
    const query = buildQueryString({ from: range.from, to: range.to });
    return requestProxy<RiskBucketItem[]>(`/admin/analytics/risk${query}`);
  },

  getNotificationStats(
    range: DateRangeFilters = {},
  ): Promise<NotificationDeliveryStatsResponse> {
    const query = buildQueryString({ from: range.from, to: range.to });
    return requestProxy<NotificationDeliveryStatsResponse>(
      `/admin/analytics/notifications${query}`,
    );
  },

  async exportTripsCsv(range: DateRangeFilters = {}): Promise<Blob> {
    const query = buildQueryString({ from: range.from, to: range.to });
    const response = await fetch(
      `/api/proxy/admin/analytics/export/trips${query}`,
      { credentials: "include" },
    );
    if (response.status === 401 && typeof window !== "undefined") {
      window.dispatchEvent(new Event("noctowl:unauthorized"));
    }
    if (!response.ok) {
      throw new ApiError(
        `Failed to export CSV (${response.status})`,
        response.status,
      );
    }
    return response.blob();
  },

  // --- Guardian Web Portal & Account Pairing ---
  claimPairingCode(payload: {
    code: string;
    relationship?: string;
    guardianLabel?: string;
  }): Promise<{
    requestId: string;
    status: string;
    ownerName: string;
    relationship: string | null;
    message: string;
  }> {
    return requestProxy("/guardians/pairing-codes/claim", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  listPairingRequests(): Promise<PairingRequestsPayload> {
    return requestProxy<PairingRequestsPayload>("/guardians/pairing-requests");
  },

  listLinkedMembers(): Promise<LinkedGuardianMember[]> {
    return requestProxy<LinkedGuardianMember[]>("/guardians/linked-members");
  },

  listGuardianEmergencies(): Promise<GuardianEmergencyItem[]> {
    return requestProxy<GuardianEmergencyItem[]>("/guardians/emergencies");
  },

  acknowledgeGuardianEmergency(eventId: string): Promise<{ id: string }> {
    return requestProxy<{ id: string }>(
      `/guardians/emergencies/${encodeURIComponent(eventId)}/acknowledge`,
      { method: "POST" },
    );
  },

  getWsToken(): Promise<WsTokenResponse> {
    return requestUrl<WsTokenResponse>("/api/auth/ws-token", {
      cache: "no-store",
      skipAuthRedirect: true,
    });
  },

  getMapSafetyLayers(params: {
    lat: number;
    lon: number;
    radiusMeters?: number;
  }): Promise<WebSafetyLayersResponse> {
    const query = buildQueryString({
      lat: params.lat.toFixed(6),
      lon: params.lon.toFixed(6),
      radiusMeters: params.radiusMeters ?? 4500,
      layers:
        "EMERGENCY_FACILITIES,SAFE_HAVEN_POINTS,ROAD_HAZARD_MARKERS,COMMUNITY_REPORTS",
    });
    return requestProxy<WebSafetyLayersResponse>(
      `/maps/intelligence/layers${query}`,
    );
  },
};
