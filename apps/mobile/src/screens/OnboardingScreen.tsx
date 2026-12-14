import { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Location from 'expo-location';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getLocationSharingStatus,
  updateAutoSharePreference,
} from '../api/safety';
import { GuardianConnectPanel } from '../components/safety/GuardianConnectPanel';
import {
  AppRoleCode,
  getProfile,
  OccupationProfileInput,
  ShiftType,
  updateOnboarding,
} from '../api/users';
import { useAuthStore } from '../store/authStore';
import { LIGHT_UI_THEME } from '../theme/noctowlTheme';
import type { RootStackParamList } from '../../App';

type Props = NativeStackScreenProps<RootStackParamList, 'Onboarding'>;

const ROLE_OPTIONS: Array<{ label: string; value: AppRoleCode }> = [
  { label: 'Driver', value: 'DRIVER' },
  { label: 'Delivery Partner', value: 'DELIVERY_PARTNER' },
  { label: 'Nurse', value: 'NURSE' },
  { label: 'Doctor', value: 'DOCTOR' },
  { label: 'Hospital Staff', value: 'HOSPITAL_STAFF' },
  { label: 'Night-Shift Worker', value: 'NIGHT_SHIFT_WORKER' },
  { label: 'Student', value: 'STUDENT' },
  { label: 'General Commuter', value: 'GENERAL_COMMUTER' },
  { label: 'Passenger', value: 'PASSENGER' },
  { label: 'Guardian', value: 'GUARDIAN' },
];

const SHIFTS: ShiftType[] = ['DAY', 'EVENING', 'NIGHT', 'ROTATIONAL'];

const GENDERS = [
  { label: 'Prefer Not to Say', value: 'PREFER_NOT_TO_SAY' },
  { label: 'Female', value: 'FEMALE' },
  { label: 'Male', value: 'MALE' },
  { label: 'Other', value: 'OTHER' },
];

export function OnboardingScreen({ navigation }: Props): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const setProfileMeta = useAuthStore((s) => s.setProfileMeta);
  const [step, setStep] = useState<number>(1);
  const [name, setName] = useState<string>('');
  const [selectedRoles, setSelectedRoles] = useState<AppRoleCode[]>([
    'GENERAL_COMMUTER',
  ]);
  const [activeRole, setActiveRole] = useState<AppRoleCode>('GENERAL_COMMUTER');
  const [workplaceName, setWorkplaceName] = useState<string>('');
  const [workLocation, setWorkLocation] = useState<string>('');
  const [shiftType, setShiftType] = useState<ShiftType>('NIGHT');
  const [deliveryPlatform, setDeliveryPlatform] = useState<string>('');
  const [driverCategory, setDriverCategory] = useState<string>('');
  const [vehicleType, setVehicleType] = useState<string>('');
  const [institution, setInstitution] = useState<string>('');
  const [gender, setGender] = useState<string>('PREFER_NOT_TO_SAY');
  const [preferWellLit, setPreferWellLit] = useState<boolean>(true);
  const [preferPublicRoads, setPreferPublicRoads] = useState<boolean>(true);
  const [womenFocusedSafety, setWomenFocusedSafety] = useState<boolean>(false);
  const [termsConsent, setTermsConsent] = useState<boolean>(true);
  const [patternConsent, setPatternConsent] = useState<boolean>(false);
  const [homeLat, setHomeLat] = useState<string>('');
  const [homeLon, setHomeLon] = useState<string>('');
  const [loadingLocation, setLoadingLocation] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [autoShareTrips, setAutoShareTrips] = useState<boolean>(true);
  const [linkedCount, setLinkedCount] = useState<number>(0);

  useEffect(() => {
    void getProfile()
      .then((profile) => {
        if (profile.name) setName(profile.name);
        if (profile.gender) setGender(profile.gender);
        if (profile.homeLat != null) setHomeLat(String(profile.homeLat));
        if (profile.homeLon != null) setHomeLon(String(profile.homeLon));
        if (profile.roles && profile.roles.length > 0) {
          const nonAdmin = profile.roles.filter((r) => r !== 'ADMIN');
          if (nonAdmin.length > 0) setSelectedRoles(nonAdmin);
        }
        if (profile.activeRoleCode && profile.activeRoleCode !== 'ADMIN') {
          setActiveRole(profile.activeRoleCode);
        }
        if (profile.routePreferences) {
          setPreferWellLit(profile.routePreferences.preferWellLit !== false);
          setPreferPublicRoads(
            profile.routePreferences.preferPublicRoads !== false,
          );
          setWomenFocusedSafety(
            profile.routePreferences.womenFocusedSafety === true,
          );
        }
      })
      .catch(() => undefined);
    void getLocationSharingStatus()
      .then((s) => {
        setAutoShareTrips(s.autoShareTrips);
        setLinkedCount(s.acceptedGuardianCount);
      })
      .catch(() => undefined);
  }, []);

  const toggleRole = (code: AppRoleCode) => {
    setSelectedRoles((prev) => {
      const next = prev.includes(code)
        ? prev.filter((r) => r !== code)
        : [...prev, code];
      if (next.length === 0) return prev;
      if (!next.includes(activeRole)) setActiveRole(next[0]);
      return next;
    });
  };

  const hasHealthcare = selectedRoles.some((r) =>
    ['NURSE', 'DOCTOR', 'HOSPITAL_STAFF'].includes(r),
  );
  const hasDelivery = selectedRoles.includes('DELIVERY_PARTNER');
  const hasDriver = selectedRoles.includes('DRIVER');
  const hasStudent = selectedRoles.includes('STUDENT');

  const handleUseCurrentLocation = async (): Promise<void> => {
    try {
      setLoadingLocation(true);
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          'Permission Denied',
          'Location permission is required to detect home location automatically.',
        );
        return;
      }

      const loc = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      setHomeLat(loc.coords.latitude.toFixed(6));
      setHomeLon(loc.coords.longitude.toFixed(6));
    } catch {
      Alert.alert(
        'Error',
        'Could not fetch current location. You can enter coordinates manually.',
      );
    } finally {
      setLoadingLocation(false);
    }
  };

  const handleSaveProgress = async (complete: boolean): Promise<void> => {
    if (complete && !termsConsent) {
      Alert.alert(
        'Consent Required',
        'Please accept terms and location processing consent to continue.',
      );
      return;
    }

    const latNum = homeLat.trim() ? Number(homeLat) : undefined;
    const lonNum = homeLon.trim() ? Number(homeLon) : undefined;
    if ((latNum !== undefined) !== (lonNum !== undefined)) {
      Alert.alert(
        'Home Coordinates',
        'Provide both Home Latitude and Home Longitude, or leave both blank.',
      );
      return;
    }
    if (
      latNum !== undefined &&
      (!Number.isFinite(latNum) || latNum < -90 || latNum > 90)
    ) {
      Alert.alert('Invalid Latitude', 'Latitude must be between -90 and 90.');
      return;
    }
    if (
      lonNum !== undefined &&
      (!Number.isFinite(lonNum) || lonNum < -180 || lonNum > 180)
    ) {
      Alert.alert('Invalid Longitude', 'Longitude must be between -180 and 180.');
      return;
    }

    try {
      setSubmitting(true);
      const occupationProfiles: OccupationProfileInput[] = selectedRoles.map(
        (roleCode) => ({
          roleCode,
          ...(hasHealthcare
            ? { workplaceName, workLocation, shiftType }
            : {}),
          ...(hasDelivery ? { deliveryPlatform } : {}),
          ...(hasDriver ? { driverCategory, vehicleType } : {}),
          ...(hasStudent ? { institution } : {}),
        }),
      );

      const updated = await updateOnboarding({
        name: name.trim() || undefined,
        roles: selectedRoles,
        activeRoleCode: activeRole,
        occupationProfiles,
        gender,
        homeLat: latNum,
        homeLon: lonNum,
        routePreferences: {
          preferWellLit,
          preferPublicRoads,
          avoidIsolated: true,
          womenFocusedSafety,
        },
        consents: [
          { consentType: 'TERMS', granted: termsConsent, version: '1.0' },
          { consentType: 'LOCATION', granted: true, version: '1.0' },
          {
            consentType: 'PATTERN_ANALYSIS',
            granted: patternConsent,
            version: '1.0',
          },
        ],
        onboardingStep:
          step === 1
            ? 'ROLE_SELECTION'
            : step === 2
              ? 'OCCUPATION_DETAILS'
              : 'COMPLETED',
        complete,
      });

      await setProfileMeta({
        onboardingStatus:
          updated.onboardingStatus ?? (complete ? 'COMPLETED' : 'IN_PROGRESS'),
        activeRoleCode: updated.activeRoleCode ?? activeRole,
        roles: updated.roles ?? selectedRoles,
        permissions: updated.permissions ?? [],
      });

      if (complete) {
        if (linkedCount > 0) {
          await updateAutoSharePreference(autoShareTrips).catch(() => undefined);
        }
        Alert.alert('Profile Ready', 'Your safety profile has been saved.');
        navigation.replace('TripList');
      }
    } catch (err) {
      console.error('Onboarding update failed:', err);
      Alert.alert('Error', 'Could not save profile details. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(36, insets.bottom + 18) },
        ]}
        keyboardShouldPersistTaps="handled"
      >
      <Text style={styles.header}>Safety Profile &amp; Roles</Text>
      <Text style={styles.subHeader}>
        Select one or more roles. Common night navigation is available to all
        eligible users regardless of occupation or gender.
      </Text>

      <View style={styles.progressRow}>
        <View style={[styles.progressDot, step >= 1 && styles.progressActive]} />
        <View style={[styles.progressLine, step >= 2 && styles.progressActive]} />
        <View style={[styles.progressDot, step >= 2 && styles.progressActive]} />
        <View style={[styles.progressLine, step >= 3 && styles.progressActive]} />
        <View style={[styles.progressDot, step >= 3 && styles.progressActive]} />
        <View style={[styles.progressLine, step >= 4 && styles.progressActive]} />
        <View style={[styles.progressDot, step >= 4 && styles.progressActive]} />
      </View>

      {step === 1 && (
        <View style={styles.card}>
          <Text style={styles.stepTitle}>Step 1: Display Name &amp; Roles</Text>
          <Text style={styles.label}>Display Name (optional)</Text>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            placeholder="Your name"
            placeholderTextColor="#64748B"
          />

          <Text style={styles.label}>Select all roles that apply:</Text>
          <View style={styles.chipWrap}>
            {ROLE_OPTIONS.map((item) => {
              const selected = selectedRoles.includes(item.value);
              return (
                <Pressable
                  key={item.value}
                  style={[styles.chip, selected && styles.chipSelected]}
                  onPress={() => toggleRole(item.value)}
                >
                  <Text
                    style={[
                      styles.chipText,
                      selected && styles.chipTextSelected,
                    ]}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.label}>Primary Active Journey Role:</Text>
          <View style={styles.chipWrap}>
            {selectedRoles.map((code) => (
              <Pressable
                key={code}
                style={[
                  styles.chip,
                  activeRole === code && styles.chipSelected,
                ]}
                onPress={() => setActiveRole(code)}
              >
                <Text
                  style={[
                    styles.chipText,
                    activeRole === code && styles.chipTextSelected,
                  ]}
                >
                  {code.replace(/_/g, ' ')}
                </Text>
              </Pressable>
            ))}
          </View>

          <Pressable
            style={styles.primaryBtn}
            onPress={() => {
              void handleSaveProgress(false);
              setStep(2);
            }}
          >
            <Text style={styles.primaryBtnText}>Next: Work Context</Text>
          </Pressable>
        </View>
      )}

      {step === 2 && (
        <View style={styles.card}>
          <Text style={styles.stepTitle}>
            Step 2: Occupation Details (Optional)
          </Text>
          {!hasHealthcare &&
            !hasDelivery &&
            !hasDriver &&
            !hasStudent && (
              <Text style={styles.helperText}>
                No extra occupation fields are required for your selected roles.
              </Text>
            )}

          {hasHealthcare && (
            <>
              <Text style={styles.label}>Hospital / Workplace Name</Text>
              <TextInput
                style={styles.input}
                value={workplaceName}
                onChangeText={setWorkplaceName}
                placeholder="e.g. MGM Hospital, CIDCO"
                placeholderTextColor="#64748B"
              />
              <Text style={styles.label}>Work Area</Text>
              <TextInput
                style={styles.input}
                value={workLocation}
                onChangeText={setWorkLocation}
                placeholder="e.g. Jalna Road"
                placeholderTextColor="#64748B"
              />
              <Text style={styles.label}>Shift Type</Text>
              <View style={styles.chipWrap}>
                {SHIFTS.map((s) => (
                  <Pressable
                    key={s}
                    style={[styles.chip, shiftType === s && styles.chipSelected]}
                    onPress={() => setShiftType(s)}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        shiftType === s && styles.chipTextSelected,
                      ]}
                    >
                      {s}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </>
          )}

          {hasDelivery && (
            <>
              <Text style={styles.label}>Delivery Platform (optional)</Text>
              <TextInput
                style={styles.input}
                value={deliveryPlatform}
                onChangeText={setDeliveryPlatform}
                placeholder="e.g. Swiggy / Zomato"
                placeholderTextColor="#64748B"
              />
            </>
          )}

          {hasDriver && (
            <>
              <Text style={styles.label}>Driver Category</Text>
              <TextInput
                style={styles.input}
                value={driverCategory}
                onChangeText={setDriverCategory}
                placeholder="e.g. Auto / Cab"
                placeholderTextColor="#64748B"
              />
              <Text style={styles.label}>Vehicle Type</Text>
              <TextInput
                style={styles.input}
                value={vehicleType}
                onChangeText={setVehicleType}
                placeholder="e.g. 3-Wheeler / Sedan"
                placeholderTextColor="#64748B"
              />
            </>
          )}

          {hasStudent && (
            <>
              <Text style={styles.label}>Institution (optional)</Text>
              <TextInput
                style={styles.input}
                value={institution}
                onChangeText={setInstitution}
                placeholder="e.g. Dr. BAMU"
                placeholderTextColor="#64748B"
              />
            </>
          )}

          <View style={styles.navRow}>
            <Pressable style={styles.backBtn} onPress={() => setStep(1)}>
              <Text style={styles.backBtnText}>Back</Text>
            </Pressable>
            <Pressable
              style={[styles.primaryBtn, styles.flexBtn]}
              onPress={() => {
                void handleSaveProgress(false);
                setStep(3);
              }}
            >
              <Text style={styles.primaryBtnText}>Next: Preferences &amp; Consent</Text>
            </Pressable>
          </View>
        </View>
      )}

      {step === 3 && (
        <View style={styles.card}>
          <Text style={styles.stepTitle}>
            Step 3: Preferences, Home &amp; Consents
          </Text>

          <Text style={styles.label}>Gender (optional, never restricts access)</Text>
          <View style={styles.chipWrap}>
            {GENDERS.map((g) => (
              <Pressable
                key={g.value}
                style={[
                  styles.chip,
                  gender === g.value && styles.chipSelected,
                ]}
                onPress={() => setGender(g.value)}
              >
                <Text
                  style={[
                    styles.chipText,
                    gender === g.value && styles.chipTextSelected,
                  ]}
                >
                  {g.label}
                </Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.label}>Route Preferences</Text>
          <View style={styles.switchRow}>
            <Text style={styles.toggleText}>Prefer well-lit public roads</Text>
            <Switch
              value={preferWellLit}
              onValueChange={setPreferWellLit}
              trackColor={{ false: '#CBD5E1', true: LIGHT_UI_THEME.accentPrimary }}
              thumbColor="#FFFFFF"
            />
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.toggleText}>
              Avoid isolated alleys &amp; shortcuts
            </Text>
            <Switch
              value={preferPublicRoads}
              onValueChange={setPreferPublicRoads}
              trackColor={{ false: '#CBD5E1', true: LIGHT_UI_THEME.accentPrimary }}
              thumbColor="#FFFFFF"
            />
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.toggleText}>
              Women-focused visibility routing (optional)
            </Text>
            <Switch
              value={womenFocusedSafety}
              onValueChange={setWomenFocusedSafety}
              trackColor={{ false: '#CBD5E1', true: LIGHT_UI_THEME.accentPrimary }}
              thumbColor="#FFFFFF"
            />
          </View>

          <Text style={styles.label}>Home Location (optional)</Text>
          <Pressable
            style={styles.gpsBtn}
            onPress={() => void handleUseCurrentLocation()}
            disabled={loadingLocation}
          >
            {loadingLocation ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.gpsBtnText}>Use Current GPS Location</Text>
            )}
          </Pressable>
          <View style={styles.coordRow}>
            <TextInput
              style={[styles.input, styles.coordInput]}
              value={homeLat}
              onChangeText={setHomeLat}
              placeholder="Lat (e.g. 19.8762)"
              placeholderTextColor={LIGHT_UI_THEME.textMuted}
              keyboardType="numeric"
            />
            <TextInput
              style={[styles.input, styles.coordInput]}
              value={homeLon}
              onChangeText={setHomeLon}
              placeholder="Lon (e.g. 75.3433)"
              placeholderTextColor={LIGHT_UI_THEME.textMuted}
              keyboardType="numeric"
            />
          </View>

          <Text style={styles.label}>Consents</Text>
          <View style={styles.switchRow}>
            <Text style={styles.toggleText}>
              Consent to terms &amp; GPS safety routing (required)
            </Text>
            <Switch
              value={termsConsent}
              onValueChange={setTermsConsent}
              trackColor={{ false: '#CBD5E1', true: LIGHT_UI_THEME.accentPrimary }}
              thumbColor="#FFFFFF"
            />
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.toggleText}>
              Allow descriptive trip pattern insights (optional)
            </Text>
            <Switch
              value={patternConsent}
              onValueChange={setPatternConsent}
              trackColor={{ false: '#CBD5E1', true: LIGHT_UI_THEME.accentPrimary }}
              thumbColor="#FFFFFF"
            />
          </View>

          <View style={styles.navRow}>
            <Pressable style={styles.backBtn} onPress={() => setStep(2)}>
              <Text style={styles.backBtnText}>Back</Text>
            </Pressable>
            <Pressable
              style={[styles.primaryBtn, styles.flexBtn]}
              onPress={() => {
                if (!termsConsent) {
                  Alert.alert(
                    'Consent Required',
                    'Please accept terms and location processing consent to continue.',
                  );
                  return;
                }
                void handleSaveProgress(false);
                setStep(4);
              }}
            >
              <Text style={styles.primaryBtnText}>
                Next: Connect Guardian (Optional)
              </Text>
            </Pressable>
          </View>
        </View>
      )}

      {step === 4 && (
        <View style={{ gap: 14 }}>
          <GuardianConnectPanel
            compact
            onChanged={(list) =>
              setLinkedCount(list.filter((g) => g.status === 'ACCEPTED').length)
            }
          />

          <View style={styles.card}>
            <Text style={styles.stepTitle}>Location Sharing Preference</Text>
            <View style={styles.switchRow}>
              <Text style={styles.toggleText}>
                Auto-share active navigation trips with linked guardians
              </Text>
              <Switch
                value={autoShareTrips}
                onValueChange={setAutoShareTrips}
                trackColor={{ false: '#CBD5E1', true: LIGHT_UI_THEME.accentPrimary }}
                thumbColor="#FFFFFF"
              />
            </View>

            <View style={styles.navRow}>
              <Pressable style={styles.backBtn} onPress={() => setStep(3)}>
                <Text style={styles.backBtnText}>Back</Text>
              </Pressable>
              <Pressable
                style={[styles.primaryBtn, styles.flexBtn]}
                onPress={() => void handleSaveProgress(true)}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryBtnText}>
                    {linkedCount > 0 ? 'Complete Setup' : 'Skip & Finish Setup'}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      )}
    </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: LIGHT_UI_THEME.bgCanvas },
  content: { padding: 18 },
  header: {
    fontSize: 22,
    fontWeight: '800',
    color: LIGHT_UI_THEME.textPrimary,
    marginBottom: 6,
  },
  subHeader: {
    fontSize: 13,
    color: LIGHT_UI_THEME.textSecondary,
    lineHeight: 18,
    marginBottom: 16,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  progressDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: LIGHT_UI_THEME.borderStrong,
  },
  progressLine: {
    width: 36,
    height: 2,
    backgroundColor: LIGHT_UI_THEME.borderStrong,
  },
  progressActive: { backgroundColor: LIGHT_UI_THEME.accentPrimary },
  card: {
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderSubtle,
    gap: 12,
  },
  stepTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: LIGHT_UI_THEME.textPrimary,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: LIGHT_UI_THEME.textPrimary,
    marginTop: 4,
  },
  helperText: { fontSize: 13, color: LIGHT_UI_THEME.textSecondary },
  input: {
    backgroundColor: LIGHT_UI_THEME.bgMuted,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderStrong,
    color: LIGHT_UI_THEME.textPrimary,
    paddingHorizontal: 12,
    paddingVertical: 11,
    minHeight: 46,
    fontSize: 14,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderStrong,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 38,
    justifyContent: 'center',
    backgroundColor: LIGHT_UI_THEME.bgMuted,
  },
  chipSelected: {
    borderColor: LIGHT_UI_THEME.accentPrimary,
    backgroundColor: '#EFF6FF',
  },
  chipText: {
    color: LIGHT_UI_THEME.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  chipTextSelected: { color: LIGHT_UI_THEME.accentPrimary, fontWeight: '700' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: LIGHT_UI_THEME.borderSubtle,
  },
  toggleRow: { paddingVertical: 6 },
  toggleText: {
    flex: 1,
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 13,
    fontWeight: '500',
  },
  gpsBtn: {
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
    borderWidth: 1,
    borderRadius: 10,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  gpsBtnText: {
    color: LIGHT_UI_THEME.accentPrimary,
    fontWeight: '700',
    fontSize: 13,
  },
  coordRow: { flexDirection: 'row', gap: 10 },
  coordInput: { flex: 1 },
  navRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 8,
  },
  backBtn: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderStrong,
    backgroundColor: LIGHT_UI_THEME.bgMuted,
    paddingHorizontal: 18,
    minHeight: 46,
    justifyContent: 'center',
    alignItems: 'center',
  },
  backBtnText: { color: LIGHT_UI_THEME.textPrimary, fontWeight: '600' },
  primaryBtn: {
    backgroundColor: LIGHT_UI_THEME.accentPrimary,
    borderRadius: 12,
    minHeight: 46,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flexBtn: { flex: 1, minWidth: 140 },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
});
