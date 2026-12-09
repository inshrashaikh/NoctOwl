import type { AppRoleCode } from '../api/users';

export type RoleModuleKey = 'COMMUTER' | 'DRIVER' | 'HEALTHCARE';

export const NOCTOWL_THEME = {
  bgDeep: '#060D1C',
  bgSurface: '#081126',
  bgCard: '#0C1732',
  bgCardElevated: '#132347',
  bgInput: '#091229',
  borderSubtle: 'rgba(148, 163, 184, 0.2)',
  borderStrong: 'rgba(56, 189, 248, 0.36)',
  textPrimary: '#F8FAFC',
  textSecondary: '#CBD5E1',
  textMuted: '#94A3B8',
  accentSky: '#38BDF8',
  accentCyan: '#22D3EE',
  emerald: '#10B981',
  emeraldTint: 'rgba(16, 185, 129, 0.14)',
  amber: '#F59E0B',
  amberTint: 'rgba(245, 158, 11, 0.14)',
  crimson: '#EF4444',
  crimsonTint: 'rgba(239, 68, 68, 0.14)',
  skyTint: 'rgba(56, 189, 248, 0.14)',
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
    accent: '#22D3EE',
    accentTint: 'rgba(34, 211, 238, 0.15)',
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
    accent: '#38BDF8',
    accentTint: 'rgba(56, 189, 248, 0.15)',
    primaryRoleCode: 'DRIVER',
    supportedCodes: ['DRIVER', 'DELIVERY_PARTNER'],
  },
  HEALTHCARE: {
    key: 'HEALTHCARE',
    title: 'Hospital Night Guardian',
    shortLabel: 'Healthcare',
    subtitle:
      'Silent SOS rapid response, staff escorts & buddy checks, confidential reports',
    accent: '#10B981',
    accentTint: 'rgba(16, 185, 129, 0.15)',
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
