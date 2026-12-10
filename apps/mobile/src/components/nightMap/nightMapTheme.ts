export type MapThemeMode = 'light' | 'night';

export interface MapOverlayTheme {
  mode: MapThemeMode;
  bgDeep: string;
  bgSurface: string;
  bgCard: string;
  bgCardElevated: string;
  bgGlass: string;
  borderSubtle: string;
  borderStrong: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accentSky: string;
  accentCyan: string;
  accentPrimary: string;
  onPrimary: string;
  emerald: string;
  amber: string;
  red: string;
  violet: string;
  scrim: string;
}

export const LIGHT_MAP_OVERLAY_THEME: MapOverlayTheme = {
  mode: 'light',
  bgDeep: '#F8FAFC',
  bgSurface: '#FFFFFF',
  bgCard: '#FFFFFF',
  bgCardElevated: '#F1F5F9',
  bgGlass: 'rgba(255, 255, 255, 0.95)',
  borderSubtle: '#E2E8F0',
  borderStrong: '#CBD5E1',
  textPrimary: '#0F172A',
  textSecondary: '#334155',
  textMuted: '#64748B',
  accentSky: '#2563EB',
  accentCyan: '#0891B2',
  accentPrimary: '#2563EB',
  onPrimary: '#FFFFFF',
  emerald: '#059669',
  amber: '#D97706',
  red: '#DC2626',
  violet: '#7C3AED',
  scrim: 'rgba(15, 23, 42, 0.42)',
};

export const NIGHT_MAP_OVERLAY_THEME: MapOverlayTheme = {
  mode: 'night',
  bgDeep: '#040814',
  bgSurface: '#081126',
  bgCard: '#0C1732',
  bgCardElevated: '#132347',
  bgGlass: 'rgba(8, 17, 38, 0.94)',
  borderSubtle: 'rgba(148, 163, 184, 0.24)',
  borderStrong: 'rgba(56, 189, 248, 0.4)',
  textPrimary: '#F8FAFC',
  textSecondary: '#CBD5E1',
  textMuted: '#94A3B8',
  accentSky: '#38BDF8',
  accentCyan: '#22D3EE',
  accentPrimary: '#38BDF8',
  onPrimary: '#040814',
  emerald: '#10B981',
  amber: '#F59E0B',
  red: '#EF4444',
  violet: '#8B5CF6',
  scrim: 'rgba(2, 6, 23, 0.72)',
};

export const NIGHT_THEME = LIGHT_MAP_OVERLAY_THEME;

export function getMapOverlayTheme(mode: MapThemeMode): MapOverlayTheme {
  return mode === 'night' ? NIGHT_MAP_OVERLAY_THEME : LIGHT_MAP_OVERLAY_THEME;
}

export function getDataStateBadge(
  state: string,
  mode: MapThemeMode = 'night',
): {
  label: string;
  bg: string;
  fg: string;
} {
  const isLight = mode === 'light';
  switch (state) {
    case 'LIVE':
      return {
        label: 'LIVE',
        bg: isLight ? '#DCFCE7' : 'rgba(16, 185, 129, 0.2)',
        fg: isLight ? '#166534' : '#34D399',
      };
    case 'AGGREGATED':
      return {
        label: 'AGGREGATED (k>=5)',
        bg: isLight ? '#ECFEFF' : 'rgba(34, 211, 238, 0.18)',
        fg: isLight ? '#0E7490' : '#22D3EE',
      };
    case 'HISTORICAL':
      return {
        label: 'HISTORICAL',
        bg: isLight ? '#EEF2FF' : 'rgba(99, 102, 241, 0.2)',
        fg: isLight ? '#3730A3' : '#A5B4FC',
      };
    case 'REPORTED':
      return {
        label: 'REPORTED',
        bg: isLight ? '#FEF3C7' : 'rgba(245, 158, 11, 0.2)',
        fg: isLight ? '#92400E' : '#FBBF24',
      };
    case 'ESTIMATED':
      return {
        label: 'ESTIMATED PROXY',
        bg: isLight ? '#FEF9C3' : 'rgba(250, 204, 21, 0.18)',
        fg: isLight ? '#854D0E' : '#FDE047',
      };
    default:
      return {
        label: 'UNAVAILABLE',
        bg: isLight ? '#FEE2E2' : 'rgba(239, 68, 68, 0.18)',
        fg: isLight ? '#991B1B' : '#FCA5A5',
      };
  }
}

export function getVerificationBadge(
  status: string,
  mode: MapThemeMode = 'night',
): {
  label: string;
  bg: string;
  fg: string;
} {
  const isLight = mode === 'light';
  switch (status) {
    case 'VERIFIED':
      return {
        label: 'VERIFIED',
        bg: isLight ? '#DCFCE7' : 'rgba(16, 185, 129, 0.2)',
        fg: isLight ? '#166534' : '#34D399',
      };
    case 'PARTIAL':
      return {
        label: 'PROBABLE',
        bg: isLight ? '#DBEAFE' : 'rgba(56, 189, 248, 0.2)',
        fg: isLight ? '#1E40AF' : '#7DD3FC',
      };
    case 'DISPUTED':
      return {
        label: 'DISPUTED',
        bg: isLight ? '#FEE2E2' : 'rgba(239, 68, 68, 0.22)',
        fg: isLight ? '#991B1B' : '#FCA5A5',
      };
    default:
      return {
        label: 'UNVERIFIED',
        bg: isLight ? '#FEF3C7' : 'rgba(245, 158, 11, 0.22)',
        fg: isLight ? '#92400E' : '#FCD34D',
      };
  }
}
