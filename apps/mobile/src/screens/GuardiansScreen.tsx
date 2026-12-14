import { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getLocationSharingStatus,
  LocationSharingStatusDto,
  revokeGuardianLink,
  updateAutoSharePreference,
} from '../api/safety';
import { GuardianConnectPanel } from '../components/safety/GuardianConnectPanel';
import {
  startStandaloneLocationSharing,
  stopStandaloneLocationSharing,
} from '../location/trackingService';
import {
  createGuardian,
  deleteGuardian,
  getProfile,
  GuardianItem,
  listGuardians,
  updateEscalationConfig,
} from '../api/users';
import { LIGHT_UI_THEME } from '../theme/noctowlTheme';
import type { RootStackParamList } from '../../App';

type Props = NativeStackScreenProps<RootStackParamList, 'Guardians'>;

export function GuardiansScreen({}: Props): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const [guardians, setGuardians] = useState<GuardianItem[]>([]);
  const [name, setName] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [adding, setAdding] = useState<boolean>(false);

  // Escalation config state
  const [pushEnabled, setPushEnabled] = useState<boolean>(true);
  const [smsEnabled, setSmsEnabled] = useState<boolean>(true);
  const [callEnabled, setCallEnabled] = useState<boolean>(true);
  const [smsDelay, setSmsDelay] = useState<string>('120');
  const [callDelay, setCallDelay] = useState<string>('300');
  const [savingConfig, setSavingConfig] = useState<boolean>(false);

  // Location sharing state
  const [sharingStatus, setSharingStatus] =
    useState<LocationSharingStatusDto | null>(null);
  const [togglingShare, setTogglingShare] = useState<boolean>(false);

  const loadData = async (): Promise<void> => {
    try {
      setLoading(true);
      const [list, profile, sharing] = await Promise.all([
        listGuardians(),
        getProfile(),
        getLocationSharingStatus().catch(() => null),
      ]);
      setGuardians(list);
      if (sharing) setSharingStatus(sharing);
      if (profile.escalationConfig) {
        setPushEnabled(profile.escalationConfig.push ?? true);
        setSmsEnabled(profile.escalationConfig.sms ?? true);
        setCallEnabled(profile.escalationConfig.call ?? true);
        setSmsDelay(String(profile.escalationConfig.smsDelay ?? 120));
        setCallDelay(String(profile.escalationConfig.callDelay ?? 300));
      }
    } catch (err) {
      console.warn('Failed to load guardians/config:', err);
      Alert.alert('Error', 'Could not load guardians or settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleAddGuardian = async (): Promise<void> => {
    if (!name.trim() || !phone.trim()) {
      Alert.alert('Validation Error', 'Name and phone are required.');
      return;
    }
    if (guardians.length >= 3) {
      Alert.alert('Limit Reached', 'A maximum of 3 guardians can be added.');
      return;
    }

    try {
      setAdding(true);
      await createGuardian({
        name: name.trim(),
        phone: phone.trim(),
        priority: guardians.length + 1,
      });
      setName('');
      setPhone('');
      await loadData();
      Alert.alert('Success', 'Guardian added.');
    } catch (err) {
      console.error('Add guardian failed:', err);
      Alert.alert('Error', 'Failed to add guardian. Phone must be valid and unique.');
    } finally {
      setAdding(false);
    }
  };

  const handleDeleteGuardian = async (id: string): Promise<void> => {
    try {
      await deleteGuardian(id);
      await loadData();
    } catch (err) {
      console.error('Delete guardian failed:', err);
      Alert.alert('Error', 'Failed to delete guardian.');
    }
  };

  const handleRevokeLink = async (guardianId: string): Promise<void> => {
    try {
      await revokeGuardianLink(guardianId);
      await loadData();
      Alert.alert('Access Revoked', 'Web Portal access & active trip shares revoked immediately.');
    } catch {
      Alert.alert('Error', 'Could not revoke guardian access.');
    }
  };

  const handleToggleLiveSharing = async (): Promise<void> => {
    setTogglingShare(true);
    try {
      if (sharingStatus?.sharingActive) {
        await stopStandaloneLocationSharing(
          sharingStatus.activeTripId ?? undefined,
        );
        Alert.alert('Sharing Stopped', 'Live GPS sharing with guardians stopped.');
      } else {
        const res = await startStandaloneLocationSharing();
        Alert.alert(
          'Live Sharing Started',
          `Sharing real-time GPS location with ${res.sharedWithCount} guardian(s).`,
        );
      }
      await loadData();
    } catch (err: unknown) {
      Alert.alert(
        'Cannot Update Sharing',
        err instanceof Error ? err.message : 'Check linked guardians and GPS permission.',
      );
    } finally {
      setTogglingShare(false);
    }
  };

  const handleToggleAutoShare = async (next: boolean): Promise<void> => {
    try {
      await updateAutoSharePreference(next);
      setSharingStatus((prev) =>
        prev ? { ...prev, autoShareTrips: next } : prev,
      );
    } catch {
      Alert.alert('Error', 'Could not save auto-share preference.');
    }
  };

  const handleSaveConfig = async (): Promise<void> => {
    try {
      setSavingConfig(true);
      await updateEscalationConfig({
        push: pushEnabled,
        sms: smsEnabled,
        call: callEnabled,
        smsDelay: parseInt(smsDelay, 10) || 120,
        callDelay: parseInt(callDelay, 10) || 300,
      });
      Alert.alert('Saved', 'Guardian escalation ladder settings saved.');
    } catch (err) {
      console.error('Save escalation config failed:', err);
      Alert.alert('Error', 'Failed to save settings.');
    } finally {
      setSavingConfig(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <FlatList
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(36, insets.bottom + 18) },
        ]}
        keyboardShouldPersistTaps="handled"
        data={guardians}
      keyExtractor={(item) => item.id}
      ListHeaderComponent={
        <View style={styles.headerSection}>
          <Text style={styles.title}>Guardians &amp; Web Portal Linking</Text>
          <Text style={styles.subtitle}>
            Generate pairing codes &amp; QR codes, approve connections, control
            live location sharing, and configure escalation delays.
          </Text>

          <GuardianConnectPanel
            onChanged={(nextList) => {
              setGuardians(nextList);
              void getLocationSharingStatus()
                .then((sharing) => setSharingStatus(sharing))
                .catch(() => undefined);
            }}
          />

          {/* Live Location Sharing Session Control */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Live Location Sharing</Text>
            <Text style={styles.toggleDesc}>
              {sharingStatus?.sharingActive
                ? `Currently sharing live GPS (${sharingStatus.sharedGuardians.map((g) => g.name).join(', ') || 'Guardians'}).`
                : 'Start an authorized live GPS sharing session with your approved guardians without needing a planned route.'}
            </Text>

            <View style={styles.toggleRow}>
              <View style={styles.toggleText}>
                <Text style={styles.toggleLabel}>
                  Auto-Share Live Navigation Trips
                </Text>
                <Text style={styles.toggleDesc}>
                  Automatically share active trips when you press Start Navigation
                </Text>
              </View>
              <Switch
                value={sharingStatus?.autoShareTrips ?? false}
                onValueChange={(v) => void handleToggleAutoShare(v)}
                trackColor={{ false: '#CBD5E1', true: LIGHT_UI_THEME.accentPrimary }}
                thumbColor="#FFFFFF"
              />
            </View>

            <Pressable
              style={[
                styles.addButton,
                sharingStatus?.sharingActive && {
                  backgroundColor: LIGHT_UI_THEME.accentDanger,
                },
              ]}
              onPress={() => void handleToggleLiveSharing()}
              disabled={togglingShare}
            >
              {togglingShare ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.addButtonText}>
                  {sharingStatus?.sharingActive
                    ? 'Stop Live Location Sharing'
                    : 'Share Live Location Now'}
                </Text>
              )}
            </Pressable>
          </View>

          {/* Add Guardian Form */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Add Guardian (Max 3)</Text>
            <TextInput
              style={styles.input}
              placeholder="Full Name (e.g. Papa)"
              placeholderTextColor="#64748B"
              value={name}
              onChangeText={setName}
            />
            <TextInput
              style={styles.input}
              placeholder="Phone Number (e.g. +919876543210)"
              placeholderTextColor="#64748B"
              keyboardType="phone-pad"
              value={phone}
              onChangeText={setPhone}
            />
            <Pressable
              style={styles.addButton}
              onPress={() => void handleAddGuardian()}
              disabled={adding || guardians.length >= 3}
            >
              {adding ? (
                <ActivityIndicator color="#0F172A" />
              ) : (
                <Text style={styles.addButtonText}>
                  {guardians.length >= 3 ? 'Max Guardians Reached' : '+ Add Guardian'}
                </Text>
              )}
            </Pressable>
          </View>

          <Text style={styles.sectionHeader}>Active Guardians ({guardians.length}/3)</Text>
          {loading && <ActivityIndicator color="#38BDF8" style={{ marginVertical: 12 }} />}
        </View>
      }
      renderItem={({ item }) => (
        <View style={styles.guardianItem}>
          <View style={styles.guardianInfo}>
            <Text style={styles.guardianName}>{item.name}</Text>
            <Text style={styles.guardianPhone}>
              {item.phone} · {item.status}
            </Text>
            <Text style={styles.guardianPriority}>
              Priority #{item.priority}
              {item.guardianUserId ? ' · Web Portal Linked' : ''}
            </Text>
          </View>
          <View style={styles.rowActions}>
            {item.status === 'ACCEPTED' && (
              <Pressable
                style={styles.revokeButton}
                onPress={() => void handleRevokeLink(item.id)}
              >
                <Text style={styles.revokeButtonText}>Revoke</Text>
              </Pressable>
            )}
            <Pressable
              style={styles.deleteButton}
              onPress={() => void handleDeleteGuardian(item.id)}
            >
              <Text style={styles.deleteButtonText}>Remove</Text>
            </Pressable>
          </View>
        </View>
      )}
      ListFooterComponent={
        <View style={styles.footerSection}>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Escalation Protocol</Text>

            <View style={styles.toggleRow}>
              <View style={styles.toggleText}>
                <Text style={styles.toggleLabel}>1. Push Notification (FCM)</Text>
                <Text style={styles.toggleDesc}>Instant alerts to user & guardians</Text>
              </View>
              <Switch
                value={pushEnabled}
                onValueChange={setPushEnabled}
                trackColor={{ false: '#CBD5E1', true: LIGHT_UI_THEME.accentPrimary }}
                thumbColor="#FFFFFF"
              />
            </View>

            <View style={styles.toggleRow}>
              <View style={styles.toggleText}>
                <Text style={styles.toggleLabel}>2. SMS Alert (Twilio/Exotel)</Text>
                <Text style={styles.toggleDesc}>Dispatched if push unacknowledged</Text>
              </View>
              <Switch
                value={smsEnabled}
                onValueChange={setSmsEnabled}
                trackColor={{ false: '#CBD5E1', true: LIGHT_UI_THEME.accentPrimary }}
                thumbColor="#FFFFFF"
              />
            </View>

            {smsEnabled && (
              <View style={styles.delayRow}>
                <Text style={styles.delayLabel}>SMS Delay (seconds):</Text>
                <TextInput
                  style={styles.delayInput}
                  keyboardType="numeric"
                  value={smsDelay}
                  onChangeText={setSmsDelay}
                />
              </View>
            )}

            <View style={styles.toggleRow}>
              <View style={styles.toggleText}>
                <Text style={styles.toggleLabel}>3. Voice Call Escalation</Text>
                <Text style={styles.toggleDesc}>Automated phone call to guardians</Text>
              </View>
              <Switch
                value={callEnabled}
                onValueChange={setCallEnabled}
                trackColor={{ false: '#CBD5E1', true: LIGHT_UI_THEME.accentPrimary }}
                thumbColor="#FFFFFF"
              />
            </View>

            {callEnabled && (
              <View style={styles.delayRow}>
                <Text style={styles.delayLabel}>Call Delay (seconds):</Text>
                <TextInput
                  style={styles.delayInput}
                  keyboardType="numeric"
                  value={callDelay}
                  onChangeText={setCallDelay}
                />
              </View>
            )}

            <Pressable
              style={styles.saveButton}
              onPress={() => void handleSaveConfig()}
              disabled={savingConfig}
            >
              {savingConfig ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.saveButtonText}>Save Ladder Settings</Text>
              )}
            </Pressable>
          </View>
        </View>
      }
    />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: LIGHT_UI_THEME.bgCanvas,
  },
  content: {
    padding: 18,
  },
  headerSection: {
    marginBottom: 16,
  },
  title: {
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 22,
    fontWeight: '800',
    marginBottom: 6,
  },
  subtitle: {
    color: LIGHT_UI_THEME.textSecondary,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 20,
  },
  card: {
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderColor: LIGHT_UI_THEME.borderSubtle,
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
    gap: 12,
  },
  cardTitle: {
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 4,
  },
  input: {
    backgroundColor: LIGHT_UI_THEME.bgMuted,
    borderColor: LIGHT_UI_THEME.borderStrong,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 14,
    minHeight: 46,
  },
  addButton: {
    backgroundColor: LIGHT_UI_THEME.accentPrimary,
    borderRadius: 12,
    minHeight: 46,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 4,
  },
  addButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  sectionHeader: {
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 8,
  },
  guardianItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderSubtle,
    gap: 10,
  },
  guardianInfo: {
    flex: 1,
    gap: 4,
  },
  guardianName: {
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  guardianPhone: {
    color: LIGHT_UI_THEME.textSecondary,
    fontSize: 13,
  },
  guardianPriority: {
    color: LIGHT_UI_THEME.accentPrimary,
    fontSize: 11,
    fontWeight: '700',
  },
  deleteButton: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 38,
    justifyContent: 'center',
    borderRadius: 8,
  },
  deleteButtonText: {
    color: LIGHT_UI_THEME.accentDanger,
    fontWeight: '700',
    fontSize: 12,
  },
  footerSection: {
    marginTop: 12,
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: LIGHT_UI_THEME.borderSubtle,
  },
  toggleText: {
    flex: 1,
    paddingRight: 12,
  },
  toggleLabel: {
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  toggleDesc: {
    color: LIGHT_UI_THEME.textMuted,
    fontSize: 12,
  },
  delayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  delayLabel: {
    color: LIGHT_UI_THEME.textSecondary,
    fontSize: 13,
  },
  delayInput: {
    backgroundColor: LIGHT_UI_THEME.bgMuted,
    borderColor: LIGHT_UI_THEME.borderStrong,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 13,
    width: 80,
    minHeight: 40,
    textAlign: 'center',
  },
  saveButton: {
    backgroundColor: LIGHT_UI_THEME.accentEmerald,
    borderRadius: 12,
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 10,
  },
  saveButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  pairingCodeBox: {
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
    gap: 6,
  },
  pairingCodeText: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: 2,
    color: LIGHT_UI_THEME.accentPrimary,
  },
  shareCodeBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.accentPrimary,
    marginTop: 4,
  },
  shareCodeBtnText: {
    color: LIGHT_UI_THEME.accentPrimary,
    fontWeight: '700',
    fontSize: 12,
  },
  pendingReqCard: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  pendingBtnRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  approveReqBtn: {
    flex: 1,
    backgroundColor: LIGHT_UI_THEME.accentEmerald,
    borderRadius: 8,
    minHeight: 38,
    justifyContent: 'center',
    alignItems: 'center',
  },
  rowActions: {
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
  },
  revokeButton: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    minHeight: 38,
    justifyContent: 'center',
    borderRadius: 8,
  },
  revokeButtonText: {
    color: '#B45309',
    fontWeight: '700',
    fontSize: 12,
  },
});
