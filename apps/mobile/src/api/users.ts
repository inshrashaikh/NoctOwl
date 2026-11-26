import { apiClient } from './client';

export interface GuardianItem {
  id: string;
  userId: string;
  name: string;
  phone: string;
  relation?: string;
  priority: number;
  createdAt: string;
}

export interface EscalationConfig {
  push?: boolean;
  sms?: boolean;
  call?: boolean;
  smsDelay?: number;
  callDelay?: number;
}

export interface UserProfile {
  id: string;
  phone: string;
  name?: string | null;
  profession?: string | null;
  gender?: string | null;
  homeLat?: number | null;
  homeLon?: number | null;
  escalationConfig?: EscalationConfig | null;
  guardians?: GuardianItem[];
}

export async function getProfile(): Promise<UserProfile> {
  const res = await apiClient.get<UserProfile>('/users/me');
  return res.data;
}

export async function updateOnboarding(data: {
  profession: string;
  gender: string;
  homeLat?: number;
  homeLon?: number;
}): Promise<UserProfile> {
  const res = await apiClient.patch<UserProfile>('/users/me/onboarding', data);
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
