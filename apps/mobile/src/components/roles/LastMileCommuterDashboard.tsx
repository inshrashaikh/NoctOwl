import React, { useCallback, useEffect, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  CommuterDashboardData,
  confirmCommuterArrival,
  createCommuterJourney,
  evaluateSafeWaiting,
  fetchCommuterDashboard,
  SafeWaitingEvaluation,
  TransitLegMode,
  updateCommuterLegStatus,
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

const COMMUTER_CACHE_KEY = 'role_dashboard:COMMUTER';
const LEG_MODES: Array<{ value: TransitLegMode; label: string }> = [
  { value: 'WALK', label: 'Walk' },
  { value: 'BUS', label: 'Bus' },
  { value: 'TRAIN_METRO', label: 'Train / Metro' },
  { value: 'AUTO_CAB', label: 'Auto / Cab' },
  { value: 'ESCORT_LAST_MILE', label: 'Last-Mile Escort' },
];

export function LastMileCommuterDashboard({
  onOpenNightMap,
}: {
  onOpenNightMap: (lat?: number, lon?: number, focusLayer?: string) => void;
}): React.JSX.Element {
  const [data, setData] = useState<CommuterDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [staleNotice, setStaleNotice] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);

  // Journey chain builder
  const [journeyTitle, setJourneyTitle] = useState('');
  const [originLabel, setOriginLabel] = useState('');
  const [destLabel, setDestLabel] = useState('');
  const [rendezvousPoint, setRendezvousPoint] = useState('');
  const [etaMinutes, setEtaMinutes] = useState<number>(45);
  const [draftLegs, setDraftLegs] = useState<
    Array<{ mode: TransitLegMode; fromLabel: string; toLabel: string }>
  >([
    { mode: 'BUS', fromLabel: 'Railway Station', toLabel: 'Cidco Stand' },
    { mode: 'WALK', fromLabel: 'Cidco Stand', toLabel: 'Home Gate' },
  ]);
  const [legMode, setLegMode] = useState<TransitLegMode>('WALK');
  const [legFrom, setLegFrom] = useState('');
  const [legTo, setLegTo] = useState('');

  // Safe Waiting Intelligence
  const [waitingEval, setWaitingEval] = useState<SafeWaitingEvaluation | null>(
    null,
  );
  const [checkingWaiting, setCheckingWaiting] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const fresh = await fetchCommuterDashboard();
      setData(fresh);
      setStaleNotice(null);
      await cacheNightIntelligenceLocally(COMMUTER_CACHE_KEY, fresh);
    } catch {
      const cached =
        await getCachedNightIntelligenceLocally<CommuterDashboardData>(
          COMMUTER_CACHE_KEY,
        );
      if (cached) {
        setData(cached.data);
        setStaleNotice(
          `Offline cache loaded (${new Date(cached.updatedAt).toLocaleTimeString()}). Arrival confirmations will queue offline.`,
        );
      } else {
        setError(
          'Unable to load Last-Mile Safety Intelligence. Check connection and retry.',
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleAddDraftLeg = (): void => {
    if (legFrom.trim().length < 2 || legTo.trim().length < 2) {
      setFeedback({
        tone: 'error',
        message: 'Enter leg origin and destination before appending leg.',
      });
      return;
    }
    setDraftLegs((prev) => [
      ...prev,
      { mode: legMode, fromLabel: legFrom.trim(), toLabel: legTo.trim() },
    ]);
    setLegFrom('');
    setLegTo('');
  };

  const handleStartJourney = async (): Promise<void> => {
    if (
      journeyTitle.trim().length < 2 ||
      originLabel.trim().length < 2 ||
      destLabel.trim().length < 2 ||
      draftLegs.length === 0
    ) {
      setFeedback({
        tone: 'error',
        message: 'Provide journey title, start, destination, and at least one leg.',
      });
      return;
    }
    setFeedback(null);
    try {
      await createCommuterJourney({
        title: journeyTitle.trim(),
        originLabel: originLabel.trim(),
        destinationLabel: destLabel.trim(),
        rendezvousPoint: rendezvousPoint.trim() || undefined,
        expectedArrivalMinutes: etaMinutes,
        checkInGraceMinutes: 10,
        legs: draftLegs,
      });
      setJourneyTitle('');
      setOriginLabel('');
      setDestLabel('');
      setRendezvousPoint('');
      setFeedback({
        tone: 'success',
        message: `Multi-modal chain started. Arrival check-in set for ${etaMinutes} minutes.`,
      });
      await loadDashboard();
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Could not start journey chain right now.',
      });
    }
  };

  const handleConfirmArrival = async (
    outcome: 'ARRIVED' | 'ASSISTANCE_REQUESTED',
  ): Promise<void> => {
    const active = data?.activeJourney;
    if (!active) return;
    setFeedback(null);
    const clientConfirmId = `cm-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`;
    try {
      await confirmCommuterArrival(
        active.id,
        outcome,
        outcome === 'ASSISTANCE_REQUESTED'
          ? 'Commuter requested pickup assistance near rendezvous point'
          : undefined,
        clientConfirmId,
      );
      setFeedback({
        tone: outcome === 'ARRIVED' ? 'success' : 'info',
        message:
          outcome === 'ARRIVED'
            ? 'Safe arrival confirmed and missed-arrival alert cancelled.'
            : 'Rendezvous assistance request sent to trusted contacts.',
      });
      await loadDashboard();
    } catch {
      await enqueue('COMMUTER_ARRIVAL_CONFIRM', {
        journeyId: active.id,
        outcome,
      });
      setFeedback({
        tone: 'info',
        message:
          'Offline: arrival confirmation queued locally and will sync when online. Use SMS/Call below for immediate contact.',
      });
    }
  };

  const handleCheckWaiting = async (): Promise<void> => {
    setCheckingWaiting(true);
    setFeedback(null);
    try {
      const loc = await resolveBestAvailableLocation(null);
      const lat = loc?.lat ?? 19.8762;
      const lon = loc?.lon ?? 75.3433;
      const evalRes = await evaluateSafeWaiting(lat, lon, 1500);
      setWaitingEval(evalRes);
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Safe waiting lookup unavailable offline.',
      });
    } finally {
      setCheckingWaiting(false);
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

  const active = data?.activeJourney ?? null;
  const contacts = data?.trustedContacts ?? [];

  return (
    <View style={styles.stack}>
      {staleNotice ? (
        <RoleFeedbackBanner tone="info" message={staleNotice} />
      ) : null}
      {feedback ? (
        <RoleFeedbackBanner tone={feedback.tone} message={feedback.message} />
      ) : null}

      {/* 1. Multi-Modal Journey Chain & Arrival Check-In */}
      <RoleSurfaceCard
        title="Multi-Modal Journey & Rendezvous"
        subtitle="Coordinate walk, bus, train, auto, and last-mile legs with missed-arrival protection."
        badge={
          active ? (
            <RoleStatusPill
              label={active.status}
              tone={
                active.status === 'ACTIVE'
                  ? 'sky'
                  : active.status === 'OVERDUE' ||
                      active.status === 'ASSISTANCE_REQUESTED'
                    ? 'crimson'
                    : 'emerald'
              }
            />
          ) : (
            <RoleStatusPill label="NO ACTIVE CHAIN" tone="neutral" />
          )
        }
      >
        {!active ? (
          <View style={styles.formGap}>
            <TextInput
              style={styles.input}
              value={journeyTitle}
              onChangeText={setJourneyTitle}
              placeholder="Journey title (e.g., Late Metro Return)"
              placeholderTextColor={NOCTOWL_THEME.textMuted}
            />
            <View style={styles.buttonRow}>
              <TextInput
                style={[styles.input, styles.flexItem]}
                value={originLabel}
                onChangeText={setOriginLabel}
                placeholder="Start point"
                placeholderTextColor={NOCTOWL_THEME.textMuted}
              />
              <TextInput
                style={[styles.input, styles.flexItem]}
                value={destLabel}
                onChangeText={setDestLabel}
                placeholder="Final destination"
                placeholderTextColor={NOCTOWL_THEME.textMuted}
              />
            </View>
            <TextInput
              style={styles.input}
              value={rendezvousPoint}
              onChangeText={setRendezvousPoint}
              placeholder="Pickup / Rendezvous spot (optional)"
              placeholderTextColor={NOCTOWL_THEME.textMuted}
            />
            <View style={styles.chipWrap}>
              {[20, 45, 60, 90].map((m) => (
                <Pressable
                  key={m}
                  style={[styles.chip, etaMinutes === m && styles.chipActive]}
                  onPress={() => setEtaMinutes(m)}
                >
                  <Text
                    style={[
                      styles.chipText,
                      etaMinutes === m && styles.chipTextActive,
                    ]}
                  >
                    ETA {m}m
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={styles.fieldLabel}>
              Legs ({draftLegs.length})
            </Text>
            <View style={styles.listGap}>
              {draftLegs.map((leg, i) => (
                <View key={`${leg.fromLabel}-${i}`} style={styles.itemBox}>
                  <Text style={styles.itemTitle}>
                    {i + 1}. {leg.mode.replace('_', ' ')}: {leg.fromLabel} to{' '}
                    {leg.toLabel}
                  </Text>
                </View>
              ))}
            </View>

            <View style={styles.chipWrap}>
              {LEG_MODES.map((m) => (
                <Pressable
                  key={m.value}
                  style={[styles.chip, legMode === m.value && styles.chipActive]}
                  onPress={() => setLegMode(m.value)}
                >
                  <Text
                    style={[
                      styles.chipText,
                      legMode === m.value && styles.chipTextActive,
                    ]}
                  >
                    {m.label}
                  </Text>
                </Pressable>
              ))}
            </View>
            <View style={styles.buttonRow}>
              <TextInput
                style={[styles.input, styles.flexItem]}
                value={legFrom}
                onChangeText={setLegFrom}
                placeholder="From stop"
                placeholderTextColor={NOCTOWL_THEME.textMuted}
              />
              <TextInput
                style={[styles.input, styles.flexItem]}
                value={legTo}
                onChangeText={setLegTo}
                placeholder="To stop"
                placeholderTextColor={NOCTOWL_THEME.textMuted}
              />
              <RoleActionButton
                label="+ Leg"
                tone="secondary"
                onPress={handleAddDraftLeg}
              />
            </View>

            <RoleActionButton
              label="Start Multi-Modal Chain"
              onPress={() => void handleStartJourney()}
            />
          </View>
        ) : (
          <View style={styles.formGap}>
            <Text style={styles.itemTitle}>
              {active.title} · Due{' '}
              {new Date(active.expectedArrivalAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </Text>
            {active.rendezvousPoint ? (
              <Text style={styles.itemMeta}>
                Rendezvous: {active.rendezvousPoint}
              </Text>
            ) : null}

            <View style={styles.listGap}>
              {active.legs.map((leg) => (
                <View key={leg.id} style={styles.itemBox}>
                  <View style={styles.itemTop}>
                    <Text style={styles.itemTitle}>
                      {leg.orderIndex + 1}. {leg.mode.replace('_', ' ')} (
                      {leg.fromLabel} to {leg.toLabel})
                    </Text>
                    <RoleStatusPill
                      label={leg.status}
                      tone={
                        leg.status === 'COMPLETED'
                          ? 'emerald'
                          : leg.status === 'IN_PROGRESS'
                            ? 'sky'
                            : leg.status === 'DELAYED'
                              ? 'amber'
                              : 'neutral'
                      }
                    />
                  </View>
                  {leg.status !== 'COMPLETED' ? (
                    <View style={styles.inlineActions}>
                      {leg.status === 'PENDING' ? (
                        <Pressable
                          style={styles.inlineBtn}
                          onPress={() =>
                            void updateCommuterLegStatus(
                              active.id,
                              leg.id,
                              'IN_PROGRESS',
                            ).then(() => void loadDashboard())
                          }
                        >
                          <Text style={styles.inlineBtnText}>Start Leg</Text>
                        </Pressable>
                      ) : null}
                      <Pressable
                        style={styles.inlineBtn}
                        onPress={() =>
                          void updateCommuterLegStatus(
                            active.id,
                            leg.id,
                            'COMPLETED',
                          ).then(() => void loadDashboard())
                        }
                      >
                        <Text style={styles.inlineBtnText}>Complete Leg</Text>
                      </Pressable>
                      <Pressable
                        style={styles.inlineBtn}
                        onPress={() =>
                          void updateCommuterLegStatus(
                            active.id,
                            leg.id,
                            'DELAYED',
                          ).then(() => void loadDashboard())
                        }
                      >
                        <Text style={styles.inlineBtnText}>Mark Delayed</Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              ))}
            </View>

            <View style={styles.buttonRow}>
              <View style={styles.flexItem}>
                <RoleActionButton
                  label="I've Arrived Safely"
                  tone="emerald"
                  onPress={() => void handleConfirmArrival('ARRIVED')}
                />
              </View>
              <View style={styles.flexItem}>
                <RoleActionButton
                  label="Need Pickup / Help"
                  tone="danger"
                  onPress={() =>
                    void handleConfirmArrival('ASSISTANCE_REQUESTED')
                  }
                />
              </View>
            </View>
          </View>
        )}
      </RoleSurfaceCard>

      {/* 2. Safe Waiting Intelligence */}
      <RoleSurfaceCard
        title="Safe Waiting & Transfer Spots"
        subtitle="Discover nearby transit stops and verified open Safe Havens during late transfers."
      >
        <View style={styles.formGap}>
          <View style={styles.buttonRow}>
            <View style={styles.flexItem}>
              <RoleActionButton
                label={
                  checkingWaiting ? 'Scanning...' : 'Find Safe Waiting Near Me'
                }
                tone="secondary"
                onPress={() => void handleCheckWaiting()}
                disabled={checkingWaiting}
              />
            </View>
            <RoleActionButton
              label="Open Map"
              onPress={() =>
                onOpenNightMap(
                  waitingEval?.center.lat,
                  waitingEval?.center.lon,
                  'PUBLIC_TRANSPORT_POINTS',
                )
              }
            />
          </View>

          {waitingEval ? (
            <View style={styles.listGap}>
              <Text style={styles.disclaimerText}>
                {waitingEval.epistemicNote}
              </Text>
              <Text style={styles.itemMeta}>
                Verified Open Now: {waitingEval.summary.verifiedOpenCount} ·
                Transit Stops: {waitingEval.summary.transitStopsCount} · Road
                Hazards: {waitingEval.summary.nearbyHazardsCount}
              </Text>
              {waitingEval.waitingSpots.slice(0, 4).map((spot) => (
                <View key={spot.id} style={styles.itemBox}>
                  <View style={styles.itemTop}>
                    <Text style={styles.itemTitle}>{spot.name}</Text>
                    <RoleStatusPill
                      label={
                        spot.isOpenNow === true
                          ? 'VERIFIED OPEN'
                          : 'HOURS UNKNOWN'
                      }
                      tone={spot.isOpenNow === true ? 'emerald' : 'neutral'}
                    />
                  </View>
                  <Text style={styles.itemMeta}>
                    {spot.category.replace(/_/g, ' ')} ·{' '}
                    {Math.round(spot.distanceMeters)}m · Source: {spot.source}
                  </Text>
                </View>
              ))}
            </View>
          ) : (
            <RoleEmptyState
              title="No transfer point checked yet"
              description="Tap Find Safe Waiting Near Me to see verified Safe Havens and transit hubs near your current GPS."
            />
          )}
        </View>
      </RoleSurfaceCard>

      {/* 3. Trusted Contact Rendezvous Shortcuts */}
      {contacts.length > 0 ? (
        <RoleSurfaceCard
          title="Trusted Rendezvous Contacts"
          subtitle="Direct cellular call or prefilled GPS SMS when transfer assistance is needed."
        >
          <View style={styles.listGap}>
            {contacts.slice(0, 3).map((c) => (
              <View key={c.id} style={styles.contactRow}>
                <View style={styles.flexItem}>
                  <Text style={styles.itemTitle}>{c.name}</Text>
                  <Text style={styles.itemMeta}>{c.phone}</Text>
                </View>
                <Pressable
                  style={styles.inlineBtn}
                  onPress={() =>
                    void resolveBestAvailableLocation(null).then((loc) =>
                      openOfflineSmsComposer({ name: c.name, phone: c.phone }, loc),
                    )
                  }
                >
                  <Text style={styles.inlineBtnText}>SMS</Text>
                </Pressable>
                <Pressable
                  style={styles.inlineBtn}
                  onPress={() => void openDialer(c.phone, c.name)}
                >
                  <Text style={styles.inlineBtnText}>Call</Text>
                </Pressable>
              </View>
            ))}
          </View>
        </RoleSurfaceCard>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 16 },
  formGap: { gap: 10 },
  buttonRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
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
  fieldLabel: {
    color: NOCTOWL_THEME.textSecondary,
    fontSize: 13,
    fontWeight: '600',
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
    backgroundColor: NOCTOWL_THEME.skyTint,
    borderColor: NOCTOWL_THEME.accentCyan,
  },
  chipText: { color: NOCTOWL_THEME.textSecondary, fontSize: 12, fontWeight: '600' },
  chipTextActive: { color: '#0E7490', fontWeight: '700' },
  listGap: { gap: 8 },
  itemBox: {
    backgroundColor: NOCTOWL_THEME.bgSurface,
    borderWidth: 1,
    borderColor: NOCTOWL_THEME.borderSubtle,
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  itemTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  itemTitle: {
    flex: 1,
    color: NOCTOWL_THEME.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  itemMeta: {
    color: NOCTOWL_THEME.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  disclaimerText: {
    color: NOCTOWL_THEME.textMuted,
    fontSize: 12,
    lineHeight: 16,
  },
  inlineActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  inlineBtn: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: NOCTOWL_THEME.bgCardElevated,
    borderWidth: 1,
    borderColor: NOCTOWL_THEME.borderStrong,
    justifyContent: 'center',
  },
  inlineBtnText: {
    color: NOCTOWL_THEME.accentSky,
    fontSize: 12,
    fontWeight: '700',
  },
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
});
