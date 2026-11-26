/**
 * Decodes a polyline encoded string (Valhalla precision 1e6 default).
 * Returns array of [longitude, latitude] coordinates for GeoJSON compatibility.
 */
export function decodePolyline(
  encoded: string,
  precision: number = 6,
): [number, number][] {
  if (!encoded || typeof encoded !== 'string' || encoded.length < 2) {
    return [];
  }
  const factor = Math.pow(10, precision);
  const coordinates: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;

  try {
    while (index < encoded.length) {
      let b: number;
      let shift = 0;
      let result = 0;
      do {
        if (index >= encoded.length) return coordinates;
        b = encoded.charCodeAt(index++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      const dlat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
      lat += dlat;

      if (index >= encoded.length) return coordinates;

      shift = 0;
      result = 0;
      do {
        if (index >= encoded.length) return coordinates;
        b = encoded.charCodeAt(index++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      const dlon = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
      lon += dlon;

      coordinates.push([lon / factor, lat / factor]);
    }
  } catch {
    return [];
  }

  return coordinates;
}
