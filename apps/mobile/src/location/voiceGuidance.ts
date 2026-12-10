import * as Speech from 'expo-speech';
import type { TurnByTurnProgress } from '../utils/navigationProgress';

type AnnouncementStage = 'FAR' | 'APPROACHING' | 'IMMINENT';

export interface VoiceSpeechAdapter {
  speak: (text: string) => Promise<boolean>;
  stop: () => Promise<void>;
}

const DEFAULT_ADAPTER: VoiceSpeechAdapter = {
  speak: async (text) => {
    try {
      const speaking = await Speech.isSpeakingAsync().catch(() => false);
      if (speaking) {
        await Speech.stop();
      }
      Speech.speak(text, { language: 'en-IN', rate: 0.98 });
      return true;
    } catch {
      return false;
    }
  },
  stop: async () => {
    try {
      await Speech.stop();
    } catch {
      // Ignore if TTS is not active
    }
  },
};

function formatDistancePhrase(distanceKm: number | null): string {
  if (distanceKm === null || !Number.isFinite(distanceKm)) return '';
  const meters = Math.round(distanceKm * 1000);
  if (meters < 60) return 'now';
  if (meters < 1000) {
    const rounded = Math.max(50, Math.round(meters / 50) * 50);
    return `In ${rounded} meters,`;
  }
  return `In ${distanceKm.toFixed(1)} kilometers,`;
}

export function buildManeuverSpeechText(
  instruction: string,
  distanceKm: number | null,
  stage: AnnouncementStage,
): string {
  const clean = instruction.trim().replace(/\.+$/, '');
  if (!clean) return '';
  if (stage === 'IMMINENT') {
    return `${clean} now.`;
  }
  const prefix = formatDistancePhrase(distanceKm);
  if (!prefix || prefix === 'now') {
    return `${clean}.`;
  }
  return `${prefix} ${clean}.`;
}

/**
 * Stateful turn-by-turn voice announcer with strict deduplication and mute control.
 * Uses only real maneuver instructions supplied by the routing engine.
 */
export class VoiceGuidanceController {
  private muted = false;
  private lastSpokenKey: string | null = null;
  private lastRerouteAtMs = 0;
  private arrivalAnnounced = false;
  private readonly adapter: VoiceSpeechAdapter;

  constructor(adapter: VoiceSpeechAdapter = DEFAULT_ADAPTER) {
    this.adapter = adapter;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      void this.adapter.stop();
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  reset(): void {
    this.lastSpokenKey = null;
    this.lastRerouteAtMs = 0;
    this.arrivalAnnounced = false;
    void this.adapter.stop();
  }

  async announceProgress(progress: TurnByTurnProgress): Promise<string | null> {
    if (this.muted) return null;
    const target = progress.nextManeuver ?? progress.currentManeuver;
    if (!target || !target.instruction.trim()) return null;

    const distKm = progress.distanceToNextTurnKm;
    const distMeters =
      distKm !== null && Number.isFinite(distKm) ? distKm * 1000 : null;

    let stage: AnnouncementStage | null = null;
    if (distMeters === null) {
      stage = 'FAR';
    } else if (distMeters <= 95) {
      stage = 'IMMINENT';
    } else if (distMeters <= 380) {
      stage = 'APPROACHING';
    } else if (progress.activeStepIndex === 0 && distMeters > 380) {
      stage = 'FAR';
    }

    if (!stage) return null;

    const dedupeKey = `${progress.activeStepIndex}:${target.beginShapeIndex}:${target.instruction}:${stage}`;
    if (this.lastSpokenKey === dedupeKey) {
      return null;
    }

    const spokenText = buildManeuverSpeechText(
      target.instruction,
      distKm,
      stage,
    );
    if (!spokenText) return null;

    this.lastSpokenKey = dedupeKey;
    await this.adapter.speak(spokenText);
    return spokenText;
  }

  async announceReroute(
    nextInstruction?: string | null,
    nowMs = Date.now(),
  ): Promise<string | null> {
    if (this.muted) return null;
    if (this.lastRerouteAtMs > 0 && nowMs - this.lastRerouteAtMs < 12_000) {
      return null;
    }

    this.lastRerouteAtMs = nowMs;
    this.lastSpokenKey = null;
    const tail =
      nextInstruction && nextInstruction.trim()
        ? ` ${nextInstruction.trim().replace(/\.+$/, '')}.`
        : ' Follow the updated safest route.';
    const message = `Route updated.${tail}`;
    await this.adapter.speak(message);
    return message;
  }

  async announceArrival(destinationName?: string | null): Promise<string | null> {
    if (this.muted || this.arrivalAnnounced) return null;
    this.arrivalAnnounced = true;
    const label =
      destinationName && destinationName.trim()
        ? destinationName.trim()
        : 'your destination';
    const message = `You have arrived near ${label}.`;
    await this.adapter.speak(message);
    return message;
  }

  async stop(): Promise<void> {
    await this.adapter.stop();
  }
}
