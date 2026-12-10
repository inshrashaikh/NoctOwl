import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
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
  ReportCategoryCode,
  submitCommunityReport,
} from '../../api/nightIntelligence';
import { enqueue } from '../../db/queue';
import { NIGHT_THEME } from './nightMapTheme';

interface Props {
  visible: boolean;
  coords: { lat: number; lon: number };
  isOnline: boolean;
  onSubmitted: () => void;
  onClose: () => void;
}

const REPORT_CATEGORIES: Array<{ key: ReportCategoryCode; label: string }> = [
  { key: 'POOR_LIGHTING', label: 'Poor Lighting' },
  { key: 'ROAD_HAZARD', label: 'Road Hazard' },
  { key: 'BROKEN_STREETLIGHT', label: 'Broken Streetlight' },
  { key: 'UNSAFE_INFRASTRUCTURE', label: 'Unsafe Infrastructure' },
  { key: 'VEHICLE_BREAKDOWN', label: 'Vehicle Breakdown' },
  { key: 'NEAR_MISS', label: 'Near Miss' },
  { key: 'EMERGENCY_FACILITY_UNAVAILABLE', label: 'Facility Unavailable' },
  { key: 'ROAD_ACCIDENT', label: 'Road Accident' },
  { key: 'HARASSMENT', label: 'Harassment' },
  { key: 'THEFT_ROBBERY', label: 'Theft / Robbery' },
  { key: 'ROAD_OBSTRUCTION', label: 'Road Obstruction' },
  { key: 'MEDICAL_EMERGENCY', label: 'Medical Emergency' },
  { key: 'OTHER', label: 'Other Concern' },
];

const SEVERITIES: Array<'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'> = [
  'LOW',
  'MEDIUM',
  'HIGH',
  'CRITICAL',
];

export function CommunityReportModal({
  visible,
  coords,
  isOnline,
  onSubmitted,
  onClose,
}: Props): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const [category, setCategory] = useState<ReportCategoryCode>('POOR_LIGHTING');
  const [severity, setSeverity] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'>('MEDIUM');
  const [description, setDescription] = useState<string>('');
  const [imageUrl, setImageUrl] = useState<string>('');
  const [consentGranted, setConsentGranted] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const resetFormAndClose = (): void => {
    setCategory('POOR_LIGHTING');
    setSeverity('MEDIUM');
    setDescription('');
    setImageUrl('');
    setConsentGranted(false);
    onClose();
  };

  const handleSubmit = async (): Promise<void> => {
    if (!consentGranted) {
      Alert.alert(
        'Consent Required',
        'Please confirm consent before submitting a geotagged report.',
      );
      return;
    }
    if (description.trim().length < 10) {
      Alert.alert(
        'Description Too Short',
        'Please provide at least 10 characters describing what you observed.',
      );
      return;
    }

    const payload = {
      lat: coords.lat,
      lon: coords.lon,
      category,
      severity,
      description: description.trim(),
      ...(imageUrl.trim() ? { imageUrl: imageUrl.trim() } : {}),
      consentGranted: true,
      occurredAt: new Date().toISOString(),
    };

    if (!isOnline) {
      await enqueue('COMMUNITY_REPORT', payload);
      Alert.alert(
        'Saved Offline',
        'Your geotagged report was queued locally and will sync automatically when connected.',
      );
      setDescription('');
      setImageUrl('');
      setConsentGranted(false);
      onSubmitted();
      onClose();
      return;
    }

    try {
      setSubmitting(true);
      const res = await submitCommunityReport(payload);
      Alert.alert(
        res.deduplicated ? 'Corroborated Nearby Report' : 'Report Submitted',
        res.notice,
      );
      setDescription('');
      setImageUrl('');
      setConsentGranted(false);
      onSubmitted();
      onClose();
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not submit report right now.';
      Alert.alert('Submission Failed', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={resetFormAndClose}
    >
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View
          style={[
            styles.sheet,
            { paddingBottom: Math.max(20, insets.bottom + 12) },
          ]}
        >
          <View style={styles.header}>
            <View style={{ flex: 1, marginRight: 10 }}>
              <Text style={styles.title}>Report Night Safety Concern</Text>
              <Text style={styles.coordsText}>
                Pin: {coords.lat.toFixed(5)}, {coords.lon.toFixed(5)}
              </Text>
            </View>
            <Pressable style={styles.closeBtn} onPress={resetFormAndClose}>
              <Text style={styles.closeText}>Cancel</Text>
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.unverifiedNotice}>
              <Text style={styles.unverifiedNoticeText}>
                New reports are publicly tagged as UNVERIFIED until reviewed,
                checked for nearby duplicates (100m), and expire automatically.
              </Text>
            </View>

            <Text style={styles.label}>CATEGORY</Text>
            <View style={styles.chipRow}>
              {REPORT_CATEGORIES.map((item) => {
                const selected = category === item.key;
                return (
                  <Pressable
                    key={item.key}
                    style={[styles.chip, selected && styles.chipSelected]}
                    onPress={() => setCategory(item.key)}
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

            <Text style={styles.label}>SEVERITY</Text>
            <View style={styles.chipRow}>
              {SEVERITIES.map((sev) => {
                const selected = severity === sev;
                return (
                  <Pressable
                    key={sev}
                    style={[styles.chip, selected && styles.chipSeverity]}
                    onPress={() => setSeverity(sev)}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        selected && styles.chipTextSelected,
                      ]}
                    >
                      {sev}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.label}>DESCRIPTION (MIN 10 CHARS)</Text>
            <TextInput
              style={styles.textArea}
              multiline
              numberOfLines={3}
              value={description}
              onChangeText={setDescription}
              placeholder="Describe lighting, road hazard, or safety concern..."
              placeholderTextColor={NIGHT_THEME.textMuted}
            />

            <Text style={styles.label}>OPTIONAL IMAGE URL (HTTPS)</Text>
            <TextInput
              style={styles.input}
              value={imageUrl}
              onChangeText={setImageUrl}
              placeholder="https://... (optional evidence image)"
              placeholderTextColor={NIGHT_THEME.textMuted}
              autoCapitalize="none"
            />

            <View style={styles.consentRow}>
              <Switch
                value={consentGranted}
                onValueChange={setConsentGranted}
                trackColor={{ false: '#CBD5E1', true: '#2563EB' }}
                thumbColor="#FFFFFF"
              />
              <Text style={styles.consentText}>
                I consent to share these coordinates and observation for
                community safety visibility, moderation, and time-limited
                retention.
              </Text>
            </View>

            <Pressable
              style={[
                styles.submitBtn,
                (!consentGranted || submitting) && styles.submitDisabled,
              ]}
              disabled={!consentGranted || submitting}
              onPress={() => void handleSubmit()}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.submitText}>
                  {isOnline ? 'Submit Geotagged Report' : 'Queue Report Offline'}
                </Text>
              )}
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.74)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: NIGHT_THEME.bgSurface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderColor: NIGHT_THEME.borderStrong,
    maxHeight: '88%',
    padding: 16,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  title: {
    color: NIGHT_THEME.textPrimary,
    fontSize: 17,
    fontWeight: '700',
  },
  coordsText: {
    color: NIGHT_THEME.accentCyan,
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    backgroundColor: NIGHT_THEME.bgCard,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
  },
  closeText: {
    color: NIGHT_THEME.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  unverifiedNotice: {
    backgroundColor: '#FFFBEB',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#FDE68A',
    marginBottom: 10,
  },
  unverifiedNoticeText: {
    color: '#92400E',
    fontSize: 11,
    lineHeight: 16,
  },
  label: {
    color: NIGHT_THEME.textMuted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginTop: 12,
    marginBottom: 6,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  chip: {
    backgroundColor: NIGHT_THEME.bgCard,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
  },
  chipSelected: {
    backgroundColor: 'rgba(56, 189, 248, 0.22)',
    borderColor: NIGHT_THEME.accentSky,
  },
  chipSeverity: {
    backgroundColor: 'rgba(245, 158, 11, 0.22)',
    borderColor: NIGHT_THEME.amber,
  },
  chipText: {
    color: NIGHT_THEME.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  chipTextSelected: {
    color: NIGHT_THEME.textPrimary,
  },
  textArea: {
    backgroundColor: NIGHT_THEME.bgCard,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
    borderRadius: 10,
    color: NIGHT_THEME.textPrimary,
    padding: 10,
    minHeight: 82,
    textAlignVertical: 'top',
    fontSize: 13,
  },
  input: {
    backgroundColor: NIGHT_THEME.bgCard,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
    borderRadius: 10,
    color: NIGHT_THEME.textPrimary,
    paddingHorizontal: 10,
    paddingVertical: 9,
    fontSize: 13,
  },
  consentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: NIGHT_THEME.bgCard,
    borderRadius: 10,
    padding: 10,
    marginTop: 12,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
  },
  consentText: {
    color: NIGHT_THEME.textSecondary,
    fontSize: 11,
    flex: 1,
    lineHeight: 16,
  },
  submitBtn: {
    backgroundColor: NIGHT_THEME.accentSky,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 14,
    marginBottom: 16,
  },
  submitDisabled: {
    opacity: 0.45,
  },
  submitText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
});
