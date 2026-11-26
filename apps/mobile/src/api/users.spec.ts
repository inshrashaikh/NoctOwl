import { apiClient } from './client';
import { calculateSafeRoute, safeCheck } from './trips';
import {
  createGuardian,
  deleteGuardian,
  getProfile,
  listGuardians,
  updateEscalationConfig,
  updateOnboarding,
} from './users';

jest.mock('./client', () => ({
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
  },
}));

describe('Mobile Users & Safe Routing API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('updateOnboarding', () => {
    it('patches /users/me/onboarding with profession, gender, and home location', async () => {
      (apiClient.patch as jest.Mock).mockResolvedValue({
        data: {
          id: 'user-1',
          profession: 'WOMEN_SAFETY',
          gender: 'FEMALE',
          homeLat: 19.8762,
          homeLon: 75.3433,
        },
      });

      const res = await updateOnboarding({
        profession: 'WOMEN_SAFETY',
        gender: 'FEMALE',
        homeLat: 19.8762,
        homeLon: 75.3433,
      });

      expect(apiClient.patch).toHaveBeenCalledWith('/users/me/onboarding', {
        profession: 'WOMEN_SAFETY',
        gender: 'FEMALE',
        homeLat: 19.8762,
        homeLon: 75.3433,
      });
      expect(res.profession).toBe('WOMEN_SAFETY');
    });
  });

  describe('Guardians and Escalation', () => {
    it('lists guardians from /users/me/guardians', async () => {
      (apiClient.get as jest.Mock).mockResolvedValue({
        data: [{ id: 'g-1', name: 'Papa', phone: '+919876543210', priority: 1 }],
      });

      const list = await listGuardians();
      expect(apiClient.get).toHaveBeenCalledWith('/users/me/guardians');
      expect(list).toHaveLength(1);
      expect(list[0].name).toBe('Papa');
    });

    it('creates a guardian via POST /users/me/guardians', async () => {
      (apiClient.post as jest.Mock).mockResolvedValue({
        data: { id: 'g-1', name: 'Papa', phone: '+919876543210', priority: 1 },
      });

      const res = await createGuardian({
        name: 'Papa',
        phone: '+919876543210',
      });
      expect(apiClient.post).toHaveBeenCalledWith('/users/me/guardians', {
        name: 'Papa',
        phone: '+919876543210',
      });
      expect(res.id).toBe('g-1');
    });

    it('deletes guardian via DELETE /users/me/guardians/:id', async () => {
      (apiClient.delete as jest.Mock).mockResolvedValue({
        data: { id: 'g-1' },
      });

      const res = await deleteGuardian('g-1');
      expect(apiClient.delete).toHaveBeenCalledWith('/users/me/guardians/g-1');
      expect(res.id).toBe('g-1');
    });

    it('updates escalation configuration via PATCH /users/me/escalation-config', async () => {
      (apiClient.patch as jest.Mock).mockResolvedValue({
        data: {
          id: 'user-1',
          escalationConfig: {
            push: true,
            sms: true,
            call: true,
            smsDelay: 60,
            callDelay: 180,
          },
        },
      });

      const res = await updateEscalationConfig({
        push: true,
        sms: true,
        call: true,
        smsDelay: 60,
        callDelay: 180,
      });

      expect(apiClient.patch).toHaveBeenCalledWith(
        '/users/me/escalation-config',
        {
          push: true,
          sms: true,
          call: true,
          smsDelay: 60,
          callDelay: 180,
        },
      );
      expect(res.escalationConfig?.smsDelay).toBe(60);
    });
  });

  describe('Safe Route & Safe Check', () => {
    it('calls POST /trips/:id/safe-route and returns recommended + shortest routes', async () => {
      (apiClient.post as jest.Mock).mockResolvedValue({
        data: {
          tripId: 'trip-1',
          recommended: { distanceKm: 5.2, etaMinutes: 12, recommended: true, legs: [] },
          shortest: { distanceKm: 4.8, etaMinutes: 11, recommended: false, legs: [] },
          riskScore: 1.5,
          riskFactors: ['Station south exit'],
        },
      });

      const res = await calculateSafeRoute('trip-1');
      expect(apiClient.post).toHaveBeenCalledWith('/trips/trip-1/safe-route');
      expect(res.recommended.recommended).toBe(true);
      expect(res.shortest.recommended).toBe(false);

      // Also verify destination coords passed in POST body
      await calculateSafeRoute('trip-1', { endLat: 19.87, endLon: 75.34 });
      expect(apiClient.post).toHaveBeenCalledWith('/trips/trip-1/safe-route', {
        endLat: 19.87,
        endLon: 75.34,
      });
    });

    it('handles fallback route with fallback flag and reason', async () => {
      (apiClient.post as jest.Mock).mockResolvedValue({
        data: {
          tripId: 'trip-1',
          recommended: { distanceKm: 5.2, etaMinutes: 12, recommended: true, legs: [] },
          shortest: { distanceKm: 5.2, etaMinutes: 12, recommended: false, legs: [] },
          riskScore: 0.05,
          riskFactors: [],
          fallback: true,
          reason: 'valhalla_timeout',
        },
      });

      const res = await calculateSafeRoute('trip-1');
      expect(res.fallback).toBe(true);
      expect(res.reason).toBe('valhalla_timeout');
    });

    it('calls POST /trips/:id/safe-check to acknowledge safety and cancel escalation', async () => {
      (apiClient.post as jest.Mock).mockResolvedValue({
        data: { status: 'SAFE', message: 'Inactivity check acknowledged' },
      });

      const res = await safeCheck('trip-1');
      expect(apiClient.post).toHaveBeenCalledWith('/trips/trip-1/safe-check');
      expect(res.status).toBe('SAFE');
    });
  });
});
