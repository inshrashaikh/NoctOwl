import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  createPairingCode,
  listPairingRequests,
  PairingCodeResponse,
  PairingRequestsResponse,
  respondPairingRequest,
  revokeGuardianLink,
} from '../../api/safety';
import { GuardianItem, listGuardians } from '../../api/users';
import { socketClient } from '../../realtime/socketClient';
import { LIGHT_UI_THEME } from '../../theme/noctowlTheme';
import { QrCodeMatrix } from './QrCodeMatrix';

interface GuardianConnectPanelProps {
  compact?: boolean;
  onChanged?: (guardians: GuardianItem[]) => void;
}

export function GuardianConnectPanel({
  compact = false,
  onChanged,
}: GuardianConnectPanelProps): React.JSX.Element {
  const [label, setLabel] = useState('');
  const [pairingCodeData, setPairingCodeData] =
    useState<PairingCodeResponse | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [generating, setGenerating] = useState(false);
  const [loadingState, setLoadingState] = useState(true);
  const [guardians, setGuardians] = useState<GuardianItem[]>([]);
  const [requests, setRequests] = useState<
    PairingRequestsResponse['ownedRequests']
  >([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadSync = useCallback(async () => {
    try {
      const [gList, pRes] = await Promise.all([
        listGuardians(),
        listPairingRequests().catch(() => ({
          ownedRequests: [],
          claimedRequests: [],
        })),
      ]);
      setGuardians(gList);
      setRequests(pRes.ownedRequests);
      onChanged?.(gList);
    } catch {
      // Offline / transient network tolerance
    } finally {
      setLoadingState(false);
    }
  }, [onChanged]);

  useEffect(() => {
    void loadSync();
    const unsubReq = socketClient.onPairingRequested(() => {
      void loadSync();
    });
    const unsubRes = socketClient.onPairingResponded(() => {
      void loadSync();
    });
    const pollId = setInterval(() => {
      void loadSync();
    }, 10_000);

    return () => {
      unsubReq();
      unsubRes();
      clearInterval(pollId);
    };
  }, [loadSync]);

  useEffect(() => {
    if (!pairingCodeData) {
      setSecondsLeft(0);
      return;
    }
    const updateCountdown = () => {
      const remaining = Math.max(
        0,
        Math.ceil((new Date(pairingCodeData.expiresAt).getTime() - Date.now()) / 1000),
      );
      setSecondsLeft(remaining);
    };
    updateCountdown();
    const t = setInterval(updateCountdown, 1000);
    return () => clearInterval(t);
  }, [pairingCodeData]);

  const handleGenerate = async () => {
    setErrorMsg(null);
    try {
      setGenerating(true);
      const data = await createPairingCode({
        guardianLabel: label.trim() || undefined,
        ttlMinutes: 10,
      });
      setPairingCodeData(data);
      await loadSync();
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not generate pairing code. Ensure you have fewer than 3 guardians.';
      setErrorMsg(msg);
    } finally {
      setGenerating(false);
    }
  };

  const handleRespond = async (requestId: string, approve: boolean) => {
    setErrorMsg(null);
    try {
      await respondPairingRequest(requestId, approve);
      await loadSync();
      Alert.alert(
        approve ? 'Guardian Connected' : 'Request Declined',
        approve
          ? 'Your guardian can now view authorized live location & emergency alerts on the Web Portal.'
          : 'The guardian connection request was declined.',
      );
    } catch {
      Alert.alert('Action Failed', 'Could not update pairing request.');
    }
  };

  const handleRevoke = async (guardianId: string) => {
    try {
      await revokeGuardianLink(guardianId);
      await loadSync();
      Alert.alert(
        'Access Revoked',
        'Guardian Web Portal access and active trip shares stopped immediately.',
      );
    } catch {
      Alert.alert('Error', 'Could not revoke guardian link.');
    }
  };

  const pendingApprovals = requests.filter(
    (r) => r.status === 'PENDING_APPROVAL',
  );
  const linkedGuardians = guardians.filter((g) => g.status === 'ACCEPTED');
  const isExpired = Boolean(pairingCodeData && secondsLeft <= 0);

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Connect with a Guardian</Text>
      <Text style={styles.subtitle}>
        Generate a single-use 10-minute pairing code or QR code. Enter it on the
        NoctOwl Guardian Web Portal, then approve the connection here.
      </Text>

      {errorMsg ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{errorMsg}</Text>
        </View>
      ) : null}

      {!compact && (
        <TextInput
          style={styles.input}
          placeholder="Guardian label (optional, e.g. Mom / Spouse)"
          placeholderTextColor={LIGHT_UI_THEME.textMuted}
          value={label}
          onChangeText={setLabel}
        />
      )}

      <Pressable
        style={({ pressed }) => [styles.generateBtn, pressed && { opacity: 0.9 }]}
        onPress={() => void handleGenerate()}
        disabled={generating}
        accessibilityRole="button"
      >
        {generating ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Text style={styles.generateBtnText}>
            {pairingCodeData
              ? isExpired
                ? 'Regenerate Expired Pairing Code'
                : 'Regenerate Pairing Code & QR'
              : 'Generate Pairing Code & QR'}
          </Text>
        )}
      </Pressable>

      {pairingCodeData ? (
        <View style={[styles.codePanel, isExpired && styles.codePanelExpired]}>
          <Text style={styles.codeEyebrow}>
            {isExpired ? 'CODE EXPIRED' : 'PAIRING CODE'}
          </Text>
          <Text style={[styles.codeValue, isExpired && { color: LIGHT_UI_THEME.accentDanger }]}>
            {pairingCodeData.pairingCode}
          </Text>
          <Text style={styles.expiryText}>
            {isExpired
              ? 'This code has expired. Tap above to generate a new code.'
              : `Expires in ${mins}m ${String(secs).padStart(2, '0')}s`}
          </Text>

          {!isExpired ? (
            <View style={styles.qrWrap}>
              <QrCodeMatrix
                value={
                  pairingCodeData.qrPayload ||
                  JSON.stringify({
                    type: 'noctowl-guardian-pair',
                    code: pairingCodeData.pairingCode,
                  })
                }
                size={152}
              />
            </View>
          ) : null}

          {!isExpired ? (
            <Pressable
              style={styles.shareBtn}
              onPress={() =>
                void Share.share({
                  message: `Use NoctOwl Guardian Pairing Code ${pairingCodeData.pairingCode} on the Guardian Web Portal within 10 minutes to request linking with my account.`,
                })
              }
            >
              <Text style={styles.shareBtnText}>Share Code with Guardian</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {pendingApprovals.length > 0 && (
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionHeading}>
            Incoming Guardian Requests ({pendingApprovals.length})
          </Text>
          {pendingApprovals.map((req) => (
            <View key={req.id} style={styles.pendingBox}>
              <Text style={styles.itemTitle}>
                Approve {req.guardianName || req.guardianLabel || 'Guardian'}?
              </Text>
              <Text style={styles.itemMeta}>
                Relationship: {req.relationship || 'Family Guardian'}
                {req.guardianPhoneMasked ? ` · ${req.guardianPhoneMasked}` : ''}
              </Text>
              <View style={styles.btnRow}>
                <Pressable
                  style={styles.approveBtn}
                  onPress={() => void handleRespond(req.id, true)}
                >
                  <Text style={styles.btnWhiteText}>Approve Guardian</Text>
                </Pressable>
                <Pressable
                  style={styles.rejectBtn}
                  onPress={() => void handleRespond(req.id, false)}
                >
                  <Text style={styles.rejectText}>Reject</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      )}

      {loadingState ? (
        <ActivityIndicator color={LIGHT_UI_THEME.accentPrimary} />
      ) : linkedGuardians.length > 0 ? (
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionHeading}>
            Connected Guardians ({linkedGuardians.length}/3)
          </Text>
          {linkedGuardians.map((g) => (
            <View key={g.id} style={styles.linkedRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.itemTitle}>{g.name}</Text>
                <Text style={styles.itemMeta}>
                  {g.relation || 'Guardian'} · Connected ✓
                </Text>
              </View>
              <Pressable
                style={styles.revokeBtn}
                onPress={() => void handleRevoke(g.id)}
              >
                <Text style={styles.revokeText}>Revoke</Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : (
        <Text style={styles.emptyNote}>
          No guardian linked yet. Linking is optional — you can connect now or
          later from Trusted Guardians.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderSubtle,
    gap: 12,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    color: LIGHT_UI_THEME.textPrimary,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 18,
    color: LIGHT_UI_THEME.textSecondary,
  },
  errorBox: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  errorText: {
    fontSize: 12,
    color: LIGHT_UI_THEME.accentDanger,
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
  generateBtn: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: LIGHT_UI_THEME.accentPrimary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  generateBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  codePanel: {
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
    borderWidth: 1,
    borderRadius: 14,
    padding: 16,
    alignItems: 'center',
    gap: 8,
  },
  codePanelExpired: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  codeEyebrow: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    color: LIGHT_UI_THEME.accentPrimary,
  },
  codeValue: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: 3,
    color: LIGHT_UI_THEME.textPrimary,
  },
  expiryText: {
    fontSize: 12,
    fontWeight: '600',
    color: LIGHT_UI_THEME.textSecondary,
    textAlign: 'center',
  },
  qrWrap: {
    marginVertical: 4,
  },
  shareBtn: {
    marginTop: 4,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.accentPrimary,
  },
  shareBtnText: {
    color: LIGHT_UI_THEME.accentPrimary,
    fontWeight: '700',
    fontSize: 12,
  },
  sectionBlock: {
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: LIGHT_UI_THEME.borderSubtle,
    paddingTop: 10,
  },
  sectionHeading: {
    fontSize: 13,
    fontWeight: '700',
    color: LIGHT_UI_THEME.textPrimary,
  },
  pendingBox: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  btnRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  approveBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: 10,
    backgroundColor: LIGHT_UI_THEME.accentSafety,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnWhiteText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  rejectBtn: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FECACA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rejectText: {
    color: LIGHT_UI_THEME.accentDanger,
    fontWeight: '700',
    fontSize: 12,
  },
  linkedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: LIGHT_UI_THEME.textPrimary,
  },
  itemMeta: {
    fontSize: 12,
    color: LIGHT_UI_THEME.textSecondary,
  },
  revokeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  revokeText: {
    color: '#B45309',
    fontWeight: '700',
    fontSize: 12,
  },
  emptyNote: {
    fontSize: 12,
    lineHeight: 17,
    color: LIGHT_UI_THEME.textMuted,
  },
});
