import { Accelerometer, Gyroscope } from 'expo-sensors';

// Thresholds (tunable)
export const BRAKE_THRESHOLD = -3.5; // m/s² (harsh braking)
export const ACCEL_THRESHOLD = 3.0; // m/s² (harsh acceleration)
export const CORNER_THRESHOLD = 1.5; // rad/s (harsh cornering)

export type HarshEventType = 'HARSH_BRAKE' | 'HARSH_ACCEL' | 'HARSH_CORNER';

export class HarshEventDetector {
  private lastEventTime = 0;
  private readonly COOLDOWN_MS = 5000; // 5s between events
  private accelSubscription: { remove: () => void } | null = null;
  private gyroSubscription: { remove: () => void } | null = null;

  start(onEvent: (type: HarshEventType) => void): void {
    if (typeof Accelerometer?.setUpdateInterval === 'function') {
      Accelerometer.setUpdateInterval(200); // 5Hz
    }
    if (typeof Gyroscope?.setUpdateInterval === 'function') {
      Gyroscope.setUpdateInterval(200);
    }

    if (typeof Accelerometer?.addListener === 'function') {
      this.accelSubscription = Accelerometer.addListener(({ y }) => {
        // y-axis is forward/backward in portrait
        const forwardAccel = y * 9.81;
        if (
          forwardAccel < BRAKE_THRESHOLD &&
          Date.now() - this.lastEventTime > this.COOLDOWN_MS
        ) {
          this.lastEventTime = Date.now();
          onEvent('HARSH_BRAKE');
        } else if (
          forwardAccel > ACCEL_THRESHOLD &&
          Date.now() - this.lastEventTime > this.COOLDOWN_MS
        ) {
          this.lastEventTime = Date.now();
          onEvent('HARSH_ACCEL');
        }
      });
    }

    if (typeof Gyroscope?.addListener === 'function') {
      this.gyroSubscription = Gyroscope.addListener(({ x, y, z }) => {
        const rotationRate = Math.sqrt(x * x + y * y + z * z);
        if (
          rotationRate > CORNER_THRESHOLD &&
          Date.now() - this.lastEventTime > this.COOLDOWN_MS
        ) {
          this.lastEventTime = Date.now();
          onEvent('HARSH_CORNER');
        }
      });
    }
  }

  stop(): void {
    this.accelSubscription?.remove();
    this.gyroSubscription?.remove();
    this.accelSubscription = null;
    this.gyroSubscription = null;
  }
}
