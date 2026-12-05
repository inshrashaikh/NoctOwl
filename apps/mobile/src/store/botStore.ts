import { create } from 'zustand';
import { EmergencyContactItem, listContacts } from '../api/auth';
import {
  acknowledgeEmergencyNotification,
  calculateTripRoute,
  createTrip,
  getTripEta,
  updateTripDestination,
} from '../api/trips';
import {
  buildDeviationPrompt,
  createInitialContext,
  generateBotResponse,
} from '../bot/conversationEngine';
import { analyzeVoiceDistressTranscript } from '../bot/distressIntelligence';
import { findVerifiedEscapePlaces } from '../bot/escapePlanner';
import { buildJourneySnapshot, formatEtaText } from '../bot/journeyAssistant';
import {
  createInitialGuardianState,
  evaluateJourneyGuardian,
  type GuardianState,
} from '../bot/journeyGuardian';
import {
  fetchExplainableRiskIntelligence,
  MISSING_DATA_EPISTEMIC_NOTICE,
  type RiskIntelligenceResult,
} from '../bot/riskIntelligence';
import {
  applyDynamicReplan,
  buildJourneyPlan,
  geocodePlaceNominatim,
  parseJourneyPrompt,
} from '../bot/journeyPlanner';
import { analyzeTwinPattern } from '../bot/personalSafetyTwin';
import {
  clearSafetyMemory,
  DEFAULT_SAFETY_MEMORY,
  loadSafetyMemory,
  recordTwinObservation,
  saveSafetyMemory,
  setTwinLearningEnabled,
  type SafetyMemoryState,
} from '../bot/safetyMemory';
import {
  runSafetySimulation,
  type SimulationScenario,
} from '../bot/safetySimulator';
import type {
  BotActionButton,
  BotMessage,
  ConversationContext,
  RouteDeviationEvent,
  VoiceState,
} from '../bot/types';
import { speakBotText, stopBotSpeech } from '../bot/voiceService';
import { fetchCurrentWeatherForLocation } from '../bot/weatherService';
import {
  clearBotMessagesLocally,
  getCachedContactsLocally,
  listBotMessagesLocally,
  saveBotMessageLocally,
  cacheContactsLocally,
} from '../db/queue';
import { useTripStore, type MapLocationPoint } from './tripStore';

const SESSION_ID = 'current-session';

function createMessageId(): string {
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface BotStoreState {
  sessionId: string;
  messages: BotMessage[];
  context: ConversationContext;
  contacts: EmergencyContactItem[];
  isTyping: boolean;
  isOnline: boolean;
  initialized: boolean;
  lastError: string | null;
  voice: VoiceState;
  notifiedDeviationIds: string[];
  safetyMemory: SafetyMemoryState;
  guardian: GuardianState;
  lastEmergencyNotificationId: string | null;
  latestRisk: RiskIntelligenceResult | null;
  isCheckingRisk: boolean;

  initializeSession: (tripId?: string | null) => Promise<void>;
  refreshContacts: () => Promise<void>;
  refreshRiskIntelligence: (
    location?: MapLocationPoint | null,
  ) => Promise<RiskIntelligenceResult>;
  setIsOnline: (online: boolean) => void;
  sendUserMessage: (text: string, options?: { fromVoice?: boolean }) => Promise<void>;
  appendSystemOrBotMessage: (msg: BotMessage, autoSpeak?: boolean) => Promise<void>;
  notifyRouteDeviation: (deviation: RouteDeviationEvent) => Promise<void>;
  notifyGeofenceExit: (zoneName: string) => Promise<void>;
  runGuardianCheck: () => Promise<void>;
  toggleSilentGuardian: () => Promise<void>;
  toggleTwinLearning: () => Promise<void>;
  runSimulationScenario: (scenario: SimulationScenario) => Promise<void>;
  applyPlannedTripFromDraft: () => Promise<string>;
  markGuardianCheckInSafe: () => Promise<void>;
  clearAllSafetyHistory: () => Promise<void>;
  setLastEmergencyNotificationId: (id: string | null) => void;
  cancelEmergencyAlert: () => Promise<string>;
  toggleMute: () => Promise<void>;
  stopSpeakingNow: () => Promise<void>;
  setVoiceState: (patch: Partial<VoiceState>) => void;
  clearError: () => void;
  resetSession: () => Promise<void>;
}

const DEFAULT_VOICE_STATE: VoiceState = {
  status: 'idle',
  interimTranscript: '',
  errorMessage: null,
  missingOfflinePackLocale: null,
  isSpeaking: false,
  isMuted: false,
};

function buildWelcomeMessage(): BotMessage {
  return {
    id: 'msg-welcome',
    sender: 'bot',
    text:
      "Hi, I'm NoctOwl Bot, your offline passenger safety companion. Even without internet, I can help you check route concerns, share GPS coordinates, contact a trusted guardian, or open emergency calling. How are you doing right now?",
    timestamp: new Date().toISOString(),
    intent: 'GENERAL_CONVERSATION',
    speakable: false,
  };
}

export const useBotStore = create<BotStoreState>((set, get) => ({
  sessionId: SESSION_ID,
  messages: [],
  context: createInitialContext(SESSION_ID, null),
  contacts: [],
  isTyping: false,
  isOnline: false,
  initialized: false,
  lastError: null,
  voice: DEFAULT_VOICE_STATE,
  notifiedDeviationIds: [],
  safetyMemory: DEFAULT_SAFETY_MEMORY,
  guardian: createInitialGuardianState(false, 10),
  lastEmergencyNotificationId: null,
  latestRisk: null,
  isCheckingRisk: false,

  initializeSession: async (tripId?: string | null) => {
    const tripState = useTripStore.getState();
    const activeTrip = tripState.activeTrip;

    if (!get().initialized) {
      let restored: BotMessage[] = [];
      try {
        const rows = await listBotMessagesLocally(SESSION_ID, 100);
        restored = rows.map((row) => {
          let parsedMeta: {
            actionPrompt?: BotMessage['actionPrompt'];
            actionButtons?: BotActionButton[];
            confidence?: number;
            isUrgentAlert?: boolean;
            isSimulation?: boolean;
          } = {};
          if (row.metadata) {
            try {
              parsedMeta = JSON.parse(row.metadata) as typeof parsedMeta;
            } catch {
              parsedMeta = {};
            }
          }
          return {
            id: row.id,
            sender: row.sender,
            text: row.text,
            timestamp: row.createdAt,
            intent: (row.intent as BotMessage['intent']) ?? undefined,
            confidence: parsedMeta.confidence,
            actionPrompt: parsedMeta.actionPrompt,
            actionButtons: parsedMeta.actionButtons,
            isUrgentAlert: parsedMeta.isUrgentAlert,
            isSimulation: parsedMeta.isSimulation,
            speakable: false,
          };
        });
      } catch {
        restored = [];
      }

      const initialMessages =
        restored.length > 0 ? restored : [buildWelcomeMessage()];

      const loadedMemory = await loadSafetyMemory().catch(
        () => DEFAULT_SAFETY_MEMORY,
      );
      const syncedMemory = activeTrip
        ? await recordTwinObservation({
            memory: loadedMemory,
            trip: activeTrip,
            locations: tripState.trail,
          }).catch(() => loadedMemory)
        : loadedMemory;

      set({
        messages: initialMessages,
        context: {
          ...createInitialContext(SESSION_ID, activeTrip),
          preferredLanguage: syncedMemory.preferredLanguage,
        },
        safetyMemory: syncedMemory,
        guardian: createInitialGuardianState(
          syncedMemory.silentGuardianEnabled,
          syncedMemory.checkInIntervalMinutes,
        ),
        initialized: true,
      });
    } else if (tripId !== undefined) {
      set((state) => ({
        context: {
          ...state.context,
          tripId: tripId ?? activeTrip?.id ?? state.context.tripId,
          tripStatus: activeTrip?.status ?? state.context.tripStatus,
        },
      }));
    }

    await get().refreshContacts();

    // If an unacknowledged deviation is already active for the current trip, surface it now.
    const targetTripId = tripId ?? activeTrip?.id ?? null;
    const currentDeviation = useTripStore.getState().activeDeviation;
    if (
      currentDeviation &&
      !currentDeviation.acknowledged &&
      (!targetTripId || currentDeviation.tripId === targetTripId)
    ) {
      await get().notifyRouteDeviation(currentDeviation);
    }
  },

  refreshContacts: async () => {
    try {
      const cached = await getCachedContactsLocally();
      if (cached.length > 0) {
        set({ contacts: cached });
      }
    } catch {
      // Ignore SQLite read errors during early test/boot
    }

    if (!get().isOnline) {
      return;
    }

    try {
      const fresh = await listContacts();
      set({ contacts: fresh });
      await cacheContactsLocally(fresh);
    } catch {
      // Retain cached contacts offline
    }
  },

  refreshRiskIntelligence: async (location?: MapLocationPoint | null) => {
    const tripState = useTripStore.getState();
    const targetLocation =
      location !== undefined ? location : tripState.latestLocation;
    const isHinglish = get().context.preferredLanguage === 'hinglish';
    set({ isCheckingRisk: true });
    try {
      const riskInfo = await fetchExplainableRiskIntelligence(
        targetLocation,
        get().isOnline,
        isHinglish,
      );
      set({ latestRisk: riskInfo, isCheckingRisk: false });
      return riskInfo;
    } catch {
      const fallback: RiskIntelligenceResult = {
        ok: false,
        reason: 'fetch-failed',
        verifiedFacts: [],
        unknowns: ['City Risk Engine unreachable during check.'],
        epistemicNotice: MISSING_DATA_EPISTEMIC_NOTICE,
        message: isHinglish
          ? 'City Risk Engine abhi reachable nahi hai.'
          : 'Could not reach the City Risk Engine right now.',
      };
      set({ latestRisk: fallback, isCheckingRisk: false });
      return fallback;
    }
  },

  setIsOnline: (isOnline) => set({ isOnline }),

  sendUserMessage: async (rawText: string, options?: { fromVoice?: boolean }) => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      return;
    }

    const distressSignal = options?.fromVoice
      ? analyzeVoiceDistressTranscript(trimmed)
      : null;

    const userMsg: BotMessage = {
      id: createMessageId(),
      sender: 'user',
      text: trimmed,
      timestamp: new Date().toISOString(),
    };

    set((state) => ({
      messages: [...state.messages, userMsg],
      isTyping: true,
      lastError: null,
    }));

    void saveBotMessageLocally({
      id: userMsg.id,
      sessionId: get().sessionId,
      tripId: get().context.tripId,
      sender: 'user',
      text: userMsg.text,
      intent: null,
      metadata: null,
      createdAt: userMsg.timestamp,
    }).catch(() => undefined);

    try {
      if (get().voice.isSpeaking) {
        await stopBotSpeech();
        set((s) => ({ voice: { ...s.voice, isSpeaking: false } }));
      }

      const tripState = useTripStore.getState();
      const response = generateBotResponse(trimmed, get().context, {
        activeTrip: tripState.activeTrip,
        trips: tripState.trips,
        latestLocation: tripState.latestLocation,
        trailCount: tripState.trail.length,
        trail: tripState.trail,
        safeZones: tripState.safeZones,
        contacts: get().contacts,
        activeDeviation: tripState.activeDeviation,
        isOnline: get().isOnline,
        safetyMemory: get().safetyMemory,
      });

      const elevatedFromDistress = Boolean(
        distressSignal?.detected && distressSignal.level === 'high',
      );
      if (elevatedFromDistress && !response.isUrgentAlert) {
        response.isUrgentAlert = true;
      }

      if (response.shouldStopVoice) {
        await stopBotSpeech();
        set((state) => ({
          voice: { ...state.voice, isSpeaking: false, isMuted: true },
        }));
      }

      const botMsg: BotMessage = {
        id: createMessageId(),
        sender: 'bot',
        text: response.text,
        timestamp: new Date().toISOString(),
        intent: response.intent,
        confidence: response.confidence,
        actionPrompt: response.actionPrompt,
        actionButtons: response.actionButtons,
        speakable: response.speakable,
        isUrgentAlert: response.isUrgentAlert,
        isSimulation: response.isSimulation,
      };

      set((state) => ({
        messages: [...state.messages, botMsg],
        context: response.nextContext,
        isTyping: false,
      }));

      if (
        response.nextContext.preferredLanguage &&
        response.nextContext.preferredLanguage !== get().safetyMemory.preferredLanguage
      ) {
        const updatedMem = await saveSafetyMemory({
          ...get().safetyMemory,
          preferredLanguage: response.nextContext.preferredLanguage,
        }).catch(() => get().safetyMemory);
        set({ safetyMemory: updatedMem });
      }

      void saveBotMessageLocally({
        id: botMsg.id,
        sessionId: get().sessionId,
        tripId: response.nextContext.tripId,
        sender: 'bot',
        text: botMsg.text,
        intent: botMsg.intent ?? null,
        metadata: JSON.stringify({
          confidence: botMsg.confidence,
          actionPrompt: botMsg.actionPrompt,
          actionButtons: botMsg.actionButtons,
          isUrgentAlert: botMsg.isUrgentAlert,
          isSimulation: botMsg.isSimulation,
        }),
        createdAt: botMsg.timestamp,
      }).catch(() => undefined);

      if (response.speakable && !get().voice.isMuted && !response.shouldStopVoice) {
        void speakBotText(response.text, {
          onStart: () =>
            set((s) => ({ voice: { ...s.voice, isSpeaking: true } })),
          onDone: () =>
            set((s) => ({ voice: { ...s.voice, isSpeaking: false } })),
          onStopped: () =>
            set((s) => ({ voice: { ...s.voice, isSpeaking: false } })),
          onError: () =>
            set((s) => ({ voice: { ...s.voice, isSpeaking: false } })),
        });
      }

      if (response.asyncEnrichment === 'FETCH_WEATHER') {
        const weather = await fetchCurrentWeatherForLocation(
          tripState.latestLocation,
          get().isOnline,
        );
        const followUp = weather.ok
          ? generateBotResponse(trimmed, get().context, {
              activeTrip: tripState.activeTrip,
              trips: tripState.trips,
              latestLocation: tripState.latestLocation,
              trailCount: tripState.trail.length,
              safeZones: tripState.safeZones,
              contacts: get().contacts,
              activeDeviation: tripState.activeDeviation,
              isOnline: get().isOnline,
              weather,
              safetyMemory: get().safetyMemory,
            })
          : null;
        await get().appendSystemOrBotMessage(
          {
            id: createMessageId(),
            sender: 'bot',
            text: followUp ? followUp.text : weather.ok ? '' : weather.message,
            timestamp: new Date().toISOString(),
            intent: 'WEATHER_QUERY',
            speakable: true,
          },
          !get().voice.isMuted,
        );
      } else if (
        response.asyncEnrichment === 'FETCH_ETA' &&
        tripState.activeTrip
      ) {
        try {
          const liveEta = await getTripEta(tripState.activeTrip.id);
          const snap = buildJourneySnapshot({
            activeTrip: tripState.activeTrip,
            trips: tripState.trips,
            latestLocation: tripState.latestLocation,
            trailCount: tripState.trail.length,
            safeZones: tripState.safeZones,
            activeDeviation: tripState.activeDeviation,
          });
          const isHinglish = get().context.preferredLanguage === 'hinglish';
          await get().appendSystemOrBotMessage(
            {
              id: createMessageId(),
              sender: 'bot',
              text: formatEtaText(snap, liveEta, isHinglish),
              timestamp: new Date().toISOString(),
              intent: 'DESTINATION_ETA',
              speakable: true,
            },
            !get().voice.isMuted,
          );
        } catch {
          // Straight-line offline estimate was already shown
        }
      } else if (response.asyncEnrichment === 'FETCH_RISK') {
        const riskInfo = await fetchExplainableRiskIntelligence(
          tripState.latestLocation,
          get().isOnline,
          get().context.preferredLanguage === 'hinglish',
          { safeZones: tripState.safeZones },
        );
        set({ latestRisk: riskInfo });
        const followUp = generateBotResponse(trimmed, get().context, {
          activeTrip: tripState.activeTrip,
          trips: tripState.trips,
          latestLocation: tripState.latestLocation,
          trailCount: tripState.trail.length,
          trail: tripState.trail,
          safeZones: tripState.safeZones,
          contacts: get().contacts,
          activeDeviation: tripState.activeDeviation,
          isOnline: get().isOnline,
          riskInfo,
          safetyMemory: get().safetyMemory,
        });
        await get().appendSystemOrBotMessage(
          {
            id: createMessageId(),
            sender: 'bot',
            text: followUp.text,
            timestamp: new Date().toISOString(),
            intent: 'RISK_INTELLIGENCE',
            speakable: true,
          },
          !get().voice.isMuted,
        );
      } else if (response.asyncEnrichment === 'PLAN_JOURNEY_ASYNC') {
        const isHinglish = get().context.preferredLanguage === 'hinglish';
        const parsed = parseJourneyPrompt(trimmed);
        const geocodedDest = parsed.destinationQuery
          ? await geocodePlaceNominatim(
              parsed.destinationQuery,
              tripState.latestLocation,
              get().isOnline,
            ).catch(() => null)
          : null;
        const geocodedStop = parsed.stopQuery
          ? await geocodePlaceNominatim(
              parsed.stopQuery,
              tripState.latestLocation,
              get().isOnline,
            ).catch(() => null)
          : null;
        const escapeLookup =
          get().isOnline && tripState.latestLocation
            ? await findVerifiedEscapePlaces(
                tripState.latestLocation,
                true,
              ).catch(() => null)
            : null;
        const safeHavens =
          escapeLookup && escapeLookup.ok ? escapeLookup.places : [];

        const journeyPlan = buildJourneyPlan({
          promptText: trimmed,
          latestLocation: tripState.latestLocation,
          activeTrip: tripState.activeTrip,
          safetyMemory: get().safetyMemory,
          geocodedDest,
          geocodedStop,
          safeHavens,
          isOnline: get().isOnline,
          isHinglish,
          contactsCount: get().contacts.length,
        });

        const twinSnapshot = analyzeTwinPattern({
          memory: get().safetyMemory,
          latestLocation: tripState.latestLocation,
          trail: tripState.trail,
          isHinglish,
        });

        if (get().safetyMemory.learningEnabled !== false) {
          const observedMem = await recordTwinObservation({
            memory: get().safetyMemory,
            preferredMode: journeyPlan.draft.mode,
            departureHour: new Date().getHours(),
          }).catch(() => get().safetyMemory);
          set({ safetyMemory: observedMem });
        }

        const followUp = generateBotResponse(trimmed, get().context, {
          activeTrip: tripState.activeTrip,
          trips: tripState.trips,
          latestLocation: tripState.latestLocation,
          trailCount: tripState.trail.length,
          trail: tripState.trail,
          safeZones: tripState.safeZones,
          contacts: get().contacts,
          activeDeviation: tripState.activeDeviation,
          isOnline: get().isOnline,
          journeyPlan,
          twinAnalysis: twinSnapshot,
          safetyMemory: get().safetyMemory,
        });

        set({ context: followUp.nextContext });
        await get().appendSystemOrBotMessage(
          {
            id: createMessageId(),
            sender: 'bot',
            text:
              twinSnapshot.recommendation &&
              twinSnapshot.baselineStatus !== 'learning_paused'
                ? `${followUp.text} Twin tip: ${twinSnapshot.recommendation}`
                : followUp.text,
            timestamp: new Date().toISOString(),
            intent: 'PLAN_JOURNEY',
            actionButtons: followUp.actionButtons,
            speakable: true,
          },
          !get().voice.isMuted,
        );
      } else if (response.asyncEnrichment === 'REPLAN_JOURNEY_ASYNC') {
        const isHinglish = get().context.preferredLanguage === 'hinglish';
        const parsed = parseJourneyPrompt(trimmed);
        const geocodedDest = parsed.destinationQuery
          ? await geocodePlaceNominatim(
              parsed.destinationQuery,
              tripState.latestLocation,
              get().isOnline,
            ).catch(() => null)
          : null;
        const geocodedStop = parsed.stopQuery
          ? await geocodePlaceNominatim(
              parsed.stopQuery,
              tripState.latestLocation,
              get().isOnline,
            ).catch(() => null)
          : null;

        let replanOutcome = applyDynamicReplan({
          existingDraft: get().context.journeyDraft ?? null,
          promptText: trimmed,
          latestLocation: tripState.latestLocation,
          activeTrip: tripState.activeTrip,
          safetyMemory: get().safetyMemory,
          geocodedDest,
          geocodedStop,
          isOnline: get().isOnline,
          isHinglish,
        });

        if (
          get().isOnline &&
          tripState.activeTrip &&
          (tripState.activeTrip.status === 'ACTIVE' ||
            tripState.activeTrip.status === 'PLANNED') &&
          replanOutcome.draft.destinationLat !== null &&
          replanOutcome.draft.destinationLon !== null
        ) {
          try {
            const updatedTrip = await updateTripDestination(
              tripState.activeTrip.id,
              replanOutcome.draft.destinationLat,
              replanOutcome.draft.destinationLon,
            );
            useTripStore.getState().setActiveTrip(updatedTrip);
            const routeRes = await calculateTripRoute(updatedTrip.id);
            replanOutcome = {
              ...replanOutcome,
              summaryText: `${replanOutcome.summaryText} Live Valhalla route recalculated (${routeRes.distanceKm.toFixed(2)} km, ~${routeRes.etaMinutes} min).`,
            };
          } catch {
            // Preserve local replanned draft when Valhalla or route API is unreachable
          }
        }

        const followUp = generateBotResponse(trimmed, get().context, {
          activeTrip: useTripStore.getState().activeTrip,
          trips: tripState.trips,
          latestLocation: tripState.latestLocation,
          trailCount: tripState.trail.length,
          trail: tripState.trail,
          safeZones: tripState.safeZones,
          contacts: get().contacts,
          activeDeviation: tripState.activeDeviation,
          isOnline: get().isOnline,
          replanOutcome,
          safetyMemory: get().safetyMemory,
        });

        set({ context: followUp.nextContext });
        await get().appendSystemOrBotMessage(
          {
            id: createMessageId(),
            sender: 'bot',
            text: followUp.text,
            timestamp: new Date().toISOString(),
            intent: 'REPLAN_JOURNEY',
            actionButtons: followUp.actionButtons,
            speakable: true,
          },
          !get().voice.isMuted,
        );
      } else if (response.asyncEnrichment === 'FETCH_ESCAPE') {
        const escapeResult = await findVerifiedEscapePlaces(
          tripState.latestLocation,
          get().isOnline,
        );
        const followUp = generateBotResponse(trimmed, get().context, {
          activeTrip: tripState.activeTrip,
          trips: tripState.trips,
          latestLocation: tripState.latestLocation,
          trailCount: tripState.trail.length,
          safeZones: tripState.safeZones,
          contacts: get().contacts,
          activeDeviation: tripState.activeDeviation,
          isOnline: get().isOnline,
          escapeResult,
          safetyMemory: get().safetyMemory,
        });
        await get().appendSystemOrBotMessage(
          {
            id: createMessageId(),
            sender: 'bot',
            text: followUp.text,
            timestamp: new Date().toISOString(),
            intent: 'ESCAPE_PLANNER',
            actionButtons: followUp.actionButtons,
            isUrgentAlert: followUp.isUrgentAlert,
            speakable: true,
          },
          !get().voice.isMuted,
        );
      }
    } catch {
      set({
        isTyping: false,
        lastError: 'Unable to process message locally. Emergency 112 remains available.',
      });
    }
  },

  appendSystemOrBotMessage: async (msg: BotMessage, autoSpeak = false) => {
    set((state) => ({
      messages: [...state.messages, msg],
    }));

    void saveBotMessageLocally({
      id: msg.id,
      sessionId: get().sessionId,
      tripId: get().context.tripId,
      sender: msg.sender,
      text: msg.text,
      intent: msg.intent ?? null,
      metadata: JSON.stringify({
        confidence: msg.confidence,
        actionPrompt: msg.actionPrompt,
        actionButtons: msg.actionButtons,
        isUrgentAlert: msg.isUrgentAlert,
      }),
      createdAt: msg.timestamp,
    }).catch(() => undefined);

    if (autoSpeak && !get().voice.isMuted) {
      await speakBotText(msg.text, {
        onStart: () =>
          set((s) => ({ voice: { ...s.voice, isSpeaking: true } })),
        onDone: () =>
          set((s) => ({ voice: { ...s.voice, isSpeaking: false } })),
        onStopped: () =>
          set((s) => ({ voice: { ...s.voice, isSpeaking: false } })),
        onError: () =>
          set((s) => ({ voice: { ...s.voice, isSpeaking: false } })),
      });
    }
  },

  notifyRouteDeviation: async (deviation: RouteDeviationEvent) => {
    if (get().notifiedDeviationIds.includes(deviation.id)) {
      return;
    }

    const prompt = buildDeviationPrompt(deviation, get().context);
    const botMsg: BotMessage = {
      id: createMessageId(),
      sender: 'bot',
      text: prompt.text,
      timestamp: deviation.detectedAt,
      intent: prompt.intent,
      confidence: prompt.confidence,
      actionPrompt: prompt.actionPrompt,
      actionButtons: prompt.actionButtons,
      speakable: true,
      isUrgentAlert: true,
    };

    set((state) => ({
      notifiedDeviationIds: [...state.notifiedDeviationIds, deviation.id],
      context: prompt.nextContext,
    }));

    await get().appendSystemOrBotMessage(botMsg, true);
  },

  notifyGeofenceExit: async (zoneName: string) => {
    const botMsg: BotMessage = {
      id: createMessageId(),
      sender: 'bot',
      text: `You just exited your "${zoneName}" safe zone. Are you feeling safe right now?`,
      timestamp: new Date().toISOString(),
      intent: 'ROUTE_DEVIATION',
      actionPrompt: 'DEVIATION_CHECK',
      actionButtons: [
        {
          id: `btn-geo-safe-${Date.now()}`,
          label: "I'm Safe",
          variant: 'secondary',
          actionType: 'MARK_SAFE',
        },
        {
          id: `btn-geo-unsafe-${Date.now()}`,
          label: 'I Feel Unsafe',
          variant: 'danger',
          actionType: 'MARK_UNSAFE',
        },
      ],
      speakable: true,
      isUrgentAlert: true,
    };

    set((state) => ({
      context: {
        ...state.context,
        pendingQuestion: 'SAFETY_CHECK',
      },
    }));

    await get().appendSystemOrBotMessage(botMsg, true);
  },

  runGuardianCheck: async () => {
    const tripState = useTripStore.getState();
    const nowMs = Date.now();
    const evaluation = evaluateJourneyGuardian({
      activeTrip: tripState.activeTrip,
      trail: tripState.trail,
      activeDeviation: tripState.activeDeviation,
      guardian: get().guardian,
      nowMs,
    });

    if (!evaluation.alertType || !evaluation.message) {
      return;
    }

    const checkId = `chk-${nowMs}`;
    set((state) => ({
      guardian: {
        ...state.guardian,
        pendingCheckInId: checkId,
        lastProlongedStopAlertAtMs:
          evaluation.alertType === 'PROLONGED_STOP'
            ? nowMs
            : state.guardian.lastProlongedStopAlertAtMs,
        silentCountdownEndsAtMs: evaluation.shouldStartSilentCountdown
          ? nowMs + 30 * 1000
          : null,
      },
      context: {
        ...state.context,
        pendingQuestion: 'SAFETY_CHECK',
      },
    }));

    await get().appendSystemOrBotMessage(
      {
        id: createMessageId(),
        sender: 'bot',
        text: evaluation.message,
        timestamp: new Date(nowMs).toISOString(),
        intent: 'SILENT_GUARDIAN',
        actionButtons: [
          {
            id: `btn-g-safe-${nowMs}`,
            label: "I'm Safe (Check In)",
            variant: 'secondary',
            actionType: 'GUARDIAN_CHECKIN_OK',
          },
          {
            id: `btn-g-unsafe-${nowMs}`,
            label: 'Need Help',
            variant: 'danger',
            actionType: 'MARK_UNSAFE',
          },
        ],
        speakable: true,
        isUrgentAlert: true,
      },
      true,
    );
  },

  toggleSilentGuardian: async () => {
    const nextEnabled = !get().safetyMemory.silentGuardianEnabled;
    const updated = await saveSafetyMemory({
      ...get().safetyMemory,
      silentGuardianEnabled: nextEnabled,
    }).catch(() => ({
      ...get().safetyMemory,
      silentGuardianEnabled: nextEnabled,
    }));

    set((state) => ({
      safetyMemory: updated,
      guardian: {
        ...state.guardian,
        silentGuardianEnabled: nextEnabled,
        silentCountdownEndsAtMs: nextEnabled
          ? state.guardian.silentCountdownEndsAtMs
          : null,
      },
    }));

    await get().appendSystemOrBotMessage(
      {
        id: createMessageId(),
        sender: 'system',
        text: nextEnabled
          ? `Silent Guardian enabled (check-in every ${updated.checkInIntervalMinutes} min, with a 30s cancel window before escalation).`
          : 'Silent Guardian turned off.',
        timestamp: new Date().toISOString(),
        speakable: false,
      },
      false,
    );
  },

  toggleTwinLearning: async () => {
    const nextLearning = get().safetyMemory.learningEnabled === false;
    const updated = await setTwinLearningEnabled(
      get().safetyMemory,
      nextLearning,
    ).catch(() => ({
      ...get().safetyMemory,
      learningEnabled: nextLearning,
    }));
    set({ safetyMemory: updated });
    await get().appendSystemOrBotMessage(
      {
        id: createMessageId(),
        sender: 'system',
        text: nextLearning
          ? 'Personal Safety Twin pattern learning resumed locally.'
          : 'Personal Safety Twin learning paused. Existing history can still be cleared anytime.',
        intent: 'PERSONAL_TWIN',
        timestamp: new Date().toISOString(),
        speakable: false,
      },
      false,
    );
  },

  runSimulationScenario: async (scenario: SimulationScenario) => {
    const tripState = useTripStore.getState();
    const sim = runSafetySimulation({
      scenario,
      activeTrip: tripState.activeTrip,
      latestLocation: tripState.latestLocation,
      contacts: get().contacts,
      guardian: get().guardian,
      safetyMemory: get().safetyMemory,
      isHinglish: get().context.preferredLanguage === 'hinglish',
    });

    await get().appendSystemOrBotMessage(
      {
        id: createMessageId(),
        sender: 'bot',
        text: `${sim.headline}\n${sim.steps.join(' ')}\n(${sim.contingencySummary})`,
        timestamp: new Date().toISOString(),
        intent: 'WHAT_IF_SIMULATION',
        isSimulation: true,
        speakable: false,
      },
      false,
    );
  },

  applyPlannedTripFromDraft: async () => {
    const draft = get().context.journeyDraft;
    if (!draft) {
      return 'No journey draft is active yet. Ask me to plan a journey first.';
    }
    if (!get().isOnline) {
      return 'Offline: cannot create a server trip without internet, but your offline SOS, SMS, and Guardian plan remain ready.';
    }
    try {
      const created = await createTrip({
        title: draft.destinationLabel
          ? `Trip to ${draft.destinationLabel.slice(0, 40)}`
          : 'Planned Night Journey',
        ...(draft.originLat !== null ? { startLat: draft.originLat } : {}),
        ...(draft.originLon !== null ? { startLon: draft.originLon } : {}),
        ...(draft.destinationLat !== null
          ? { endLat: draft.destinationLat }
          : {}),
        ...(draft.destinationLon !== null
          ? { endLon: draft.destinationLon }
          : {}),
      });
      useTripStore.getState().setActiveTrip(created);
      if (
        created.startLat !== null &&
        created.startLon !== null &&
        created.endLat !== null &&
        created.endLon !== null
      ) {
        const routeInfo = await calculateTripRoute(created.id).catch(() => null);
        if (routeInfo) {
          return `Planned trip "${created.title}" created and Valhalla route calculated (~${routeInfo.distanceKm.toFixed(2)} km, ${routeInfo.etaMinutes} min).`;
        }
      }
      return `Planned trip "${created.title}" saved on server.`;
    } catch {
      return 'Could not save planned trip to the server right now.';
    }
  },

  markGuardianCheckInSafe: async () => {
    const nowMs = Date.now();
    const updatedMem = await saveSafetyMemory({
      ...get().safetyMemory,
      completedCheckIns: get().safetyMemory.completedCheckIns + 1,
    }).catch(() => get().safetyMemory);

    set((state) => ({
      safetyMemory: updatedMem,
      guardian: {
        ...state.guardian,
        lastCheckInAtMs: nowMs,
        pendingCheckInId: null,
        silentCountdownEndsAtMs: null,
      },
      context: {
        ...state.context,
        pendingQuestion: 'NONE',
        safetyEscalationLevel: 'normal',
      },
    }));

    await get().appendSystemOrBotMessage(
      {
        id: createMessageId(),
        sender: 'system',
        text: 'Check-in confirmed. Journey Guardian remains active.',
        timestamp: new Date(nowMs).toISOString(),
        speakable: false,
      },
      false,
    );
  },

  clearAllSafetyHistory: async () => {
    const freshMem = await clearSafetyMemory().catch(
      () => DEFAULT_SAFETY_MEMORY,
    );
    await clearBotMessagesLocally(get().sessionId).catch(() => undefined);
    set((state) => ({
      safetyMemory: freshMem,
      guardian: createInitialGuardianState(false, freshMem.checkInIntervalMinutes),
      messages: [buildWelcomeMessage()],
      context: createInitialContext(
        state.sessionId,
        useTripStore.getState().activeTrip,
      ),
    }));
  },

  setLastEmergencyNotificationId: (id) =>
    set({ lastEmergencyNotificationId: id }),

  cancelEmergencyAlert: async () => {
    const id = get().lastEmergencyNotificationId;
    if (!id) {
      return 'No queued server SOS alert is active to cancel.';
    }
    try {
      const res = await acknowledgeEmergencyNotification(id);
      set({ lastEmergencyNotificationId: null });
      return `SOS notification (${id.slice(0, 8)}) marked ${res.status}.`;
    } catch {
      return 'Could not acknowledge SOS notification on the server right now.';
    }
  },

  toggleMute: async () => {
    const nextMuted = !get().voice.isMuted;
    if (nextMuted) {
      await stopBotSpeech();
    }
    set((state) => ({
      voice: {
        ...state.voice,
        isMuted: nextMuted,
        isSpeaking: nextMuted ? false : state.voice.isSpeaking,
      },
    }));
  },

  stopSpeakingNow: async () => {
    await stopBotSpeech();
    set((state) => ({
      voice: { ...state.voice, isSpeaking: false },
    }));
  },

  setVoiceState: (patch) =>
    set((state) => ({
      voice: { ...state.voice, ...patch },
    })),

  clearError: () => set({ lastError: null }),

  resetSession: async () => {
    await stopBotSpeech();
    await clearBotMessagesLocally(get().sessionId).catch(() => undefined);
    const activeTrip = useTripStore.getState().activeTrip;
    set({
      messages: [buildWelcomeMessage()],
      context: createInitialContext(get().sessionId, activeTrip),
      isTyping: false,
      lastError: null,
      notifiedDeviationIds: [],
      voice: {
        ...get().voice,
        status: 'idle',
        interimTranscript: '',
        errorMessage: null,
        isSpeaking: false,
      },
    });
  },
}));
