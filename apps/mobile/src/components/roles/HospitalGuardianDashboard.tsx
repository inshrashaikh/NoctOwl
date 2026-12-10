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
  ConfidentialIncidentCategory,
  createConfidentialIncident,
  createEscortOrBuddyRequest,
  endHealthcareBuddySession,
  escalateConfidentialIncident,
  EvidenceAttachmentType,
  fetchHealthcareDashboard,
  HealthcareDashboardData,
  recordHealthcareBuddyCheckIn,
  respondDuressAlert,
  respondEscortOrBuddyRequest,
  startHealthcareBuddySession,
  triggerWorkplaceDuress,
  updateDuressLocation,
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
import { useAuthStore } from '../../store/authStore';
import { NOCTOWL_THEME } from '../../theme/noctowlTheme';
import {
  RoleActionButton,
  RoleEmptyState,
  RoleFeedbackBanner,
  RoleSkeletonPanel,
  RoleStatusPill,
  RoleSurfaceCard,
} from './RoleSharedComponents';

const HEALTHCARE_CACHE_KEY = 'role_dashboard:HEALTHCARE_V2';
const QUICK_ZONES = ['On-Call Room', 'ER Triage', 'Ward Corridor', 'Staff Parking'];
const INCIDENT_CATEGORIES: Array<{
  value: ConfidentialIncidentCategory;
  label: string;
}> = [
  { value: 'HARASSMENT', label: 'Harassment' },
  { value: 'THREATS', label: 'Threats' },
  { value: 'ASSAULT', label: 'Assault' },
  { value: 'UNSAFE_SITUATION', label: 'Unsafe Area' },
  { value: 'STALKING_INTRUSION', label: 'Intrusion' },
  { value: 'WORKPLACE_RETALIATION', label: 'Retaliation' },
];
const EVIDENCE_TYPES: Array<{ value: EvidenceAttachmentType; label: string }> = [
  { value: 'PHOTO_REF', label: 'Photo Ref' },
  { value: 'AUDIO_REF', label: 'Audio Ref' },
  { value: 'DOCUMENT_REF', label: 'Doc Hash' },
  { value: 'WITNESS_REF', label: 'Witness Ref' },
];

export function HospitalGuardianDashboard(): React.JSX.Element {
  const currentUserId = useAuthStore((s) => s.userId);
  const [data, setData] = useState<HealthcareDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [staleNotice, setStaleNotice] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);

  // 1. Silent SOS & Rapid Response state
  const [sosZone, setSosZone] = useState('On-Call Room');
  const [silentMode, setSilentMode] = useState(true);
  const [ackTimeoutSeconds, setAckTimeoutSeconds] = useState<number>(120);
  const [armedSos, setArmedSos] = useState(false);
  const [sendingSos, setSendingSos] = useState(false);
  const [offlineSosFallback, setOfflineSosFallback] = useState(false);
  const [responderSummary, setResponderSummary] = useState<string | null>(
    null,
  );
  const [tickNowMs, setTickNowMs] = useState<number>(() => Date.now());

  // 2. Staff Escort & Buddy Check-In state
  const [escortTab, setEscortTab] = useState<'ESCORT' | 'BUDDY_TIMER'>(
    'ESCORT',
  );
  const [requestType, setRequestType] = useState<
    'STAFF_ESCORT' | 'BUDDY_WALK'
  >('STAFF_ESCORT');
  const [escortOrigin, setEscortOrigin] = useState('');
  const [escortDest, setEscortDest] = useState('');
  const [escortNote, setEscortNote] = useState('');

  const [shiftLabel, setShiftLabel] = useState('Night Duty');
  const [buddyName, setBuddyName] = useState('');
  const [buddyPhone, setBuddyPhone] = useState('');
  const [buddyInterval, setBuddyInterval] = useState<number>(30);

  // 3. Confidential Incident Reporting state
  const [incCategory, setIncCategory] =
    useState<ConfidentialIncidentCategory>('HARASSMENT');
  const [incArea, setIncArea] = useState('');
  const [incDesc, setIncDesc] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [attType, setAttType] = useState<EvidenceAttachmentType>('DOCUMENT_REF');
  const [attLabel, setAttLabel] = useState('');
  const [attRef, setAttRef] = useState('');
  const [attHash, setAttHash] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const fresh = await fetchHealthcareDashboard();
      setData(fresh);
      setStaleNotice(null);
      await cacheNightIntelligenceLocally(HEALTHCARE_CACHE_KEY, fresh);
    } catch {
      const cached =
        await getCachedNightIntelligenceLocally<HealthcareDashboardData>(
          HEALTHCARE_CACHE_KEY,
        );
      if (cached) {
        setData(cached.data);
        setStaleNotice(
          `Offline mode (${new Date(cached.updatedAt).toLocaleTimeString()}). Silent SOS & Buddy check-ins queue locally with SMS/112 backup.`,
        );
      } else {
        setError(
          'Unable to load Hospital Staff Safety. Check network and retry, or call 112 in immediate danger.',
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const activeDuress =
    data?.duressAlerts.find(
      (a) =>
        a.status === 'ACTIVE' ||
        a.status === 'ACKNOWLEDGED' ||
        a.status === 'ESCALATED',
    ) ?? null;

  useEffect(() => {
    if (!activeDuress || activeDuress.status !== 'ACTIVE') return;
    const timer = setInterval(() => setTickNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [activeDuress]);

  const handleSilentSos = async (): Promise<void> => {
    if (!armedSos) {
      setArmedSos(true);
      return;
    }
    const zone = sosZone.trim() || 'Hospital Night Duty Area';
    setSendingSos(true);
    setFeedback(null);
    setOfflineSosFallback(false);

    const loc = await resolveBestAvailableLocation(null);
    const clientId = `hc-sos-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`;

    try {
      const res = await triggerWorkplaceDuress({
        workplaceName: data?.workplaceName,
        locationLabel: zone,
        lat: loc?.lat,
        lon: loc?.lon,
        silentMode,
        ackTimeoutSeconds,
        clientId,
      });
      setArmedSos(false);
      setResponderSummary(
        res.honestFallbackNotice ??
          `Alert dispatched to ${res.respondersNotifiedCount} active workplace responder(s) + your guardians.`,
      );
      setFeedback({
        tone: 'success',
        message: silentMode
          ? 'Silent SOS active. Live location attached for authorized responders.'
          : 'Emergency SOS active and sent to authorized responders.',
      });
      await loadDashboard();
    } catch {
      await enqueue('HEALTHCARE_SILENT_SOS', {
        workplaceName: data?.workplaceName,
        locationLabel: zone,
        ...(loc ? { lat: loc.lat, lon: loc.lon } : {}),
        silentMode,
        ackTimeoutSeconds,
        clientId,
      });
      setArmedSos(false);
      setOfflineSosFallback(true);
      setFeedback({
        tone: 'error',
        message:
          'Poor/offline network: Silent SOS queued locally. Use 112 Dialer or Offline SMS below immediately.',
      });
    } finally {
      setSendingSos(false);
    }
  };

  const handleRefreshLiveLocation = async (alertId: string): Promise<void> => {
    const loc = await resolveBestAvailableLocation(null);
    if (!loc) {
      setFeedback({
        tone: 'error',
        message: 'Location unavailable or GPS permission denied.',
      });
      return;
    }
    try {
      await updateDuressLocation(alertId, loc.lat, loc.lon);
      setFeedback({
        tone: 'success',
        message: `Shared live GPS update (${loc.lat.toFixed(4)}, ${loc.lon.toFixed(4)}) with authorized responders.`,
      });
      await loadDashboard();
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Could not push live location update while offline.',
      });
    }
  };

  const handleCreateEscort = async (): Promise<void> => {
    if (escortOrigin.trim().length < 2 || escortDest.trim().length < 2) {
      setFeedback({
        tone: 'error',
        message: 'Enter current location and destination for escort request.',
      });
      return;
    }
    setFeedback(null);
    try {
      await createEscortOrBuddyRequest({
        requestType,
        workplaceName: data?.workplaceName,
        originLabel: escortOrigin.trim(),
        destinationLabel: escortDest.trim(),
        meetupNote: escortNote.trim() || undefined,
        departureWindowMinutes: 20,
      });
      setEscortOrigin('');
      setEscortDest('');
      setEscortNote('');
      setFeedback({
        tone: 'success',
        message:
          requestType === 'STAFF_ESCORT'
            ? 'Staff escort request submitted and shared with active hospital responders.'
            : 'Colleague buddy walk request posted.',
      });
      await loadDashboard();
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Could not create escort request while offline.',
      });
    }
  };

  const handleStartBuddyTimer = async (): Promise<void> => {
    if (shiftLabel.trim().length < 2) {
      setFeedback({ tone: 'error', message: 'Enter shift label.' });
      return;
    }
    setFeedback(null);
    try {
      await startHealthcareBuddySession({
        workplaceName: data?.workplaceName,
        shiftLabel: shiftLabel.trim(),
        buddyContactName: buddyName.trim() || undefined,
        buddyContactPhone: buddyPhone.trim() || undefined,
        checkInIntervalMinutes: buddyInterval,
        graceMinutes: 5,
      });
      setFeedback({
        tone: 'success',
        message: `Buddy check-in timer started (${buddyInterval}m interval, 5m grace before escalation).`,
      });
      await loadDashboard();
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Could not start buddy timer while offline.',
      });
    }
  };

  const handleBuddyCheckIn = async (sessionId: string): Promise<void> => {
    const clientId = `hc-chk-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`;
    try {
      await recordHealthcareBuddyCheckIn({ sessionId, clientId });
      setFeedback({
        tone: 'success',
        message: 'Night-shift check-in confirmed. Next reminder reset.',
      });
      await loadDashboard();
    } catch {
      await enqueue('HEALTHCARE_BUDDY_CHECKIN', { sessionId, clientId });
      setFeedback({
        tone: 'info',
        message:
          'Offline: buddy check-in queued locally and will sync when network returns.',
      });
    }
  };

  const handleSubmitConfidentialReport = async (): Promise<void> => {
    if (incArea.trim().length < 2 || incDesc.trim().length < 10) {
      setFeedback({
        tone: 'error',
        message:
          'Enter location area and detailed description (minimum 10 characters).',
      });
      return;
    }
    setFeedback(null);
    try {
      const loc = await resolveBestAvailableLocation(null);
      const attachments =
        attLabel.trim().length >= 2 && attRef.trim().length >= 3
          ? [
              {
                attachmentType: attType,
                label: attLabel.trim(),
                referenceValue: attRef.trim(),
                sha256Checksum: attHash.trim() || undefined,
              },
            ]
          : undefined;

      const created = await createConfidentialIncident({
        workplaceName: data?.workplaceName,
        locationArea: incArea.trim(),
        lat: loc?.lat,
        lon: loc?.lon,
        category: incCategory,
        severity: incCategory === 'ASSAULT' ? 'CRITICAL' : 'HIGH',
        description: incDesc.trim(),
        isAnonymous,
        attachments,
      });
      setIncArea('');
      setIncDesc('');
      setAttLabel('');
      setAttRef('');
      setAttHash('');
      setFeedback({
        tone: 'success',
        message: `Confidential report filed (${created.referenceCode}). Reporter identity is strictly masked in reviewer views.`,
      });
      await loadDashboard();
    } catch {
      setFeedback({
        tone: 'error',
        message:
          'Could not upload confidential report while offline. Retry when connected.',
      });
    }
  };

  if (loading && !data) {
    return <RoleSkeletonPanel />;
  }

  if (error && !data) {
    return (
      <View style={styles.stack}>
        <RoleFeedbackBanner
          tone="error"
          message={error}
          onRetry={() => void loadDashboard()}
        />
        <RoleActionButton
          label="Call Emergency (112)"
          tone="danger"
          onPress={() => void openDialer('112', 'Emergency 112')}
        />
      </View>
    );
  }

  const contacts = data?.trustedContacts ?? [];
  const escorts = data?.escortRequests ?? [];
  const buddySession = data?.activeBuddySession ?? null;
  const reports = data?.myConfidentialReports ?? [];
  const ackRemainingSeconds = activeDuress
    ? Math.max(
        0,
        Math.ceil(
          (new Date(activeDuress.ackDeadlineAt).getTime() - tickNowMs) / 1000,
        ),
      )
    : null;

  return (
    <View style={styles.stack}>
      {staleNotice ? (
        <RoleFeedbackBanner tone="info" message={staleNotice} />
      ) : null}
      {feedback ? (
        <RoleFeedbackBanner tone={feedback.tone} message={feedback.message} />
      ) : null}

      {/* 1. SILENT SOS & RAPID RESPONSE */}
      <RoleSurfaceCard
        title="Silent SOS & Rapid Response"
        subtitle={`${data?.workplaceName || 'Hospital Night Unit'} · Discreet activation, responder ack timer, and live location.`}
        badge={
          <RoleStatusPill
            label={
              activeDuress
                ? activeDuress.status
                : silentMode
                  ? 'STEALTH READY'
                  : 'ALERT READY'
            }
            tone={
              activeDuress?.status === 'ACTIVE' ||
              activeDuress?.status === 'ESCALATED'
                ? 'crimson'
                : activeDuress?.status === 'ACKNOWLEDGED'
                  ? 'amber'
                  : 'emerald'
            }
          />
        }
      >
        <View style={styles.formGap}>
          {activeDuress ? (
            <View style={styles.activeAlertBox}>
              <Text style={styles.itemTitle}>
                SOS Active: {activeDuress.locationLabel}
              </Text>
              <Text style={styles.itemMeta}>
                Status: {activeDuress.status}
                {activeDuress.status === 'ACTIVE' &&
                ackRemainingSeconds !== null
                  ? ` · Auto-escalates in ${ackRemainingSeconds}s`
                  : ''}
                {activeDuress.responderName
                  ? ` · Responder: ${activeDuress.responderName}`
                  : ''}
              </Text>
              {responderSummary ? (
                <Text style={styles.disclaimerText}>{responderSummary}</Text>
              ) : null}
              <View style={styles.buttonRow}>
                <View style={styles.flexItem}>
                  <RoleActionButton
                    label="Update Live GPS"
                    tone="secondary"
                    onPress={() =>
                      void handleRefreshLiveLocation(activeDuress.id)
                    }
                  />
                </View>
                <View style={styles.flexItem}>
                  <RoleActionButton
                    label="Mark Resolved"
                    tone="emerald"
                    onPress={() =>
                      void respondDuressAlert(activeDuress.id, 'RESOLVE').then(
                        () => void loadDashboard(),
                      )
                    }
                  />
                </View>
              </View>
              <RoleActionButton
                label="Cancel as False Alarm"
                tone="secondary"
                onPress={() =>
                  void respondDuressAlert(activeDuress.id, 'FALSE_ALARM').then(
                    () => void loadDashboard(),
                  )
                }
              />
            </View>
          ) : (
            <View style={styles.formGap}>
              <View style={styles.chipWrap}>
                {QUICK_ZONES.map((z) => (
                  <Pressable
                    key={z}
                    style={[styles.chip, sosZone === z && styles.chipActive]}
                    onPress={() => setSosZone(z)}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        sosZone === z && styles.chipTextActive,
                      ]}
                    >
                      {z}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <TextInput
                style={styles.input}
                value={sosZone}
                onChangeText={setSosZone}
                placeholder="Exact wing, room, or corridor"
                placeholderTextColor={NOCTOWL_THEME.textMuted}
              />
              <View style={styles.chipWrap}>
                {[60, 120, 180].map((sec) => (
                  <Pressable
                    key={sec}
                    style={[
                      styles.chip,
                      ackTimeoutSeconds === sec && styles.chipActive,
                    ]}
                    onPress={() => setAckTimeoutSeconds(sec)}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        ackTimeoutSeconds === sec && styles.chipTextActive,
                      ]}
                    >
                      Escalate {sec}s
                    </Text>
                  </Pressable>
                ))}
              </View>
              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>
                  Silent trigger (no audible siren or screen flash)
                </Text>
                <Switch
                  value={silentMode}
                  onValueChange={setSilentMode}
                  trackColor={{
                    false: NOCTOWL_THEME.bgCardElevated,
                    true: NOCTOWL_THEME.emerald,
                  }}
                />
              </View>

              <View style={styles.buttonRow}>
                <View style={styles.flexItem}>
                  <RoleActionButton
                    label={
                      sendingSos
                        ? 'Dispatching...'
                        : armedSos
                          ? 'CONFIRM SILENT SOS NOW'
                          : 'Silent SOS Activation'
                    }
                    tone={armedSos ? 'danger' : 'emerald'}
                    onPress={() => void handleSilentSos()}
                    disabled={sendingSos}
                  />
                </View>
                {armedSos ? (
                  <RoleActionButton
                    label="Cancel"
                    tone="secondary"
                    onPress={() => setArmedSos(false)}
                  />
                ) : null}
              </View>
            </View>
          )}

          {(offlineSosFallback || contacts.length > 0) ? (
            <View style={styles.fallbackStrip}>
              <Pressable
                style={styles.fallbackBtnDanger}
                onPress={() => void openDialer('112', 'Emergency 112')}
              >
                <Text style={styles.fallbackBtnDangerText}>Call 112</Text>
              </Pressable>
              {contacts.slice(0, 2).map((c) => (
                <Pressable
                  key={c.id}
                  style={styles.inlineBtn}
                  onPress={() =>
                    void resolveBestAvailableLocation(null).then((loc) =>
                      openOfflineSmsComposer({ name: c.name, phone: c.phone }, loc),
                    )
                  }
                >
                  <Text style={styles.inlineBtnText}>SMS {c.name}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      </RoleSurfaceCard>

      {/* 2. STAFF ESCORT & NIGHT-SHIFT BUDDY SYSTEM */}
      <RoleSurfaceCard
        title="Staff Escort & Night-Shift Buddy"
        subtitle="Request peer staff escorts or scheduled night-shift check-ins for doctors, nurses, and interns."
        badge={
          buddySession ? (
            <RoleStatusPill
              label={`BUDDY ${buddySession.status}`}
              tone={
                buddySession.status === 'ACTIVE'
                  ? 'emerald'
                  : 'crimson'
              }
            />
          ) : undefined
        }
      >
        <View style={styles.formGap}>
          <View style={styles.buttonRow}>
            <Pressable
              style={[
                styles.tabBtn,
                escortTab === 'ESCORT' && styles.tabBtnActive,
              ]}
              onPress={() => setEscortTab('ESCORT')}
            >
              <Text
                style={[
                  styles.tabBtnText,
                  escortTab === 'ESCORT' && styles.tabBtnTextActive,
                ]}
              >
                Staff Escort ({escorts.length})
              </Text>
            </Pressable>
            <Pressable
              style={[
                styles.tabBtn,
                escortTab === 'BUDDY_TIMER' && styles.tabBtnActive,
              ]}
              onPress={() => setEscortTab('BUDDY_TIMER')}
            >
              <Text
                style={[
                  styles.tabBtnText,
                  escortTab === 'BUDDY_TIMER' && styles.tabBtnTextActive,
                ]}
              >
                Buddy Check-Ins
              </Text>
            </Pressable>
          </View>

          {escortTab === 'ESCORT' ? (
            <View style={styles.formGap}>
              <View style={styles.chipWrap}>
                {(
                  [
                    { value: 'STAFF_ESCORT', label: 'Staff Escort' },
                    { value: 'BUDDY_WALK', label: 'Buddy Walk' },
                  ] as const
                ).map((opt) => (
                  <Pressable
                    key={opt.value}
                    style={[
                      styles.chip,
                      requestType === opt.value && styles.chipActive,
                    ]}
                    onPress={() => setRequestType(opt.value)}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        requestType === opt.value && styles.chipTextActive,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <View style={styles.buttonRow}>
                <TextInput
                  style={[styles.input, styles.flexItem]}
                  value={escortOrigin}
                  onChangeText={setEscortOrigin}
                  placeholder="From (e.g., Ward 3 Exit)"
                  placeholderTextColor={NOCTOWL_THEME.textMuted}
                />
                <TextInput
                  style={[styles.input, styles.flexItem]}
                  value={escortDest}
                  onChangeText={setEscortDest}
                  placeholder="To (e.g., Intern Hostel)"
                  placeholderTextColor={NOCTOWL_THEME.textMuted}
                />
              </View>
              <TextInput
                style={styles.input}
                value={escortNote}
                onChangeText={setEscortNote}
                placeholder="Role / meetup note (e.g., Intern finishing ER shift)"
                placeholderTextColor={NOCTOWL_THEME.textMuted}
              />
              <RoleActionButton
                label="Request Escort"
                onPress={() => void handleCreateEscort()}
              />

              {escorts.length === 0 ? (
                <RoleEmptyState
                  title="No active escort requests"
                  description="Doctors, nurses, and interns can request a colleague escort or buddy walk before moving across campus."
                />
              ) : (
                <View style={styles.listGap}>
                  {escorts.slice(0, 5).map((req) => {
                    const isMine = req.requesterId === currentUserId;
                    return (
                      <View key={req.id} style={styles.itemBox}>
                        <View style={styles.itemTop}>
                          <Text style={styles.itemTitle}>
                            {req.originLabel} to {req.destinationLabel}
                          </Text>
                          <RoleStatusPill
                            label={req.status}
                            tone={
                              req.status === 'OPEN'
                                ? 'sky'
                                : req.status === 'COMPLETED'
                                  ? 'emerald'
                                  : 'amber'
                            }
                          />
                        </View>
                        <Text style={styles.itemMeta}>
                          {req.requestType.replace('_', ' ')} ·{' '}
                          {req.accepter?.name
                            ? `Escort: ${req.accepter.name}`
                            : 'Awaiting assignment'}
                        </Text>
                        <View style={styles.inlineActions}>
                          {req.status === 'OPEN' && !isMine ? (
                            <Pressable
                              style={styles.inlineBtn}
                              onPress={() =>
                                void respondEscortOrBuddyRequest(
                                  req.id,
                                  'ACCEPT',
                                ).then(() => void loadDashboard())
                              }
                            >
                              <Text style={styles.inlineBtnText}>
                                Join as Buddy
                              </Text>
                            </Pressable>
                          ) : null}
                          {req.status === 'ASSIGNED' ||
                          req.status === 'ACCEPTED' ||
                          req.status === 'ACKNOWLEDGED' ? (
                            <Pressable
                              style={styles.inlineBtn}
                              onPress={() =>
                                void respondEscortOrBuddyRequest(
                                  req.id,
                                  'START',
                                ).then(() => void loadDashboard())
                              }
                            >
                              <Text style={styles.inlineBtnText}>
                                Start Walk
                              </Text>
                            </Pressable>
                          ) : null}
                          {req.status === 'IN_PROGRESS' ||
                          req.status === 'ACCEPTED' ||
                          req.status === 'ACKNOWLEDGED' ? (
                            <Pressable
                              style={styles.inlineBtn}
                              onPress={() =>
                                void respondEscortOrBuddyRequest(
                                  req.id,
                                  'COMPLETE',
                                ).then(() => void loadDashboard())
                              }
                            >
                              <Text style={styles.inlineBtnText}>
                                Complete
                              </Text>
                            </Pressable>
                          ) : null}
                          {isMine && req.status === 'OPEN' ? (
                            <Pressable
                              style={styles.inlineBtn}
                              onPress={() =>
                                void respondEscortOrBuddyRequest(
                                  req.id,
                                  'CANCEL',
                                ).then(() => void loadDashboard())
                              }
                            >
                              <Text style={styles.inlineBtnText}>Cancel</Text>
                            </Pressable>
                          ) : null}
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          ) : !buddySession ? (
            <View style={styles.formGap}>
              <TextInput
                style={styles.input}
                value={shiftLabel}
                onChangeText={setShiftLabel}
                placeholder="Shift / Duty label (e.g., Night ICU Duty)"
                placeholderTextColor={NOCTOWL_THEME.textMuted}
              />
              <View style={styles.buttonRow}>
                <TextInput
                  style={[styles.input, styles.flexItem]}
                  value={buddyName}
                  onChangeText={setBuddyName}
                  placeholder="Designated buddy name"
                  placeholderTextColor={NOCTOWL_THEME.textMuted}
                />
                <TextInput
                  style={[styles.input, styles.flexItem]}
                  value={buddyPhone}
                  onChangeText={setBuddyPhone}
                  placeholder="Buddy phone"
                  keyboardType="phone-pad"
                  placeholderTextColor={NOCTOWL_THEME.textMuted}
                />
              </View>
              <View style={styles.chipWrap}>
                {[15, 30, 45].map((m) => (
                  <Pressable
                    key={m}
                    style={[
                      styles.chip,
                      buddyInterval === m && styles.chipActive,
                    ]}
                    onPress={() => setBuddyInterval(m)}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        buddyInterval === m && styles.chipTextActive,
                      ]}
                    >
                      Every {m}m
                    </Text>
                  </Pressable>
                ))}
              </View>
              <RoleActionButton
                label="Start Night-Shift Buddy Check-Ins"
                tone="emerald"
                onPress={() => void handleStartBuddyTimer()}
              />
            </View>
          ) : (
            <View style={styles.formGap}>
              <Text style={styles.itemTitle}>
                {buddySession.shiftLabel} · Interval{' '}
                {buddySession.checkInIntervalMinutes}m
              </Text>
              <Text style={styles.itemMeta}>
                Due:{' '}
                {new Date(buddySession.nextCheckInDueAt).toLocaleTimeString(
                  [],
                  { hour: '2-digit', minute: '2-digit' },
                )}{' '}
                · Missed: {buddySession.missedCount}
              </Text>
              <View style={styles.buttonRow}>
                <View style={styles.flexItem}>
                  <RoleActionButton
                    label="I'm Safe (Check-In)"
                    tone="emerald"
                    onPress={() => void handleBuddyCheckIn(buddySession.id)}
                  />
                </View>
                <View style={styles.flexItem}>
                  <RoleActionButton
                    label="End Timer"
                    tone="secondary"
                    onPress={() =>
                      void endHealthcareBuddySession(buddySession.id).then(
                        () => void loadDashboard(),
                      )
                    }
                  />
                </View>
              </View>
            </View>
          )}
        </View>
      </RoleSurfaceCard>

      {/* 3. CONFIDENTIAL INCIDENT REPORTING */}
      <RoleSurfaceCard
        title="Confidential Incident Reporting"
        subtitle="Report harassment, threats, assault, or unsafe situations with identity protection and full audit trail."
      >
        <View style={styles.formGap}>
          <View style={styles.chipWrap}>
            {INCIDENT_CATEGORIES.map((c) => (
              <Pressable
                key={c.value}
                style={[
                  styles.chip,
                  incCategory === c.value && styles.chipActive,
                ]}
                onPress={() => setIncCategory(c.value)}
              >
                <Text
                  style={[
                    styles.chipText,
                    incCategory === c.value && styles.chipTextActive,
                  ]}
                >
                  {c.label}
                </Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            style={styles.input}
            value={incArea}
            onChangeText={setIncArea}
            placeholder="Location area (e.g., Resident Duty Corridor 3F)"
            placeholderTextColor={NOCTOWL_THEME.textMuted}
          />
          <TextInput
            style={[styles.input, styles.textArea]}
            value={incDesc}
            onChangeText={setIncDesc}
            placeholder="Incident details (minimum 10 chars; stored confidentially)"
            placeholderTextColor={NOCTOWL_THEME.textMuted}
            multiline
          />
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>
              Anonymous filing (hide reporter identity from reviewers)
            </Text>
            <Switch
              value={isAnonymous}
              onValueChange={setIsAnonymous}
              trackColor={{
                false: NOCTOWL_THEME.bgCardElevated,
                true: NOCTOWL_THEME.emerald,
              }}
            />
          </View>

          <Text style={styles.fieldLabel}>
            Optional evidence reference (SHA-256 hash, photo ref, or witness ref)
          </Text>
          <View style={styles.chipWrap}>
            {EVIDENCE_TYPES.map((t) => (
              <Pressable
                key={t.value}
                style={[styles.chip, attType === t.value && styles.chipActive]}
                onPress={() => setAttType(t.value)}
              >
                <Text
                  style={[
                    styles.chipText,
                    attType === t.value && styles.chipTextActive,
                  ]}
                >
                  {t.label}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.buttonRow}>
            <TextInput
              style={[styles.input, styles.flexItem]}
              value={attLabel}
              onChangeText={setAttLabel}
              placeholder="Attachment label"
              placeholderTextColor={NOCTOWL_THEME.textMuted}
            />
            <TextInput
              style={[styles.input, styles.flexItem]}
              value={attRef}
              onChangeText={setAttRef}
              placeholder="Secure URI / Ref ID"
              placeholderTextColor={NOCTOWL_THEME.textMuted}
            />
          </View>
          <RoleActionButton
            label="Submit Confidential Report"
            tone="secondary"
            onPress={() => void handleSubmitConfidentialReport()}
          />

          {reports.length === 0 ? (
            <RoleEmptyState
              title="No confidential reports filed"
              description="Your submitted harassment, threat, assault, or unsafe situation reports appear only to you and strictly authorized reviewers."
            />
          ) : (
            <View style={styles.listGap}>
              {reports.slice(0, 5).map((rep) => (
                <View key={rep.id} style={styles.itemBox}>
                  <View style={styles.itemTop}>
                    <Text style={styles.itemTitle}>
                      {rep.referenceCode} · {rep.category.replace('_', ' ')}
                    </Text>
                    <RoleStatusPill
                      label={rep.status}
                      tone={
                        rep.status === 'RESOLVED'
                          ? 'emerald'
                          : rep.status === 'ESCALATED'
                            ? 'crimson'
                            : 'amber'
                      }
                    />
                  </View>
                  <Text style={styles.itemMeta}>
                    {rep.locationArea} · Attachments: {rep.attachments.length}
                  </Text>
                  <Text style={styles.disclaimerText}>{rep.description}</Text>
                  {rep.auditLogs.length > 0 ? (
                    <Text style={styles.auditLine}>
                      Latest audit:{' '}
                      {rep.auditLogs[rep.auditLogs.length - 1].action} (
                      {new Date(
                        rep.auditLogs[rep.auditLogs.length - 1].createdAt,
                      ).toLocaleTimeString()}
                      )
                    </Text>
                  ) : null}
                  {rep.status === 'SUBMITTED' ||
                  rep.status === 'ACKNOWLEDGED' ? (
                    <View style={styles.inlineActions}>
                      <Pressable
                        style={styles.inlineBtn}
                        onPress={() =>
                          void escalateConfidentialIncident(
                            rep.id,
                            'Hospital Internal Safety Committee',
                          ).then(() => void loadDashboard())
                        }
                      >
                        <Text style={styles.inlineBtnText}>
                          Escalate Complaint
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}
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
  textArea: {
    minHeight: 84,
    paddingTop: 12,
    textAlignVertical: 'top',
  },
  fieldLabel: {
    color: NOCTOWL_THEME.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  switchLabel: {
    flex: 1,
    color: NOCTOWL_THEME.textSecondary,
    fontSize: 13,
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
    backgroundColor: NOCTOWL_THEME.emeraldTint,
    borderColor: NOCTOWL_THEME.emerald,
  },
  chipText: { color: NOCTOWL_THEME.textSecondary, fontSize: 12, fontWeight: '600' },
  chipTextActive: { color: '#047857', fontWeight: '700' },
  activeAlertBox: {
    backgroundColor: NOCTOWL_THEME.crimsonTint,
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.45)',
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  fallbackStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  fallbackBtnDanger: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: NOCTOWL_THEME.crimson,
    justifyContent: 'center',
  },
  fallbackBtnDangerText: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '800',
  },
  tabBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: NOCTOWL_THEME.borderSubtle,
    backgroundColor: NOCTOWL_THEME.bgSurface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  tabBtnActive: {
    backgroundColor: NOCTOWL_THEME.emeraldTint,
    borderColor: NOCTOWL_THEME.emerald,
  },
  tabBtnText: { color: NOCTOWL_THEME.textSecondary, fontSize: 13, fontWeight: '700' },
  tabBtnTextActive: { color: '#047857', fontWeight: '700' },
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
    fontVariant: ['tabular-nums'],
  },
  disclaimerText: {
    color: NOCTOWL_THEME.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
  auditLine: {
    color: '#1D4ED8',
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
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
});
