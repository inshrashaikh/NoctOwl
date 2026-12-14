import { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { RootStackParamList } from '../../App';
import {
  DRIVER_DETECTION_LIMITATIONS_FALLBACK,
} from '../utils/safetyCopy';
import {
  DriverSensitivityMode,
  EmergencyEventDto,
  getDriverSafetyProfile,
  listMyEmergencies,
  saveDriverSafetyProfile,
  VehicleCategory,
} from '../api/safety';
import { useEmergencyStore } from '../store/emergencyStore';
import { LIGHT_UI_THEME } from '../theme/noctowlTheme';

type Props = NativeStackScreenProps<RootStackParamList, 'DriverSafety'>;

const VEHICLE_CATEGORIES: Array<{
  key: VehicleCategory;
  label: string;
  hint: string;
}> = [
  { key: 'CAR', label: 'Car / Cab', hint: 'Standard impact & tumble curve' },
  {
    key: 'MOTORCYCLE',
    label: 'Motorcycle / Scooter',
    hint: 'Compensated for vibration & tilt',
  },
  {
    key: 'AUTO_RICKSHAW',
    label: 'Auto-Rickshaw',
    hint: 'Compensated for bumps & cornering',
  },
  { key: 'OTHER', label: 'Other Vehicle', hint: 'General vehicular protection' },
];

const COUNTDOWN_OPTIONS = [15, 25, 35, 45];

export function DriverSafetyScreen({ navigation }: Props): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const driverMonitorActive = useEmergencyStore((s) => s.driverMonitorActive);
  const startStandaloneDriverMonitor = useEmergencyStore(
    (s) => s.startStandaloneDriverMonitor,
  );
  const stopStandaloneDriverMonitor = useEmergencyStore(
    (s) => s.stopStandaloneDriverMonitor,
  );
  const setStoreProfile = useEmergencyStore((s) => s.setDriverProfile);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [enabled, setEnabled] = useState(false);
  const [vehicleCategory, setVehicleCategory] =
    useState<VehicleCategory>('CAR');
  const [sensitivityMode, setSensitivityMode] =
    useState<DriverSensitivityMode>('STANDARD');
  const [countdownSec, setCountdownSec] = useState(25);
  const [accidentConsent, setAccidentConsent] = useState(false);
  const [locationConsent, setLocationConsent] = useState(false);
  const [deviationConsent, setDeviationConsent] = useState(true);
  const [primaryGuardianId, setPrimaryGuardianId] = useState<string | null>(
    null,
  );
  const [guardians, setGuardians] = useState<
    Array<{ id: string; name: string; phone: string; status: string }>
  >([]);
  const [limitationsNotice, setLimitationsNotice] = useState(
    DRIVER_DETECTION_LIMITATIONS_FALLBACK,
  );
  const [events, setEvents] = useState<EmergencyEventDto[]>([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [res, evList] = await Promise.all([
        getDriverSafetyProfile(),
        listMyEmergencies().catch(() => [] as EmergencyEventDto[]),
      ]);
      setEnabled(res.profile.enabled);
      setVehicleCategory(res.profile.vehicleCategory);
      setSensitivityMode(res.profile.sensitivityMode);
      setCountdownSec(res.profile.confirmationCountdownSec || 25);
      setAccidentConsent(res.profile.accidentDetectionConsent);
      setLocationConsent(res.profile.emergencyLocationConsent);
      setDeviationConsent(res.profile.routeDeviationConsent);
      setPrimaryGuardianId(res.profile.primaryGuardianContactId);
      setGuardians(res.guardians);
      setLimitationsNotice(res.limitationsNotice);
      setStoreProfile(res.profile);
      setEvents(evList);
    } catch {
      Alert.alert(
        'Connection Error',
        'Could not load Driver Safety settings right now.',
      );
    } finally {
      setLoading(false);
    }
  }, [setStoreProfile]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSave = async () => {
    if (enabled && (!accidentConsent || !locationConsent)) {
      Alert.alert(
        'Consent Required',
        'Enable both Sensor Accident Detection Consent and Emergency Location Sharing Consent before turning on Driver Safety Mode.',
      );
      return;
    }

    setSaving(true);
    try {
      const saved = await saveDriverSafetyProfile({
        enabled,
        vehicleCategory,
        accidentDetectionConsent: accidentConsent,
        emergencyLocationConsent: locationConsent,
        routeDeviationConsent: deviationConsent,
        confirmationCountdownSec: countdownSec,
        sensitivityMode,
        primaryGuardianContactId: primaryGuardianId ?? undefined,
      });
      setStoreProfile(saved.profile);
      Alert.alert(
        'Saved',
        enabled
          ? 'Driver Safety Mode updated. Motion & speed evaluation will run during driving sessions.'
          : 'Driver Safety Mode saved as disabled.',
      );
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Failed to save driver settings.';
      Alert.alert('Save Failed', msg);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleMonitor = async () => {
    if (driverMonitorActive) {
      stopStandaloneDriverMonitor();
      return;
    }
    if (!enabled || !accidentConsent || !locationConsent) {
      Alert.alert(
        'Setup Required',
        'Save Driver Safety Mode with both consents enabled first.',
      );
      return;
    }
    const ok = await startStandaloneDriverMonitor();
    if (!ok) {
      Alert.alert(
        'Sensor Unavailable',
        'Accelerometer sensor is not available on this device.',
      );
    }
  };

  if (loading) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator size="large" color={LIGHT_UI_THEME.accentPrimary} />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: Math.max(36, insets.bottom + 20) },
      ]}
    >
      {/* Master Opt-In Card */}
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={styles.cardTitle}>Driver Safety Mode</Text>
            <Text style={styles.cardSub}>
              Multi-signal impact detection using accelerometer, gyroscope, and
              GPS speed kinematics.
            </Text>
          </View>
          <Switch
            value={enabled}
            onValueChange={setEnabled}
            trackColor={{ false: '#CBD5E1', true: LIGHT_UI_THEME.accentPrimary }}
            thumbColor="#FFFFFF"
          />
        </View>

        <View style={styles.noticeBox}>
          <Text style={styles.noticeTitle}>Detection Scope &amp; Limitations</Text>
          <Text style={styles.noticeBody}>{limitationsNotice}</Text>
        </View>
      </View>

      {/* Live Sensor Monitor Controls */}
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={styles.sectionTitle}>Driving Sensor Monitor</Text>
            <Text style={styles.cardSub}>
              {driverMonitorActive
                ? 'Active now (~8Hz motion + speed correlation). Auto-stops when disabled or trip ends.'
                : 'Automatically starts with active trips, or start manually for unrouted drives.'}
            </Text>
          </View>
          <View
            style={[
              styles.statusPill,
              driverMonitorActive ? styles.pillActive : styles.pillIdle,
            ]}
          >
            <Text
              style={[
                styles.statusPillText,
                {
                  color: driverMonitorActive
                    ? LIGHT_UI_THEME.accentSafety
                    : LIGHT_UI_THEME.textMuted,
                },
              ]}
            >
              {driverMonitorActive ? 'MONITORING' : 'STANDBY'}
            </Text>
          </View>
        </View>
        <Pressable
          style={[
            styles.monitorBtn,
            driverMonitorActive ? styles.stopBtn : styles.startBtn,
          ]}
          onPress={() => void handleToggleMonitor()}
        >
          <Text style={styles.btnTextWhite}>
            {driverMonitorActive
              ? 'Stop Driving Sensor Monitor'
              : 'Start Driving Sensor Monitor'}
          </Text>
        </Pressable>
      </View>

      {/* Vehicle Category */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Vehicle Category</Text>
        <View style={styles.chipGrid}>
          {VEHICLE_CATEGORIES.map((v) => {
            const active = vehicleCategory === v.key;
            return (
              <Pressable
                key={v.key}
                style={[styles.choiceCard, active && styles.choiceCardActive]}
                onPress={() => setVehicleCategory(v.key)}
              >
                <Text
                  style={[
                    styles.choiceTitle,
                    active && styles.choiceTitleActive,
                  ]}
                >
                  {v.label}
                </Text>
                <Text style={styles.choiceHint}>{v.hint}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Sensitivity & Countdown */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Detection &amp; Confirmation</Text>
        <Text style={styles.fieldLabel}>Sensitivity Profile</Text>
        <View style={styles.rowGap}>
          {(['STANDARD', 'CONSERVATIVE'] as DriverSensitivityMode[]).map((m) => (
            <Pressable
              key={m}
              style={[
                styles.pillChoice,
                sensitivityMode === m && styles.pillChoiceActive,
              ]}
              onPress={() => setSensitivityMode(m)}
            >
              <Text
                style={[
                  styles.pillChoiceText,
                  sensitivityMode === m && styles.pillChoiceTextActive,
                ]}
              >
                {m === 'STANDARD' ? 'Standard' : 'Conservative (Rough Roads)'}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.fieldLabel}>
          Confirmation Countdown Before Guardian Alert
        </Text>
        <View style={styles.rowGap}>
          {COUNTDOWN_OPTIONS.map((sec) => (
            <Pressable
              key={sec}
              style={[
                styles.pillChoice,
                countdownSec === sec && styles.pillChoiceActive,
              ]}
              onPress={() => setCountdownSec(sec)}
            >
              <Text
                style={[
                  styles.pillChoiceText,
                  countdownSec === sec && styles.pillChoiceTextActive,
                ]}
              >
                {sec}s
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* Emergency Guardian Contact */}
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.sectionTitle}>Primary Emergency Guardian</Text>
          <Pressable onPress={() => navigation.navigate('Guardians')}>
            <Text style={styles.linkText}>Manage Guardians</Text>
          </Pressable>
        </View>
        {guardians.length === 0 ? (
          <Text style={styles.cardSub}>
            No guardians added yet. Add a verified emergency guardian to notify
            if you do not respond.
          </Text>
        ) : (
          guardians.map((g) => {
            const selected = primaryGuardianId === g.id;
            return (
              <Pressable
                key={g.id}
                style={[styles.guardianRow, selected && styles.choiceCardActive]}
                onPress={() => setPrimaryGuardianId(g.id)}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.choiceTitle}>{g.name}</Text>
                  <Text style={styles.choiceHint}>
                    {g.phone} · {g.status}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.linkText,
                    !selected && { color: LIGHT_UI_THEME.textMuted },
                  ]}
                >
                  {selected ? 'Primary ✓' : 'Select'}
                </Text>
              </Pressable>
            );
          })
        )}
      </View>

      {/* Explicit Consents */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Explicit Safety Consents</Text>

        <View style={styles.toggleRow}>
          <View style={styles.toggleText}>
            <Text style={styles.toggleLabel}>
              Motion Sensor Accident Detection
            </Text>
            <Text style={styles.choiceHint}>
              Allow local accelerometer, gyroscope, and speed analysis while
              driving.
            </Text>
          </View>
          <Switch
            value={accidentConsent}
            onValueChange={setAccidentConsent}
            trackColor={{ false: '#CBD5E1', true: LIGHT_UI_THEME.accentPrimary }}
            thumbColor="#FFFFFF"
          />
        </View>

        <View style={styles.toggleRow}>
          <View style={styles.toggleText}>
            <Text style={styles.toggleLabel}>
              Emergency Live Location Sharing
            </Text>
            <Text style={styles.choiceHint}>
              Share latest GPS coordinates &amp; active route with linked
              guardians if countdown expires.
            </Text>
          </View>
          <Switch
            value={locationConsent}
            onValueChange={setLocationConsent}
            trackColor={{ false: '#CBD5E1', true: LIGHT_UI_THEME.accentPrimary }}
            thumbColor="#FFFFFF"
          />
        </View>

        <View style={[styles.toggleRow, { borderBottomWidth: 0 }]}>
          <View style={styles.toggleText}>
            <Text style={styles.toggleLabel}>
              Route-Deviation Safety Confirmation
            </Text>
            <Text style={styles.choiceHint}>
              Ask "I&apos;m Safe" before escalating persistent off-route
              movement.
            </Text>
          </View>
          <Switch
            value={deviationConsent}
            onValueChange={setDeviationConsent}
            trackColor={{ false: '#CBD5E1', true: LIGHT_UI_THEME.accentPrimary }}
            thumbColor="#FFFFFF"
          />
        </View>
      </View>

      <Pressable
        style={styles.saveBtn}
        onPress={() => void handleSave()}
        disabled={saving}
      >
        {saving ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Text style={styles.btnTextWhite}>Save Driver Safety Settings</Text>
        )}
      </Pressable>

      {/* Emergency History */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>
          Recent Safety &amp; Emergency Events
        </Text>
        {events.length === 0 ? (
          <Text style={styles.cardSub}>
            No accident, route deviation, or SOS events recorded yet.
          </Text>
        ) : (
          events.slice(0, 8).map((ev) => (
            <View key={ev.id} style={styles.historyItem}>
              <View style={styles.rowBetween}>
                <Text style={styles.choiceTitle}>
                  {ev.source.replace(/_/g, ' ')}
                </Text>
                <Text style={styles.historyState}>{ev.state}</Text>
              </View>
              <Text style={styles.choiceHint}>
                {new Date(ev.createdAt).toLocaleString()}
                {ev.lat != null && ev.lon != null
                  ? ` · ${ev.lat.toFixed(4)}, ${ev.lon.toFixed(4)}`
                  : ''}
              </Text>
              {ev.deliveries && ev.deliveries.length > 0 ? (
                <Text style={styles.deliverySummary}>
                  Deliveries:{' '}
                  {ev.deliveries
                    .map((d) => `${d.channel}:${d.status}`)
                    .join(', ')}
                </Text>
              ) : null}
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  loader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: LIGHT_UI_THEME.bgCanvas,
  },
  container: {
    flex: 1,
    backgroundColor: LIGHT_UI_THEME.bgCanvas,
  },
  content: {
    padding: 16,
    gap: 14,
  },
  card: {
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderSubtle,
    gap: 12,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  rowGap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: LIGHT_UI_THEME.textPrimary,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: LIGHT_UI_THEME.textPrimary,
  },
  cardSub: {
    fontSize: 13,
    lineHeight: 18,
    color: LIGHT_UI_THEME.textMuted,
  },
  noticeBox: {
    backgroundColor: LIGHT_UI_THEME.bgMuted,
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  noticeTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: LIGHT_UI_THEME.textSecondary,
  },
  noticeBody: {
    fontSize: 12,
    lineHeight: 17,
    color: LIGHT_UI_THEME.textMuted,
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  pillActive: {
    backgroundColor: '#ECFDF5',
    borderColor: LIGHT_UI_THEME.accentSafety,
  },
  pillIdle: {
    backgroundColor: LIGHT_UI_THEME.bgMuted,
    borderColor: LIGHT_UI_THEME.borderSubtle,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '800',
  },
  monitorBtn: {
    minHeight: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  startBtn: {
    backgroundColor: LIGHT_UI_THEME.accentPrimary,
  },
  stopBtn: {
    backgroundColor: LIGHT_UI_THEME.accentDanger,
  },
  saveBtn: {
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: LIGHT_UI_THEME.accentSafety,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnTextWhite: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  chipGrid: {
    gap: 8,
  },
  choiceCard: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderSubtle,
    backgroundColor: LIGHT_UI_THEME.bgCanvas,
    padding: 12,
    gap: 2,
  },
  choiceCardActive: {
    borderColor: LIGHT_UI_THEME.accentPrimary,
    backgroundColor: '#EFF6FF',
  },
  choiceTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: LIGHT_UI_THEME.textPrimary,
  },
  choiceTitleActive: {
    color: LIGHT_UI_THEME.accentPrimary,
  },
  choiceHint: {
    fontSize: 12,
    color: LIGHT_UI_THEME.textMuted,
    lineHeight: 16,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: LIGHT_UI_THEME.textSecondary,
  },
  pillChoice: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderStrong,
    backgroundColor: LIGHT_UI_THEME.bgSurface,
  },
  pillChoiceActive: {
    backgroundColor: LIGHT_UI_THEME.accentPrimary,
    borderColor: LIGHT_UI_THEME.accentPrimary,
  },
  pillChoiceText: {
    fontSize: 13,
    fontWeight: '600',
    color: LIGHT_UI_THEME.textSecondary,
  },
  pillChoiceTextActive: {
    color: '#FFFFFF',
  },
  guardianRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderSubtle,
    padding: 12,
    backgroundColor: LIGHT_UI_THEME.bgCanvas,
  },
  linkText: {
    fontSize: 13,
    fontWeight: '700',
    color: LIGHT_UI_THEME.accentPrimary,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: LIGHT_UI_THEME.borderSubtle,
  },
  toggleText: {
    flex: 1,
    paddingRight: 12,
    gap: 2,
  },
  toggleLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: LIGHT_UI_THEME.textPrimary,
  },
  historyItem: {
    borderTopWidth: 1,
    borderTopColor: LIGHT_UI_THEME.borderSubtle,
    paddingTop: 10,
    gap: 3,
  },
  historyState: {
    fontSize: 12,
    fontWeight: '800',
    color: LIGHT_UI_THEME.accentPrimary,
  },
  deliverySummary: {
    fontSize: 11,
    color: LIGHT_UI_THEME.textSecondary,
  },
});
