import { Accelerometer, Gyroscope } from 'expo-sensors';
import {
  ACCEL_THRESHOLD,
  BRAKE_THRESHOLD,
  CORNER_THRESHOLD,
  HarshEventDetector,
} from './harsh-event-detector';

jest.mock('expo-sensors', () => {
  return {
    Accelerometer: {
      setUpdateInterval: jest.fn(),
      addListener: jest.fn(),
    },
    Gyroscope: {
      setUpdateInterval: jest.fn(),
      addListener: jest.fn(),
    },
  };
});

describe('HarshEventDetector', () => {
  let detector: HarshEventDetector;
  let accelCallback: (data: { x: number; y: number; z: number }) => void;
  let gyroCallback: (data: { x: number; y: number; z: number }) => void;
  const mockRemoveAccel = jest.fn();
  const mockRemoveGyro = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (Accelerometer.addListener as jest.Mock).mockImplementation((cb) => {
      accelCallback = cb;
      return { remove: mockRemoveAccel };
    });
    (Gyroscope.addListener as jest.Mock).mockImplementation((cb) => {
      gyroCallback = cb;
      return { remove: mockRemoveGyro };
    });
    detector = new HarshEventDetector();
  });

  afterEach(() => {
    detector.stop();
  });

  it('triggers HARSH_BRAKE on sudden deceleration exceeding brake threshold', () => {
    const onEvent = jest.fn();
    detector.start(onEvent);

    // y = -0.5G -> forwardAccel = -0.5 * 9.81 = -4.905 m/s² (< -3.5)
    accelCallback({ x: 0, y: -0.5, z: 0 });

    expect(onEvent).toHaveBeenCalledWith('HARSH_BRAKE');
  });

  it('triggers HARSH_ACCEL on rapid acceleration exceeding accel threshold', () => {
    const onEvent = jest.fn();
    detector.start(onEvent);

    // y = +0.4G -> forwardAccel = 0.4 * 9.81 = 3.924 m/s² (> 3.0)
    accelCallback({ x: 0, y: 0.4, z: 0 });

    expect(onEvent).toHaveBeenCalledWith('HARSH_ACCEL');
  });

  it('triggers HARSH_CORNER when rotation rate exceeds corner threshold', () => {
    const onEvent = jest.fn();
    detector.start(onEvent);

    // rotationRate = sqrt(1.2^2 + 1.2^2) = ~1.697 rad/s (> 1.5)
    gyroCallback({ x: 1.2, y: 1.2, z: 0 });

    expect(onEvent).toHaveBeenCalledWith('HARSH_CORNER');
  });

  it('respects 5-second cooldown and ignores events fired within cooldown window', () => {
    const onEvent = jest.fn();
    detector.start(onEvent);

    // First event fires
    accelCallback({ x: 0, y: -0.5, z: 0 });
    expect(onEvent).toHaveBeenCalledTimes(1);

    // Immediate second event within cooldown is suppressed
    accelCallback({ x: 0, y: -0.6, z: 0 });
    expect(onEvent).toHaveBeenCalledTimes(1);
  });

  it('does not false-trigger on static 1g portrait gravity at rest', () => {
    const onEvent = jest.fn();
    detector.start(onEvent);

    for (let i = 0; i < 15; i += 1) {
      accelCallback({ x: 0.02, y: 0.99, z: 0.14 });
    }

    expect(onEvent).not.toHaveBeenCalled();
  });

  it('removes subscriptions when stopped', () => {
    detector.start(jest.fn());
    detector.stop();

    expect(mockRemoveAccel).toHaveBeenCalled();
    expect(mockRemoveGyro).toHaveBeenCalled();
  });
});
