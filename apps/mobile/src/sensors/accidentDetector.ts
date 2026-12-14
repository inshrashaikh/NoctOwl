import { Accelerometer, Gyroscope } from 'expo-sensors';
import type { DriverSensitivityMode, VehicleCategory } from '../api/safety';

export type AccidentClassification =
  | 'NORMAL_MOVEMENT'
  | 'ABNORMAL_IMPACT'
  | 'SUSPECTED_ACCIDENT';

export interface AccelSample {
  x: number;
  y: number;
  z: number;
  timestampMs: number;
}

export interface GyroSample {
  x: number;
  y: number;
  z: number;
  timestampMs: number;
}

export interface SpeedSample {
  speedKmh: number;
  accuracyMeters: number | null;
  timestampMs: number;
}

export interface AccidentDetectionResult {
  classification: AccidentClassification;
  confidenceScore: number;
  signalsUsed: string[];
  peakDynamicG: number;
  peakGyroRadSec: number;
  speedDropKmh: number;
  priorCruiseSpeedKmh: number;
  postImpactStillnessRatio: number;
  reason: string;
  detectedAtMs: number;
}

export interface AccidentDetectorConfig {
  vehicleCategory: VehicleCategory;
  sensitivityMode: DriverSensitivityMode;
}

interface ThresholdProfile {
  impactThresholdG: number;
  severeImpactG: number;
  gyroThresholdRadSec: number;
  minCruiseSpeedKmh: number;
  speedDropThresholdKmh: number;
  settleWindowMs: number;
  triggerCooldownMs: number;
}

const STANDARD_THRESHOLDS: ThresholdProfile = {
  // Phone drop / pothole on suspension creates brief spikes ~1.8-2.4g.
  // Vehicular collision creates multi-frame dynamic acceleration >= 2.7g.
  impactThresholdG: 2.7,
  severeImpactG: 4.2,
  gyroThresholdRadSec: 3.1,
  minCruiseSpeedKmh: 16,
  speedDropThresholdKmh: 14,
  settleWindowMs: 2200,
  triggerCooldownMs: 90_000,
};

const CONSERVATIVE_THRESHOLDS: ThresholdProfile = {
  impactThresholdG: 3.3,
  severeImpactG: 4.8,
  gyroThresholdRadSec: 3.8,
  minCruiseSpeedKmh: 20,
  speedDropThresholdKmh: 18,
  settleWindowMs: 2500,
  triggerCooldownMs: 90_000,
};

function resolveThresholds(cfg: AccidentDetectorConfig): ThresholdProfile {
  const base =
    cfg.sensitivityMode === 'CONSERVATIVE'
      ? CONSERVATIVE_THRESHOLDS
      : STANDARD_THRESHOLDS;
  // Two-wheelers/auto-rickshaws experience rougher road vibration; raise impact baseline slightly
  if (
    cfg.vehicleCategory === 'MOTORCYCLE' ||
    cfg.vehicleCategory === 'AUTO_RICKSHAW'
  ) {
    return {
      ...base,
      impactThresholdG: Number((base.impactThresholdG + 0.35).toFixed(2)),
    };
  }
  return base;
}

/**
 * Multi-signal sensor fusion engine for smartphone accident probability estimation.
 * Evaluates sustained accelerometer impulse + gyroscope rotation/tumble + GPS speed drop
 * + post-impact stillness so ordinary braking, potholes, or hand movement do not falsely
 * trigger emergency escalations. Gyroscope alone is never sufficient.
 */
export class AccidentDetectionEngine {
  private thresholds: ThresholdProfile;
  private accelHistory: AccelSample[] = [];
  private gyroHistory: GyroSample[] = [];
  private speedHistory: SpeedSample[] = [];
  private pendingImpact: {
    peakDynamicG: number;
    peakGyroRadSec: number;
    priorCruiseSpeedKmh: number;
    impactAtMs: number;
    sustainedImpactSamples: number;
  } | null = null;
  private lastTriggerMs = 0;

  constructor(
    config: AccidentDetectorConfig = {
      vehicleCategory: 'CAR',
      sensitivityMode: 'STANDARD',
    },
  ) {
    this.thresholds = resolveThresholds(config);
  }

  updateConfig(config: AccidentDetectorConfig): void {
    this.thresholds = resolveThresholds(config);
  }

  reset(): void {
    this.accelHistory = [];
    this.gyroHistory = [];
    this.speedHistory = [];
    this.pendingImpact = null;
  }

  pushSpeed(sample: SpeedSample): void {
    if (
      typeof sample.speedKmh !== 'number' ||
      !Number.isFinite(sample.speedKmh) ||
      sample.speedKmh < 0
    ) {
      return;
    }
    this.speedHistory.push(sample);
    const cutoff = sample.timestampMs - 30_000;
    this.speedHistory = this.speedHistory.filter((s) => s.timestampMs >= cutoff);
  }

  pushGyro(sample: GyroSample): void {
    this.gyroHistory.push(sample);
    const cutoff = sample.timestampMs - 5_000;
    this.gyroHistory = this.gyroHistory.filter((g) => g.timestampMs >= cutoff);
  }

  pushAccel(sample: AccelSample): AccidentDetectionResult | null {
    this.accelHistory.push(sample);
    const cutoff = sample.timestampMs - 6_000;
    this.accelHistory = this.accelHistory.filter((a) => a.timestampMs >= cutoff);

    // Expo Accelerometer returns units of g (1g ≈ gravity at rest)
    const totalMagG = Math.sqrt(
      sample.x * sample.x + sample.y * sample.y + sample.z * sample.z,
    );
    const dynamicG = Math.abs(totalMagG - 1.0);

    const recentGyro = this.gyroHistory.filter(
      (g) => sample.timestampMs - g.timestampMs <= 1200,
    );
    const peakGyro = recentGyro.reduce((max, g) => {
      const rate = Math.sqrt(g.x * g.x + g.y * g.y + g.z * g.z);
      return Math.max(max, rate);
    }, 0);

    // Track impact candidate (require multi-sample impulse within 300ms to filter single tap spikes)
    if (dynamicG >= this.thresholds.impactThresholdG) {
      const nearSpikes = this.accelHistory.filter((a) => {
        if (sample.timestampMs - a.timestampMs > 300) return false;
        const m = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
        return Math.abs(m - 1.0) >= this.thresholds.impactThresholdG * 0.65;
      }).length;

      const priorCruise = this.resolvePriorCruiseSpeed(sample.timestampMs);

      if (!this.pendingImpact && nearSpikes >= 2) {
        this.pendingImpact = {
          peakDynamicG: dynamicG,
          peakGyroRadSec: peakGyro,
          priorCruiseSpeedKmh: priorCruise,
          impactAtMs: sample.timestampMs,
          sustainedImpactSamples: nearSpikes,
        };
      } else if (this.pendingImpact) {
        this.pendingImpact.peakDynamicG = Math.max(
          this.pendingImpact.peakDynamicG,
          dynamicG,
        );
        this.pendingImpact.peakGyroRadSec = Math.max(
          this.pendingImpact.peakGyroRadSec,
          peakGyro,
        );
      }
      return null;
    }

    if (!this.pendingImpact) {
      return null;
    }

    // Evaluate once settle window completes after impact
    const elapsedSinceImpact = sample.timestampMs - this.pendingImpact.impactAtMs;
    if (elapsedSinceImpact < this.thresholds.settleWindowMs) {
      this.pendingImpact.peakGyroRadSec = Math.max(
        this.pendingImpact.peakGyroRadSec,
        peakGyro,
      );
      return null;
    }

    const candidate = this.pendingImpact;
    this.pendingImpact = null;

    if (
      sample.timestampMs - this.lastTriggerMs <
      this.thresholds.triggerCooldownMs
    ) {
      return null;
    }

    const currentSpeed = this.resolveLatestReliableSpeed(sample.timestampMs);
    const speedDropKmh =
      currentSpeed !== null && candidate.priorCruiseSpeedKmh > 0
        ? Math.max(0, candidate.priorCruiseSpeedKmh - currentSpeed)
        : 0;

    // Post-impact stillness ratio: fraction of samples after t+400ms that are near rest (< 0.45g dynamic)
    const settleSamples = this.accelHistory.filter(
      (a) => a.timestampMs >= candidate.impactAtMs + 400,
    );
    const stillCount = settleSamples.filter((a) => {
      const m = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
      return Math.abs(m - 1.0) < 0.45;
    }).length;
    const postImpactStillnessRatio =
      settleSamples.length > 0 ? stillCount / settleSamples.length : 0;

    let confidenceScore = 0;
    const signalsUsed: string[] = [];

    // Signal 1: Sustained linear impact G-force
    if (candidate.peakDynamicG >= this.thresholds.severeImpactG) {
      confidenceScore += 0.45;
      signalsUsed.push('SEVERE_LINEAR_IMPACT');
    } else if (candidate.peakDynamicG >= this.thresholds.impactThresholdG) {
      confidenceScore += 0.32;
      signalsUsed.push('LINEAR_IMPACT');
    }

    // Signal 2: Corroborated rotational tumble (never triggers alone)
    if (candidate.peakGyroRadSec >= this.thresholds.gyroThresholdRadSec) {
      confidenceScore += 0.24;
      signalsUsed.push('GYROSCOPE_ROTATION');
    }

    // Signal 3: GPS speed kinematics (sudden stop from driving speed)
    if (
      candidate.priorCruiseSpeedKmh >= this.thresholds.minCruiseSpeedKmh &&
      speedDropKmh >= this.thresholds.speedDropThresholdKmh
    ) {
      confidenceScore += 0.28;
      signalsUsed.push('GPS_SUDDEN_DECELERATION');
    }

    // Signal 4: Post-impact stillness (distinguishes pothole/continued driving from crash stop)
    if (postImpactStillnessRatio >= 0.7) {
      confidenceScore += 0.15;
      signalsUsed.push('POST_IMPACT_STILLNESS');
    }

    confidenceScore = Number(Math.min(1, confidenceScore).toFixed(2));

    // Must have >= 2 distinct physical signal families AND >= 0.65 confidence
    const hasCorroboration =
      signalsUsed.includes('GPS_SUDDEN_DECELERATION') ||
      signalsUsed.includes('GYROSCOPE_ROTATION');

    let classification: AccidentClassification = 'NORMAL_MOVEMENT';
    if (confidenceScore >= 0.65 && hasCorroboration && signalsUsed.length >= 2) {
      classification = 'SUSPECTED_ACCIDENT';
      this.lastTriggerMs = sample.timestampMs;
    } else if (confidenceScore >= 0.32) {
      classification = 'ABNORMAL_IMPACT';
    }

    return {
      classification,
      confidenceScore,
      signalsUsed,
      peakDynamicG: Number(candidate.peakDynamicG.toFixed(2)),
      peakGyroRadSec: Number(candidate.peakGyroRadSec.toFixed(2)),
      speedDropKmh: Number(speedDropKmh.toFixed(1)),
      priorCruiseSpeedKmh: Number(candidate.priorCruiseSpeedKmh.toFixed(1)),
      postImpactStillnessRatio: Number(postImpactStillnessRatio.toFixed(2)),
      reason:
        classification === 'SUSPECTED_ACCIDENT'
          ? `Detected ${signalsUsed.join(' + ')} (peak ${candidate.peakDynamicG.toFixed(1)}g)`
          : 'Impact filtered below multi-signal accident threshold',
      detectedAtMs: sample.timestampMs,
    };
  }

  private resolvePriorCruiseSpeed(nowMs: number): number {
    const window = this.speedHistory.filter(
      (s) => s.timestampMs >= nowMs - 20_000 && s.timestampMs <= nowMs - 1500,
    );
    if (window.length === 0) return 0;
    return window.reduce((max, s) => Math.max(max, s.speedKmh), 0);
  }

  private resolveLatestReliableSpeed(nowMs: number): number | null {
    const recent = this.speedHistory.filter(
      (s) =>
        nowMs - s.timestampMs <= 8_000 &&
        (s.accuracyMeters === null || s.accuracyMeters <= 60),
    );
    if (recent.length === 0) return null;
    return recent[recent.length - 1].speedKmh;
  }
}

class AccidentDetectorRuntime {
  private engine = new AccidentDetectionEngine();
  private accelSub: { remove: () => void } | null = null;
  private gyroSub: { remove: () => void } | null = null;
  private running = false;

  async start(
    config: AccidentDetectorConfig,
    onResult: (result: AccidentDetectionResult) => void,
  ): Promise<{ accelerometerAvailable: boolean; gyroscopeAvailable: boolean }> {
    this.stop();
    this.engine.updateConfig(config);
    this.engine.reset();

    const [accelAvail, gyroAvail] = await Promise.all([
      Accelerometer?.isAvailableAsync?.().catch(() => false) ??
        Promise.resolve(false),
      Gyroscope?.isAvailableAsync?.().catch(() => false) ??
        Promise.resolve(false),
    ]);

    if (!accelAvail) {
      return { accelerometerAvailable: false, gyroscopeAvailable: Boolean(gyroAvail) };
    }

    this.running = true;
    Accelerometer.setUpdateInterval(120); // ~8Hz battery-balanced driving rate
    this.accelSub = Accelerometer.addListener(({ x, y, z }) => {
      if (!this.running) return;
      const result = this.engine.pushAccel({
        x,
        y,
        z,
        timestampMs: Date.now(),
      });
      if (result && result.classification === 'SUSPECTED_ACCIDENT') {
        onResult(result);
      }
    });

    if (gyroAvail) {
      Gyroscope.setUpdateInterval(150);
      this.gyroSub = Gyroscope.addListener(({ x, y, z }) => {
        if (!this.running) return;
        this.engine.pushGyro({ x, y, z, timestampMs: Date.now() });
      });
    }

    return {
      accelerometerAvailable: true,
      gyroscopeAvailable: Boolean(gyroAvail),
    };
  }

  pushGpsSpeed(speedMs: number | null | undefined, accuracy: number | null | undefined): void {
    if (!this.running || speedMs == null || !Number.isFinite(speedMs) || speedMs < 0) {
      return;
    }
    this.engine.pushSpeed({
      speedKmh: speedMs * 3.6,
      accuracyMeters: accuracy ?? null,
      timestampMs: Date.now(),
    });
  }

  isRunning(): boolean {
    return this.running;
  }

  stop(): void {
    this.running = false;
    this.accelSub?.remove();
    this.gyroSub?.remove();
    this.accelSub = null;
    this.gyroSub = null;
  }
}

export const accidentDetectorService = new AccidentDetectorRuntime();
