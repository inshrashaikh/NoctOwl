export const NIGHT_THEME = {
  bgDeep: '#040814',
  bgSurface: '#081126',
  bgCard: '#0C1732',
  bgCardElevated: '#132347',
  bgGlass: 'rgba(8, 17, 38, 0.92)',
  borderSubtle: 'rgba(148, 163, 184, 0.2)',
  borderStrong: 'rgba(56, 189, 248, 0.38)',
  textPrimary: '#F8FAFC',
  textSecondary: '#CBD5E1',
  textMuted: '#94A3B8',
  accentSky: '#38BDF8',
  accentCyan: '#22D3EE',
  emerald: '#10B981',
  amber: '#F59E0B',
  red: '#EF4444',
  violet: '#8B5CF6',
} as const;

export function getDataStateBadge(state: string): {
  label: string;
  bg: string;
  fg: string;
} {
  switch (state) {
    case 'LIVE':
      return { label: 'LIVE', bg: 'rgba(16, 185, 129, 0.2)', fg: '#34D399' };
    case 'AGGREGATED':
      return {
        label: 'AGGREGATED (k>=5)',
        bg: 'rgba(34, 211, 238, 0.18)',
        fg: '#22D3EE',
      };
    case 'HISTORICAL':
      return {
        label: 'HISTORICAL',
        bg: 'rgba(99, 102, 241, 0.2)',
        fg: '#A5B4FC',
      };
    case 'REPORTED':
      return {
        label: 'REPORTED',
        bg: 'rgba(245, 158, 11, 0.2)',
        fg: '#FBBF24',
      };
    case 'ESTIMATED':
      return {
        label: 'ESTIMATED PROXY',
        bg: 'rgba(250, 204, 21, 0.18)',
        fg: '#FDE047',
      };
    default:
      return {
        label: 'UNAVAILABLE',
        bg: 'rgba(239, 68, 68, 0.18)',
        fg: '#FCA5A5',
      };
  }
}

export function getVerificationBadge(status: string): {
  label: string;
  bg: string;
  fg: string;
} {
  switch (status) {
    case 'VERIFIED':
      return { label: 'VERIFIED', bg: 'rgba(16, 185, 129, 0.2)', fg: '#34D399' };
    case 'PARTIAL':
      return { label: 'PARTIAL', bg: 'rgba(56, 189, 248, 0.2)', fg: '#7DD3FC' };
    case 'DISPUTED':
      return { label: 'DISPUTED', bg: 'rgba(239, 68, 68, 0.22)', fg: '#FCA5A5' };
    default:
      return {
        label: 'UNVERIFIED',
        bg: 'rgba(245, 158, 11, 0.22)',
        fg: '#FCD34D',
      };
  }
}
