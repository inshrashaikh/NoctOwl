import type { SQLiteDatabase } from 'expo-sqlite';
import { apiClient } from './client';
import {
  confirmCommuterArrival,
  createCommuterJourney,
  createConfidentialIncident,
  createEscortOrBuddyRequest,
  escalateConfidentialIncident,
  evaluatePickupDrop,
  evaluateSafeWaiting,
  fetchCommuterDashboard,
  fetchDriverDashboard,
  fetchHealthcareDashboard,
  recordDriverFatigueCheckIn,
  recordHealthcareBuddyCheckIn,
  respondEscortOrBuddyRequest,
  startHealthcareBuddySession,
  triggerRoadsideRescue,
  triggerWorkplaceDuress,
  updateDuressLocation,
} from './roleModules';
import { enqueue, setAuthValue } from '../db/queue';
import { useAuthStore } from '../store/authStore';
import { isTerminalSyncError } from '../sync/syncEngine';
import {
  mapRoleCodeToModule,
  resolveAvailableRoleModules,
} from '../theme/noctowlTheme';

jest.mock('./client', () => ({
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
  },
}));

jest.mock('../db/migrations', () => ({
  getDatabase: jest.fn(),
}));

describe('Role-Based Safety Modules & Universal Common Hub (Mobile)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('keeps Multi-Modal & Safe Waiting Hub (COMMUTER) available to EVERY role and exposes only Driver and Healthcare role modules', () => {
    expect(mapRoleCodeToModule('DRIVER')).toBe('DRIVER');
    expect(mapRoleCodeToModule('DELIVERY_PARTNER')).toBe('DRIVER');
    expect(mapRoleCodeToModule('NURSE')).toBe('HEALTHCARE');
    expect(mapRoleCodeToModule('DOCTOR')).toBe('HEALTHCARE');
    expect(mapRoleCodeToModule('HOSPITAL_STAFF')).toBe('HEALTHCARE');
    expect(mapRoleCodeToModule('STUDENT')).toBe('COMMUTER');
    expect(mapRoleCodeToModule('PASSENGER')).toBe('COMMUTER');
    expect(mapRoleCodeToModule('GENERAL_COMMUTER')).toBe('COMMUTER');
    expect(mapRoleCodeToModule('GUARDIAN')).toBe('COMMUTER');
    expect(mapRoleCodeToModule('SECURITY_GUARD')).toBeNull();

    // Driver + Healthcare multi-role user gets universal Journey Hub + Driver + Healthcare
    const multi = resolveAvailableRoleModules(
      ['DRIVER', 'NURSE'],
      ['navigation:use', 'role:driver', 'role:healthcare'],
    );
    expect(multi).toEqual(['COMMUTER', 'DRIVER', 'HEALTHCARE']);

    // Student / Commuter / Guardian gets universal Journey Hub
    const student = resolveAvailableRoleModules(['STUDENT'], ['navigation:use']);
    expect(student).toEqual(['COMMUTER']);
  });

  it('dispatches Driver, Healthcare (Silent SOS, Staff Escorts & Buddy, Confidential Reports), and Universal Journey Hub APIs cleanly', async () => {
    (apiClient.get as jest.Mock).mockResolvedValue({ data: { ok: true } });
    (apiClient.post as jest.Mock).mockResolvedValue({ data: { id: 'res-1' } });
    (apiClient.patch as jest.Mock).mockResolvedValue({ data: { id: 'upd-1' } });

    // Driver
    await fetchDriverDashboard();
    expect(apiClient.get).toHaveBeenCalledWith('/role-modules/driver/dashboard');
    await recordDriverFatigueCheckIn({
      action: 'CHECK_IN',
      fatigueScore: 3,
      symptoms: ['EYESTRAIN'],
    });
    await evaluatePickupDrop({ lat: 19.8762, lon: 75.3433, label: 'Stop A' });
    await triggerRoadsideRescue({
      lat: 19.8762,
      lon: 75.3433,
      issueSummary: 'Flat tire on bypass',
      consentGranted: true,
    });

    // Healthcare 1: Silent SOS & Rapid Response
    await fetchHealthcareDashboard();
    await triggerWorkplaceDuress({
      locationLabel: 'Seminar Room 3F',
      lat: 19.8762,
      lon: 75.3433,
      silentMode: true,
      ackTimeoutSeconds: 120,
    });
    expect(apiClient.post).toHaveBeenCalledWith(
      '/role-modules/healthcare/duress',
      expect.objectContaining({ silentMode: true, ackTimeoutSeconds: 120 }),
    );
    await updateDuressLocation('alert-1', 19.8765, 75.3439);
    expect(apiClient.patch).toHaveBeenCalledWith(
      '/role-modules/healthcare/duress/alert-1/location',
      { lat: 19.8765, lon: 75.3439 },
    );

    // Healthcare 2: Staff Escort & Night-Shift Buddy Check-Ins
    await createEscortOrBuddyRequest({
      requestType: 'STAFF_ESCORT',
      originLabel: 'ER Exit',
      destinationLabel: 'Intern Hostel',
    });
    expect(apiClient.post).toHaveBeenCalledWith(
      '/role-modules/healthcare/escorts',
      expect.objectContaining({ requestType: 'STAFF_ESCORT' }),
    );
    await respondEscortOrBuddyRequest('esc-1', 'COMPLETE');
    await startHealthcareBuddySession({
      shiftLabel: 'Night ICU Duty',
      checkInIntervalMinutes: 30,
      graceMinutes: 5,
    });
    await recordHealthcareBuddyCheckIn({ sessionId: 'hbs-1' });
    expect(apiClient.post).toHaveBeenCalledWith(
      '/role-modules/healthcare/buddy-sessions/check-in',
      { sessionId: 'hbs-1' },
    );

    // Healthcare 3: Confidential Incident Reporting
    await createConfidentialIncident({
      locationArea: 'Ward 4 Corridor',
      category: 'HARASSMENT',
      description: 'Intimidating behavior near duty room',
      isAnonymous: true,
      attachments: [
        {
          attachmentType: 'DOCUMENT_REF',
          label: 'Shift Roster Proof',
          referenceValue: 'sha256:9988',
        },
      ],
    });
    expect(apiClient.post).toHaveBeenCalledWith(
      '/role-modules/healthcare/incidents',
      expect.objectContaining({ category: 'HARASSMENT', isAnonymous: true }),
    );
    await escalateConfidentialIncident('inc-1', 'Internal Committee');

    // Common Multi-Modal Journey Hub
    await fetchCommuterDashboard();
    await createCommuterJourney({
      title: 'Homeward Chain',
      originLabel: 'Station',
      destinationLabel: 'Hostel',
      legs: [{ mode: 'BUS', fromLabel: 'Station', toLabel: 'Cidco' }],
    });
    await evaluateSafeWaiting(19.8762, 75.3433, 1200);
    await confirmCommuterArrival('cj-1', 'ARRIVED');
  });

  it('queues offline Healthcare Silent SOS, Buddy Check-In, Driver Fatigue, and Arrival Confirm into SQLite cleanly', async () => {
    const runAsync = jest.fn().mockResolvedValue(undefined);
    const dbMock = { runAsync } as unknown as SQLiteDatabase;

    await enqueue(
      'HEALTHCARE_SILENT_SOS',
      { locationLabel: 'ER Wing B', silentMode: true },
      '2026-12-09T10:00:00.000Z',
      dbMock,
    );
    await enqueue(
      'HEALTHCARE_BUDDY_CHECKIN',
      { sessionId: 'hbs-1' },
      '2026-12-09T10:02:00.000Z',
      dbMock,
    );
    await enqueue(
      'DRIVER_FATIGUE_CHECKIN',
      { action: 'CHECK_IN', fatigueScore: 4 },
      '2026-12-09T10:03:00.000Z',
      dbMock,
    );
    await enqueue(
      'COMMUTER_ARRIVAL_CONFIRM',
      { journeyId: 'cj-1', outcome: 'ARRIVED' },
      '2026-12-09T10:15:00.000Z',
      dbMock,
    );

    expect(runAsync).toHaveBeenCalledTimes(4);
    expect(
      isTerminalSyncError('Missing required role permission: role:healthcare'),
    ).toBe(true);
  });

  it('persists multi-role profile metadata in authStore cleanly', async () => {
    const kv = new Map<string, string>();
    const dbMock = {
      runAsync: jest.fn(async (_sql: string, params: unknown[]) => {
        if (params && params.length === 2) {
          kv.set(String(params[0]), String(params[1]));
        }
      }),
      getFirstAsync: jest.fn(async (_sql: string, params: unknown[]) => {
        const key = String(params?.[0] ?? '');
        const val = kv.get(key);
        return val !== undefined ? { value: val } : null;
      }),
    };

    const migrationsMod = require('../db/migrations') as {
      getDatabase: jest.Mock;
    };
    migrationsMod.getDatabase.mockResolvedValue(dbMock);

    await setAuthValue('activeRoleCode', 'NURSE', dbMock as never);
    await setAuthValue(
      'rolesJson',
      JSON.stringify(['NURSE', 'GENERAL_COMMUTER']),
      dbMock as never,
    );
    await setAuthValue(
      'permissionsJson',
      JSON.stringify(['role:healthcare', 'navigation:use']),
      dbMock as never,
    );

    await useAuthStore.getState().hydrateFromDb();
    const state = useAuthStore.getState();
    expect(state.activeRoleCode).toBe('NURSE');
    expect(state.roles).toEqual(['NURSE', 'GENERAL_COMMUTER']);
    expect(state.permissions).toEqual(['role:healthcare', 'navigation:use']);
  });
});
