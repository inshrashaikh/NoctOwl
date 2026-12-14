import QRCode from 'qrcode';
import React, { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

interface QrCodeMatrixProps {
  value: string;
  size?: number;
}

/**
 * Pure React Native View-matrix QR code renderer built on `qrcode` (no native
 * SVG dependency or Android native linking risk).
 */
function QrCodeMatrixInner({
  value,
  size = 156,
}: QrCodeMatrixProps): React.JSX.Element | null {
  const grid = useMemo(() => {
    try {
      const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
      const count = qr.modules.size;
      const data = qr.modules.data;
      const rows: boolean[][] = [];
      for (let r = 0; r < count; r += 1) {
        const row: boolean[] = [];
        for (let c = 0; c < count; c += 1) {
          row.push(Boolean(data[r * count + c]));
        }
        rows.push(row);
      }
      return { count, rows };
    } catch {
      return null;
    }
  }, [value]);

  if (!grid || grid.count === 0) {
    return null;
  }

  const padding = 10;
  const innerSize = size - padding * 2;
  const cellSize = innerSize / grid.count;

  return (
    <View
      style={[
        styles.wrapper,
        { width: size, height: size, padding },
      ]}
      accessibilityLabel="Guardian pairing QR code"
    >
      {grid.rows.map((row, rIdx) => (
        <View key={rIdx} style={{ flexDirection: 'row', height: cellSize }}>
          {row.map((dark, cIdx) => (
            <View
              key={cIdx}
              style={{
                width: cellSize,
                height: cellSize,
                backgroundColor: dark ? '#0F172A' : '#FFFFFF',
              }}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignSelf: 'center',
    overflow: 'hidden',
  },
});

export const QrCodeMatrix = memo(QrCodeMatrixInner);
