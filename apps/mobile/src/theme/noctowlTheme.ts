import type { AppRoleCode } from '../api/users';

export type RoleModuleKey = 'COMMUTER' | 'DRIVER' | 'HEALTHCARE';

export const LIGHT_UI_THEME = {
  bgCanvas: '#F8FAFC',
  bgSurface: '#FFFFFF',
  bgMuted: '#F1F5F9',
  bgGlass: 'rgba(255, 255, 255, 0.94)',
  borderSubtle: '#E2E8F0',
  borderStrong: '#CBD5E1',
  textPrimary: '#0F172A',
  textSecondary: '#334155',
  textMuted: '#64748B',
  accentPrimary: '#2563EB',
  accentPrimarySoft: '#EFF6FF',
  accentSafety: '#059669',
  accentEmerald: '#059669',
  accentSafetySoft: '#ECFDF5',
  accentWarning: '#D97706',
  accentAmber: '#D97706',
  accentWarningSoft: '#FFFBEB',
  accentDanger: '#DC2626',
  accentDangerSoft: '#FEF2F2',
  accentPolice: '#1D4ED8',
  accentTransit: '#7C3AED',
  accentCyan: '#0891B2',
  radiusCard: 16,
  radiusControl: 12,
  radiusPill: 999,
} as const;

export const NOCTOWL_THEME = {
  bgDeep: '#F8FAFC',
  bgSurface: '#FFFFFF',
  bgCard: '#FFFFFF',
  bgCardElevated: '#F1F5F9',
  bgInput: '#F8FAFC',
  borderSubtle: '#E2E8F0',
  borderStrong: '#CBD5E1',
  textPrimary: '#0F172A',
  textSecondary: '#334155',
  textMuted: '#64748B',
  accentSky: '#2563EB',
  accentCyan: '#0891B2',
  emerald: '#059669',
  emeraldTint: '#ECFDF5',
  amber: '#D97706',
  amberTint: '#FFFBEB',
  crimson: '#DC2626',
  crimsonTint: '#FEF2F2',
  skyTint: '#EFF6FF',
} as const;

export interface RoleModuleDescriptor {
  key: RoleModuleKey;
  title: string;
  shortLabel: string;
  subtitle: string;
  accent: string;
  accentTint: string;
  primaryRoleCode: AppRoleCode;
  supportedCodes: AppRoleCode[];
  isCommonBase?: boolean;
}

export const ROLE_MODULE_META: Record<RoleModuleKey, RoleModuleDescriptor> = {
  COMMUTER: {
    key: 'COMMUTER',
    title: 'Multi-Modal & Safe Waiting Hub',
    shortLabel: 'Journey Hub',
    subtitle:
      'Multi-modal legs, Safe Waiting spots, and Arrival & Rendezvous (for all users)',
    accent: '#0891B2',
    accentTint: '#ECFEFF',
    primaryRoleCode: 'GENERAL_COMMUTER',
    supportedCodes: [
      'GENERAL_COMMUTER',
      'PASSENGER',
      'STUDENT',
      'NIGHT_SHIFT_WORKER',
      'GUARDIAN',
    ],
    isCommonBase: true,
  },
  DRIVER: {
    key: 'DRIVER',
    title: 'Driver Shift Guardian',
    shortLabel: 'Driver',
    subtitle: 'Fatigue check-ins, pickup safety briefing, and roadside rescue',
    accent: '#2563EB',
    accentTint: '#EFF6FF',
    primaryRoleCode: 'DRIVER',
    supportedCodes: ['DRIVER', 'DELIVERY_PARTNER'],
  },
  HEALTHCARE: {
    key: 'HEALTHCARE',
    title: 'Hospital Night Guardian',
    shortLabel: 'Healthcare',
    subtitle:
      'Silent SOS rapid response, staff escorts & buddy checks, confidential reports',
    accent: '#059669',
    accentTint: '#ECFDF5',
    primaryRoleCode: 'NURSE',
    supportedCodes: ['NURSE', 'DOCTOR', 'HOSPITAL_STAFF'],
  },
};

export function mapRoleCodeToModule(
  roleCode: string | null | undefined,
): RoleModuleKey | null {
  if (!roleCode) return null;
  if (roleCode === 'DRIVER' || roleCode === 'DELIVERY_PARTNER') return 'DRIVER';
  if (
    roleCode === 'NURSE' ||
    roleCode === 'DOCTOR' ||
    roleCode === 'HOSPITAL_STAFF'
  ) {
    return 'HEALTHCARE';
  }
  if (
    roleCode === 'GENERAL_COMMUTER' ||
    roleCode === 'PASSENGER' ||
    roleCode === 'STUDENT' ||
    roleCode === 'NIGHT_SHIFT_WORKER' ||
    roleCode === 'GUARDIAN'
  ) {
    return 'COMMUTER';
  }
  return null;
}

/**
 * Resolves accessible modules for the user.
 * The Multi-Modal & Safe Waiting Journey Hub ('COMMUTER') is a common base
 * capability available to EVERY user role alongside Driver / Healthcare modules.
 */
export function resolveAvailableRoleModules(
  roles: string[],
  permissions: string[],
): RoleModuleKey[] {
  const keys = new Set<RoleModuleKey>(['COMMUTER']);
  const isAdmin = roles.includes('ADMIN');

  if (
    isAdmin ||
    permissions.includes('role:driver') ||
    roles.includes('DRIVER') ||
    roles.includes('DELIVERY_PARTNER')
  ) {
    keys.add('DRIVER');
  }
  if (
    isAdmin ||
    permissions.includes('role:healthcare') ||
    roles.includes('NURSE') ||
    roles.includes('DOCTOR') ||
    roles.includes('HOSPITAL_STAFF')
  ) {
    keys.add('HEALTHCARE');
  }

  return Array.from(keys);
}
