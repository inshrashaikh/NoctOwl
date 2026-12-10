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

export function ChevronRightIcon({
  size = 16,
  color = '#64748B',
}: IconProps): React.JSX.Element {
  const s = Math.round(size * 0.45);
  return (
    <View
      style={[styles.centerBox, { width: size, height: size }]}
      accessibilityElementsHidden
    >
      <View
        style={{
          width: s,
          height: s,
          borderTopWidth: 2,
          borderRightWidth: 2,
          borderColor: color,
          transform: [{ rotate: '45deg' }, { translateX: -1 }],
        }}
      />
    </View>
  );
}

export function DrawerGlyphIcon({
  kind,
  size = 18,
  color = '#2563EB',
}: {
  kind:
    | 'user'
    | 'role'
    | 'trips'
    | 'completed'
    | 'plus'
    | 'navigation'
    | 'shield'
    | 'phone'
    | 'bot'
    | 'map'
    | 'night'
    | 'voice'
    | 'server'
    | 'info'
    | 'logout';
  size?: number;
  color?: string;
}): React.JSX.Element {
  if (kind === 'user') {
    return (
      <View style={[styles.centerBox, { width: size, height: size, gap: 1.5 }]}>
        <View
          style={{
            width: Math.round(size * 0.36),
            height: Math.round(size * 0.36),
            borderRadius: 99,
            borderWidth: 1.8,
            borderColor: color,
          }}
        />
        <View
          style={{
            width: Math.round(size * 0.68),
            height: Math.round(size * 0.3),
            borderTopLeftRadius: 8,
            borderTopRightRadius: 8,
            borderWidth: 1.8,
            borderBottomWidth: 0,
            borderColor: color,
          }}
        />
      </View>
    );
  }
  if (kind === 'completed') {
    return (
      <View
        style={[
          styles.centerBox,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            borderWidth: 1.8,
            borderColor: color,
          },
        ]}
      >
        <View
          style={{
            width: Math.round(size * 0.42),
            height: Math.round(size * 0.22),
            borderLeftWidth: 2,
            borderBottomWidth: 2,
            borderColor: color,
            transform: [{ rotate: '-45deg' }, { translateY: -1 }],
          }}
        />
      </View>
    );
  }
  if (kind === 'shield') {
    return (
      <View style={[styles.centerBox, { width: size, height: size }]}>
        <View
          style={{
            width: Math.round(size * 0.68),
            height: Math.round(size * 0.78),
            borderWidth: 1.8,
            borderColor: color,
            borderTopLeftRadius: 3,
            borderTopRightRadius: 3,
            borderBottomLeftRadius: 10,
            borderBottomRightRadius: 10,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View style={{ width: 2, height: 6, backgroundColor: color }} />
        </View>
      </View>
    );
  }
  if (kind === 'phone') {
    return (
      <View style={[styles.centerBox, { width: size, height: size }]}>
        <View
          style={{
            width: Math.round(size * 0.56),
            height: Math.round(size * 0.8),
            borderRadius: 4,
            borderWidth: 1.8,
            borderColor: color,
            alignItems: 'center',
            justifyContent: 'flex-end',
            paddingBottom: 2,
          }}
        >
          <View style={{ width: 3, height: 3, borderRadius: 2, backgroundColor: color }} />
        </View>
      </View>
    );
  }
  if (kind === 'map') {
    return (
      <View style={[styles.centerBox, { width: size, height: size }]}>
        <View
          style={{
            width: Math.round(size * 0.62),
            height: Math.round(size * 0.62),
            borderRadius: 99,
            borderWidth: 1.8,
            borderColor: color,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: color }} />
        </View>
      </View>
    );
  }
  if (kind === 'server') {
    return (
      <View style={[styles.centerBox, { width: size, height: size, gap: 2.5 }]}>
        <View style={{ width: Math.round(size * 0.72), height: 4, borderRadius: 1.5, borderWidth: 1.4, borderColor: color }} />
        <View style={{ width: Math.round(size * 0.72), height: 4, borderRadius: 1.5, borderWidth: 1.4, borderColor: color }} />
      </View>
    );
  }
  if (kind === 'voice') {
    return (
      <View style={[styles.centerBox, { width: size, height: size, flexDirection: 'row', gap: 2 }]}>
        <View style={{ width: 2.2, height: 6, borderRadius: 1, backgroundColor: color }} />
        <View style={{ width: 2.2, height: 12, borderRadius: 1, backgroundColor: color }} />
        <View style={{ width: 2.2, height: 8, borderRadius: 1, backgroundColor: color }} />
      </View>
    );
  }
  if (kind === 'night') {
    return <ThemeToggleIcon mode="night" size={size} color={color} />;
  }
  if (kind === 'logout') {
    return (
      <View style={[styles.centerBox, { width: size, height: size, flexDirection: 'row' }]}>
        <View
          style={{
            width: Math.round(size * 0.45),
            height: Math.round(size * 0.72),
            borderTopWidth: 1.8,
            borderBottomWidth: 1.8,
            borderLeftWidth: 1.8,
            borderColor: color,
            borderTopLeftRadius: 3,
            borderBottomLeftRadius: 3,
          }}
        />
        <View style={{ width: Math.round(size * 0.35), height: 2, backgroundColor: color, marginLeft: -2 }} />
      </View>
    );
  }
  if (kind === 'info') {
    return (
      <View
        style={[
          styles.centerBox,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            borderWidth: 1.8,
            borderColor: color,
            gap: 1.5,
          },
        ]}
      >
        <View style={{ width: 2.5, height: 2.5, borderRadius: 2, backgroundColor: color }} />
        <View style={{ width: 2.2, height: 5, borderRadius: 1, backgroundColor: color }} />
      </View>
    );
  }
  if (kind === 'trips') {
    return (
      <View style={[styles.centerBox, { width: size, height: size, justifyContent: 'space-between', paddingVertical: 2 }]}>
        <View style={{ width: 5, height: 5, borderRadius: 2.5, backgroundColor: color, alignSelf: 'flex-start', marginLeft: 2 }} />
        <View style={{ width: Math.round(size * 0.56), height: 2, borderRadius: 1, backgroundColor: color, transform: [{ rotate: '-28deg' }] }} />
        <View style={{ width: 5, height: 5, borderRadius: 2.5, borderWidth: 1.6, borderColor: color, alignSelf: 'flex-end', marginRight: 2 }} />
      </View>
    );
  }
  if (kind === 'role') {
    return (
      <View
        style={[
          styles.centerBox,
          {
            width: Math.round(size * 0.78),
            height: Math.round(size * 0.78),
            borderRadius: 5,
            borderWidth: 1.8,
            borderColor: color,
          },
        ]}
      >
        <View style={{ width: Math.round(size * 0.34), height: Math.round(size * 0.34), borderRadius: 99, backgroundColor: color }} />
      </View>
    );
  }
  if (kind === 'bot') {
    return (
      <View style={[styles.centerBox, { width: size, height: size, gap: 1 }]}>
        <View style={{ width: 2, height: 3, backgroundColor: color }} />
        <View
          style={{
            width: Math.round(size * 0.78),
            height: Math.round(size * 0.54),
            borderRadius: 4,
            borderWidth: 1.8,
            borderColor: color,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-evenly',
          }}
        >
          <View style={{ width: 2.5, height: 2.5, borderRadius: 1.5, backgroundColor: color }} />
          <View style={{ width: 2.5, height: 2.5, borderRadius: 1.5, backgroundColor: color }} />
        </View>
      </View>
    );
  }
  if (kind === 'plus') {
    return (
      <View style={[styles.centerBox, { width: size, height: size }]}>
        <View style={{ width: Math.round(size * 0.68), height: 2, borderRadius: 1, backgroundColor: color, position: 'absolute' }} />
        <View style={{ width: 2, height: Math.round(size * 0.68), borderRadius: 1, backgroundColor: color, position: 'absolute' }} />
      </View>
    );
  }
  if (kind === 'navigation') {
    return (
      <View style={[styles.centerBox, { width: size, height: size }]}>
        <View
          style={{
            width: Math.round(size * 0.56),
            height: Math.round(size * 0.56),
            borderTopWidth: 2.2,
            borderRightWidth: 2.2,
            borderColor: color,
            transform: [{ rotate: '45deg' }, { translateX: -1 }],
          }}
        />
        <View
          style={{
            width: 6,
            height: 6,
            borderRadius: 3,
            backgroundColor: color,
            position: 'absolute',
            left: 2,
            bottom: 3,
          }}
        />
      </View>
    );
  }
  return <LayersStackIcon size={size} color={color} />;
}

const styles = StyleSheet.create({
  centerBox: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
