import React, { useCallback, useEffect, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  DriverDashboardData,
  DriverFatigueAction,
  evaluatePickupDrop,
  fetchDriverDashboard,
  PickupDropEvaluation,
  recordDriverFatigueCheckIn,
  RoadsideRescueResult,
  startDriverShift,
  triggerRoadsideRescue,
} from '../../api/roleModules';
import {
  openDialer,
  openOfflineSmsComposer,
  resolveBestAvailableLocation,
} from '../../bot/safetyActions';
import {
  cacheNightIntelligenceLocally,
  enqueue,
  getCachedNightIntelligenceLocally,
} from '../../db/queue';
import { NOCTOWL_THEME } from '../../theme/noctowlTheme';
import {
  RoleActionButton,
  RoleEmptyState,
  RoleFeedbackBanner,
  RoleSkeletonPanel,
  RoleStatusPill,
  RoleSurfaceCard,
} from './RoleSharedComponents';

const DRIVER_CACHE_KEY = 'role_dashboard:DRIVER';
const FATIGUE_SYMPTOMS = [
  'EYESTRAIN',
  'DROWSY',
  'SLOW_REACTION',
  'LONG_HAUL',
] as const;

export function DriverGuardianDashboard({
  onOpenNightMap,
  onOpenGuardians,
}: {
  onOpenNightMap: (lat?: number, lon?: number, focusLayer?: string) => void;
  onOpenGuardians: () => void;
}): React.JSX.Element {
  const [data, setData] = useState<DriverDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);
  const [staleNotice, setStaleNotice] = useState<string | null>(null);

  // Shift & fatigue inputs
  const [vehicleLabel, setVehicleLabel] = useState('');
  const [fatigueScore, setFatigueScore] = useState<number>(2);
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>([]);
  const [fatigueNotes, setFatigueNotes] = useState('');
  const [submittingFatigue, setSubmittingFatigue] = useState(false);

  // Pickup/Drop inputs
  const [pickupLat, setPickupLat] = useState('19.8762');
  const [pickupLon, setPickupLon] = useState('75.3433');
  const [pickupLabel, setPickupLabel] = useState('');
  const [pickupEval, setPickupEval] = useState<PickupDropEvaluation | null>(
    null,
  );
  const [checkingPickup, setCheckingPickup] = useState(false);

  // Roadside Rescue inputs
  const [rescueIssue, setRescueIssue] = useState('');
  const [rescueConsent, setRescueConsent] = useState(false);
  const [submittingRescue, setSubmittingRescue] = useState(false);
  const [rescueResult, setRescueResult] = useState<RoadsideRescueResult | null>(
    null,
  );

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const fresh = await fetchDriverDashboard();
      setData(fresh);
      setStaleNotice(null);
      await cacheNightIntelligenceLocally(DRIVER_CACHE_KEY, fresh);
    } catch {
      const cached = await getCachedNightIntelligenceLocally<DriverDashboardData>(
        DRIVER_CACHE_KEY,
      );
      if (cached) {
        setData(cached.data);
        setStaleNotice(
          `Offline cache loaded (${new Date(cached.updatedAt).toLocaleTimeString()}). Fatigue check-ins will queue locally.`,
        );
      } else {
        setError(
          'Unable to load Driver Shift Guardian. Check connection and retry.',
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleStartShift = async (): Promise<void> => {
    setFeedback(null);
    try {
      await startDriverShift({
        vehicleLabel: vehicleLabel.trim() || undefined,
        plannedShiftHours: 4,
      });
      setVehicleLabel('');
      setFeedback({
        tone: 'success',
        message: 'Driver shift started. First break reminder set for 4 hours.',
      });
      await loadDashboard();
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Could not start shift while offline. Connect briefly to begin.',
      });
    }
  };

  const handleFatigueAction = async (
    action: DriverFatigueAction,
  ): Promise<void> => {
    setSubmittingFatigue(true);
    setFeedback(null);
    const clientId = `drv-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`;
    const payload = {
      sessionId: data?.activeSession?.id,
      action,
      fatigueScore,
      symptoms: selectedSymptoms,
      notes: fatigueNotes.trim() || undefined,
      clientId,
    };

    try {
      const res = await recordDriverFatigueCheckIn(payload);
      setFatigueNotes('');
      setSelectedSymptoms([]);
      setFeedback({
        tone: 'success',
        message: res.checkIn?.advisory || 'Driver check-in saved.',
      });
      await loadDashboard();
    } catch {
      await enqueue('DRIVER_FATIGUE_CHECKIN', payload);
      setFatigueNotes('');
      setFeedback({
        tone: 'info',
        message:
          'Offline: fatigue check-in queued and will sync automatically when back online.',
      });
    } finally {
      setSubmittingFatigue(false);
    }
  };

  const fillCurrentGps = async (): Promise<void> => {
    const loc = await resolveBestAvailableLocation(null);
    if (!loc) {
      setFeedback({
        tone: 'error',
        message:
          'Device GPS is unavailable or permission was denied. Enter coordinates manually.',
      });
      return;
    }
    setPickupLat(loc.lat.toFixed(5));
    setPickupLon(loc.lon.toFixed(5));
    setFeedback({
      tone: 'info',
      message: `Updated coordinates from device GPS (${loc.lat.toFixed(4)}, ${loc.lon.toFixed(4)}).`,
    });
  };

  const handleEvaluatePickupDrop = async (): Promise<void> => {
    const lat = Number(pickupLat);
    const lon = Number(pickupLon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      setFeedback({
        tone: 'error',
        message: 'Enter valid numeric pickup/drop coordinates.',
      });
      return;
    }
    setCheckingPickup(true);
    setFeedback(null);
    try {
      const res = await evaluatePickupDrop({
        lat,
        lon,
        label: pickupLabel.trim() || undefined,
      });
      setPickupEval(res);
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Pickup briefing unavailable offline. Reconnect to inspect hazards.',
      });
    } finally {
      setCheckingPickup(false);
    }
  };

  const handleRoadsideRescue = async (): Promise<void> => {
    if (!rescueConsent) {
      setFeedback({
        tone: 'error',
        message: 'Confirm explicit consent before submitting a breakdown report.',
      });
      return;
    }
    const lat = Number(pickupLat);
    const lon = Number(pickupLon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      setFeedback({
        tone: 'error',
        message: 'Valid GPS coordinates are needed for roadside assistance.',
      });
      return;
    }
    if (rescueIssue.trim().length < 5) {
      setFeedback({
        tone: 'error',
        message: 'Describe the vehicle breakdown (at least 5 characters).',
      });
      return;
    }

    setSubmittingRescue(true);
    setFeedback(null);
    try {
      const result = await triggerRoadsideRescue({
        lat,
        lon,
        issueSummary: rescueIssue.trim(),
        consentGranted: true,
        notifyGuardians: true,
      });
      setRescueResult(result);
      setRescueIssue('');
      setFeedback({
        tone: 'success',
        message:
          'Breakdown report posted and trusted contacts alerted. Assistance options loaded below.',
      });
    } catch {
      await enqueue('COMMUNITY_REPORT', {
        lat,
        lon,
        category: 'VEHICLE_BREAKDOWN',
        severity: 'HIGH',
        description: `Roadside assistance: ${rescueIssue.trim()}`,
        consentGranted: true,
      });
      setFeedback({
        tone: 'info',
        message:
          'Offline: breakdown report queued. Use SMS or dial buttons below to reach your trusted contacts immediately.',
      });
    } finally {
      setSubmittingRescue(false);
    }
  };

  if (loading && !data) {
    return <RoleSkeletonPanel />;
  }

  if (error && !data) {
    return (
      <RoleFeedbackBanner
        tone="error"
        message={error}
        onRetry={() => void loadDashboard()}
      />
    );
  }

  const activeSession = data?.activeSession ?? null;
  const interval = data?.workInterval ?? null;
  const contacts = data?.trustedContacts ?? [];

  return (
    <View style={styles.stack}>
      {staleNotice ? (
        <RoleFeedbackBanner tone="info" message={staleNotice} />
      ) : null}
      {feedback ? (
        <RoleFeedbackBanner tone={feedback.tone} message={feedback.message} />
      ) : null}

      {/* 1. Fatigue & Break Intelligence */}
      <RoleSurfaceCard
        title="Fatigue & Break Intelligence"
        subtitle="Voluntary shift work timer, self-rated fatigue check-ins, and rest reminders."
        badge={
          activeSession ? (
            <RoleStatusPill
              label={
                activeSession.status === 'ON_BREAK'
                  ? 'ON BREAK'
                  : interval?.restDueNow
                    ? 'REST DUE'
                    : 'ACTIVE SHIFT'
              }
              tone={
                activeSession.status === 'ON_BREAK'
                  ? 'emerald'
                  : interval?.restDueNow
                    ? 'amber'
                    : 'sky'
              }
            />
          ) : (
            <RoleStatusPill label="NO ACTIVE SHIFT" tone="neutral" />
          )
        }
      >
        {!activeSession ? (
          <View style={styles.formGap}>
            <TextInput
              style={styles.input}
              value={vehicleLabel}
              onChangeText={setVehicleLabel}
              placeholder="Vehicle / Cab / Bike label (optional)"
              placeholderTextColor={NOCTOWL_THEME.textMuted}
            />
            <RoleActionButton
              label="Start Voluntary Shift"
              onPress={() => void handleStartShift()}
            />
          </View>
        ) : (
          <View style={styles.formGap}>
            <View style={styles.metricRow}>
              <View style={styles.metricBox}>
                <Text style={styles.metricValue}>
                  {interval?.activeWorkMinutes ?? 0}m
                </Text>
                <Text style={styles.metricLabel}>Active work</Text>
              </View>
              <View style={styles.metricBox}>
                <Text style={styles.metricValue}>
                  {interval?.breakMinutes ?? 0}m
                </Text>
                <Text style={styles.metricLabel}>Break logged</Text>
              </View>
              <View style={styles.metricBox}>
                <Text style={styles.metricValue}>
                  {new Date(activeSession.recommendedRestAt).toLocaleTimeString(
                    [],
                    { hour: '2-digit', minute: '2-digit' },
                  )}
                </Text>
                <Text style={styles.metricLabel}>Next rest due</Text>
              </View>
            </View>

            <Text style={styles.fieldLabel}>
              Self-rated fatigue level (1 Alert - 5 Exhausted)
            </Text>
            <View style={styles.chipRow}>
              {[1, 2, 3, 4, 5].map((lvl) => (
                <Pressable
                  key={lvl}
                  style={[
                    styles.scoreChip,
                    fatigueScore === lvl && styles.scoreChipActive,
                  ]}
                  onPress={() => setFatigueScore(lvl)}
                  accessibilityRole="button"
                  accessibilityLabel={`Fatigue level ${lvl}`}
                >
                  <Text
                    style={[
                      styles.scoreChipText,
                      fatigueScore === lvl && styles.scoreChipTextActive,
                    ]}
                  >
                    {lvl}
                  </Text>
                </Pressable>
              ))}
            </View>

            <View style={styles.chipWrap}>
              {FATIGUE_SYMPTOMS.map((sym) => {
                const selected = selectedSymptoms.includes(sym);
                return (
                  <Pressable
                    key={sym}
                    style={[styles.chip, selected && styles.chipActive]}
                    onPress={() =>
                      setSelectedSymptoms((prev) =>
                        prev.includes(sym)
                          ? prev.filter((s) => s !== sym)
                          : [...prev, sym],
                      )
                    }
                    accessibilityRole="checkbox"
                  >
                    <Text
                      style={[
                        styles.chipText,
                        selected && styles.chipTextActive,
                      ]}
                    >
                      {sym.replace('_', ' ')}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <TextInput
              style={styles.input}
              value={fatigueNotes}
              onChangeText={setFatigueNotes}
              placeholder="Optional check-in note"
              placeholderTextColor={NOCTOWL_THEME.textMuted}
            />

            <View style={styles.buttonRow}>
              <View style={styles.flexItem}>
                <RoleActionButton
                  label={submittingFatigue ? 'Saving...' : 'Log Check-In'}
                  onPress={() => void handleFatigueAction('CHECK_IN')}
                  disabled={submittingFatigue}
                />
              </View>
              <View style={styles.flexItem}>
                {activeSession.status === 'ON_BREAK' ? (
                  <RoleActionButton
                    label="End Break"
                    tone="emerald"
                    onPress={() => void handleFatigueAction('BREAK_END')}
                    disabled={submittingFatigue}
                  />
                ) : (
                  <RoleActionButton
                    label="Take Break"
                    tone="secondary"
                    onPress={() => void handleFatigueAction('BREAK_START')}
                    disabled={submittingFatigue}
                  />
                )}
              </View>
            </View>

            <RoleActionButton
              label="End Shift"
              tone="secondary"
              onPress={() => void handleFatigueAction('SHIFT_END')}
              disabled={submittingFatigue}
            />

            {(activeSession.checkIns?.length ?? 0) > 0 ? (
              <View style={styles.logList}>
                {activeSession.checkIns!.slice(0, 3).map((chk) => (
                  <View key={chk.id} style={styles.logItem}>
                    <Text style={styles.logTitle}>
                      {chk.action} · Fatigue {chk.fatigueScore}/5
                    </Text>
                    <Text style={styles.logBody}>{chk.advisory}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        )}
      </RoleSurfaceCard>

      {/* 2. Safe Pickup / Drop Intelligence */}
      <RoleSurfaceCard
        title="Safe Pickup & Drop Briefing"
        subtitle="Inspect lighting proxy tags, hazards, and nearby verified Safe Havens before stopping."
      >
        <View style={styles.formGap}>
          <TextInput
            style={styles.input}
            value={pickupLabel}
            onChangeText={setPickupLabel}
            placeholder="Stop name (e.g., Cidco Bus Gate 2)"
            placeholderTextColor={NOCTOWL_THEME.textMuted}
          />
          <View style={styles.buttonRow}>
            <TextInput
              style={[styles.input, styles.flexItem, styles.tabular]}
              value={pickupLat}
              onChangeText={setPickupLat}
              placeholder="Lat"
              keyboardType="numeric"
              placeholderTextColor={NOCTOWL_THEME.textMuted}
            />
            <TextInput
              style={[styles.input, styles.flexItem, styles.tabular]}
              value={pickupLon}
              onChangeText={setPickupLon}
              placeholder="Lon"
              keyboardType="numeric"
              placeholderTextColor={NOCTOWL_THEME.textMuted}
            />
          </View>
          <View style={styles.buttonRow}>
            <View style={styles.flexItem}>
              <RoleActionButton
                label="Use GPS"
                tone="secondary"
                onPress={() => void fillCurrentGps()}
              />
            </View>
            <View style={styles.flexItem}>
              <RoleActionButton
                label={checkingPickup ? 'Checking...' : 'Evaluate Stop'}
                onPress={() => void handleEvaluatePickupDrop()}
                disabled={checkingPickup}
              />
            </View>
          </View>

          {pickupEval ? (
            <View style={styles.resultBox}>
              <Text style={styles.resultHeading}>
                {pickupEval.point.label} ({pickupEval.coverage.cityName})
              </Text>
              <Text style={styles.resultMeta}>
                Safe Havens (1.5km): {pickupEval.summary.nearbySafeHavensCount} ·
                Lit Road Proxies: {pickupEval.summary.litSegmentCount}/
                {pickupEval.summary.lightingProxySegmentsCount} · Hazards:{' '}
                {pickupEval.summary.nearbyRoadHazardsCount}
              </Text>
              <Text style={styles.disclaimerText}>
                {pickupEval.epistemicNote}
              </Text>
              <RoleActionButton
                label="Inspect Surroundings on Night Map"
                tone="secondary"
                onPress={() =>
                  onOpenNightMap(
                    pickupEval.point.lat,
                    pickupEval.point.lon,
                    'SAFE_HAVEN_POINTS',
                  )
                }
              />
            </View>
          ) : (
            <RoleEmptyState
              title="No stop evaluated yet"
              description="Tap Use GPS or enter pickup/drop coordinates to inspect nearby lighting proxies and verified Safe Havens."
            />
          )}
        </View>
      </RoleSurfaceCard>

      {/* 3. Roadside Rescue */}
      <RoleSurfaceCard
        title="Roadside Rescue & Contact Coordination"
        subtitle="Publish a breakdown hazard with explicit consent, find nearest fuel/police/hospital, and alert guardians."
      >
        <View style={styles.formGap}>
          <TextInput
            style={styles.input}
            value={rescueIssue}
            onChangeText={setRescueIssue}
            placeholder="Describe issue (e.g., Alternator failed on highway shoulder)"
            placeholderTextColor={NOCTOWL_THEME.textMuted}
          />
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>
              I consent to share this breakdown location on Night Map (24h expiry)
            </Text>
            <Switch
              value={rescueConsent}
              onValueChange={setRescueConsent}
              trackColor={{
                false: NOCTOWL_THEME.bgCardElevated,
                true: NOCTOWL_THEME.emerald,
              }}
            />
          </View>
          <RoleActionButton
            label={
              submittingRescue
                ? 'Dispatching...'
                : 'Request Roadside Rescue & Alert Contacts'
            }
            tone="danger"
            onPress={() => void handleRoadsideRescue()}
            disabled={submittingRescue}
          />

          {rescueResult ? (
            <View style={styles.resultBox}>
              <Text style={styles.resultHeading}>
                Nearby Assistance ({rescueResult.nearbyAssistance.length})
              </Text>
              {rescueResult.nearbyAssistance.slice(0, 3).map((haven) => (
                <Text key={haven.id} style={styles.resultMeta}>
                  {haven.name} ({haven.category.replace(/_/g, ' ')}) ·{' '}
                  {Math.round(haven.distanceMeters)}m
                </Text>
              ))}
            </View>
          ) : null}

          {contacts.length === 0 ? (
            <RoleEmptyState
              title="No trusted contacts linked"
              description="Add a Guardian so breakdown alerts and offline SMS templates reach someone you trust."
              actionLabel="Manage Guardians"
              onAction={onOpenGuardians}
            />
          ) : (
            <View style={styles.logList}>
              {contacts.slice(0, 2).map((c) => (
                <View key={c.id} style={styles.contactRow}>
                  <View style={styles.flexItem}>
                    <Text style={styles.logTitle}>{c.name}</Text>
                    <Text style={[styles.logBody, styles.tabular]}>
                      {c.phone}
                    </Text>
                  </View>
                  <Pressable
                    style={styles.smallBtn}
                    onPress={() =>
                      void openOfflineSmsComposer(
                        { name: c.name, phone: c.phone },
                        {
                          lat: Number(pickupLat) || 19.8762,
                          lon: Number(pickupLon) || 75.3433,
                          timestamp: new Date().toISOString(),
                        },
                      )
                    }
                    accessibilityRole="button"
                  >
                    <Text style={styles.smallBtnText}>SMS</Text>
                  </Pressable>
                  <Pressable
                    style={styles.smallBtn}
                    onPress={() => void openDialer(c.phone, c.name)}
                    accessibilityRole="button"
                  >
                    <Text style={styles.smallBtnText}>Call</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          )}
        </View>
      </RoleSurfaceCard>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 16 },
  formGap: { gap: 10 },
  buttonRow: { flexDirection: 'row', gap: 10 },
  flexItem: { flex: 1 },
  input: {
    minHeight: 48,
    backgroundColor: NOCTOWL_THEME.bgInput,
    borderWidth: 1,
    borderColor: NOCTOWL_THEME.borderSubtle,
    borderRadius: 12,
    paddingHorizontal: 14,
    color: NOCTOWL_THEME.textPrimary,
    fontSize: 14,
  },
  tabular: { fontVariant: ['tabular-nums'] },
  metricRow: { flexDirection: 'row', gap: 8 },
  metricBox: {
    flex: 1,
    backgroundColor: NOCTOWL_THEME.bgSurface,
    borderWidth: 1,
    borderColor: NOCTOWL_THEME.borderSubtle,
    borderRadius: 12,
    padding: 10,
    alignItems: 'center',
  },
  metricValue: {
    color: NOCTOWL_THEME.textPrimary,
    fontSize: 16,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  metricLabel: {
    color: NOCTOWL_THEME.textSecondary,
    fontSize: 11,
    marginTop: 2,
  },
  fieldLabel: {
    color: NOCTOWL_THEME.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  chipRow: { flexDirection: 'row', gap: 8 },
  scoreChip: {
    flex: 1,
    minHeight: 48,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: NOCTOWL_THEME.borderSubtle,
    backgroundColor: NOCTOWL_THEME.bgSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scoreChipActive: {
    backgroundColor: NOCTOWL_THEME.skyTint,
    borderColor: NOCTOWL_THEME.accentSky,
  },
  scoreChipText: {
    color: NOCTOWL_THEME.textSecondary,
    fontSize: 15,
    fontWeight: '700',
  },
  scoreChipTextActive: {
    color: NOCTOWL_THEME.accentSky,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: NOCTOWL_THEME.borderSubtle,
    backgroundColor: NOCTOWL_THEME.bgSurface,
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: NOCTOWL_THEME.amberTint,
    borderColor: NOCTOWL_THEME.amber,
  },
  chipText: { color: NOCTOWL_THEME.textSecondary, fontSize: 12, fontWeight: '600' },
  chipTextActive: { color: '#B45309', fontWeight: '700' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 4,
  },
  switchLabel: {
    flex: 1,
    color: NOCTOWL_THEME.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  resultBox: {
    backgroundColor: NOCTOWL_THEME.bgSurface,
    borderWidth: 1,
    borderColor: NOCTOWL_THEME.borderStrong,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  resultHeading: {
    color: NOCTOWL_THEME.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  resultMeta: {
    color: NOCTOWL_THEME.textSecondary,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  disclaimerText: {
    color: NOCTOWL_THEME.textMuted,
    fontSize: 12,
    lineHeight: 16,
  },
  logList: { gap: 8 },
  logItem: {
    backgroundColor: NOCTOWL_THEME.bgSurface,
    borderWidth: 1,
    borderColor: NOCTOWL_THEME.borderSubtle,
    borderRadius: 10,
    padding: 10,
    gap: 4,
  },
  logTitle: { color: NOCTOWL_THEME.textPrimary, fontSize: 13, fontWeight: '700' },
  logBody: { color: NOCTOWL_THEME.textSecondary, fontSize: 12, lineHeight: 17 },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: NOCTOWL_THEME.bgSurface,
    borderWidth: 1,
    borderColor: NOCTOWL_THEME.borderSubtle,
    borderRadius: 12,
    padding: 10,
  },
  smallBtn: {
    minWidth: 52,
    minHeight: 48,
    borderRadius: 10,
    backgroundColor: NOCTOWL_THEME.bgCardElevated,
    borderWidth: 1,
    borderColor: NOCTOWL_THEME.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  smallBtnText: {
    color: NOCTOWL_THEME.accentSky,
    fontSize: 12,
    fontWeight: '700',
  },
});
