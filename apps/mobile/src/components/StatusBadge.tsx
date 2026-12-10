import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { TripStatus } from '../store/tripStore';

const STATUS_STYLE: Record<
  TripStatus,
  { border: string; text: string; bg: string }
> = {
  PLANNED: { border: '#93C5FD', text: '#1D4ED8', bg: '#EFF6FF' },
  ACTIVE: { border: '#6EE7B7', text: '#047857', bg: '#ECFDF5' },
  COMPLETED: { border: '#A7F3D0', text: '#065F46', bg: '#D1FAE5' },
  CANCELLED: { border: '#FCA5A5', text: '#B91C1C', bg: '#FEF2F2' },
};

interface StatusBadgeProps {
  status: TripStatus;
}

export function StatusBadge({ status }: StatusBadgeProps): React.JSX.Element {
  const palette = STATUS_STYLE[status] ?? STATUS_STYLE.PLANNED;
  return (
    <View
      style={[
        styles.badge,
        { borderColor: palette.border, backgroundColor: palette.bg },
      ]}
    >
      <Text style={[styles.label, { color: palette.text }]}>{status}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
    alignSelf: 'flex-start',
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
});
