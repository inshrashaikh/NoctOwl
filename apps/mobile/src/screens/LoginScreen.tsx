import axios from 'axios';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { requestOtp, verifyOtp } from '../api/auth';
import {
  API_BASE_URL,
  describeConnectivityError,
  getApiBaseUrl,
  USB_LOCAL_API_URL,
} from '../api/client';
import { useAuthStore } from '../store/authStore';
import { LIGHT_UI_THEME } from '../theme/noctowlTheme';

export function LoginScreen(): React.JSX.Element {
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [requestId, setRequestId] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showServerConfig, setShowServerConfig] = useState(false);
  const apiBaseUrl = useAuthStore((state) => state.apiBaseUrl);
  const setApiBaseUrl = useAuthStore((state) => state.setApiBaseUrl);
  const setAuth = useAuthStore((state) => state.setAuth);
  const [serverUrlInput, setServerUrlInput] = useState(apiBaseUrl);
  const [serverStatus, setServerStatus] = useState<string | null>(null);

  useEffect(() => {
    setServerUrlInput(apiBaseUrl);
  }, [apiBaseUrl]);

  const handleSaveAndTestServer = async (candidate?: string): Promise<void> => {
    const target = (candidate ?? serverUrlInput).trim().replace(/\/+$/, '');
    if (!target.startsWith('http://') && !target.startsWith('https://')) {
      Alert.alert('Invalid URL', 'Server URL must start with http:// or https://');
      return;
    }
    await setApiBaseUrl(target);
    setServerUrlInput(target);
    setServerStatus('Checking...');
    try {
      const res = await axios.get(`${target}/health`, { timeout: 3000 });
      if (res.status === 200) {
        setServerStatus('Connected');
      } else {
        setServerStatus(`HTTP ${res.status}`);
      }
    } catch {
      setServerStatus(
        'Unreachable — check phone & laptop are on the same Wi-Fi network',
      );
    }
  };

  const handleRequestOtp = async (): Promise<void> => {
    if (!phone.trim()) {
      Alert.alert('Phone Required', 'Enter your phone number with country code.');
      return;
    }
    setLoading(true);
    try {
      const res = await requestOtp(phone.trim());
      setRequestId(res.requestId);
      setOtpSent(true);
    } catch {
      Alert.alert(
        'API Connectivity Error',
        describeConnectivityError(getApiBaseUrl()),
      );
      setShowServerConfig(true);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (): Promise<void> => {
    if (otp.trim().length !== 6) {
      Alert.alert('Invalid OTP', 'Enter the 6-digit verification code.');
      return;
    }
    setLoading(true);
    try {
      const result = await verifyOtp(phone.trim(), otp.trim(), requestId);
      await setAuth({
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        userId: result.userId,
        phone: phone.trim(),
        onboardingStatus: result.onboardingStatus ?? 'NOT_STARTED',
        roles: result.roles ?? [],
        permissions: result.permissions ?? [],
      });
    } catch {
      Alert.alert('Verification Failed', 'The OTP is invalid or expired.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeRoot}>
      <KeyboardAvoidingView
        style={styles.safeRoot}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.container}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.card}>
            <Text style={styles.eyebrow}>CHHATRAPATI SAMBHAJINAGAR</Text>
            <Text style={styles.title}>NoctOwl</Text>
            <Text style={styles.subtitle}>Night-Travel Safety Companion</Text>

            <TextInput
              style={styles.input}
              placeholder="+911234567890"
              placeholderTextColor={LIGHT_UI_THEME.textMuted}
              keyboardType="phone-pad"
              value={phone}
              onChangeText={setPhone}
              editable={!otpSent && !loading}
            />

            {otpSent ? (
              <>
                <TextInput
                  style={styles.input}
                  placeholder="6-digit OTP"
                  placeholderTextColor={LIGHT_UI_THEME.textMuted}
                  keyboardType="number-pad"
                  maxLength={6}
                  value={otp}
                  onChangeText={setOtp}
                  editable={!loading}
                />
                <Pressable
                  style={styles.primaryButton}
                  onPress={() => void handleVerifyOtp()}
                  disabled={loading}
                >
                  {loading ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryButtonText}>Verify &amp; Sign In</Text>
                  )}
                </Pressable>
                <Pressable
                  style={styles.linkButton}
                  onPress={() => {
                    setOtpSent(false);
                    setOtp('');
                  }}
                >
                  <Text style={styles.linkText}>Change phone number</Text>
                </Pressable>
              </>
            ) : (
              <Pressable
                style={styles.primaryButton}
                onPress={() => void handleRequestOtp()}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryButtonText}>Send OTP</Text>
                )}
              </Pressable>
            )}

            <Pressable
              style={styles.serverToggle}
              onPress={() => setShowServerConfig((v) => !v)}
            >
              <Text style={styles.serverToggleText}>
                {showServerConfig
                  ? `Hide Server Settings (${apiBaseUrl})`
                  : `Server URL: ${apiBaseUrl}`}
              </Text>
            </Pressable>

            {showServerConfig && (
              <View style={styles.serverBox}>
                <View style={styles.presetRow}>
                  {API_BASE_URL !== USB_LOCAL_API_URL && (
                    <Pressable
                      style={styles.presetBtn}
                      onPress={() => void handleSaveAndTestServer(API_BASE_URL)}
                    >
                      <Text style={styles.presetBtnText}>Wi-Fi LAN Default</Text>
                    </Pressable>
                  )}
                  <Pressable
                    style={styles.presetBtn}
                    onPress={() => void handleSaveAndTestServer('http://10.42.0.1:3000')}
                  >
                    <Text style={styles.presetBtnText}>Hotspot (10.42.0.1)</Text>
                  </Pressable>
                  <Pressable
                    style={styles.presetBtn}
                    onPress={() => void handleSaveAndTestServer(USB_LOCAL_API_URL)}
                  >
                    <Text style={styles.presetBtnText}>USB (127.0.0.1)</Text>
                  </Pressable>
                </View>
                <TextInput
                  style={styles.input}
                  value={serverUrlInput}
                  onChangeText={setServerUrlInput}
                  placeholder="http://192.168.x.x:3000"
                  placeholderTextColor={LIGHT_UI_THEME.textMuted}
                  autoCapitalize="none"
                />
                <Pressable
                  style={styles.secondaryBtn}
                  onPress={() => void handleSaveAndTestServer()}
                >
                  <Text style={styles.secondaryBtnText}>Save &amp; Test Connection</Text>
                </Pressable>
                {serverStatus && (
                  <Text style={styles.serverStatusText}>Status: {serverStatus}</Text>
                )}
              </View>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeRoot: { flex: 1, backgroundColor: LIGHT_UI_THEME.bgCanvas },
  scroll: { flex: 1, backgroundColor: LIGHT_UI_THEME.bgCanvas },
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderSubtle,
    padding: 22,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 3,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
    color: LIGHT_UI_THEME.accentPrimary,
    textAlign: 'center',
    marginBottom: 4,
  },
  title: {
    fontSize: 30,
    fontWeight: '800',
    color: LIGHT_UI_THEME.textPrimary,
    textAlign: 'center',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 14,
    color: LIGHT_UI_THEME.textSecondary,
    textAlign: 'center',
    marginBottom: 24,
  },
  input: {
    backgroundColor: LIGHT_UI_THEME.bgMuted,
    color: LIGHT_UI_THEME.textPrimary,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderStrong,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 15,
    minHeight: 48,
    marginBottom: 14,
  },
  primaryButton: {
    backgroundColor: LIGHT_UI_THEME.accentPrimary,
    borderRadius: 12,
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 4,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  linkButton: {
    marginTop: 14,
    minHeight: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  linkText: {
    color: LIGHT_UI_THEME.accentPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  serverToggle: {
    marginTop: 22,
    minHeight: 36,
    justifyContent: 'center',
    alignItems: 'center',
  },
  serverToggleText: {
    color: LIGHT_UI_THEME.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  serverBox: {
    marginTop: 12,
    backgroundColor: LIGHT_UI_THEME.bgMuted,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderSubtle,
  },
  presetRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  presetBtn: {
    flex: 1,
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderStrong,
    paddingVertical: 9,
    minHeight: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  presetBtnText: {
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 11,
    fontWeight: '600',
  },
  secondaryBtn: {
    backgroundColor: LIGHT_UI_THEME.textPrimary,
    borderRadius: 10,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  secondaryBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  serverStatusText: {
    color: LIGHT_UI_THEME.accentPrimary,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 8,
  },
});
