import type { EmergencyContactItem } from '../api/auth';
import type { TripEtaResponse } from '../api/trips';
import type { MapLocationPoint } from '../store/tripStore';
import {
  advanceConversationContext,
  resolveFollowUp,
} from './contextManager';
import {
  formatDurationLabel,
  formatEtaText,
  type JourneySnapshot,
} from './journeyAssistant';
import {
  type JourneyPlanOutcome,
  type ReplanOutcome,
} from './journeyPlanner';
import {
  analyzeTwinPattern,
  type TwinDeviationAnalysis,
} from './personalSafetyTwin';
import {
  runSafetySimulation,
  detectSimulationScenario,
  type SafetySimulationResult,
} from './safetySimulator';
import type { EscapeSearchResult } from './escapePlanner';
import type { RiskIntelligenceResult } from './riskIntelligence';
import {
  buildSafetyMemorySummary,
  DEFAULT_SAFETY_MEMORY,
  type ActionPromptType,
  type BotActionButton,
  type BotIntent,
  type ConversationContext,
  type IntentMatchResult,
  type LanguageStyle,
  type SafetyMemoryState,
} from './types';
import type { WeatherLookupResult } from './weatherService';

export interface GeneratedReply {
  text: string;
  intent: BotIntent;
  confidence: number;
  nextContext: ConversationContext;
  actionPrompt?: ActionPromptType;
  actionButtons?: BotActionButton[];
  shouldStopVoice?: boolean;
  speakable: boolean;
  isUrgentAlert?: boolean;
  isSimulation?: boolean;
  asyncEnrichment?:
    | 'FETCH_ETA'
    | 'FETCH_WEATHER'
    | 'FETCH_RISK'
    | 'FETCH_ESCAPE'
    | 'PLAN_JOURNEY_ASYNC'
    | 'REPLAN_JOURNEY_ASYNC';
}

function pickVariant(variants: string[], context: ConversationContext): string {
  if (variants.length === 0) return '';
  const idx = ((context.lastVariantIndex ?? -1) + 1) % variants.length;
  return variants[idx];
}

export function buildEmergencyButtons(
  contacts: EmergencyContactItem[],
  isOnline: boolean,
): BotActionButton[] {
  const buttons: BotActionButton[] = [
    {
      id: 'btn-dial-112',
      label: 'Open Dialer (112)',
      variant: 'danger',
      actionType: 'DIAL_EMERGENCY_112',
    },
  ];

  if (isOnline) {
    buttons.push({
      id: 'btn-trigger-sos-api',
      label: 'Send NoctOwl SOS Alert',
      variant: 'danger',
      actionType: 'TRIGGER_EMERGENCY_API',
    });
  }

  if (contacts.length > 0) {
    const primary = contacts[0];
    buttons.push({
      id: 'btn-sms-primary',
      label: `Prepare SMS to ${primary.name}`,
      variant: 'warning',
      actionType: 'SMS_GUARDIAN',
      contactId: primary.id,
      contactName: primary.name,
      contactPhone: primary.phone,
    });
  }

  return buttons;
}

export function buildShareLocationButtons(
  contacts: EmergencyContactItem[],
): BotActionButton[] {
  const buttons: BotActionButton[] = [];

  if (contacts.length > 0) {
    const primary = contacts[0];
    buttons.push({
      id: 'btn-confirm-share-sms',
      label: `Confirm SMS to ${primary.name}`,
      variant: 'primary',
      actionType: 'CONFIRM_SHARE_SMS',
      contactId: primary.id,
      contactName: primary.name,
      contactPhone: primary.phone,
    });
  }

  buttons.push({
    id: 'btn-confirm-share-sheet',
    label: 'Share via Device Apps',
    variant: 'secondary',
    actionType: 'CONFIRM_SHARE_SYSTEM',
  });

  if (contacts.length === 0) {
    buttons.push({
      id: 'btn-open-contacts',
      label: 'Add Trusted Contact',
      variant: 'secondary',
      actionType: 'OPEN_CONTACTS',
    });
  }

  return buttons;
}

export function buildContactGuardianButtons(
  contacts: EmergencyContactItem[],
): BotActionButton[] {
  if (contacts.length === 0) {
    return [
      {
        id: 'btn-add-guardian',
        label: 'Open Contacts Screen',
        variant: 'primary',
        actionType: 'OPEN_CONTACTS',
      },
      {
        id: 'btn-dial-112-fallback',
        label: 'Open Dialer (112)',
        variant: 'danger',
        actionType: 'DIAL_EMERGENCY_112',
      },
    ];
  }

  const buttons: BotActionButton[] = [];
  for (const contact of contacts.slice(0, 2)) {
    buttons.push({
      id: `btn-call-${contact.id}`,
      label: `Call ${contact.name}`,
      variant: 'primary',
      actionType: 'CALL_GUARDIAN',
      contactId: contact.id,
      contactName: contact.name,
      contactPhone: contact.phone,
    });
    buttons.push({
      id: `btn-sms-${contact.id}`,
      label: `SMS ${contact.name}`,
      variant: 'secondary',
      actionType: 'SMS_GUARDIAN',
      contactId: contact.id,
      contactName: contact.name,
      contactPhone: contact.phone,
    });
  }
  return buttons;
}

function buildFollowUpReply(params: {
  normalized: string;
  context: ConversationContext;
  language: LanguageStyle;
  snapshot: JourneySnapshot;
  contacts: EmergencyContactItem[];
  isOnline: boolean;
  coordsText: string;
}): GeneratedReply {
  const { normalized, context, language, snapshot, contacts, isOnline, coordsText } =
    params;
  const isHinglish = language === 'hinglish';
  const resolution = resolveFollowUp(normalized, context);
  const nextContext = advanceConversationContext(context, 'FOLLOW_UP', language, {
    lastSubject: resolution.subject,
    followUpDepth: resolution.depth,
  });

  if (resolution.kind === 'WHY') {
    if (resolution.subject === 'DEVIATION' || snapshot.activeDeviation) {
      const dist = Math.round(
        snapshot.activeDeviation?.distanceMeters ??
          context.deviationDistanceMeters ??
          0,
      );
      const sourceText =
        snapshot.activeDeviation?.source === 'planned_route'
          ? 'your planned route'
          : 'the expected travel corridor';
      const text = isHinglish
        ? `Yeh alert isliye aaya kyunki aapka GPS ${dist > 0 ? `lagbhag ${dist} meter` : 'planned path se kaafi'} door (${sourceText}) record hua hai. Aksar yeh traffic diversion ya shortcut se hota hai, par verify karna safe rehta hai.`
        : `This alert triggered because recent GPS fixes moved${dist > 0 ? ` roughly ${dist} meters` : ''} away from ${sourceText}. It can happen from a traffic diversion or shortcut, which is why I ask you to confirm.`;
      return {
        text,
        intent: 'FOLLOW_UP',
        confidence: 0.86,
        nextContext,
        speakable: true,
      };
    }

    if (resolution.subject === 'WEATHER') {
      return {
        text: isHinglish
          ? 'Raat ke safar mein barish ya fog se visibility kam ho jaati hai aur braking distance badh jaata hai—isliye main real weather check karke road caution deta hoon.'
          : 'At night, rain or fog lowers visibility and increases braking distance, so checking live conditions helps you pick safer main roads and allow extra time.',
        intent: 'FOLLOW_UP',
        confidence: 0.82,
        nextContext,
        speakable: true,
      };
    }

    return {
      text: isHinglish
        ? 'Main hamesha aapke actual trip status, GPS coordinates aur safe-zone alerts ko dekh kar caution suggest karta hoon taaki aap jaldi sahi step le sakein.'
        : 'I flag safety checks based on your active trip state, GPS coordinates, and any route or safety signals you share—so you stay in control early.',
      intent: 'FOLLOW_UP',
      confidence: 0.8,
      nextContext,
      speakable: true,
    };
  }

  if (resolution.kind === 'WHAT_NEXT') {
    if (
      resolution.subject === 'HARASSMENT' ||
      resolution.subject === 'DRIVER' ||
      resolution.subject === 'UNSAFE' ||
      context.safetyEscalationLevel === 'high'
    ) {
      const primaryName = contacts[0]?.name;
      const text = isHinglish
        ? `Abhi turant yeh karein: 1) ${primaryName ? `${primaryName} ko apni location (${coordsText}) SMS ya call karein` : 'Apni live location kisi trusted contact ko bhejein'}. 2) Kisi roshni wali bheed-bhaad jagah (petrol pump, shop, police booth) ke paas rukne ko kahein. 3) Khatra lage toh seedha 112 dial karein.`
        : `Here is what to do right now: 1) ${primaryName ? `Share your coordinates (${coordsText}) or call ${primaryName}` : 'Share your live coordinates with someone you trust'}. 2) Ask to stop near a well-lit busy spot (petrol station, open shop, or checkpoint). 3) If you feel threatened, dial 112 or send NoctOwl SOS below.`;
      return {
        text,
        intent: 'FOLLOW_UP',
        confidence: 0.88,
        nextContext: {
          ...nextContext,
          safetyEscalationLevel: 'high',
        },
        actionButtons: [
          ...buildShareLocationButtons(contacts).slice(0, 1),
          ...buildEmergencyButtons(contacts, isOnline).slice(0, 2),
        ],
        speakable: true,
        isUrgentAlert: true,
      };
    }

    if (resolution.subject === 'DEVIATION') {
      return {
        text: isHinglish
          ? 'Abhi Live Map check karein, driver se politely poochein ki kya koi diversion hai, aur agar rasta sahi na lage toh turant location share ya 112 option use karein.'
          : 'Check the Live Map to see where you are relative to your route, ask the driver calmly why the road changed, and share your location if anything feels off.',
        intent: 'FOLLOW_UP',
        confidence: 0.85,
        nextContext,
        actionButtons: [
          {
            id: 'btn-followup-map',
            label: 'Open Live Map',
            variant: 'primary',
            actionType: 'OPEN_LIVE_MAP',
          },
          ...buildShareLocationButtons(contacts).slice(0, 1),
        ],
        speakable: true,
      };
    }

    if (!snapshot.hasActiveTrip) {
      return {
        text: isHinglish
          ? 'Aap abhi ek protected night trip start kar sakte hain taaki main live route deviation aur location track kar sakun, ya apne emergency contacts verify kar sakte hain.'
          : 'You can start a protected night trip now so I can monitor route deviations and location, or review your emergency contacts first.',
        intent: 'FOLLOW_UP',
        confidence: 0.82,
        nextContext,
        actionButtons: [
          {
            id: 'btn-followup-start',
            label: 'Start Night Trip',
            variant: 'primary',
            actionType: 'START_TRIP',
          },
          {
            id: 'btn-followup-contacts',
            label: 'Emergency Contacts',
            variant: 'secondary',
            actionType: 'OPEN_CONTACTS',
          },
        ],
        speakable: true,
      };
    }
  }

  // MORE_DETAILS
  if (resolution.subject === 'JOURNEY' || resolution.subject === 'ETA') {
    const tripTitle = snapshot.trip?.title || 'your current trip';
    const elapsed =
      snapshot.elapsedMinutes !== null
        ? formatDurationLabel(snapshot.elapsedMinutes)
        : 'unknown duration';
    return {
      text: isHinglish
        ? `${tripTitle} ke liye ${snapshot.trailPointCount} GPS points record hue hain (elapsed: ${elapsed}).${snapshot.nearestSafeZone ? ` Sabse kareebi safe zone "${snapshot.nearestSafeZone.name}" (${snapshot.nearestSafeZone.distanceMeters} m) hai.` : ''}`
        : `For ${tripTitle}, ${snapshot.trailPointCount} GPS points are recorded locally (elapsed: ${elapsed}).${snapshot.nearestSafeZone ? ` Nearest active safe zone is "${snapshot.nearestSafeZone.name}" (${snapshot.nearestSafeZone.distanceMeters} m away).` : ''}`,
      intent: 'FOLLOW_UP',
      confidence: 0.84,
      nextContext,
      actionButtons: [
        {
          id: 'btn-more-map',
          label: 'Open Live Map',
          variant: 'primary',
          actionType: 'OPEN_LIVE_MAP',
        },
      ],
      speakable: true,
    };
  }

  // Deeper layered safety tips on follow-up
  const detailedSafetyLayers = isHinglish
    ? [
        'Extra safety step: Apni phone screen brightness kam rakhein par phone haath mein rakhein, door lock/child-lock check karein, aur gaadi ka number kisi trusted person ko message kar dein.',
        'Agar utarna ho toh sunsaan jagah nahi balki main road par kisi khuli dukaan, hospital, ya petrol pump ke saamne hi rukwayein.',
      ]
    : [
        'Next practical step: verify the child-lock is not engaged on your door, keep a trusted friend on a voice call or live share, and note the license plate.',
        'If you decide to end the ride early, only step out at a brightly lit, staffed location—such as a 24-hour petrol station, hospital gate, or busy junction.',
      ];

  return {
    text: detailedSafetyLayers[(resolution.depth - 1) % detailedSafetyLayers.length],
    intent: 'FOLLOW_UP',
    confidence: 0.84,
    nextContext,
    speakable: true,
  };
}

export function composeBotReply(params: {
  userText: string;
  normalized: string;
  match: IntentMatchResult;
  context: ConversationContext;
  snapshot: JourneySnapshot;
  latestLocation: MapLocationPoint | null;
  contacts: EmergencyContactItem[];
  isOnline: boolean;
  liveEta?: TripEtaResponse | null;
  weather?: WeatherLookupResult | null;
  riskInfo?: RiskIntelligenceResult | null;
  escapeResult?: EscapeSearchResult | null;
  safetyMemory?: SafetyMemoryState | null;
  trail?: MapLocationPoint[];
  journeyPlan?: JourneyPlanOutcome | null;
  replanOutcome?: ReplanOutcome | null;
  twinAnalysis?: TwinDeviationAnalysis | null;
  simulationResult?: SafetySimulationResult | null;
}): GeneratedReply {
  const {
    userText,
    normalized,
    match,
    context,
    snapshot,
    latestLocation,
    contacts,
    isOnline,
    liveEta = null,
    weather = null,
    riskInfo = null,
    escapeResult = null,
    safetyMemory = DEFAULT_SAFETY_MEMORY,
    trail = [],
    journeyPlan = null,
    replanOutcome = null,
    twinAnalysis = null,
    simulationResult = null,
  } = params;

  const language: LanguageStyle =
    match.languageStyle ?? context.preferredLanguage ?? 'en';
  const isHinglish = language === 'hinglish';

  const coordsText = latestLocation
    ? `${latestLocation.lat.toFixed(5)}, ${latestLocation.lon.toFixed(5)}`
    : 'unavailable (waiting for GPS fix)';

  const baseUpdates: Partial<ConversationContext> = {
    tripId: snapshot.trip?.id ?? context.tripId,
    tripStatus: snapshot.trip?.status ?? context.tripStatus,
    hasActiveDeviation:
      Boolean(snapshot.activeDeviation) || context.hasActiveDeviation,
    deviationDistanceMeters:
      snapshot.activeDeviation?.distanceMeters ?? context.deviationDistanceMeters,
    pendingQuestion: 'NONE',
  };

  switch (match.intent) {
    case 'STOP_VOICE': {
      return {
        text: isHinglish
          ? 'Theek hai, voice output band kar diya hai. Main text mein yahin hoon.'
          : 'Voice output paused. I am still here in text mode whenever you need me.',
        intent: 'STOP_VOICE',
        confidence: match.confidence,
        nextContext: advanceConversationContext(context, 'STOP_VOICE', language, {
          ...baseUpdates,
          pendingQuestion: context.pendingQuestion,
        }),
        shouldStopVoice: true,
        speakable: false,
      };
    }

    case 'EMERGENCY': {
      const offlineNote = isOnline
        ? isHinglish
          ? 'Aap abhi NoctOwl SOS alert bhej sakte hain ya seedha 112 dial kar sakte hain.'
          : 'You can send a NoctOwl SOS alert or open your phone dialer for 112 right now.'
        : isHinglish
          ? 'Aap abhi offline hain, isliye server SOS unreachable hai—par aap turant 112 dial ya GPS coordinates ke saath offline SMS bhej sakte hain.'
          : 'You are currently offline, so online SOS servers are unreachable. You can immediately dial 112 or prepare an offline SMS with your GPS coordinates.';

      return {
        text: isHinglish
          ? `Emergency madad turant taiyaar hai. ${offlineNote} Neeche confirm karein kaunsa action lena hai.`
          : `Emergency options are ready immediately. ${offlineNote} Confirm which action you want to open.`,
        intent: 'EMERGENCY',
        confidence: match.confidence,
        nextContext: advanceConversationContext(context, 'EMERGENCY', language, {
          ...baseUpdates,
          pendingQuestion: 'ASK_EMERGENCY',
          safetyEscalationLevel: 'high',
        }),
        actionPrompt: 'CONFIRM_EMERGENCY',
        actionButtons: buildEmergencyButtons(contacts, isOnline),
        speakable: true,
        isUrgentAlert: true,
      };
    }

    case 'HARASSMENT_OR_FOLLOWING': {
      const primary = contacts[0];
      const text = isHinglish
        ? `Aap akela nahi hain—turant kisi roshni wali jagah ya open shop/crowd ke paas jaayein. Kisi sunsaan gali mein mat rukein.${primary ? ` ${primary.name} ko call karein ya GPS (${coordsText}) bhejein,` : ` Apni location (${coordsText}) share karein,`} aur zaroorat pade toh 112 dial karein.`
        : `Take immediate precautions: move toward a well-lit, populated spot such as an open shop, petrol station, or security booth—avoid isolated streets.${primary ? ` Call ${primary.name} or share your location (${coordsText}),` : ` Share your coordinates (${coordsText}),`} and dial 112 if the person stays near you.`;

      return {
        text,
        intent: 'HARASSMENT_OR_FOLLOWING',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'HARASSMENT_OR_FOLLOWING',
          language,
          {
            ...baseUpdates,
            pendingQuestion: 'ASK_SHARE_LOCATION',
            safetyEscalationLevel: 'high',
          },
        ),
        actionPrompt: 'CONFIRM_SHARE_LOCATION',
        actionButtons: [
          ...buildShareLocationButtons(contacts).slice(0, 1),
          ...buildContactGuardianButtons(contacts).slice(0, 1),
          ...buildEmergencyButtons(contacts, isOnline).slice(0, 2),
        ],
        speakable: true,
        isUrgentAlert: true,
      };
    }

    case 'FEELING_UNSAFE': {
      const contactHint =
        contacts.length > 0
          ? `Would you like to share your current location (${coordsText}) with ${contacts[0].name}?`
          : 'You can still share your location using device apps or open the 112 dialer immediately. Would you like to share your location now?';

      const prefix =
        context.turnCount > 0 && context.safetyEscalationLevel !== 'normal'
          ? isHinglish
            ? 'Main samajh raha hoon, aapki safety sabse pehle hai.'
            : "I'm sorry you're feeling this way. Let's focus on your safety."
          : pickVariant(
              isHinglish
                ? [
                    'Main aapke saath hoon. Aapki safety sabse pehle hai.',
                    'Ghabraiye mat, main yahin hoon. Chaliye turant safe step lete hain.',
                  ]
                : [
                    "I'm here with you. Your safety comes first.",
                    'Stay calm—I have your safety tools ready right here.',
                    "I'm right here with you. Let's take the safest immediate step.",
                  ],
              context,
            );

      return {
        text: `${prefix} ${contactHint}`,
        intent: 'FEELING_UNSAFE',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'FEELING_UNSAFE',
          language,
          {
            ...baseUpdates,
            pendingQuestion: 'ASK_SHARE_LOCATION',
            safetyEscalationLevel: 'high',
          },
        ),
        actionPrompt: 'CONFIRM_SHARE_LOCATION',
        actionButtons: [
          ...buildShareLocationButtons(contacts),
          {
            id: 'btn-unsafe-112',
            label: 'Open Dialer (112)',
            variant: 'danger',
            actionType: 'DIAL_EMERGENCY_112',
          },
        ],
        speakable: true,
        isUrgentAlert: true,
      };
    }

    case 'SUSPICIOUS_DRIVER': {
      const text = pickVariant(
        isHinglish
          ? [
              'Shaant rahein aur apni instinct par bharosa karein. Door ke paas baithein, gaadi ka number note karein, aur phone haath mein rakhein. Kya main aapki location ya trusted contact se connect karne mein madad karun?',
              'Agar driver ka behaviour ajeeb ya unsafe lag raha hai, toh kisi public jagah par gaadi rukwane ko kahein aur turant trusted contact ko apni coordinates bhejein.',
            ]
          : [
              'Stay calm and trust your instincts. If safe, sit near a door, note the vehicle number, and keep your phone accessible. Would you like to share your live coordinates or contact a trusted person?',
              'Keep your seatbelt ready, avoid escalating an argument with the driver, and ask to stop at a bright public spot. Should I help share your live location or call a guardian?',
            ],
        context,
      );

      return {
        text,
        intent: 'SUSPICIOUS_DRIVER',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'SUSPICIOUS_DRIVER',
          language,
          {
            ...baseUpdates,
            pendingQuestion: 'ASK_SHARE_LOCATION',
            safetyEscalationLevel: 'high',
          },
        ),
        actionPrompt: 'CONFIRM_SHARE_LOCATION',
        actionButtons: [
          ...buildShareLocationButtons(contacts),
          ...buildContactGuardianButtons(contacts).slice(0, 1),
          {
            id: 'btn-suspicious-112',
            label: 'Open Dialer (112)',
            variant: 'danger',
            actionType: 'DIAL_EMERGENCY_112',
          },
        ],
        speakable: true,
        isUrgentAlert: true,
      };
    }

    case 'WRONG_ROUTE': {
      if (snapshot.activeDeviation || context.hasActiveDeviation) {
        const dist = Math.round(
          snapshot.activeDeviation?.distanceMeters ??
            context.deviationDistanceMeters ??
            0,
        );
        return {
          text: isHinglish
            ? `Main check kar sakta hoon. Aapke route data mein possible deviation dikh raha hai${dist > 0 ? ` (~${dist} m expected route se door)` : ''}. Kya aap abhi safe feel kar rahe hain?`
            : `I can help you check that. Your route information shows a possible deviation${dist > 0 ? ` (~${dist} m from the expected route)` : ''}. Do you feel safe right now?`,
          intent: 'WRONG_ROUTE',
          confidence: match.confidence,
          nextContext: advanceConversationContext(context, 'WRONG_ROUTE', language, {
            ...baseUpdates,
            pendingQuestion: 'SAFETY_CHECK',
            safetyEscalationLevel: 'caution',
          }),
          actionPrompt: 'DEVIATION_CHECK',
          actionButtons: [
            {
              id: 'btn-wr-safe',
              label: "Yes, I'm Safe",
              variant: 'secondary',
              actionType: 'MARK_SAFE',
            },
            {
              id: 'btn-wr-unsafe',
              label: 'No, I Feel Unsafe',
              variant: 'danger',
              actionType: 'MARK_UNSAFE',
            },
          ],
          speakable: true,
        };
      }

      const tripNote = snapshot.trip
        ? 'No automatic route deviation has been detected from your current GPS data, or route geometry is unavailable offline.'
        : 'There is no active tracked trip right now, so I cannot compare against a planned route.';

      return {
        text: `${tripNote} Still, trust your judgment—if the road looks wrong, ask the driver calmly about the route. Do you feel safe right now?`,
        intent: 'WRONG_ROUTE',
        confidence: match.confidence,
        nextContext: advanceConversationContext(context, 'WRONG_ROUTE', language, {
          ...baseUpdates,
          pendingQuestion: 'SAFETY_CHECK',
          safetyEscalationLevel: 'caution',
        }),
        speakable: true,
      };
    }

    case 'ROUTE_DEVIATION': {
      const mentionsTraffic =
        /\b(traffic|diversion|road\s*work|jam|construction|blocked)\b/.test(
          normalized,
        );
      if (mentionsTraffic) {
        return {
          text: 'That could be a reason. Keep an eye on the route, and let me know if anything feels uncomfortable.',
          intent: 'ROUTE_DEVIATION',
          confidence: match.confidence,
          nextContext: advanceConversationContext(
            context,
            'ROUTE_DEVIATION',
            language,
            {
              ...baseUpdates,
              pendingQuestion: 'NONE',
              safetyEscalationLevel: 'caution',
            },
          ),
          speakable: true,
        };
      }

      return {
        text: isHinglish
          ? 'Traffic diversion ya route change ho sakta hai. Kya aap abhi safe feel kar rahe hain?'
          : 'There may be a traffic diversion or route change. Are you feeling safe?',
        intent: 'ROUTE_DEVIATION',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'ROUTE_DEVIATION',
          language,
          {
            ...baseUpdates,
            pendingQuestion: 'SAFETY_CHECK',
            safetyEscalationLevel: 'caution',
          },
        ),
        actionPrompt: 'DEVIATION_CHECK',
        actionButtons: [
          {
            id: 'btn-rd-safe',
            label: "Yes, I'm Safe",
            variant: 'secondary',
            actionType: 'MARK_SAFE',
          },
          {
            id: 'btn-rd-unsafe',
            label: 'No, I Feel Unsafe',
            variant: 'danger',
            actionType: 'MARK_UNSAFE',
          },
        ],
        speakable: true,
      };
    }

    case 'SHARE_LOCATION': {
      const locationPreview = latestLocation
        ? `Your latest GPS coordinates are ${coordsText}.`
        : 'No recent GPS fix is available yet—we will check device GPS when you confirm.';
      return {
        text: `${locationPreview} Please confirm before I prepare or share your location.`,
        intent: 'SHARE_LOCATION',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'SHARE_LOCATION',
          language,
          baseUpdates,
        ),
        actionPrompt: 'CONFIRM_SHARE_LOCATION',
        actionButtons: buildShareLocationButtons(contacts),
        speakable: true,
      };
    }

    case 'LOCATION_INFO': {
      const safeZoneLine =
        snapshot.insideSafeZones.length > 0
          ? isHinglish
            ? `Aap abhi "${snapshot.insideSafeZones.join(', ')}" safe zone ke andar hain.`
            : `You are currently inside your "${snapshot.insideSafeZones.join(', ')}" safe zone.`
          : snapshot.nearestSafeZone
            ? isHinglish
              ? `Sabse kareebi active safe zone "${snapshot.nearestSafeZone.name}" (${snapshot.nearestSafeZone.distanceMeters} m door) hai.`
              : `You are outside active safe zones; nearest is "${snapshot.nearestSafeZone.name}" (${snapshot.nearestSafeZone.distanceMeters} m away).`
            : isHinglish
              ? 'Koi active safe zone coordinates available nahi hain.'
              : 'No active safe-zone coordinates are loaded locally.';

      const text = latestLocation
        ? isHinglish
          ? `Aapki latest GPS coordinates ${coordsText} hain. ${safeZoneLine}`
          : `Your latest GPS coordinates are ${coordsText}. ${safeZoneLine}`
        : isHinglish
          ? 'Abhi device se live GPS coordinates available nahi hain. Location permission check karein ya Live Map kholein.'
          : 'Live GPS coordinates are currently unavailable on the device. Enable location access or open Live Map to refresh GPS.';

      return {
        text,
        intent: 'LOCATION_INFO',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'LOCATION_INFO',
          language,
          baseUpdates,
        ),
        actionButtons: [
          {
            id: 'btn-loc-map',
            label: 'Open Live Map',
            variant: 'primary',
            actionType: 'OPEN_LIVE_MAP',
          },
          ...buildShareLocationButtons(contacts).slice(0, 1),
        ],
        speakable: true,
      };
    }

    case 'CONTACT_GUARDIAN': {
      if (contacts.length === 0) {
        return {
          text: 'No trusted emergency contacts are saved locally yet. You can add one on the Contacts screen, or open the phone dialer for 112.',
          intent: 'CONTACT_GUARDIAN',
          confidence: match.confidence,
          nextContext: advanceConversationContext(
            context,
            'CONTACT_GUARDIAN',
            language,
            baseUpdates,
          ),
          actionPrompt: 'CONFIRM_CONTACT_GUARDIAN',
          actionButtons: buildContactGuardianButtons(contacts),
          speakable: true,
        };
      }

      const names = contacts
        .slice(0, 2)
        .map((c) => `${c.name}${c.relation ? ` (${c.relation})` : ''}`)
        .join(', ');
      return {
        text: isHinglish
          ? `Aapke saved trusted contacts hain: ${names}. Neeche call ya offline SMS choose karein.`
          : `Your saved trusted contacts include ${names}. Choose below to open your dialer or prepare an offline SMS.`,
        intent: 'CONTACT_GUARDIAN',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'CONTACT_GUARDIAN',
          language,
          baseUpdates,
        ),
        actionPrompt: 'CONFIRM_CONTACT_GUARDIAN',
        actionButtons: buildContactGuardianButtons(contacts),
        speakable: true,
      };
    }

    case 'START_JOURNEY': {
      if (snapshot.hasActiveTrip && snapshot.trip) {
        return {
          text: isHinglish
            ? `Aapki trip "${snapshot.trip.title || 'Active Trip'}" pehle se ACTIVE hai. Live Map par route aur deviation alerts chal rahe hain.`
            : `Your trip "${snapshot.trip.title || 'Active Trip'}" is already ACTIVE and being monitored.`,
          intent: 'START_JOURNEY',
          confidence: match.confidence,
          nextContext: advanceConversationContext(
            context,
            'START_JOURNEY',
            language,
            baseUpdates,
          ),
          actionButtons: [
            {
              id: 'btn-active-map',
              label: 'Open Live Map',
              variant: 'primary',
              actionType: 'OPEN_LIVE_MAP',
            },
          ],
          speakable: true,
        };
      }

      const plannedNote = snapshot.plannedTrip
        ? isHinglish
          ? `Aapki planned trip "${snapshot.plannedTrip.title || 'Night Trip'}" start karne ke liye taiyaar hai.`
          : `Your planned trip "${snapshot.plannedTrip.title || 'Night Trip'}" is ready to activate.`
        : isOnline
          ? isHinglish
            ? 'Main abhi ek nayi Night Trip start karke GPS safety tracking chalu kar sakta hoon.'
            : 'I can create and start a new protected Night Trip with GPS tracking now.'
          : isHinglish
            ? 'Aap offline hain aur koi planned trip saved nahi hai—nayi trip banane ke liye internet chahiye, par safety tools abhi bhi chal rahe hain.'
            : 'You are offline with no planned trip queued—creating a new trip requires server connectivity, though offline safety tools remain ready.';

      return {
        text: plannedNote,
        intent: 'START_JOURNEY',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'START_JOURNEY',
          language,
          {
            ...baseUpdates,
            pendingQuestion:
              snapshot.plannedTrip || isOnline ? 'ASK_START_JOURNEY' : 'NONE',
          },
        ),
        actionPrompt:
          snapshot.plannedTrip || isOnline ? 'CONFIRM_START_JOURNEY' : undefined,
        actionButtons:
          snapshot.plannedTrip || isOnline
            ? [
                {
                  id: 'btn-start-trip-now',
                  label: snapshot.plannedTrip
                    ? 'Activate Planned Trip'
                    : 'Start Night Trip',
                  variant: 'primary',
                  actionType: 'START_TRIP',
                },
              ]
            : undefined,
        speakable: true,
      };
    }

    case 'JOURNEY_STATUS': {
      if (!snapshot.trip) {
        return {
          text: isHinglish
            ? 'Abhi koi active trip nahi chal rahi hai. Agar aap safar par hain toh neeche se Night Trip start kar sakte hain.'
            : 'You do not have an active trip right now. Start a Night Trip below if you want route monitoring.',
          intent: 'JOURNEY_STATUS',
          confidence: match.confidence,
          nextContext: advanceConversationContext(
            context,
            'JOURNEY_STATUS',
            language,
            baseUpdates,
          ),
          actionButtons: [
            {
              id: 'btn-status-start-trip',
              label: 'Start Night Trip',
              variant: 'primary',
              actionType: 'START_TRIP',
            },
          ],
          speakable: true,
        };
      }

      const elapsed =
        snapshot.elapsedMinutes !== null
          ? formatDurationLabel(snapshot.elapsedMinutes)
          : 'just started';
      const deviationNote = snapshot.activeDeviation
        ? `Route alert: ~${Math.round(snapshot.activeDeviation.distanceMeters)} m off expected route.`
        : 'No route deviation alert is active.';
      const distNote =
        snapshot.remainingDistanceKm !== null
          ? ` Remaining straight-line distance: ${snapshot.remainingDistanceKm} km.`
          : '';

      return {
        text: isHinglish
          ? `Trip "${snapshot.trip.title || 'Night Trip'}" abhi ${snapshot.trip.status} hai (duration: ${elapsed}, ${snapshot.trailPointCount} GPS points). ${snapshot.activeDeviation ? `Route deviation alert (~${Math.round(snapshot.activeDeviation.distanceMeters)} m) active hai.` : 'Abhi koi route deviation alert nahi hai.'}`
          : `Trip "${snapshot.trip.title || 'Night Trip'}" is ${snapshot.trip.status} (${elapsed}, ${snapshot.trailPointCount} GPS points recorded). ${deviationNote}${distNote}`,
        intent: 'JOURNEY_STATUS',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'JOURNEY_STATUS',
          language,
          baseUpdates,
        ),
        actionButtons: [
          {
            id: 'btn-status-map',
            label: 'Open Live Map',
            variant: 'primary',
            actionType: 'OPEN_LIVE_MAP',
          },
          ...(isOnline && snapshot.trip.endLat !== null
            ? [
                {
                  id: 'btn-status-eta',
                  label: 'Refresh Live ETA',
                  variant: 'secondary' as const,
                  actionType: 'CHECK_ETA' as const,
                },
              ]
            : []),
        ],
        speakable: true,
      };
    }

    case 'DESTINATION_ETA': {
      const text = formatEtaText(snapshot, liveEta, isHinglish);
      const shouldFetchEta = Boolean(
        isOnline &&
          snapshot.trip &&
          !liveEta &&
          snapshot.trip.endLat !== null &&
          snapshot.trip.endLon !== null,
      );
      return {
        text,
        intent: 'DESTINATION_ETA',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'DESTINATION_ETA',
          language,
          baseUpdates,
        ),
        actionButtons: snapshot.trip
          ? [
              {
                id: 'btn-eta-map',
                label: 'Open Live Map',
                variant: 'primary',
                actionType: 'OPEN_LIVE_MAP',
              },
            ]
          : undefined,
        asyncEnrichment: shouldFetchEta ? 'FETCH_ETA' : undefined,
        speakable: true,
      };
    }

    case 'JOURNEY_SUMMARY': {
      if (!snapshot.trip && snapshot.recentTripCount === 0) {
        return {
          text: isHinglish
            ? 'Abhi koi trip history ya active trip local store mein nahi mili. Pehle ek trip start karein.'
            : 'No active or cached trips are available yet to summarize.',
          intent: 'JOURNEY_SUMMARY',
          confidence: match.confidence,
          nextContext: advanceConversationContext(
            context,
            'JOURNEY_SUMMARY',
            language,
            baseUpdates,
          ),
          speakable: true,
        };
      }

      const target = snapshot.trip;
      const title = target?.title || 'Latest Night Trip';
      const elapsed =
        snapshot.elapsedMinutes !== null
          ? formatDurationLabel(snapshot.elapsedMinutes)
          : 'unavailable';
      const distInfo =
        snapshot.totalDirectDistanceKm !== null
          ? `${snapshot.totalDirectDistanceKm} km planned span`
          : 'no destination span recorded';

      return {
        text: isHinglish
          ? `Journey summary — "${title}" (${target?.status ?? 'SAVED'}): duration ${elapsed}, ${snapshot.trailPointCount} GPS points, ${distInfo}${snapshot.activeDeviation ? `, active deviation ~${Math.round(snapshot.activeDeviation.distanceMeters)} m` : ''}.`
          : `Journey summary for "${title}" (${target?.status ?? 'SAVED'}): duration ${elapsed}, ${snapshot.trailPointCount} GPS samples, ${distInfo}${snapshot.activeDeviation ? `, active deviation of ~${Math.round(snapshot.activeDeviation.distanceMeters)} m` : ', no active deviation'}.`,
        intent: 'JOURNEY_SUMMARY',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'JOURNEY_SUMMARY',
          language,
          baseUpdates,
        ),
        speakable: true,
      };
    }

    case 'WEATHER_QUERY': {
      if (weather && weather.ok) {
        const rainText =
          weather.rainProbabilityNext3h !== null
            ? ` Rain chance (next 3h): ${weather.rainProbabilityNext3h}%.`
            : '';
        return {
          text: isHinglish
            ? `Current mausam: ${weather.temperatureC}°C, ${weather.conditionLabel}, hawa ${weather.windKmh} km/h.${rainText} ${weather.safetyNote}`
            : `Current weather at your GPS location: ${weather.temperatureC}°C, ${weather.conditionLabel}, wind ${weather.windKmh} km/h.${rainText} ${weather.safetyNote}`,
          intent: 'WEATHER_QUERY',
          confidence: match.confidence,
          nextContext: advanceConversationContext(
            context,
            'WEATHER_QUERY',
            language,
            baseUpdates,
          ),
          speakable: true,
        };
      }

      if (!isOnline) {
        return {
          text: isHinglish
            ? 'Aap abhi offline hain, isliye live mausam ya barish ka forecast fetch nahi ho sakta. Agar barish ya fog ho toh main road par rahein aur extra time rakhein.'
            : 'You are currently offline, so I cannot fetch live weather or rain data. If visibility is low outside, stick to well-lit main roads.',
          intent: 'WEATHER_QUERY',
          confidence: match.confidence,
          nextContext: advanceConversationContext(
            context,
            'WEATHER_QUERY',
            language,
            baseUpdates,
          ),
          speakable: true,
        };
      }

      if (!latestLocation) {
        return {
          text: isHinglish
            ? 'Live weather check karne ke liye GPS location chahiye, jo abhi unavailable hai. Location on karein ya Live Map kholein.'
            : 'I need a current GPS fix to check weather at your location, and GPS is unavailable right now.',
          intent: 'WEATHER_QUERY',
          confidence: match.confidence,
          nextContext: advanceConversationContext(
            context,
            'WEATHER_QUERY',
            language,
            baseUpdates,
          ),
          speakable: true,
        };
      }

      return {
        text: isHinglish
          ? 'Aapki current GPS location ke liye live mausam aur barish check kar raha hoon...'
          : 'Checking live weather and rain conditions for your current GPS location...',
        intent: 'WEATHER_QUERY',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'WEATHER_QUERY',
          language,
          baseUpdates,
        ),
        asyncEnrichment: 'FETCH_WEATHER',
        speakable: false,
      };
    }

    case 'RISK_INTELLIGENCE': {
      if (riskInfo) {
        if (!riskInfo.ok) {
          return {
            text: `${riskInfo.message} Verified: ${riskInfo.verifiedFacts[0] ?? 'None offline.'}`,
            intent: 'RISK_INTELLIGENCE',
            confidence: match.confidence,
            nextContext: advanceConversationContext(
              context,
              'RISK_INTELLIGENCE',
              language,
              baseUpdates,
            ),
            speakable: true,
          };
        }

        const verifiedBlock =
          riskInfo.verifiedFacts.length > 0
            ? `Verified facts: ${riskInfo.verifiedFacts.slice(0, 2).join(' ')}`
            : 'Verified facts: none at current coordinates.';
        const inferredBlock =
          riskInfo.inferredInsights.length > 0
            ? riskInfo.inferredInsights[0]
            : '';
        const unknownBlock =
          riskInfo.unknowns.length > 0
            ? `Unknowns: ${riskInfo.unknowns.slice(0, 2).join(' ')}`
            : '';

        return {
          text: `${verifiedBlock} ${inferredBlock} ${unknownBlock} Sources: ${riskInfo.sources.join(', ')} (${riskInfo.confidenceLabel} confidence, ${riskInfo.dataCoverageLabel}, updated ${riskInfo.freshnessIso.slice(0, 16)}Z). ${riskInfo.epistemicNotice}`,
          intent: 'RISK_INTELLIGENCE',
          confidence: match.confidence,
          nextContext: advanceConversationContext(
            context,
            'RISK_INTELLIGENCE',
            language,
            baseUpdates,
          ),
          speakable: true,
        };
      }
      if (!isOnline) {
        return {
          text: isHinglish
            ? 'Aap offline hain, isliye City Risk Engine server se risk evidence fetch nahi ho sakta. Missing data ka matlab safe ya unsafe hona nahi hota—main koi fake risk score nahi dikhaunga.'
            : 'You are currently offline, so the City Risk Engine cannot be reached. Missing data does not mean safe or dangerous—I will not fabricate a risk score.',
          intent: 'RISK_INTELLIGENCE',
          confidence: match.confidence,
          nextContext: advanceConversationContext(
            context,
            'RISK_INTELLIGENCE',
            language,
            baseUpdates,
          ),
          speakable: true,
        };
      }
      return {
        text: isHinglish
          ? 'City Risk Engine aur spatial sources se verified facts, uncertainty aur confidence check kar raha hoon...'
          : 'Querying City Risk Engine and spatial sources for verified facts, unknowns, and confidence...',
        intent: 'RISK_INTELLIGENCE',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'RISK_INTELLIGENCE',
          language,
          baseUpdates,
        ),
        asyncEnrichment: 'FETCH_RISK',
        speakable: false,
      };
    }

    case 'PLAN_JOURNEY': {
      if (journeyPlan) {
        return {
          text: journeyPlan.summaryText,
          intent: 'PLAN_JOURNEY',
          confidence: match.confidence,
          nextContext: advanceConversationContext(
            context,
            'PLAN_JOURNEY',
            language,
            {
              ...baseUpdates,
              journeyDraft: journeyPlan.draft,
            },
          ),
          actionButtons: [
            {
              id: 'btn-apply-plan',
              label: 'Save & Start This Journey',
              variant: 'primary',
              actionType: 'APPLY_PLANNED_TRIP',
            },
            {
              id: 'btn-plan-return',
              label: 'Plan Return Leg',
              variant: 'secondary',
              actionType: 'REPLAN_RETURN',
            },
            {
              id: 'btn-plan-risk',
              label: 'Check Route Evidence',
              variant: 'secondary',
              actionType: 'CHECK_RISK',
            },
          ],
          speakable: true,
        };
      }

      return {
        text: isHinglish
          ? 'Aapke safar ke route options, transport alternatives, safe havens aur feasibility check kar raha hoon...'
          : 'Building your end-to-end journey plan with transport alternatives, feasibility checks, and verified safe havens...',
        intent: 'PLAN_JOURNEY',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'PLAN_JOURNEY',
          language,
          baseUpdates,
        ),
        asyncEnrichment: 'PLAN_JOURNEY_ASYNC',
        speakable: false,
      };
    }

    case 'REPLAN_JOURNEY': {
      if (replanOutcome) {
        return {
          text: replanOutcome.summaryText,
          intent: 'REPLAN_JOURNEY',
          confidence: match.confidence,
          nextContext: advanceConversationContext(
            context,
            'REPLAN_JOURNEY',
            language,
            {
              ...baseUpdates,
              journeyDraft: replanOutcome.draft,
            },
          ),
          actionButtons: [
            {
              id: 'btn-replan-apply',
              label: 'Apply Updated Route',
              variant: 'primary',
              actionType: 'APPLY_PLANNED_TRIP',
            },
            {
              id: 'btn-replan-evidence',
              label: 'Explain Area Evidence',
              variant: 'secondary',
              actionType: 'CHECK_RISK',
            },
          ],
          speakable: true,
        };
      }

      return {
        text: isHinglish
          ? 'Existing context preserve karte hue aapka route, stops aur ETA recalculate kar raha hoon...'
          : 'Recalculating your route, stops, and ETA while keeping your existing journey preferences...',
        intent: 'REPLAN_JOURNEY',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'REPLAN_JOURNEY',
          language,
          baseUpdates,
        ),
        asyncEnrichment: 'REPLAN_JOURNEY_ASYNC',
        speakable: false,
      };
    }

    case 'PERSONAL_TWIN': {
      const mem = safetyMemory ?? DEFAULT_SAFETY_MEMORY;
      const analysis =
        twinAnalysis ??
        analyzeTwinPattern({
          memory: mem,
          latestLocation,
          trail,
          isHinglish,
        });
      const recLine = analysis.recommendation
        ? ` ${analysis.recommendation}`
        : '';
      return {
        text: `${analysis.summaryText}${recLine}`,
        intent: 'PERSONAL_TWIN',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'PERSONAL_TWIN',
          language,
          baseUpdates,
        ),
        actionButtons: [
          {
            id: 'btn-toggle-twin',
            label:
              mem.learningEnabled === false
                ? 'Resume Pattern Learning'
                : 'Pause Pattern Learning',
            variant: 'primary',
            actionType: 'TOGGLE_TWIN_LEARNING',
          },
          {
            id: 'btn-clear-twin',
            label: 'Delete Safety History',
            variant: 'warning',
            actionType: 'CLEAR_SAFETY_MEMORY',
          },
        ],
        speakable: true,
      };
    }

    case 'WHAT_IF_SIMULATION': {
      const scenario = detectSimulationScenario(userText);
      const sim =
        simulationResult ??
        runSafetySimulation({
          scenario,
          activeTrip: snapshot.trip,
          latestLocation,
          contacts,
          guardian: {
            silentGuardianEnabled: Boolean(safetyMemory?.silentGuardianEnabled),
            checkInIntervalMs:
              (safetyMemory?.checkInIntervalMinutes ?? 10) * 60 * 1000,
            lastCheckInAtMs: Date.now() - 12 * 60 * 1000,
            pendingCheckInId: null,
            silentCountdownEndsAtMs: null,
            lastProlongedStopAlertAtMs: null,
          },
          safetyMemory: safetyMemory ?? DEFAULT_SAFETY_MEMORY,
          isHinglish,
        });

      return {
        text: `${sim.headline}\n${sim.steps.join(' ')}\n(${sim.contingencySummary})`,
        intent: 'WHAT_IF_SIMULATION',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'WHAT_IF_SIMULATION',
          language,
          baseUpdates,
        ),
        isSimulation: true,
        actionButtons: [
          {
            id: 'btn-sim-net',
            label: 'Simulate Network Loss',
            variant: 'secondary',
            actionType: 'RUN_SIMULATION',
            simulationScenario: 'NETWORK_LOSS',
          },
          {
            id: 'btn-sim-batt',
            label: 'Simulate Low Battery',
            variant: 'secondary',
            actionType: 'RUN_SIMULATION',
            simulationScenario: 'LOW_BATTERY',
          },
          {
            id: 'btn-sim-block',
            label: 'Simulate Road Block',
            variant: 'warning',
            actionType: 'RUN_SIMULATION',
            simulationScenario: 'ROAD_BLOCKAGE',
          },
          {
            id: 'btn-sim-checkin',
            label: 'Simulate Missed Check-In',
            variant: 'warning',
            actionType: 'RUN_SIMULATION',
            simulationScenario: 'MISSED_CHECKIN',
          },
        ],
        speakable: true,
      };
    }

    case 'ESCAPE_PLANNER': {
      if (escapeResult) {
        if (!escapeResult.ok) {
          return {
            text: escapeResult.message,
            intent: 'ESCAPE_PLANNER',
            confidence: match.confidence,
            nextContext: advanceConversationContext(
              context,
              'ESCAPE_PLANNER',
              language,
              baseUpdates,
            ),
            actionButtons: buildEmergencyButtons(contacts, isOnline).slice(0, 2),
            speakable: true,
          };
        }

        const lines = escapeResult.places
          .slice(0, 3)
          .map(
            (p, idx) =>
              `${idx + 1}) ${p.name} (${p.distanceMeters} m — ${p.reason})`,
          )
          .join(' ');
        const routeButtons: BotActionButton[] = escapeResult.places
          .slice(0, 2)
          .map((p) => ({
            id: `btn-escape-${p.id}`,
            label: `Route to ${p.name.slice(0, 22)}`,
            variant: 'primary' as const,
            actionType: 'ROUTE_TO_ESCAPE' as const,
            targetLat: p.lat,
            targetLon: p.lon,
            targetName: p.name,
          }));

        return {
          text: isHinglish
            ? `OpenStreetMap se kareebi verified safe places: ${lines}`
            : `Verified nearby safe places (${escapeResult.sourceLabel}): ${lines}`,
          intent: 'ESCAPE_PLANNER',
          confidence: match.confidence,
          nextContext: advanceConversationContext(
            context,
            'ESCAPE_PLANNER',
            language,
            baseUpdates,
          ),
          actionButtons: [
            ...routeButtons,
            {
              id: 'btn-escape-112',
              label: 'Open Dialer (112)',
              variant: 'danger',
              actionType: 'DIAL_EMERGENCY_112',
            },
          ],
          speakable: true,
          isUrgentAlert: true,
        };
      }

      if (!isOnline || !latestLocation) {
        return {
          text: !isOnline
            ? 'Escape Planner requires internet to query verified nearby police stations, hospitals, and 24/7 stops. Stay on well-lit main roads or open the 112 dialer.'
            : 'Escape Planner needs a live GPS fix to search around you. Enable location access or open Live Map first.',
          intent: 'ESCAPE_PLANNER',
          confidence: match.confidence,
          nextContext: advanceConversationContext(
            context,
            'ESCAPE_PLANNER',
            language,
            baseUpdates,
          ),
          actionButtons: buildEmergencyButtons(contacts, isOnline).slice(0, 2),
          speakable: true,
        };
      }

      return {
        text: isHinglish
          ? 'Aapki GPS location ke paas verified police stations, hospitals aur staffed public places dhoondh raha hoon...'
          : 'Searching verified nearby police stations, hospitals, and staffed public places...',
        intent: 'ESCAPE_PLANNER',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'ESCAPE_PLANNER',
          language,
          baseUpdates,
        ),
        asyncEnrichment: 'FETCH_ESCAPE',
        speakable: false,
      };
    }

    case 'SILENT_GUARDIAN': {
      const mem = safetyMemory ?? DEFAULT_SAFETY_MEMORY;
      return {
        text: isHinglish
          ? `Silent Guardian abhi ${mem.silentGuardianEnabled ? 'ON' : 'OFF'} hai (check-in every ${mem.checkInIntervalMinutes} min). Chaho toh neeche se toggle ya check-in confirm kar sakte ho.`
          : `Silent Guardian is currently ${mem.silentGuardianEnabled ? 'ON' : 'OFF'} (check-in every ${mem.checkInIntervalMinutes} min). It monitors stationary stops and missed check-ins with a 30s cancel window before escalating.`,
        intent: 'SILENT_GUARDIAN',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'SILENT_GUARDIAN',
          language,
          baseUpdates,
        ),
        actionButtons: [
          {
            id: 'btn-toggle-silent-guardian',
            label: mem.silentGuardianEnabled
              ? 'Turn Off Silent Guardian'
              : 'Turn On Silent Guardian',
            variant: 'primary',
            actionType: 'TOGGLE_SILENT_GUARDIAN',
          },
          {
            id: 'btn-checkin-ok',
            label: "I'm Safe (Check In)",
            variant: 'secondary',
            actionType: 'GUARDIAN_CHECKIN_OK',
          },
        ],
        speakable: true,
      };
    }

    case 'SAFETY_MEMORY': {
      const mem = safetyMemory ?? DEFAULT_SAFETY_MEMORY;
      return {
        text: buildSafetyMemorySummary(mem, isHinglish),
        intent: 'SAFETY_MEMORY',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'SAFETY_MEMORY',
          language,
          baseUpdates,
        ),
        actionButtons: [
          {
            id: 'btn-clear-safety-memory',
            label: 'Clear Safety History',
            variant: 'warning',
            actionType: 'CLEAR_SAFETY_MEMORY',
          },
        ],
        speakable: true,
      };
    }

    case 'FEELING_UNCOMFORTABLE': {
      const text = pickVariant(
        isHinglish
          ? [
              'Main samajh raha hoon. Alert rahein, darwaze ke paas baithein aur phone haath mein rakhein. Kya aap kisi trusted person ko call ya location share karna chahenge?',
              'Agar vibe theek nahi lag rahi hai toh apni instinct ko ignore mat karein—chaho toh abhi ghar pe call ya location share kar dete hain.',
            ]
          : [
              'I hear you. Stay alert, sit near the exit if possible, and keep your phone in hand. Would you like me to help you contact a trusted person or share your location?',
              "Trust that instinct. Keep your phone unlocked and ready—would you like to call a guardian or share your live coordinates right now?",
            ],
        context,
      );

      return {
        text,
        intent: 'FEELING_UNCOMFORTABLE',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'FEELING_UNCOMFORTABLE',
          language,
          {
            ...baseUpdates,
            pendingQuestion: 'ASK_CONTACT_GUARDIAN',
            safetyEscalationLevel: 'caution',
          },
        ),
        actionButtons: [
          ...buildContactGuardianButtons(contacts).slice(0, 1),
          ...buildShareLocationButtons(contacts).slice(0, 1),
        ],
        speakable: true,
      };
    }

    case 'FOLLOW_UP': {
      return buildFollowUpReply({
        normalized,
        context,
        language,
        snapshot,
        contacts,
        isOnline,
        coordsText,
      });
    }

    case 'SAFETY_ADVICE': {
      const text = pickVariant(
        isHinglish
          ? [
              'Night-travel safety tips: 1) Live location ya GPS SMS kisi trusted contact ko bhejein. 2) Phone call par rahein ya NoctOwl khula rakhein. 3) Utarna ho toh roshni wali bheed jagah (petrol pump / main market) par rukwayein, aur emergency mein 112 dial karein.',
              'Safe safar ke liye: 1) Cab/auto ka number note karke family ko bhejein. 2) Door lock check rakhein aur window thodi open rakh sakte hain. 3) Agar rasta galat lage toh calm rehkar open public place par drop maangein.',
            ]
          : [
              'Practical night-travel steps: 1) Share your live route or SMS your coordinates to someone you trust. 2) Stay on a phone call or keep NoctOwl open near a well-lit busy area. 3) If you want to stop the ride, ask to be dropped at a bright public spot like a petrol station or store, and dial 112 if needed.',
              'Night safety checklist: 1) Verify the vehicle number and share it with a guardian. 2) Sit behind the passenger seat near an unlocked door and keep your phone accessible. 3) Exit only near bright, open businesses—never in dark side streets.',
            ],
        context,
      );
      return {
        text,
        intent: 'SAFETY_ADVICE',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'SAFETY_ADVICE',
          language,
          baseUpdates,
        ),
        speakable: true,
      };
    }

    case 'FALSE_ALARM': {
      const text = pickVariant(
        isHinglish
          ? [
              'Sun kar accha laga ki aap safe hain. Maine status normal mark kar diya hai—kuch bhi lage toh bataiyega.',
              'Theek hai, sab safe note kar liya hai. NoctOwl khula rakhein aur zaroorat padne par turant message karein.',
            ]
          : [
              "Glad to hear you're okay. I've noted this as safe for now. Keep NoctOwl open and let me know anytime if anything changes.",
              "Got it—I've cleared the active alert state. Stay aware and reach out anytime during your trip.",
            ],
        context,
      );
      return {
        text,
        intent: 'FALSE_ALARM',
        confidence: match.confidence,
        nextContext: advanceConversationContext(context, 'FALSE_ALARM', language, {
          ...baseUpdates,
          hasActiveDeviation: false,
          pendingQuestion: 'NONE',
          safetyEscalationLevel: 'normal',
        }),
        speakable: true,
      };
    }

    case 'GENERAL_CONVERSATION': {
      if (/\b(thank|thanks|shukriya|dhanyawad)\b/.test(normalized)) {
        return {
          text: isHinglish
            ? 'Aapka swagat hai! Main offline bhi route checks, safety guidance, aur quick SOS/guardian madad ke liye taiyaar hoon.'
            : "You're welcome. I'm always ready offline if you need route checks, safety advice, or quick emergency actions.",
          intent: 'GENERAL_CONVERSATION',
          confidence: match.confidence,
          nextContext: advanceConversationContext(
            context,
            'GENERAL_CONVERSATION',
            language,
            baseUpdates,
          ),
          speakable: true,
        };
      }

      const tripHint = snapshot.trip
        ? isHinglish
          ? ` Aapki trip "${snapshot.trip.title || 'Active Trip'}" (${snapshot.trip.status}) chal rahi hai.`
          : ` Your trip "${snapshot.trip.title || 'Active Trip'}" (${snapshot.trip.status}) is active.`
        : '';

      return {
        text: isHinglish
          ? `Namaste! Main NoctOwl Bot hoon, aapka night-travel safety companion.${tripHint} Aap mujhse trip status, ETA, weather, location share, guardian call, ya safety madad maang sakte hain.`
          : `Hello, I'm NoctOwl Bot, your night-travel safety companion.${tripHint} You can ask about your trip status, ETA, weather, location sharing, guardian contacts, or tell me if anything feels unsafe.`,
        intent: 'GENERAL_CONVERSATION',
        confidence: match.confidence,
        nextContext: advanceConversationContext(
          context,
          'GENERAL_CONVERSATION',
          language,
          baseUpdates,
        ),
        speakable: true,
      };
    }

    case 'UNKNOWN':
    default: {
      return {
        text: isHinglish
          ? "I didn't fully catch that, aur safety ke maamle mein main guess nahi karna chahta. Aap keh sakte hain: \"trip status\", \"ETA batao\", \"mausam kaisa hai\", \"wrong route\", \"I feel unsafe\", \"share location\", ya \"contact guardian\"."
          : "I didn't fully catch that, and I don't want to guess with your safety. Try asking about \"trip status\", \"ETA\", \"weather\", \"wrong route\", \"I feel unsafe\", \"share my location\", or \"contact guardian\".",
        intent: 'UNKNOWN',
        confidence: match.confidence,
        nextContext: advanceConversationContext(context, 'UNKNOWN', language, {
          ...baseUpdates,
          pendingQuestion: context.pendingQuestion,
        }),
        speakable: true,
      };
    }
  }
}
