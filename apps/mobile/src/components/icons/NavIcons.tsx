import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { ManeuverDirectionKind } from '../../utils/navigationProgress';

interface IconProps {
  size?: number;
  color?: string;
}

export function ManeuverArrowIcon({
  direction,
  size = 28,
  color = '#FFFFFF',
}: {
  direction: ManeuverDirectionKind;
  size?: number;
  color?: string;
}): React.JSX.Element {
  const stroke = Math.max(2.4, Math.round(size * 0.11));

  if (direction === 'destination') {
    const outer = Math.round(size * 0.72);
    const inner = Math.round(size * 0.28);
    return (
      <View
        style={[styles.centerBox, { width: size, height: size }]}
        accessibilityElementsHidden
      >
        <View
          style={{
            width: outer,
            height: outer,
            borderRadius: outer / 2,
            borderWidth: stroke,
            borderColor: color,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: inner,
              height: inner,
              borderRadius: inner / 2,
              backgroundColor: color,
            }}
          />
        </View>
      </View>
    );
  }

  if (direction === 'roundabout') {
    const ring = Math.round(size * 0.62);
    return (
      <View
        style={[styles.centerBox, { width: size, height: size }]}
        accessibilityElementsHidden
      >
        <View
          style={{
            width: ring,
            height: ring,
            borderRadius: ring / 2,
            borderWidth: stroke,
            borderColor: color,
            borderTopColor: 'transparent',
          }}
        />
      </View>
    );
  }

  if (direction === 'u_turn') {
    return (
      <View
        style={[styles.centerBox, { width: size, height: size }]}
        accessibilityElementsHidden
      >
        <View
          style={{
            width: size * 0.56,
            height: size * 0.62,
            borderTopLeftRadius: size * 0.28,
            borderTopRightRadius: size * 0.28,
            borderTopWidth: stroke,
            borderLeftWidth: stroke,
            borderRightWidth: stroke,
            borderColor: color,
          }}
        />
      </View>
    );
  }

  const rotation =
    direction === 'turn_right'
      ? '90deg'
      : direction === 'slight_right'
        ? '45deg'
        : direction === 'sharp_right'
          ? '135deg'
          : direction === 'turn_left'
            ? '-90deg'
            : direction === 'slight_left'
              ? '-45deg'
              : direction === 'sharp_left'
                ? '-135deg'
                : '0deg';

  const headSize = Math.round(size * 0.36);

  return (
    <View
      style={[
        styles.centerBox,
        { width: size, height: size, transform: [{ rotate: rotation }] },
      ]}
      accessibilityElementsHidden
    >
      <View
        style={{
          width: headSize,
          height: headSize,
          borderTopWidth: stroke,
          borderRightWidth: stroke,
          borderColor: color,
          transform: [{ rotate: '-45deg' }, { translateY: size * 0.06 }],
        }}
      />
      <View
        style={{
          width: stroke,
          height: size * 0.52,
          backgroundColor: color,
          marginTop: -headSize * 0.35,
          borderRadius: stroke / 2,
        }}
      />
    </View>
  );
}

export function ThemeToggleIcon({
  mode,
  size = 18,
  color = '#0F172A',
}: {
  mode: 'light' | 'night';
  size?: number;
  color?: string;
}): React.JSX.Element {
  if (mode === 'night') {
    const core = Math.round(size * 0.48);
    return (
      <View
        style={[styles.centerBox, { width: size, height: size }]}
        accessibilityElementsHidden
      >
        <View
          style={{
            width: core,
            height: core,
            borderRadius: core / 2,
            backgroundColor: color,
          }}
        />
        <View
          style={{
            position: 'absolute',
            width: size * 0.88,
            height: size * 0.88,
            borderRadius: (size * 0.88) / 2,
            borderWidth: 1.5,
            borderStyle: 'dotted',
            borderColor: color,
          }}
        />
      </View>
    );
  }

  // Crescent moon representing Night Map option
  const moon = Math.round(size * 0.72);
  return (
    <View
      style={[styles.centerBox, { width: size, height: size }]}
      accessibilityElementsHidden
    >
      <View
        style={{
          width: moon,
          height: moon,
          borderRadius: moon / 2,
          borderLeftWidth: Math.max(2.5, size * 0.2),
          borderBottomWidth: Math.max(2, size * 0.14),
          borderColor: color,
          transform: [{ rotate: '-25deg' }],
        }}
      />
    </View>
  );
}

export function CompassRecenterIcon({
  size = 18,
  color = '#2563EB',
}: IconProps): React.JSX.Element {
  const ring = Math.round(size * 0.68);
  const dot = Math.max(4, Math.round(size * 0.22));
  return (
    <View
      style={[styles.centerBox, { width: size, height: size }]}
      accessibilityElementsHidden
    >
      <View
        style={{
          width: ring,
          height: ring,
          borderRadius: ring / 2,
          borderWidth: 2,
          borderColor: color,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            width: dot,
            height: dot,
            borderRadius: dot / 2,
            backgroundColor: color,
          }}
        />
      </View>
    </View>
  );
}

export function LayersStackIcon({
  size = 18,
  color = '#0F172A',
}: IconProps): React.JSX.Element {
  const w = Math.round(size * 0.72);
  const h = Math.max(2, Math.round(size * 0.14));
  return (
    <View
      style={[styles.centerBox, { width: size, height: size, gap: 2.5 }]}
      accessibilityElementsHidden
    >
      <View style={{ width: w, height: h, backgroundColor: color, borderRadius: 1 }} />
      <View style={{ width: w, height: h, backgroundColor: color, borderRadius: 1, opacity: 0.78 }} />
      <View style={{ width: w, height: h, backgroundColor: color, borderRadius: 1, opacity: 0.56 }} />
    </View>
  );
}

export function MenuHamburgerIcon({
  size = 20,
  color = '#0F172A',
}: IconProps): React.JSX.Element {
  const w = Math.round(size * 0.8);
  const h = Math.max(2, Math.round(size * 0.11));
  return (
    <View
      style={[styles.centerBox, { width: size, height: size, gap: 4 }]}
      accessibilityElementsHidden
    >
      <View style={{ width: w, height: h, backgroundColor: color, borderRadius: 1 }} />
      <View style={{ width: w, height: h, backgroundColor: color, borderRadius: 1 }} />
      <View style={{ width: Math.round(w * 0.72), height: h, backgroundColor: color, borderRadius: 1, alignSelf: 'flex-start', marginLeft: Math.round(size * 0.1) }} />
    </View>
  );
}

const styles = StyleSheet.create({
  centerBox: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
