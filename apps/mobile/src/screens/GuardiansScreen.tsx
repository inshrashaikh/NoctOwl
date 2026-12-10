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

  const loadData = async (): Promise<void> => {
    try {
      setLoading(true);
      const [list, profile] = await Promise.all([
        listGuardians(),
        getProfile(),
      ]);
      setGuardians(list);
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
          <Text style={styles.title}>Guardian Escalation Ladder</Text>
          <Text style={styles.subtitle}>
            In emergencies or deviation/inactivity, NoctOwl notifies your guardians
            sequentially.
          </Text>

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
            <Text style={styles.guardianPhone}>{item.phone}</Text>
            <Text style={styles.guardianPriority}>Priority #{item.priority}</Text>
          </View>
          <Pressable
            style={styles.deleteButton}
            onPress={() => void handleDeleteGuardian(item.id)}
          >
            <Text style={styles.deleteButtonText}>Remove</Text>
          </Pressable>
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
});
