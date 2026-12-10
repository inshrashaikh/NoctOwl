import NetInfo from '@react-native-community/netinfo';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSpeechRecognitionEvent } from 'expo-speech-recognition';
import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import type { RootStackParamList } from '../../App';
import { getTripEta } from '../api/trips';
import { routeActiveTripToEscapePlace } from '../bot/escapePlanner';
import { buildJourneySnapshot, formatEtaText } from '../bot/journeyAssistant';
import {
  executeServerEmergencyAlert,
  openDialer,
  openOfflineSmsComposer,
  resolveBestAvailableLocation,
  shareLocationWithDeviceSheet,
  startJourneyFromBot,
} from '../bot/safetyActions';
import type { BotActionButton, BotMessage } from '../bot/types';
import {
  abortSpeechRecognition,
  checkOfflineVoiceInputAvailability,
  normalizeVoiceTranscript,
  startOnDeviceSpeechRecognition,
  stopSpeechRecognition,
  triggerOfflineLanguagePackDownload,
} from '../bot/voiceService';
import { fetchCurrentWeatherForLocation } from '../bot/weatherService';
import { BotAvatar } from '../components/BotAvatar';
import {
  BOT_THEME,
  formatIntentBadge,
  resolveAiVisualState,
} from '../components/bot/botTheme';
import { SafetyAiOrb } from '../components/bot/SafetyAiOrb';
import { VoiceWaveformBar } from '../components/bot/SafetyAssistantCards';
import {
  JourneyStatusSection,
  SafetyCommandDeck,
} from '../components/bot/SafetyCommandDeck';
import { useBotStore } from '../store/botStore';
import { useTripStore } from '../store/tripStore';

type Props = NativeStackScreenProps<RootStackParamList, 'SafetyBot'>;

interface QuickActionItem {
  id: string;
  label: string;
  prompt: string;
  variant: 'danger' | 'warning' | 'primary';
}

const QUICK_ACTIONS: QuickActionItem[] = [
  {
    id: 'qa-plan-trip',
    label: 'Plan Journey',
    prompt: 'Plan a safe night trip',
    variant: 'primary',
  },
  {
    id: 'qa-unsafe',
    label: 'I Feel Unsafe',
    prompt: 'I feel unsafe',
    variant: 'danger',
  },
  {
    id: 'qa-wrong-route',
    label: 'Wrong Route',
    prompt: 'I think the driver is going the wrong way',
    variant: 'warning',
  },
  {
    id: 'qa-risk',
    label: 'Area Evidence',
    prompt: 'Is this area safe?',
    variant: 'primary',
  },
  {
    id: 'qa-twin',
    label: 'Safety Twin',
    prompt: 'Show my safety twin patterns',
    variant: 'primary',
  },
  {
    id: 'qa-sim',
    label: 'What-If Drill',
    prompt: 'Simulate network loss',
    variant: 'warning',
  },
  {
    id: 'qa-escape',
    label: 'Escape Stop',
    prompt: 'Find nearest safe place',
    variant: 'warning',
  },
  {
    id: 'qa-emergency',
    label: 'Emergency SOS',
    prompt: 'Emergency SOS',
    variant: 'danger',
  },
  {
    id: 'qa-trip-status',
    label: 'Trip Status',
    prompt: 'What is my trip status?',
    variant: 'primary',
  },
  {
    id: 'qa-weather',
    label: 'Weather',
    prompt: 'How is the weather?',
    variant: 'primary',
  },
];

const SUGGESTED_STARTERS: string[] = [
  'Plan a safe night trip by cab',
  'Is this area safe?',
  'Show my Safety Twin patterns',
  'Simulate network loss',
  'Find nearest safe place',
];

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return '';
  }
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function SafetyBotScreen({
  route,
  navigation,
}: Props): React.JSX.Element {
  const tripIdParam = route.params?.tripId ?? null;
  const insets = useContext(SafeAreaInsetsContext);
  const topInset = insets?.top ?? 0;
  const bottomInset = insets?.bottom ?? 0;

  const [inputText, setInputText] = useState('');
  const [toolsOpen, setToolsOpen] = useState(false);

  const listRef = useRef<FlatList<BotMessage> | null>(null);
  const voiceHandledFinalRef = useRef(false);
  const autoRiskFetchedRef = useRef(false);
  const initialScrolledRef = useRef(false);

  const messages = useBotStore((s) => s.messages);
  const contacts = useBotStore((s) => s.contacts);
  const isTyping = useBotStore((s) => s.isTyping);
  const isOnline = useBotStore((s) => s.isOnline);
  const initialized = useBotStore((s) => s.initialized);
  const lastError = useBotStore((s) => s.lastError);
  const voice = useBotStore((s) => s.voice);
  const safetyMemory = useBotStore((s) => s.safetyMemory);
  const guardian = useBotStore((s) => s.guardian);
  const lastEmergencyNotificationId = useBotStore(
    (s) => s.lastEmergencyNotificationId,
  );
  const latestRisk = useBotStore((s) => s.latestRisk);
  const isCheckingRisk = useBotStore((s) => s.isCheckingRisk);

  const initializeSession = useBotStore((s) => s.initializeSession);
  const setIsOnline = useBotStore((s) => s.setIsOnline);
  const sendUserMessage = useBotStore((s) => s.sendUserMessage);
  const appendSystemOrBotMessage = useBotStore(
    (s) => s.appendSystemOrBotMessage,
  );
  const refreshRiskIntelligence = useBotStore(
    (s) => s.refreshRiskIntelligence,
  );
  const runGuardianCheck = useBotStore((s) => s.runGuardianCheck);
  const toggleSilentGuardian = useBotStore((s) => s.toggleSilentGuardian);
  const toggleTwinLearning = useBotStore((s) => s.toggleTwinLearning);
  const runSimulationScenario = useBotStore((s) => s.runSimulationScenario);
  const applyPlannedTripFromDraft = useBotStore(
    (s) => s.applyPlannedTripFromDraft,
  );
  const markGuardianCheckInSafe = useBotStore((s) => s.markGuardianCheckInSafe);
  const clearAllSafetyHistory = useBotStore((s) => s.clearAllSafetyHistory);
  const setLastEmergencyNotificationId = useBotStore(
    (s) => s.setLastEmergencyNotificationId,
  );
  const cancelEmergencyAlert = useBotStore((s) => s.cancelEmergencyAlert);
  const toggleMute = useBotStore((s) => s.toggleMute);
  const stopSpeakingNow = useBotStore((s) => s.stopSpeakingNow);
  const setVoiceState = useBotStore((s) => s.setVoiceState);
  const clearError = useBotStore((s) => s.clearError);
  const resetSession = useBotStore((s) => s.resetSession);

  const activeTrip = useTripStore((s) => s.activeTrip);
  const latestLocation = useTripStore((s) => s.latestLocation);
  const activeDeviation = useTripStore((s) => s.activeDeviation);
  const acknowledgeDeviation = useTripStore((s) => s.acknowledgeDeviation);
  const setLatestLocation = useTripStore((s) => s.setLatestLocation);

  useEffect(() => {
    void initializeSession(tripIdParam);
  }, [initializeSession, tripIdParam]);

  useEffect(() => {
    void NetInfo.fetch().then((state) => {
      setIsOnline(
        Boolean(state.isConnected && state.isInternetReachable !== false),
      );
    });
    const unsubscribe = NetInfo.addEventListener((state) => {
      setIsOnline(
        Boolean(state.isConnected && state.isInternetReachable !== false),
      );
    });
    return () => unsubscribe();
  }, [setIsOnline]);

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', () => {
      setTimeout(() => {
        listRef.current?.scrollToEnd({ animated: true });
      }, 60);
    });
    return () => {
      showSub.remove();
    };
  }, []);

  useEffect(() => {
    if (!initialized || messages.length === 0) {
      return;
    }
    const timer = setTimeout(() => {
      listRef.current?.scrollToEnd({
        animated: initialScrolledRef.current,
      });
      initialScrolledRef.current = true;
    }, 80);
    return () => clearTimeout(timer);
  }, [initialized, messages.length, isTyping]);

  useEffect(() => {
    if (initialized && isOnline && !latestRisk && !autoRiskFetchedRef.current) {
      autoRiskFetchedRef.current = true;
      void refreshRiskIntelligence(latestLocation);
    }
  }, [initialized, isOnline, latestLocation, latestRisk, refreshRiskIntelligence]);

  useEffect(() => {
    if (!activeTrip || activeTrip.status !== 'ACTIVE') {
      return;
    }
    const timer = setInterval(() => {
      void runGuardianCheck();
    }, 30000);
    return () => clearInterval(timer);
  }, [activeTrip, runGuardianCheck]);

  useEffect(() => {
    return () => {
      abortSpeechRecognition();
    };
  }, []);

  useSpeechRecognitionEvent('start', () => {
    voiceHandledFinalRef.current = false;
    setVoiceState({
      status: 'listening',
      interimTranscript: '',
      errorMessage: null,
    });
  });

  useSpeechRecognitionEvent('result', (event) => {
    const rawTranscript = event.results?.[0]?.transcript?.trim() ?? '';
    const topTranscript = normalizeVoiceTranscript(rawTranscript);
    if (!topTranscript) {
      return;
    }

    if (!event.isFinal) {
      setVoiceState({
        status: 'listening',
        interimTranscript: topTranscript,
      });
      return;
    }

    if (voiceHandledFinalRef.current) {
      return;
    }
    voiceHandledFinalRef.current = true;
    setVoiceState({
      status: 'processing',
      interimTranscript: '',
    });
    void sendUserMessage(topTranscript, { fromVoice: true }).finally(() => {
      setVoiceState({ status: 'idle', interimTranscript: '' });
    });
  });

  useSpeechRecognitionEvent('error', (event) => {
    let friendly = 'Voice recognition stopped.';
    if (event.error === 'not-allowed') {
      friendly =
        'Microphone permission denied. Please allow microphone access or type your message.';
    } else if (event.error === 'language-not-supported') {
      friendly =
        'Offline speech recognition pack is unavailable for this language. Please download the offline language pack or type.';
    } else if (event.error === 'network') {
      friendly =
        'Offline speech pack could not process without network. Cloud fallback is disabled—please type your message.';
    } else if (event.error === 'no-speech' || event.error === 'speech-timeout') {
      friendly = 'No speech detected. Tap the microphone or orb and try again.';
    } else if (event.error === 'aborted') {
      setVoiceState({ status: 'idle', interimTranscript: '' });
      return;
    }

    setVoiceState({
      status: 'error',
      interimTranscript: '',
      errorMessage: friendly,
    });
  });

  useSpeechRecognitionEvent('end', () => {
    if (!voiceHandledFinalRef.current) {
      setVoiceState({
        status: 'idle',
        interimTranscript: '',
      });
    }
  });

  const handleSend = useCallback(async () => {
    const trimmed = inputText.trim();
    if (!trimmed) {
      return;
    }
    setInputText('');
    await sendUserMessage(trimmed);
  }, [inputText, sendUserMessage]);

  const handleMicPress = useCallback(async () => {
    if (voice.status === 'listening') {
      setVoiceState({ status: 'processing' });
      stopSpeechRecognition();
      return;
    }

    if (voice.isSpeaking) {
      await stopSpeakingNow();
    }

    const check = await checkOfflineVoiceInputAvailability('en-IN');
    if (!check.available) {
      setVoiceState({
        status:
          check.reason === 'not-supported' ||
          check.reason === 'android-version-too-old'
            ? 'unavailable'
            : 'error',
        errorMessage: check.message,
        missingOfflinePackLocale: check.missingLocale ?? null,
      });
      return;
    }

    setVoiceState({
      status: 'listening',
      interimTranscript: '',
      errorMessage: null,
      missingOfflinePackLocale: null,
    });
    try {
      startOnDeviceSpeechRecognition(check.locale);
    } catch {
      setVoiceState({
        status: 'error',
        interimTranscript: '',
        errorMessage:
          'Failed to start on-device speech recognition. Please type your message instead.',
      });
    }
  }, [voice.status, voice.isSpeaking, setVoiceState, stopSpeakingNow]);

  const handleDownloadOfflinePack = useCallback(async () => {
    const locale = voice.missingOfflinePackLocale || 'en-US';
    try {
      const res = await triggerOfflineLanguagePackDownload(locale);
      setVoiceState({
        errorMessage: res.message,
        missingOfflinePackLocale: null,
      });
    } catch {
      setVoiceState({
        errorMessage:
          'Could not trigger Android offline speech model download. You can download it in Android Settings -> System -> Languages -> On-device speech recognition.',
      });
    }
  }, [voice.missingOfflinePackLocale, setVoiceState]);

  const postActionOutcome = useCallback(
    async (text: string, isUrgent = false) => {
      await appendSystemOrBotMessage(
        {
          id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sender: 'system',
          text,
          timestamp: new Date().toISOString(),
          speakable: !useBotStore.getState().voice.isMuted,
          isUrgentAlert: isUrgent,
        },
        !useBotStore.getState().voice.isMuted,
      );
    },
    [appendSystemOrBotMessage],
  );

  const handleScanRiskArea = useCallback(async () => {
    const resolvedLoc = await resolveBestAvailableLocation(latestLocation);
    if (resolvedLoc && !latestLocation) {
      setLatestLocation(resolvedLoc);
    }
    await refreshRiskIntelligence(resolvedLoc);
  }, [latestLocation, refreshRiskIntelligence, setLatestLocation]);

  const handleActionButton = useCallback(
    async (button: BotActionButton) => {
      const currentTripId = tripIdParam ?? activeTrip?.id ?? null;

      switch (button.actionType) {
        case 'DIAL_EMERGENCY_112': {
          const outcome = await openDialer('112', 'Emergency 112');
          await postActionOutcome(outcome.message, true);
          return;
        }

        case 'TRIGGER_EMERGENCY_API': {
          Alert.alert(
            'Confirm NoctOwl SOS Alert',
            'Send an emergency alert to your NoctOwl emergency contacts now?',
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Send SOS',
                style: 'destructive',
                onPress: () => {
                  void (async () => {
                    const loc = await resolveBestAvailableLocation(
                      latestLocation,
                    );
                    const outcome = await executeServerEmergencyAlert(
                      currentTripId,
                      loc,
                      isOnline,
                    );
                    if (outcome.notificationId) {
                      setLastEmergencyNotificationId(outcome.notificationId);
                    }
                    await postActionOutcome(outcome.message, true);
                  })();
                },
              },
            ],
          );
          return;
        }

        case 'CONFIRM_SHARE_SMS':
        case 'SMS_GUARDIAN': {
          if (!button.contactPhone || !button.contactName) {
            return;
          }
          const contact = {
            name: button.contactName,
            phone: button.contactPhone,
          };
          const loc = await resolveBestAvailableLocation(latestLocation);
          const coordSummary = loc
            ? `${loc.lat.toFixed(5)}, ${loc.lon.toFixed(5)}`
            : 'GPS coordinates unavailable';

          Alert.alert(
            'Confirm Location SMS',
            `Prepare an SMS to ${contact.name} (${contact.phone}) containing: ${coordSummary}?`,
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Prepare SMS',
                onPress: () => {
                  void (async () => {
                    const outcome = await openOfflineSmsComposer(
                      contact,
                      loc,
                      currentTripId,
                    );
                    await postActionOutcome(outcome.message, false);
                  })();
                },
              },
            ],
          );
          return;
        }

        case 'CONFIRM_SHARE_SYSTEM': {
          const loc = await resolveBestAvailableLocation(latestLocation);
          const coordSummary = loc
            ? `${loc.lat.toFixed(5)}, ${loc.lon.toFixed(5)}`
            : 'GPS unavailable';
          Alert.alert(
            'Confirm Share Location',
            `Open device share sheet with your safety message (${coordSummary})?`,
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Share',
                onPress: () => {
                  void (async () => {
                    const outcome = await shareLocationWithDeviceSheet(
                      loc,
                      currentTripId,
                    );
                    await postActionOutcome(outcome.message, false);
                  })();
                },
              },
            ],
          );
          return;
        }

        case 'CALL_GUARDIAN': {
          if (!button.contactPhone || !button.contactName) {
            return;
          }
          const outcome = await openDialer(
            button.contactPhone,
            button.contactName,
          );
          await postActionOutcome(outcome.message, false);
          return;
        }

        case 'OPEN_CONTACTS': {
          navigation.navigate('Contacts');
          return;
        }

        case 'OPEN_LIVE_MAP': {
          const targetId = tripIdParam ?? activeTrip?.id;
          if (targetId) {
            navigation.navigate('LiveMap', { tripId: targetId });
          } else {
            navigation.navigate('TripList');
          }
          return;
        }

        case 'START_TRIP': {
          const tripState = useTripStore.getState();
          const loc = await resolveBestAvailableLocation(latestLocation);
          const outcome = await startJourneyFromBot({
            activeTrip: tripState.activeTrip,
            trips: tripState.trips,
            location: loc,
            isOnline,
          });
          if (outcome.trip) {
            tripState.setActiveTrip(outcome.trip);
          }
          await postActionOutcome(outcome.message, false);
          return;
        }

        case 'CHECK_ETA': {
          if (!currentTripId || !isOnline) {
            await postActionOutcome(
              !isOnline
                ? 'Cannot refresh live route ETA while offline.'
                : 'No active trip found to check ETA.',
              false,
            );
            return;
          }
          try {
            const eta = await getTripEta(currentTripId);
            const tripState = useTripStore.getState();
            const snap = buildJourneySnapshot({
              activeTrip: tripState.activeTrip,
              trips: tripState.trips,
              latestLocation: tripState.latestLocation,
              trailCount: tripState.trail.length,
              safeZones: tripState.safeZones,
              activeDeviation: tripState.activeDeviation,
            });
            await postActionOutcome(
              formatEtaText(
                snap,
                eta,
                useBotStore.getState().context.preferredLanguage === 'hinglish',
              ),
              false,
            );
          } catch {
            await postActionOutcome(
              'Could not fetch live route ETA from the server right now.',
              false,
            );
          }
          return;
        }

        case 'CHECK_WEATHER': {
          const loc = await resolveBestAvailableLocation(latestLocation);
          const weather = await fetchCurrentWeatherForLocation(loc, isOnline);
          if (!weather.ok) {
            await postActionOutcome(weather.message, false);
            return;
          }
          const rain =
            weather.rainProbabilityNext3h !== null
              ? ` Rain chance (3h): ${weather.rainProbabilityNext3h}%.`
              : '';
          await postActionOutcome(
            `Weather: ${weather.temperatureC}°C, ${weather.conditionLabel}, wind ${weather.windKmh} km/h.${rain} ${weather.safetyNote}`,
            false,
          );
          return;
        }

        case 'CHECK_RISK': {
          await sendUserMessage('Is this area safe?');
          return;
        }

        case 'FIND_ESCAPE_PLACES': {
          await sendUserMessage('Find nearest safe place');
          return;
        }

        case 'ROUTE_TO_ESCAPE': {
          if (
            typeof button.targetLat !== 'number' ||
            typeof button.targetLon !== 'number' ||
            !button.targetName
          ) {
            return;
          }
          if (currentTripId && isOnline) {
            const routed = await routeActiveTripToEscapePlace(currentTripId, {
              id: button.id,
              name: button.targetName,
              category: 'staffed_public',
              lat: button.targetLat,
              lon: button.targetLon,
              distanceMeters: 0,
              reason: 'User-selected verified escape stop',
            });
            await postActionOutcome(routed.message, false);
          } else {
            await postActionOutcome(
              `Destination coordinates for ${button.targetName}: ${button.targetLat.toFixed(5)}, ${button.targetLon.toFixed(5)}.`,
              false,
            );
          }
          return;
        }

        case 'TOGGLE_SILENT_GUARDIAN': {
          await toggleSilentGuardian();
          return;
        }

        case 'GUARDIAN_CHECKIN_OK': {
          await markGuardianCheckInSafe();
          return;
        }

        case 'APPLY_PLANNED_TRIP': {
          const resultMsg = await applyPlannedTripFromDraft();
          await postActionOutcome(resultMsg, false);
          return;
        }

        case 'REPLAN_RETURN': {
          await sendUserMessage('Plan a return trip');
          return;
        }

        case 'TOGGLE_TWIN_LEARNING': {
          await toggleTwinLearning();
          return;
        }

        case 'RUN_SIMULATION': {
          await runSimulationScenario(
            button.simulationScenario ?? 'NETWORK_LOSS',
          );
          return;
        }

        case 'CLEAR_SAFETY_MEMORY': {
          Alert.alert(
            'Clear Safety History',
            'Delete saved bot chat history and learned safety preferences from this device?',
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Clear All',
                style: 'destructive',
                onPress: () => {
                  void clearAllSafetyHistory();
                },
              },
            ],
          );
          return;
        }

        case 'MARK_SAFE': {
          acknowledgeDeviation();
          await sendUserMessage('I am safe, it is a traffic diversion');
          return;
        }

        case 'MARK_UNSAFE': {
          acknowledgeDeviation();
          await sendUserMessage('No, I feel unsafe');
          return;
        }

        default:
          return;
      }
    },
    [
      tripIdParam,
      activeTrip,
      latestLocation,
      isOnline,
      postActionOutcome,
      navigation,
      acknowledgeDeviation,
      sendUserMessage,
      setLastEmergencyNotificationId,
      toggleSilentGuardian,
      toggleTwinLearning,
      runSimulationScenario,
      applyPlannedTripFromDraft,
      markGuardianCheckInSafe,
      clearAllSafetyHistory,
    ],
  );

  const isUrgentState = Boolean(
    activeDeviation ||
      guardian.pendingCheckInId ||
      lastEmergencyNotificationId,
  );
  const aiVisualState = resolveAiVisualState({
    voiceStatus: voice.status,
    isTyping,
    isSpeaking: voice.isSpeaking,
    isUrgent: isUrgentState,
  });

  const isStarterOnly =
    messages.length <= 1 && messages[0]?.id === 'msg-welcome';

  const statusLine = activeTrip?.status === 'ACTIVE'
    ? `${isOnline ? 'Online' : 'Offline'} • Active Trip`
    : safetyMemory.silentGuardianEnabled
      ? `${isOnline ? 'Online' : 'Offline'} • Guardian ON`
      : `${isOnline ? 'Online' : 'Offline'} • Local AI Ready`;

  const renderMessage = ({ item }: { item: BotMessage }): React.JSX.Element => {
    const isUser = item.sender === 'user';
    const isSystem = item.sender === 'system';
    const intentBadge = formatIntentBadge(item.intent);

    return (
      <View
        style={[
          styles.messageRow,
          isUser ? styles.messageRowUser : styles.messageRowBot,
        ]}
      >
        {!isUser ? (
          <View style={styles.avatarWrap}>
            <BotAvatar
              size={30}
              isSpeaking={voice.isSpeaking}
              isAlert={item.isUrgentAlert}
            />
          </View>
        ) : null}

        <View
          style={[
            styles.bubble,
            isUser
              ? styles.userBubble
              : item.isSimulation
                ? styles.simulationBubble
                : isSystem
                  ? styles.systemBubble
                  : item.isUrgentAlert
                    ? styles.alertBubble
                    : styles.botBubble,
          ]}
        >
          {item.isSimulation ? (
            <View style={styles.simBanner}>
              <Text style={styles.simBannerText}>
                SIMULATION MODE • NO REAL ALERTS SENT
              </Text>
            </View>
          ) : null}
          <View style={styles.bubbleHeaderRow}>
            <View style={styles.bubbleRoleWrap}>
              <View
                style={[
                  styles.bubbleRoleDot,
                  {
                    backgroundColor: isUser
                      ? '#E0F2FE'
                      : item.isUrgentAlert
                        ? BOT_THEME.crimson
                        : isSystem
                          ? BOT_THEME.indigo
                          : BOT_THEME.cyan,
                  },
                ]}
              />
              <Text
                style={[
                  styles.bubbleRoleText,
                  isUser && { color: '#DBEAFE' },
                ]}
              >
                {isUser ? 'YOU' : isSystem ? 'ACTION' : 'NOCTOWL AI'}
              </Text>
            </View>

            {!isUser && intentBadge ? (
              <View
                style={[
                  styles.intentChip,
                  item.isUrgentAlert ? styles.intentChipUrgent : null,
                ]}
              >
                <Text
                  style={[
                    styles.intentChipText,
                    item.isUrgentAlert ? styles.intentChipTextUrgent : null,
                  ]}
                >
                  {intentBadge}
                </Text>
              </View>
            ) : null}
          </View>

          <Text style={isUser ? styles.userText : styles.botText}>
            {item.text}
          </Text>

          {item.actionButtons && item.actionButtons.length > 0 ? (
            <View style={styles.actionButtonsWrap}>
              {item.actionButtons.map((btn) => (
                <Pressable
                  key={btn.id}
                  style={({ pressed }) => [
                    styles.inlineButton,
                    btn.variant === 'danger'
                      ? styles.inlineButtonDanger
                      : btn.variant === 'warning'
                        ? styles.inlineButtonWarning
                        : btn.variant === 'primary'
                          ? styles.inlineButtonPrimary
                          : styles.inlineButtonSecondary,
                    pressed ? styles.pressedFade : null,
                  ]}
                  onPress={() => void handleActionButton(btn)}
                  accessibilityRole="button"
                >
                  <Text
                    style={[
                      styles.inlineButtonText,
                      btn.variant === 'primary'
                        ? styles.inlineButtonTextDark
                        : styles.inlineButtonTextLight,
                    ]}
                  >
                    {btn.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          <Text style={styles.timestamp}>{formatTimestamp(item.timestamp)}</Text>
        </View>
      </View>
    );
  };

  if (!initialized) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={BOT_THEME.cyan} />
        <Text style={styles.loadingText}>Starting NoctOwl AI...</Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={0}
    >
      {/* Compact Single Chat-First Header with Embedded Compact AI Orb */}
      <View
        style={[
          styles.topBar,
          { paddingTop: Math.max(10, topInset + 4) },
        ]}
      >
        <View style={styles.topBarLeft}>
          <Pressable
            onPress={() => {
              if (navigation.canGoBack()) {
                navigation.goBack();
              } else {
                navigation.navigate('TripList');
              }
            }}
            style={styles.backBtn}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Text style={styles.backBtnText}>{'<'}</Text>
          </Pressable>

          <SafetyAiOrb
            aiState={aiVisualState}
            iconOnly
            hasActiveTrip={Boolean(activeTrip && activeTrip.status === 'ACTIVE')}
            silentGuardianEnabled={safetyMemory.silentGuardianEnabled}
            onPressOrb={() => void handleMicPress()}
          />

          <View style={styles.brandBlock}>
            <Text style={styles.brandTitle} numberOfLines={1}>
              NoctOwl AI
            </Text>
            <Text style={styles.brandStatus} numberOfLines={1}>
              {statusLine}
            </Text>
          </View>
        </View>

        <View style={styles.topBarRight}>
          <Pressable
            style={[
              styles.toolsBtn,
              toolsOpen || isUrgentState ? styles.toolsBtnActive : null,
            ]}
            onPress={() => setToolsOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Open Safety Tools sheet"
          >
            <View
              style={[
                styles.toolsDot,
                {
                  backgroundColor: isUrgentState
                    ? BOT_THEME.crimson
                    : safetyMemory.silentGuardianEnabled
                      ? BOT_THEME.emerald
                      : BOT_THEME.cyan,
                },
              ]}
            />
            <Text style={styles.toolsBtnText}>Tools</Text>
          </Pressable>

          <Pressable
            style={[
              styles.topControlBtn,
              voice.isMuted ? styles.topControlMuted : null,
            ]}
            onPress={() => void toggleMute()}
            accessibilityRole="button"
            accessibilityLabel={
              voice.isMuted ? 'Unmute voice output' : 'Mute voice output'
            }
          >
            <Text style={styles.topControlText}>
              {voice.isMuted ? 'Muted' : 'Audio'}
            </Text>
          </Pressable>

          <Pressable
            style={styles.sosTopBtn}
            onPress={() => void openDialer('112', 'Emergency 112')}
            accessibilityRole="button"
            accessibilityLabel="Call 112 emergency immediately"
          >
            <Text style={styles.sosTopBtnText}>112</Text>
          </Pressable>
        </View>
      </View>

      {/* Expandable AI Orb Spotlight ONLY during active listening/thinking/speaking/urgent */}
      {aiVisualState !== 'idle' ? (
        <SafetyAiOrb
          aiState={aiVisualState}
          interimTranscript={voice.interimTranscript}
          compact
          hasActiveTrip={Boolean(activeTrip && activeTrip.status === 'ACTIVE')}
          silentGuardianEnabled={safetyMemory.silentGuardianEnabled}
          onPressOrb={() => void handleMicPress()}
        />
      ) : null}

      {/* Active TTS Interruption Banner */}
      {voice.isSpeaking ? (
        <View style={styles.speakingBanner}>
          <Text style={styles.speakingText}>
            Speaking response aloud...
          </Text>
          <Pressable
            style={styles.stopSpeakBtn}
            onPress={() => void stopSpeakingNow()}
            accessibilityRole="button"
          >
            <Text style={styles.stopSpeakBtnText}>Interrupt</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Error / Offline Language Pack Banner */}
      {voice.errorMessage || lastError ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>
            {voice.errorMessage || lastError}
          </Text>
          <View style={styles.errorActions}>
            {voice.missingOfflinePackLocale ? (
              <Pressable
                style={styles.downloadPackBtn}
                onPress={() => void handleDownloadOfflinePack()}
              >
                <Text style={styles.downloadPackBtnText}>
                  Download Offline Voice Pack
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              style={styles.dismissBtn}
              onPress={() => {
                clearError();
                setVoiceState({
                  errorMessage: null,
                  missingOfflinePackLocale: null,
                  status: 'idle',
                });
              }}
            >
              <Text style={styles.dismissBtnText}>Dismiss</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Primary Chat-First Conversation History */}
      <FlatList
        ref={listRef}
        data={messages}
        keyExtractor={(item) => item.id}
        renderItem={renderMessage}
        style={styles.chatList}
        contentContainerStyle={styles.chatContent}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>Night Safety Companion</Text>
            <Text style={styles.emptySubtitle}>
              Ask about route safety, risk score, safe stops, or tap a starter
              below.
            </Text>
          </View>
        }
        ListFooterComponent={
          <View>
            {isStarterOnly ? (
              <View style={styles.starterCard}>
                <Text style={styles.starterHeading}>SUGGESTED PROMPTS</Text>
                <View style={styles.starterPillsWrap}>
                  {SUGGESTED_STARTERS.map((prompt) => (
                    <Pressable
                      key={prompt}
                      style={styles.starterPill}
                      onPress={() => void sendUserMessage(prompt)}
                      accessibilityRole="button"
                    >
                      <Text style={styles.starterPillText}>{prompt}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}

            {isTyping ? (
              <View style={styles.typingRow}>
                <ActivityIndicator size="small" color={BOT_THEME.cyan} />
                <Text style={styles.typingText}>
                  NoctOwl AI is thinking...
                </Text>
              </View>
            ) : null}
          </View>
        }
      />

      {/* Voice Listening Waveform & Interim Transcript */}
      {voice.status === 'listening' || voice.status === 'processing' ? (
        <VoiceWaveformBar
          status={voice.status}
          interimTranscript={voice.interimTranscript}
          onCancel={() => {
            abortSpeechRecognition();
            setVoiceState({ status: 'idle', interimTranscript: '' });
          }}
        />
      ) : null}

      {/* Quick Action Strip */}
      <View style={styles.quickActionsContainer}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.quickActionsScroll}
          keyboardShouldPersistTaps="handled"
        >
          {QUICK_ACTIONS.map((qa) => (
            <Pressable
              key={qa.id}
              style={({ pressed }) => [
                styles.quickChip,
                qa.variant === 'danger'
                  ? styles.quickChipDanger
                  : qa.variant === 'warning'
                    ? styles.quickChipWarning
                    : styles.quickChipPrimary,
                pressed ? styles.pressedFade : null,
              ]}
              onPress={() => void sendUserMessage(qa.prompt)}
              accessibilityRole="button"
            >
              <Text style={styles.quickChipText}>{qa.label}</Text>
            </Pressable>
          ))}
          <Pressable
            style={styles.quickChipReset}
            onPress={() => void resetSession()}
            accessibilityRole="button"
          >
            <Text style={styles.quickChipResetText}>Clear</Text>
          </Pressable>
        </ScrollView>
      </View>

      {/* Fixed Bottom Voice + Message Composer */}
      <View
        style={[
          styles.inputBar,
          { paddingBottom: Math.max(10, bottomInset + 6) },
        ]}
      >
        <Pressable
          style={[
            styles.micOrbBtn,
            voice.status === 'listening' ? styles.micOrbBtnActive : null,
          ]}
          onPress={() => void handleMicPress()}
          accessibilityRole="button"
          accessibilityLabel={
            voice.status === 'listening'
              ? 'Stop voice input'
              : 'Start offline voice input'
          }
        >
          <View style={styles.micGlyphWrap}>
            <View
              style={[
                styles.micCapsule,
                voice.status === 'listening' ? styles.micGlyphActive : null,
              ]}
            />
            <View
              style={[
                styles.micBase,
                voice.status === 'listening' ? styles.micGlyphActive : null,
              ]}
            />
          </View>
        </Pressable>

        <TextInput
          style={styles.input}
          placeholder="Message NoctOwl AI (EN / Hinglish)..."
          placeholderTextColor={BOT_THEME.textMuted}
          value={inputText}
          onChangeText={(next) => {
            if (voice.isSpeaking && next.length > inputText.length) {
              void stopSpeakingNow();
            }
            setInputText(next);
          }}
          onSubmitEditing={() => void handleSend()}
          returnKeyType="send"
          multiline={false}
          accessibilityLabel="Message input"
        />

        <Pressable
          style={[
            styles.sendButton,
            !inputText.trim() ? styles.sendButtonDisabled : null,
          ]}
          onPress={() => void handleSend()}
          disabled={!inputText.trim()}
          accessibilityRole="button"
          accessibilityLabel="Send message"
        >
          <Text
            style={[
              styles.sendButtonText,
              !inputText.trim() ? styles.sendButtonTextDisabled : null,
            ]}
          >
            Send
          </Text>
        </Pressable>
      </View>

      {/* Expandable Safety Tools Bottom Sheet Modal */}
      <Modal
        visible={toolsOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setToolsOpen(false)}
      >
        <View style={styles.sheetOverlay}>
          <Pressable
            style={styles.sheetBackdrop}
            onPress={() => setToolsOpen(false)}
            accessibilityRole="button"
            accessibilityLabel="Close Safety Tools backdrop"
          />
          <View
            style={[
              styles.sheetContainer,
              { paddingBottom: Math.max(16, bottomInset + 10) },
            ]}
          >
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeaderRow}>
              <View>
                <Text style={styles.sheetTitle}>Safety Tools & Telemetry</Text>
                <Text style={styles.sheetSubtitle}>
                  Guardian controls, escape stops, SOS & Risk Engine
                </Text>
              </View>
              <Pressable
                style={styles.sheetCloseBtn}
                onPress={() => setToolsOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="Close Safety Tools"
              >
                <Text style={styles.sheetCloseText}>Close</Text>
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.sheetScrollContent}
            >
              <JourneyStatusSection
                activeTrip={activeTrip}
                latestLocation={latestLocation}
                isOnline={isOnline}
                silentGuardianEnabled={safetyMemory.silentGuardianEnabled}
                checkInIntervalMinutes={safetyMemory.checkInIntervalMinutes}
                contactsCount={contacts.length}
                pendingCheckIn={Boolean(guardian.pendingCheckInId)}
                onOpenTripAction={() => {
                  setToolsOpen(false);
                  void sendUserMessage(
                    activeTrip?.status === 'ACTIVE'
                      ? 'What is my trip status?'
                      : 'Start my night trip',
                  );
                }}
              />

              <SafetyCommandDeck
                hasActiveTrip={Boolean(
                  activeTrip && activeTrip.status === 'ACTIVE',
                )}
                silentGuardianEnabled={safetyMemory.silentGuardianEnabled}
                checkInIntervalMinutes={safetyMemory.checkInIntervalMinutes}
                pendingCheckIn={Boolean(guardian.pendingCheckInId)}
                isOnline={isOnline}
                latestLocation={latestLocation}
                latestRisk={latestRisk}
                isCheckingRisk={isCheckingRisk}
                hasActiveSosNotification={Boolean(lastEmergencyNotificationId)}
                twinLearningEnabled={safetyMemory.learningEnabled !== false}
                onJourneyGuardian={() => {
                  setToolsOpen(false);
                  void sendUserMessage(
                    activeTrip?.status === 'ACTIVE'
                      ? 'What is my trip status?'
                      : 'Start my night trip',
                  );
                }}
                onToggleSilentGuardian={() => void toggleSilentGuardian()}
                onCheckInSafe={() => void markGuardianCheckInSafe()}
                onEscapePlanner={() => {
                  setToolsOpen(false);
                  void sendUserMessage('Find nearest safe place');
                }}
                onTriggerSos={() => {
                  setToolsOpen(false);
                  void sendUserMessage('Emergency SOS');
                }}
                onAckSos={() => {
                  setToolsOpen(false);
                  void cancelEmergencyAlert().then((msg) =>
                    postActionOutcome(msg, false),
                  );
                }}
                onScanRisk={() => void handleScanRiskArea()}
                onExplainRisk={() => {
                  setToolsOpen(false);
                  void sendUserMessage('Is this area safe?');
                }}
                onPlanJourney={() => {
                  setToolsOpen(false);
                  void sendUserMessage('Plan a safe night trip by cab');
                }}
                onInspectTwin={() => {
                  setToolsOpen(false);
                  void sendUserMessage('Show my safety twin patterns');
                }}
                onRunSimulation={() => {
                  setToolsOpen(false);
                  void sendUserMessage('Simulate network loss');
                }}
                onOpenNightMap={() => {
                  setToolsOpen(false);
                  navigation.navigate('NightIntelligenceMap', {
                    initialLat: latestLocation?.lat,
                    initialLon: latestLocation?.lon,
                  });
                }}
              />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BOT_THEME.bgDeep,
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: BOT_THEME.bgDeep,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  loadingText: {
    color: BOT_THEME.textSecondary,
    fontSize: 15,
    fontWeight: '600',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingBottom: 9,
    backgroundColor: BOT_THEME.bgSurface,
    borderBottomWidth: 1,
    borderBottomColor: BOT_THEME.borderSubtle,
    gap: 6,
  },
  topBarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: BOT_THEME.bgCard,
    borderWidth: 1,
    borderColor: BOT_THEME.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backBtnText: {
    color: BOT_THEME.textPrimary,
    fontSize: 16,
    fontWeight: '800',
  },
  brandBlock: {
    flex: 1,
    minWidth: 0,
  },
  brandTitle: {
    color: BOT_THEME.textPrimary,
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  brandStatus: {
    color: BOT_THEME.cyan,
    fontSize: 11,
    fontWeight: '600',
    marginTop: 1,
  },
  topBarRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  toolsBtn: {
    height: 34,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: BOT_THEME.borderCyan,
    backgroundColor: BOT_THEME.bgCard,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  toolsBtnActive: {
    borderColor: BOT_THEME.cyan,
    backgroundColor: BOT_THEME.bgCardElevated,
  },
  toolsDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  toolsBtnText: {
    color: BOT_THEME.textPrimary,
    fontSize: 11,
    fontWeight: '800',
  },
  topControlBtn: {
    height: 34,
    paddingHorizontal: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: BOT_THEME.borderBlue,
    backgroundColor: BOT_THEME.bgCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topControlMuted: {
    borderColor: BOT_THEME.borderAmber,
    backgroundColor: 'rgba(245, 158, 11, 0.14)',
  },
  topControlText: {
    color: BOT_THEME.textSecondary,
    fontSize: 11,
    fontWeight: '700',
  },
  sosTopBtn: {
    height: 34,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: BOT_THEME.crimson,
    borderWidth: 1,
    borderColor: '#FCA5A5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sosTopBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  speakingBanner: {
    marginHorizontal: 12,
    marginTop: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: BOT_THEME.borderCyan,
    backgroundColor: '#ECFEFF',
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  speakingText: {
    color: '#0E7490',
    fontSize: 12,
    fontWeight: '700',
  },
  stopSpeakBtn: {
    backgroundColor: BOT_THEME.cyan,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  stopSpeakBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '900',
  },
  errorBanner: {
    marginHorizontal: 12,
    marginTop: 6,
    borderRadius: 12,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: BOT_THEME.borderDanger,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 8,
  },
  errorText: {
    color: '#991B1B',
    fontSize: 12,
    lineHeight: 17,
  },
  errorActions: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
  downloadPackBtn: {
    backgroundColor: BOT_THEME.cyan,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  downloadPackBtnText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 11,
  },
  dismissBtn: {
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  dismissBtnText: {
    color: '#B91C1C',
    fontWeight: '700',
    fontSize: 11,
  },
  chatList: {
    flex: 1,
  },
  chatContent: {
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 14,
    flexGrow: 1,
  },
  starterCard: {
    marginTop: 4,
    marginLeft: 38,
    padding: 12,
    borderRadius: 14,
    backgroundColor: BOT_THEME.bgCard,
    borderWidth: 1,
    borderColor: BOT_THEME.borderViolet,
    gap: 8,
  },
  starterHeading: {
    color: BOT_THEME.textMuted,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  starterPillsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  starterPill: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: BOT_THEME.borderCyan,
    backgroundColor: BOT_THEME.bgCardElevated,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  starterPillText: {
    color: BOT_THEME.textPrimary,
    fontSize: 12,
    fontWeight: '600',
  },
  messageRow: {
    flexDirection: 'row',
    marginBottom: 11,
    alignItems: 'flex-end',
  },
  messageRowBot: {
    justifyContent: 'flex-start',
  },
  messageRowUser: {
    justifyContent: 'flex-end',
  },
  avatarWrap: {
    marginRight: 8,
    marginBottom: 4,
  },
  bubble: {
    maxWidth: '84%',
    borderRadius: 16,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderWidth: 1,
  },
  botBubble: {
    backgroundColor: BOT_THEME.bgCard,
    borderColor: BOT_THEME.borderBlue,
    borderLeftWidth: 3,
    borderLeftColor: BOT_THEME.cyan,
    borderBottomLeftRadius: 5,
  },
  alertBubble: {
    backgroundColor: '#FEF2F2',
    borderColor: BOT_THEME.borderDanger,
    borderLeftWidth: 3,
    borderLeftColor: BOT_THEME.crimson,
    borderBottomLeftRadius: 5,
  },
  systemBubble: {
    backgroundColor: '#EFF6FF',
    borderColor: BOT_THEME.borderViolet,
    borderLeftWidth: 3,
    borderLeftColor: BOT_THEME.indigo,
    borderBottomLeftRadius: 5,
  },
  userBubble: {
    backgroundColor: '#2563EB',
    borderColor: '#1D4ED8',
    borderBottomRightRadius: 5,
  },
  simulationBubble: {
    backgroundColor: '#FFFBEB',
    borderColor: BOT_THEME.borderAmber,
    borderLeftWidth: 3,
    borderLeftColor: BOT_THEME.amber,
    borderBottomLeftRadius: 5,
  },
  simBanner: {
    backgroundColor: '#FEF3C7',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginBottom: 6,
    alignSelf: 'flex-start',
  },
  simBannerText: {
    color: '#92400E',
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.7,
  },
  bubbleHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 5,
  },
  bubbleRoleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  bubbleRoleDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  bubbleRoleText: {
    color: BOT_THEME.textMuted,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  intentChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(129, 140, 248, 0.35)',
    backgroundColor: 'rgba(99, 102, 241, 0.14)',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
  },
  intentChipUrgent: {
    borderColor: BOT_THEME.borderDanger,
    backgroundColor: '#FEE2E2',
  },
  intentChipText: {
    color: '#4338CA',
    fontSize: 8.5,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  intentChipTextUrgent: {
    color: '#B91C1C',
  },
  botText: {
    color: BOT_THEME.textPrimary,
    fontSize: 14,
    lineHeight: 20,
  },
  userText: {
    color: '#FFFFFF',
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
  },
  timestamp: {
    color: BOT_THEME.textMuted,
    fontSize: 10,
    marginTop: 6,
    alignSelf: 'flex-end',
  },
  actionButtonsWrap: {
    marginTop: 10,
    gap: 7,
  },
  inlineButton: {
    minHeight: 42,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  inlineButtonPrimary: {
    backgroundColor: BOT_THEME.cyan,
    borderColor: '#67E8F9',
  },
  inlineButtonDanger: {
    backgroundColor: '#DC2626',
    borderColor: '#FCA5A5',
  },
  inlineButtonWarning: {
    backgroundColor: '#B45309',
    borderColor: BOT_THEME.amber,
  },
  inlineButtonSecondary: {
    backgroundColor: BOT_THEME.bgDeep,
    borderColor: BOT_THEME.borderBlue,
  },
  inlineButtonText: {
    fontSize: 13,
    fontWeight: '800',
  },
  inlineButtonTextDark: {
    color: '#FFFFFF',
  },
  inlineButtonTextLight: {
    color: BOT_THEME.textPrimary,
  },
  pressedFade: {
    opacity: 0.82,
  },
  typingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  typingText: {
    color: '#4338CA',
    fontSize: 12,
    fontStyle: 'italic',
    fontWeight: '600',
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 22,
  },
  emptyTitle: {
    color: BOT_THEME.textPrimary,
    fontSize: 15,
    fontWeight: '800',
    marginBottom: 6,
  },
  emptySubtitle: {
    color: BOT_THEME.textMuted,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  quickActionsContainer: {
    borderTopWidth: 1,
    borderTopColor: BOT_THEME.borderSubtle,
    backgroundColor: BOT_THEME.bgSurface,
    paddingVertical: 7,
  },
  quickActionsScroll: {
    paddingHorizontal: 12,
    gap: 7,
  },
  quickChip: {
    minHeight: 34,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    justifyContent: 'center',
    borderWidth: 1,
  },
  quickChipDanger: {
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
    borderColor: BOT_THEME.borderDanger,
  },
  quickChipWarning: {
    backgroundColor: 'rgba(245, 158, 11, 0.14)',
    borderColor: BOT_THEME.borderAmber,
  },
  quickChipPrimary: {
    backgroundColor: BOT_THEME.bgCard,
    borderColor: BOT_THEME.borderCyan,
  },
  quickChipText: {
    color: BOT_THEME.textPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  quickChipReset: {
    minHeight: 34,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    justifyContent: 'center',
    backgroundColor: BOT_THEME.bgSurface,
    borderWidth: 1,
    borderColor: BOT_THEME.borderSubtle,
  },
  quickChipResetText: {
    color: BOT_THEME.textMuted,
    fontSize: 11,
    fontWeight: '700',
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: BOT_THEME.borderBlue,
    backgroundColor: BOT_THEME.bgSurface,
  },
  micOrbBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#ECFEFF',
    borderWidth: 1.5,
    borderColor: BOT_THEME.cyan,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micOrbBtnActive: {
    backgroundColor: '#DC2626',
    borderColor: '#FECACA',
  },
  micGlyphWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  micCapsule: {
    width: 9,
    height: 14,
    borderRadius: 4.5,
    borderWidth: 2,
    borderColor: BOT_THEME.cyan,
  },
  micBase: {
    width: 12,
    height: 2,
    borderRadius: 1,
    backgroundColor: BOT_THEME.cyan,
  },
  micGlyphActive: {
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
  },
  input: {
    flex: 1,
    minHeight: 42,
    maxHeight: 92,
    backgroundColor: BOT_THEME.bgInput,
    color: BOT_THEME.textPrimary,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: BOT_THEME.borderBlue,
    paddingHorizontal: 15,
    paddingVertical: 9,
    fontSize: 14,
  },
  sendButton: {
    minWidth: 60,
    height: 42,
    borderRadius: 21,
    backgroundColor: BOT_THEME.cyan,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  sendButtonDisabled: {
    backgroundColor: BOT_THEME.bgCardElevated,
    borderWidth: 1,
    borderColor: BOT_THEME.borderSubtle,
  },
  sendButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  sendButtonTextDisabled: {
    color: BOT_THEME.textMuted,
  },
  sheetOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheetBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(2, 6, 18, 0.78)',
  },
  sheetContainer: {
    maxHeight: '82%',
    backgroundColor: BOT_THEME.bgSurface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: BOT_THEME.borderCyan,
    paddingTop: 10,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: BOT_THEME.borderBlue,
    marginBottom: 10,
  },
  sheetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: BOT_THEME.borderSubtle,
  },
  sheetTitle: {
    color: BOT_THEME.textPrimary,
    fontSize: 16,
    fontWeight: '800',
  },
  sheetSubtitle: {
    color: BOT_THEME.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  sheetCloseBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: BOT_THEME.bgCard,
    borderWidth: 1,
    borderColor: BOT_THEME.borderSubtle,
  },
  sheetCloseText: {
    color: BOT_THEME.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  sheetScrollContent: {
    paddingTop: 10,
    paddingBottom: 10,
  },
});
