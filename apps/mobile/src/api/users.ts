import { apiClient } from './client';
import type { OnboardingStatus } from '../store/authStore';

export type AppRoleCode =
  | 'DRIVER'
  | 'DELIVERY_PARTNER'
  | 'NURSE'
  | 'DOCTOR'
  | 'HOSPITAL_STAFF'
  | 'NIGHT_SHIFT_WORKER'
  | 'STUDENT'
  | 'GENERAL_COMMUTER'
  | 'PASSENGER'
  | 'GUARDIAN'
  | 'ADMIN';

export type ShiftType = 'DAY' | 'EVENING' | 'NIGHT' | 'ROTATIONAL';

export interface GuardianItem {
  id: string;
  userId: string;
  name: string;
  phone: string;
  relation?: string;
  priority: number;
  status?: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'REVOKED';
  guardianUserId?: string | null;
  createdAt: string;
}

export interface EscalationConfig {
  push?: boolean;
  sms?: boolean;
  call?: boolean;
  smsDelay?: number;
  callDelay?: number;
}

export interface OccupationProfileInput {
  roleCode: AppRoleCode;
  workplaceName?: string;
  workplaceType?: string;
  workLocation?: string;
  shiftType?: ShiftType;
  deliveryPlatform?: string;
  workCategory?: string;
  driverCategory?: string;
  vehicleType?: string;
  institution?: string;
  travelPurpose?: string;
}

export interface RoutePreferences {
  preferWellLit?: boolean;
  preferPublicRoads?: boolean;
  avoidIsolated?: boolean;
  womenFocusedSafety?: boolean;
}

export interface ConsentInput {
  consentType: string;
  granted: boolean;
  version?: string;
}

export interface UserProfile {
  id: string;
  phone: string;
  name?: string | null;
  profession?: string | null;
  gender?: string | null;
  homeLat?: number | null;
  homeLon?: number | null;
  onboardingStatus?: OnboardingStatus;
  onboardingStep?: string | null;
  activeRoleCode?: AppRoleCode | null;
  roles?: AppRoleCode[];
  permissions?: string[];
  routePreferences?: RoutePreferences | null;
  occupationProfiles?: OccupationProfileInput[];
  consents?: ConsentInput[];
  escalationConfig?: EscalationConfig | null;
  guardians?: GuardianItem[];
}

export async function getProfile(): Promise<UserProfile> {
  const res = await apiClient.get<UserProfile>('/users/me');
  return res.data;
}

export async function updateOnboarding(data: {
  name?: string;
  profession?: string;
  gender?: string;
  homeLat?: number;
  homeLon?: number;
  roles?: AppRoleCode[];
  activeRoleCode?: AppRoleCode;
  occupationProfiles?: OccupationProfileInput[];
  routePreferences?: RoutePreferences;
  consents?: ConsentInput[];
  onboardingStep?: string;
  complete?: boolean;
}): Promise<UserProfile> {
  const res = await apiClient.patch<UserProfile>('/users/me/onboarding', data);
  return res.data;
}

export async function switchActiveRole(
  roleCode: AppRoleCode,
): Promise<UserProfile> {
  const res = await apiClient.patch<UserProfile>('/users/me/active-role', {
    roleCode,
  });
  return res.data;
}

export async function listGuardians(): Promise<GuardianItem[]> {
  const res = await apiClient.get<GuardianItem[]>('/users/me/guardians');
  return res.data;
}

export async function createGuardian(data: {
  name: string;
  phone: string;
  relation?: string;
  priority?: number;
}): Promise<GuardianItem> {
  const res = await apiClient.post<GuardianItem>('/users/me/guardians', data);
  return res.data;
}

export async function deleteGuardian(id: string): Promise<GuardianItem> {
  const res = await apiClient.delete<GuardianItem>(`/users/me/guardians/${id}`);
  return res.data;
}

export async function updateEscalationConfig(
  config: EscalationConfig,
): Promise<UserProfile> {
  const res = await apiClient.patch<UserProfile>(
    '/users/me/escalation-config',
    config,
  );
  return res.data;
}

export type SavedPlaceCategory =
  | 'HOME'
  | 'WORK'
  | 'CAMPUS'
  | 'HOSPITAL'
  | 'FAVORITE';

export interface SavedPlaceItem {
  id: string;
  label: string;
  category: SavedPlaceCategory;
  address: string;
  lat: number;
  lon: number;
  createdAt: string;
}

export async function listSavedPlaces(): Promise<SavedPlaceItem[]> {
  const res = await apiClient.get<SavedPlaceItem[]>('/users/me/saved-places');
  return res.data;
}

export async function createSavedPlace(input: {
  label: string;
  category?: SavedPlaceCategory;
  address: string;
  lat: number;
  lon: number;
}): Promise<SavedPlaceItem> {
  const res = await apiClient.post<SavedPlaceItem>(
    '/users/me/saved-places',
    input,
  );
  return res.data;
}

export async function deleteSavedPlace(
  id: string,
): Promise<{ deleted: true; id: string }> {
  const res = await apiClient.delete<{ deleted: true; id: string }>(
    `/users/me/saved-places/${id}`,
  );
  return res.data;
}
