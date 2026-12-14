import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { replanTripRoute } from '../../api/trips';
import {
  openDialer,
  openOfflineSmsComposer,
} from '../../bot/safetyActions';
import { decodePolyline } from '../../utils/polyline';
import { useEmergencyStore } from '../../store/emergencyStore';
import { useTripStore } from '../../store/tripStore';
import { LIGHT_UI_THEME } from '../../theme/noctowlTheme';

export function EmergencyConfirmationOverlay(): React.JSX.Element | null {
  const insets = useSafeAreaInsets();
  const activePrompt = useEmergencyStore((s) => s.activePrompt);
  const busyAction = useEmergencyStore((s) => s.busyAction);
  const confirmUserSafe = useEmergencyStore((s) => s.confirmUserSafe);
  const escalateActivePromptNow = useEmergencyStore(
    (s) => s.escalateActivePromptNow,
  );
  const resolveEscalatedPrompt = useEmergencyStore(
    (s) => s.resolveEscalatedPrompt,
  );

  const [secondsLeft, setSecondsLeft] = useState<number>(0);

  useEffect(() => {
    if (!activePrompt || activePrompt.phase !== 'AWAITING_CONFIRMATION') {
      return;
    }

    const syncRemaining = () => {
      const remaining = Math.max(
        0,
        Math.ceil((activePrompt.deadlineMs - Date.now()) / 1000),
      );
      setSecondsLeft(remaining);
      if (remaining === 0) {
        void escalateActivePromptNow('LOCAL_COUNTDOWN_EXPIRED');
      }
    };

    syncRemaining();
    const timer = setInterval(syncRemaining, 500);
    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        syncRemaining();
      }
    });

    return () => {
      clearInterval(timer);
      appSub.remove();
    };
  }, [activePrompt, escalateActivePromptNow]);

  if (!activePrompt) {
    return null;
  }

  const isAwaiting = activePrompt.phase === 'AWAITING_CONFIRMATION';
  const isEscalating = activePrompt.phase === 'ESCALATING';
  const isDeviation = activePrompt.source === 'ROUTE_DEVIATION';

  const handleIntentionalReroute = async () => {
    const tripId = activePrompt.tripId;
    const lat = activePrompt.lat;
    const lon = activePrompt.lon;
    await confirmUserSafe('INTENTIONAL_REROUTE');
    if (tripId && lat != null && lon != null) {
      try {
        const res = await replanTripRoute(tripId, {
          currentLat: lat,
          currentLon: lon,
          selectedKind: 'safety_prioritized',
        });
        const rec = res.recommended ?? res.alternatives?.[0];
        if (rec) {
          const decoded = rec.legs.flatMap((l: { shape: string }) =>
            decodePolyline(l.shape),
          );
          if (decoded.length > 0) {
            useTripStore
              .getState()
              .setPlannedRouteCoords(
                decoded.map(([x, y]: [number, number]) => ({ lat: y, lon: x })),
              );
          }
        }
      } catch {
        // Silent best-effort reroute
      }
    }
  };

  const handleOpenGuardianSms = () => {
    const phone = activePrompt.primaryGuardianPhone ?? '';
    const coords =
      activePrompt.lat != null && activePrompt.lon != null
        ? {
            lat: activePrompt.lat,
            lon: activePrompt.lon,
            accuracy: activePrompt.accuracyMeters ?? undefined,
            timestamp: new Date().toISOString(),
          }
        : null;
    void openOfflineSmsComposer(
      {
        name: activePrompt.primaryGuardianName || 'Guardian',
        phone,
      },
      coords,
      activePrompt.tripId,
    );
  };

  const deliveries = activePrompt.escalatedEvent?.deliveries ?? [];

  return (
    <Modal
      visible
      animationType="slide"
      transparent={false}
      statusBarTranslucent
      onRequestClose={() => {
        if (!isAwaiting) {
          void resolveEscalatedPrompt();
        }
      }}
    >
      <ScrollView
        style={styles.backdrop}
        contentContainerStyle={[
          styles.container,
          {
            paddingTop: Math.max(insets.top + 20, 36),
            paddingBottom: Math.max(insets.bottom + 24, 36),
          },
        ]}
      >
        <View
          style={[
            styles.badge,
            isAwaiting ? styles.badgeWarning : styles.badgeDanger,
          ]}
        >
          <Text style={styles.badgeText}>
            {isAwaiting
              ? isDeviation
                ? 'ROUTE DEVIATION CHECK'
                : 'IMPACT SAFETY CHECK'
              : 'EMERGENCY ESCALATED'}
          </Text>
        </View>

        <Text style={styles.title}>{activePrompt.title}</Text>
        <Text style={styles.subtitle}>{activePrompt.subtitle}</Text>

        {isAwaiting && (
          <View style={styles.countdownCard}>
            <Text style={styles.countdownNumber}>{secondsLeft}s</Text>
            <Text style={styles.countdownLabel}>
              Auto-alerting linked guardians when timer reaches zero
            </Text>
          </View>
        )}

        {isEscalating && (
          <View style={styles.countdownCard}>
            <ActivityIndicator size="large" color={LIGHT_UI_THEME.accentDanger} />
            <Text style={styles.countdownLabel}>
              Escalating alert and sharing latest GPS coordinates...
            </Text>
          </View>
        )}

        {activePrompt.statusMessage ? (
          <View style={styles.noticeBox}>
            <Text style={styles.noticeText}>{activePrompt.statusMessage}</Text>
          </View>
        ) : null}

        <View style={styles.telemetryBox}>
          <Text style={styles.telemetryHeading}>Captured Location Snapshot</Text>
          {activePrompt.lat != null && activePrompt.lon != null ? (
            <Text style={styles.telemetryValue}>
              {activePrompt.lat.toFixed(5)}, {activePrompt.lon.toFixed(5)}
              {activePrompt.accuracyMeters != null
                ? ` (±${Math.round(activePrompt.accuracyMeters)}m accuracy)`
                : ''}
            </Text>
          ) : (
            <Text style={styles.telemetryValue}>
              GPS fix unavailable — sending event without live coordinates
            </Text>
          )}
          {activePrompt.serverEventId ? (
            <Text style={styles.telemetryMeta}>
              Event ID: {activePrompt.serverEventId}
            </Text>
          ) : null}
        </View>

        {isAwaiting && (
          <View style={styles.actionsStack}>
            <Pressable
              style={({ pressed }) => [
                styles.safeBtn,
                pressed && styles.pressed,
              ]}
              disabled={busyAction}
              onPress={() =>
                void confirmUserSafe(isDeviation ? 'IM_SAFE' : 'IM_OK')
              }
            >
              <Text style={styles.safeBtnText}>
                {isDeviation ? "I'M SAFE — CANCEL ALERT" : "I'M OK — CANCEL ALERT"}
              </Text>
            </Pressable>

            {isDeviation && (
              <Pressable
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  pressed && styles.pressed,
                ]}
                disabled={busyAction}
                onPress={() => void handleIntentionalReroute()}
              >
                <Text style={styles.secondaryBtnText}>
                  I Intentionally Changed Route (Recalculate)
                </Text>
              </Pressable>
            )}

            <Pressable
              style={({ pressed }) => [
                styles.helpBtn,
                pressed && styles.pressed,
              ]}
              disabled={busyAction}
              onPress={() => void escalateActivePromptNow('USER_REQUESTED_HELP')}
            >
              <Text style={styles.helpBtnText}>REQUEST HELP NOW</Text>
            </Pressable>
          </View>
        )}

        {!isAwaiting && !isEscalating && (
          <View style={styles.actionsStack}>
            {deliveries.length > 0 && (
              <View style={styles.deliveryCard}>
                <Text style={styles.telemetryHeading}>
                  Guardian Notification Delivery Status
                </Text>
                {deliveries.map((d) => (
                  <View key={d.id} style={styles.deliveryRow}>
                    <Text style={styles.deliveryChannel}>
                      {d.channel} · {d.recipientName || 'Recipient'}
                    </Text>
                    <Text
                      style={[
                        styles.deliveryStatus,
                        d.status === 'FAILED'
                          ? styles.statusFailed
                          : styles.statusOk,
                      ]}
                    >
                      {d.status}
                    </Text>
                  </View>
                ))}
              </View>
            )}

            {activePrompt.primaryGuardianPhone ? (
              <Pressable
                style={({ pressed }) => [
                  styles.helpBtn,
                  pressed && styles.pressed,
                ]}
                onPress={() =>
                  void openDialer(
                    activePrompt.primaryGuardianPhone ?? '112',
                    activePrompt.primaryGuardianName || 'Guardian',
                  )
                }
              >
                <Text style={styles.helpBtnText}>
                  CALL GUARDIAN ({activePrompt.primaryGuardianName || 'PRIMARY'})
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              style={({ pressed }) => [
                styles.secondaryBtn,
                pressed && styles.pressed,
              ]}
              onPress={handleOpenGuardianSms}
            >
              <Text style={styles.secondaryBtnText}>
                Open Emergency SMS with GPS Link
              </Text>
            </Pressable>

            <Pressable
              style={({ pressed }) => [
                styles.secondaryBtn,
                pressed && styles.pressed,
              ]}
              onPress={() => void openDialer('112', 'Emergency 112')}
            >
              <Text style={styles.secondaryBtnText}>
                Dial Emergency Services (112)
              </Text>
            </Pressable>

            <Pressable
              style={({ pressed }) => [
                styles.safeBtn,
                pressed && styles.pressed,
              ]}
              disabled={busyAction}
              onPress={() => void resolveEscalatedPrompt()}
            >
              <Text style={styles.safeBtnText}>MARK RESOLVED — I AM SAFE</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: LIGHT_UI_THEME.bgCanvas,
  },
  container: {
    paddingHorizontal: 20,
    gap: 16,
  },
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  badgeWarning: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.accentWarning,
  },
  badgeDanger: {
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.accentDanger,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '800',
    color: LIGHT_UI_THEME.textPrimary,
    letterSpacing: 0.6,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: LIGHT_UI_THEME.textPrimary,
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 22,
    color: LIGHT_UI_THEME.textSecondary,
  },
  countdownCard: {
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderWidth: 2,
    borderColor: LIGHT_UI_THEME.accentDanger,
    borderRadius: 18,
    paddingVertical: 22,
    paddingHorizontal: 16,
    alignItems: 'center',
    gap: 8,
  },
  countdownNumber: {
    fontSize: 52,
    fontWeight: '800',
    color: LIGHT_UI_THEME.accentDanger,
  },
  countdownLabel: {
    fontSize: 14,
    textAlign: 'center',
    color: LIGHT_UI_THEME.textSecondary,
  },
  noticeBox: {
    backgroundColor: '#FEF3C7',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#F59E0B',
  },
  noticeText: {
    fontSize: 13,
    color: '#92400E',
    lineHeight: 18,
  },
  telemetryBox: {
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderSubtle,
    gap: 4,
  },
  telemetryHeading: {
    fontSize: 12,
    fontWeight: '700',
    color: LIGHT_UI_THEME.textMuted,
    textTransform: 'uppercase',
  },
  telemetryValue: {
    fontSize: 14,
    fontWeight: '600',
    color: LIGHT_UI_THEME.textPrimary,
  },
  telemetryMeta: {
    fontSize: 12,
    color: LIGHT_UI_THEME.textMuted,
  },
  actionsStack: {
    gap: 12,
    marginTop: 4,
  },
  safeBtn: {
    minHeight: 56,
    borderRadius: 14,
    backgroundColor: LIGHT_UI_THEME.accentSafety,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  safeBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  helpBtn: {
    minHeight: 56,
    borderRadius: 14,
    backgroundColor: LIGHT_UI_THEME.accentDanger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  helpBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  secondaryBtn: {
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  secondaryBtnText: {
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  deliveryCard: {
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderSubtle,
    gap: 8,
  },
  deliveryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  deliveryChannel: {
    fontSize: 13,
    color: LIGHT_UI_THEME.textPrimary,
    fontWeight: '600',
  },
  deliveryStatus: {
    fontSize: 12,
    fontWeight: '800',
  },
  statusOk: {
    color: LIGHT_UI_THEME.accentSafety,
  },
  statusFailed: {
    color: LIGHT_UI_THEME.accentDanger,
  },
  pressed: {
    opacity: 0.85,
  },
});
