import {
  calculateTripRoute,
  updateTripDestination,
} from '../api/trips';
import {
  findVerifiedEscapePlaces,
  routeActiveTripToEscapePlace,
} from './escapePlanner';

jest.mock('../api/trips', () => ({
  updateTripDestination: jest.fn(),
  calculateTripRoute: jest.fn(),
}));

describe('escapePlanner', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('never invents safe places when offline or without GPS', async () => {
    const fetchMock = jest.fn();
    const offline = await findVerifiedEscapePlaces(
      { lat: 19.88, lon: 75.34, timestamp: '2026-12-05T17:00:00Z' },
      false,
      fetchMock as unknown as typeof fetch,
    );
    expect(offline.ok).toBe(false);
    if (!offline.ok) {
      expect(offline.reason).toBe('offline');
    }

    const noGps = await findVerifiedEscapePlaces(
      null,
      true,
      fetchMock as unknown as typeof fetch,
    );
    expect(noGps.ok).toBe(false);
    if (!noGps.ok) {
      expect(noGps.reason).toBe('no-location');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('parses and sorts verified OSM police/hospital/staffed places by distance', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        elements: [
          {
            id: 1,
            lat: 19.89,
            lon: 75.35,
            tags: { amenity: 'hospital', name: 'City Care Hospital' },
          },
          {
            id: 2,
            lat: 19.883,
            lon: 75.349,
            tags: { amenity: 'police', name: 'Central Police Station' },
          },
        ],
      }),
    });

    const res = await findVerifiedEscapePlaces(
      { lat: 19.882, lon: 75.349, timestamp: '2026-12-05T17:00:00Z' },
      true,
      fetchMock as unknown as typeof fetch,
    );

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.places).toHaveLength(2);
      expect(res.places[0].name).toBe('Central Police Station');
      expect(res.places[0].category).toBe('police');
      expect(res.places[0].distanceMeters).toBeLessThan(res.places[1].distanceMeters);
    }
  });

  it('integrates selected escape place with Valhalla trip routing', async () => {
    (updateTripDestination as jest.Mock).mockResolvedValueOnce({ id: 'trip-1' });
    (calculateTripRoute as jest.Mock).mockResolvedValueOnce({
      tripId: 'trip-1',
      distanceKm: 1.8,
      etaMinutes: 6,
    });

    const res = await routeActiveTripToEscapePlace('trip-1', {
      id: 'osm-2',
      name: 'Central Police Station',
      category: 'police',
      lat: 19.883,
      lon: 75.349,
      distanceMeters: 120,
      reason: 'Verified police station',
    });

    expect(res.ok).toBe(true);
    expect(res.message).toContain('Valhalla');
    expect(res.message).toContain('6 min');
  });
});
