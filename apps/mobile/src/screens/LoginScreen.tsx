import axios from 'axios';
import React, { useEffect, useState } from 'react';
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
import { requestOtp, verifyOtp } from '../api/auth';
import { getApiBaseUrl, USB_LOCAL_API_URL } from '../api/client';
import { useAuthStore } from '../store/authStore';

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
      setServerStatus('Unreachable from phone');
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
        `Unable to reach ${getApiBaseUrl()}. Tap "Server URL" below to switch to USB (127.0.0.1:3000) or your laptop LAN IP.`,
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
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.title}>NoctOwl</Text>
      <Text style={styles.subtitle}>Night-Travel Safety Companion</Text>

      <TextInput
        style={styles.input}
        placeholder="+911234567890"
        placeholderTextColor="#64748B"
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
            placeholderTextColor="#64748B"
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
              <ActivityIndicator color="#0F172A" />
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
            <ActivityIndicator color="#0F172A" />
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
          Server URL: {apiBaseUrl} {showServerConfig ? '▲' : '▼'}
        </Text>
      </Pressable>

      {showServerConfig && (
        <View style={styles.serverBox}>
          <View style={styles.presetRow}>
            <Pressable
              style={styles.presetBtn}
              onPress={() => void handleSaveAndTestServer(USB_LOCAL_API_URL)}
            >
              <Text style={styles.presetBtnText}>USB (127.0.0.1:3000)</Text>
            </Pressable>
            <Pressable
              style={styles.presetBtn}
              onPress={() => void handleSaveAndTestServer('http://10.42.0.1:3000')}
            >
              <Text style={styles.presetBtnText}>Hotspot (10.42.0.1)</Text>
            </Pressable>
          </View>
          <TextInput
            style={styles.input}
            value={serverUrlInput}
            onChangeText={setServerUrlInput}
            placeholder="http://192.168.x.x:3000"
            placeholderTextColor="#64748B"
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
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: '#0F172A' },
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
  },
  title: {
    fontSize: 32,
    fontWeight: '700',
    color: '#F8FAFC',
    textAlign: 'center',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 15,
    color: '#94A3B8',
    textAlign: 'center',
    marginBottom: 32,
  },
  input: {
    backgroundColor: '#1E293B',
    color: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#334155',
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    marginBottom: 14,
  },
  primaryButton: {
    backgroundColor: '#38BDF8',
    borderRadius: 10,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 4,
  },
  primaryButtonText: {
    color: '#0F172A',
    fontSize: 16,
    fontWeight: '700',
  },
  linkButton: {
    marginTop: 16,
    alignItems: 'center',
  },
  linkText: {
    color: '#38BDF8',
    fontSize: 14,
  },
  serverToggle: {
    marginTop: 28,
    alignItems: 'center',
  },
  serverToggleText: {
    color: '#64748B',
    fontSize: 12,
  },
  serverBox: {
    marginTop: 12,
    backgroundColor: '#1E293B',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#334155',
  },
  presetRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  presetBtn: {
    flex: 1,
    backgroundColor: '#0F172A',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#475569',
    paddingVertical: 8,
    alignItems: 'center',
  },
  presetBtnText: {
    color: '#CBD5E1',
    fontSize: 11,
    fontWeight: '600',
  },
  secondaryBtn: {
    backgroundColor: '#334155',
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },
  secondaryBtnText: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '700',
  },
  serverStatusText: {
    color: '#38BDF8',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 8,
  },
});
