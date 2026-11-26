import { decodePolyline } from './polyline';

describe('decodePolyline (mobile)', () => {
  it('decodes polyline string into coordinates array', () => {
    // Encoded polyline with precision 6
    const coords = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 6);
    expect(coords.length).toBeGreaterThan(1);
    expect(Array.isArray(coords[0])).toBe(true);
    expect(typeof coords[0][0]).toBe('number'); // lon
    expect(typeof coords[0][1]).toBe('number'); // lat
  });

  it('handles empty or invalid string gracefully', () => {
    expect(decodePolyline('')).toEqual([]);
    expect(decodePolyline('a')).toEqual([]);
  });

  it('parses dual route response legs into GeoJSON coordinates', () => {
    const mockSafeRouteResponse = {
      tripId: 'trip-123',
      recommended: {
        legs: [{ shape: '_p~iF~ps|U_ulLnnqC_mqNvxq`@' }],
      },
      shortest: {
        legs: [{ shape: '_p~iF~ps|U_ulLnnqC_mqNvxq`@' }],
      },
    };

    const recommendedCoords = mockSafeRouteResponse.recommended.legs.flatMap(
      (leg) => decodePolyline(leg.shape, 6),
    );
    const shortestCoords = mockSafeRouteResponse.shortest.legs.flatMap((leg) =>
      decodePolyline(leg.shape, 6),
    );

    expect(recommendedCoords.length).toBeGreaterThan(1);
    expect(shortestCoords.length).toBeGreaterThan(1);
    expect(recommendedCoords[0]).toEqual(shortestCoords[0]);
  });
});
