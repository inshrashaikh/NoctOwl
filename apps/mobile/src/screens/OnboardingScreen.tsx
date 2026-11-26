import { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Location from 'expo-location';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { updateOnboarding } from '../api/users';
import type { RootStackParamList } from '../../App';

type Props = NativeStackScreenProps<RootStackParamList, 'Onboarding'>;

const PROFESSIONS = [
  { label: 'Delivery', value: 'DELIVERY' },
  { label: 'Nurse', value: 'NURSE' },
  { label: 'Women Safety', value: 'WOMEN_SAFETY' },
  { label: 'Student', value: 'STUDENT' },
  { label: 'General', value: 'GENERAL' },
];

const GENDERS = [
  { label: 'Male', value: 'MALE' },
  { label: 'Female', value: 'FEMALE' },
  { label: 'Other', value: 'OTHER' },
  { label: 'Prefer Not to Say', value: 'PREFER_NOT_TO_SAY' },
];

export function OnboardingScreen({ navigation }: Props): React.JSX.Element {
  const [step, setStep] = useState<number>(1);
  const [profession, setProfession] = useState<string>('GENERAL');
  const [gender, setGender] = useState<string>('PREFER_NOT_TO_SAY');
  const [homeLat, setHomeLat] = useState<string>('');
  const [homeLon, setHomeLon] = useState<string>('');
  const [loadingLocation, setLoadingLocation] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);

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
      Alert.alert('Location Detected', 'Your current location has been set as Home.');
    } catch (err) {
      console.warn('Location detection failed:', err);
      Alert.alert('Error', 'Could not fetch current location. Please enter coordinates manually.');
    } finally {
      setLoadingLocation(false);
    }
  };

  const handleSubmit = async (): Promise<void> => {
    try {
      setSubmitting(true);
      const latNum = homeLat.trim() ? parseFloat(homeLat) : undefined;
      const lonNum = homeLon.trim() ? parseFloat(homeLon) : undefined;

      await updateOnboarding({
        profession,
        gender,
        homeLat: latNum,
        homeLon: lonNum,
      });

      Alert.alert('Welcome!', 'Your safety profile has been created successfully.');
      navigation.replace('TripList');
    } catch (err) {
      console.error('Onboarding update failed:', err);
      Alert.alert('Error', 'Could not save profile details. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.header}>Safety Profile Setup</Text>
      <Text style={styles.subHeader}>
        NoctOwl customizes safety routing based on your profession and route preferences.
      </Text>

      {/* Step Indicator */}
      <View style={styles.progressRow}>
        <View style={[styles.progressDot, step >= 1 && styles.progressActive]} />
        <View style={[styles.progressLine, step >= 2 && styles.progressActive]} />
        <View style={[styles.progressDot, step >= 2 && styles.progressActive]} />
        <View style={[styles.progressLine, step >= 3 && styles.progressActive]} />
        <View style={[styles.progressDot, step >= 3 && styles.progressActive]} />
      </View>

      {/* Step 1: Profession */}
      {step === 1 && (
        <View style={styles.section}>
          <Text style={styles.stepTitle}>Step 1: What describes you best?</Text>
          <View style={styles.buttonGroup}>
            {PROFESSIONS.map((item) => (
              <Pressable
                key={item.value}
                style={[
                  styles.optionButton,
                  profession === item.value && styles.optionSelected,
                ]}
                onPress={() => setProfession(item.value)}
              >
                <Text
                  style={[
                    styles.optionText,
                    profession === item.value && styles.optionTextSelected,
                  ]}
                >
                  {item.label}
                </Text>
              </Pressable>
            ))}
          </View>
          <Pressable style={styles.nextButton} onPress={() => setStep(2)}>
            <Text style={styles.nextButtonText}>Next: Gender</Text>
          </Pressable>
        </View>
      )}

      {/* Step 2: Gender */}
      {step === 2 && (
        <View style={styles.section}>
          <Text style={styles.stepTitle}>Step 2: Select your gender</Text>
          <View style={styles.buttonGroup}>
            {GENDERS.map((item) => (
              <Pressable
                key={item.value}
                style={[
                  styles.optionButton,
                  gender === item.value && styles.optionSelected,
                ]}
                onPress={() => setGender(item.value)}
              >
                <Text
                  style={[
                    styles.optionText,
                    gender === item.value && styles.optionTextSelected,
                  ]}
                >
                  {item.label}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.navRow}>
            <Pressable style={styles.backButton} onPress={() => setStep(1)}>
              <Text style={styles.backButtonText}>Back</Text>
            </Pressable>
            <Pressable style={styles.nextButton} onPress={() => setStep(3)}>
              <Text style={styles.nextButtonText}>Next: Home Location</Text>
            </Pressable>
          </View>
        </View>
      )}

      {/* Step 3: Home Location */}
      {step === 3 && (
        <View style={styles.section}>
          <Text style={styles.stepTitle}>Step 3: Home / Safe Base Location</Text>
          <Text style={styles.helperText}>
            Used to suggest safe corridors towards home during late shifts.
          </Text>

          <Pressable
            style={styles.gpsButton}
            onPress={() => void handleUseCurrentLocation()}
            disabled={loadingLocation}
          >
            {loadingLocation ? (
              <ActivityIndicator color="#0F172A" />
            ) : (
              <Text style={styles.gpsButtonText}>📍 Use Current Location</Text>
            )}
          </Pressable>

          <View style={styles.inputRow}>
            <TextInput
              style={styles.input}
              placeholder="Home Latitude (e.g. 19.8762)"
              placeholderTextColor="#64748B"
              keyboardType="numeric"
              value={homeLat}
              onChangeText={setHomeLat}
            />
            <TextInput
              style={styles.input}
              placeholder="Home Longitude (e.g. 75.3433)"
              placeholderTextColor="#64748B"
              keyboardType="numeric"
              value={homeLon}
              onChangeText={setHomeLon}
            />
          </View>

          <View style={styles.navRow}>
            <Pressable style={styles.backButton} onPress={() => setStep(2)}>
              <Text style={styles.backButtonText}>Back</Text>
            </Pressable>
            <Pressable
              style={styles.submitButton}
              onPress={() => void handleSubmit()}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator color="#0F172A" />
              ) : (
                <Text style={styles.submitButtonText}>Complete Setup</Text>
              )}
            </Pressable>
          </View>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  content: {
    padding: 24,
    paddingTop: 48,
  },
  header: {
    color: '#F8FAFC',
    fontSize: 26,
    fontWeight: '800',
    marginBottom: 8,
  },
  subHeader: {
    color: '#94A3B8',
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 24,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 32,
  },
  progressDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#334155',
  },
  progressLine: {
    width: 48,
    height: 3,
    backgroundColor: '#334155',
  },
  progressActive: {
    backgroundColor: '#38BDF8',
  },
  section: {
    gap: 16,
  },
  stepTitle: {
    color: '#F8FAFC',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 8,
  },
  helperText: {
    color: '#94A3B8',
    fontSize: 13,
  },
  buttonGroup: {
    gap: 10,
  },
  optionButton: {
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  optionSelected: {
    borderColor: '#38BDF8',
    backgroundColor: '#0369A1',
  },
  optionText: {
    color: '#E2E8F0',
    fontSize: 15,
    fontWeight: '600',
  },
  optionTextSelected: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  navRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 16,
  },
  backButton: {
    flex: 1,
    backgroundColor: '#334155',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  backButtonText: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '600',
  },
  nextButton: {
    flex: 2,
    backgroundColor: '#38BDF8',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  nextButtonText: {
    color: '#0F172A',
    fontSize: 15,
    fontWeight: '800',
  },
  gpsButton: {
    backgroundColor: '#22C55E',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  gpsButtonText: {
    color: '#0F172A',
    fontWeight: '800',
    fontSize: 15,
  },
  inputRow: {
    gap: 12,
  },
  input: {
    backgroundColor: '#1E293B',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: '#F8FAFC',
    fontSize: 14,
  },
  submitButton: {
    flex: 2,
    backgroundColor: '#22C55E',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  submitButtonText: {
    color: '#0F172A',
    fontSize: 15,
    fontWeight: '800',
  },
});
