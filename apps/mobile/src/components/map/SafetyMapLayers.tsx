import {
  GeoJSONSource,
  Images,
  Layer,
} from '@maplibre/maplibre-react-native';
import React, { memo, useMemo } from 'react';
import {
  AggregatedGridCellDto,
  IntelligenceMarkerDto,
  LightingSegmentDto,
  markersToGeoJson,
  SafetyZoneFeatureDto,
  safetyZonesToGeoJson,
} from '../../api/nightIntelligence';
import {
  filterMarkersByPreferences,
  filterSafetyZonesByPreferences,
  MapLayerPreferences,
} from '../../store/mapSettingsStore';
import type { MapThemeMode } from '../nightMap/nightMapTheme';

export const MAP_SYMBOL_TEXT_FONT = ['Noto Sans Regular'];

export const MAP_ICON_ASSETS = {
  'user-arrow': require('../../../assets/map-icons/user-arrow.png'),
  'destination-pin': require('../../../assets/map-icons/destination-pin.png'),
  'poi-hospital': require('../../../assets/map-icons/poi-hospital.png'),
  'poi-police': require('../../../assets/map-icons/poi-police.png'),
  'poi-pharmacy': require('../../../assets/map-icons/poi-pharmacy.png'),
  'poi-fuel': require('../../../assets/map-icons/poi-fuel.png'),
  'poi-transit': require('../../../assets/map-icons/poi-transit.png'),
  'poi-hazard': require('../../../assets/map-icons/poi-hazard.png'),
  'poi-report': require('../../../assets/map-icons/poi-report.png'),
  'poi-haven': require('../../../assets/map-icons/poi-haven.png'),
};

interface SafetyMapLayersProps {
  mapTheme: MapThemeMode;
  preferences: MapLayerPreferences;
  markers: IntelligenceMarkerDto[];
  safetyZones?: SafetyZoneFeatureDto[];
  lightingSegments?: LightingSegmentDto[];
  activityCells?: AggregatedGridCellDto[];
  incidentCells?: AggregatedGridCellDto[];
  showHeatmaps?: boolean;
  onPressMarker?: (marker: IntelligenceMarkerDto) => void;
  onPressSafetyZone?: (zone: SafetyZoneFeatureDto) => void;
  onPressCluster?: (lon: number, lat: number) => void;
}

function SafetyMapLayersInner({
  mapTheme,
  preferences,
  markers,
  safetyZones = [],
  showHeatmaps = true,
  onPressMarker,
  onPressSafetyZone,
  onPressCluster,
}: SafetyMapLayersProps): React.JSX.Element {
  const isNight = mapTheme === 'night';

  const visibleMarkers = useMemo(
    () => filterMarkersByPreferences(markers, preferences).slice(0, 260),
    [markers, preferences],
  );

  const visibleZones = useMemo(
    () =>
      showHeatmaps ? filterSafetyZonesByPreferences(safetyZones, preferences) : [],
    [safetyZones, preferences, showHeatmaps],
  );

  const safetyZonesGeoJson = useMemo(() => {
    const fc = safetyZonesToGeoJson(visibleZones);
    if (!isNight) return fc;
    return {
      ...fc,
      features: fc.features.map((f) => {
        const base = Number(f.properties?.fillOpacity ?? 0.16);
        return {
          ...f,
          properties: {
            ...f.properties,
            fillOpacity: Number(Math.min(0.32, base * 1.35).toFixed(2)),
          },
        };
      }),
    };
  }, [visibleZones, isNight]);

  const markersGeoJson = useMemo(
    () => markersToGeoJson(visibleMarkers),
    [visibleMarkers],
  );

  const labelTextColor = isNight ? '#F8FAFC' : '#0F172A';
  const labelHaloColor = isNight ? '#040814' : '#FFFFFF';

  return (
    <>
      <Images images={MAP_ICON_ASSETS} />

      {/* Circular Geographic Safety, Risk & Unknown-Data Zones (compact, non-clustered, zoom-scaled) */}
      <GeoJSONSource
        id="safety-zone-circles"
        data={safetyZonesGeoJson}
        tolerance={0.5}
        onPress={(e) => {
          try {
            const feature = e?.nativeEvent?.features?.[0];
            if (!feature) return;
            e.stopPropagation?.();
            const props = (feature.properties ?? {}) as Record<string, unknown>;
            const id = String(props.id ?? '');
            const found = visibleZones.find((z) => z.id === id);
            if (found) {
              onPressSafetyZone?.(found);
            }
          } catch {
            // Ignore transient native hit-test misses
          }
        }}
      >
        <Layer
          id="safety-zone-unknown-fill"
          type="circle"
          minzoom={11.5}
          filter={['==', ['get', 'zoneLevel'], 'UNKNOWN_DATA']}
          paint={{
            'circle-radius': [
              'interpolate',
              ['linear'],
              ['zoom'],
              11.5,
              5,
              13,
              8,
              15,
              12,
              17,
              16,
            ],
            'circle-color': ['get', 'color'],
            'circle-opacity': isNight ? 0.14 : 0.08,
            'circle-stroke-width': 1,
            'circle-stroke-color': ['get', 'color'],
            'circle-stroke-opacity': 0.36,
          }}
        />
        <Layer
          id="safety-zone-circle-fill"
          type="circle"
          minzoom={10.5}
          filter={['!=', ['get', 'zoneLevel'], 'UNKNOWN_DATA']}
          paint={{
            'circle-radius': [
              'interpolate',
              ['linear'],
              ['zoom'],
              10.5,
              4.5,
              12,
              7,
              13,
              10,
              15,
              14,
              17,
              20,
            ],
            'circle-color': ['get', 'color'],
            'circle-opacity': ['coalesce', ['get', 'fillOpacity'], 0.12],
            'circle-stroke-width': 1.3,
            'circle-stroke-color': ['get', 'color'],
            'circle-stroke-opacity': ['coalesce', ['get', 'strokeOpacity'], 0.56],
          }}
        />
      </GeoJSONSource>

      {/* Native Collision-Avoided POI & Hazard Symbol Markers (no numbered blue cluster blobs) */}
      <GeoJSONSource
        id="safety-poi-markers"
        data={markersGeoJson}
        tolerance={0.5}
        onPress={(e) => {
          try {
            const feature = e?.nativeEvent?.features?.[0];
            if (!feature) return;
            e.stopPropagation?.();
            const props = (feature.properties ?? {}) as Record<string, unknown>;
            const id = String(props.id ?? '');
            const found = visibleMarkers.find((m) => m.id === id);
            if (found) {
              onPressMarker?.(found);
            }
          } catch {
            // Ignore transient native hit-test misses
          }
        }}
      >
        <Layer
          id="safety-poi-priority"
          type="symbol"
          minzoom={10.5}
          filter={['==', ['get', 'priority'], 1]}
          layout={{
            'icon-image': ['get', 'icon'],
            'icon-size': [
              'interpolate',
              ['linear'],
              ['zoom'],
              10.5,
              0.4,
              13,
              0.52,
              16,
              0.68,
            ],
            'icon-allow-overlap': false,
            'icon-ignore-placement': false,
            'icon-padding': 5,
            'symbol-sort-key': 1,
            'text-field': preferences.showLabels
              ? ['step', ['zoom'], '', 13.5, ['get', 'name']]
              : '',
            'text-font': MAP_SYMBOL_TEXT_FONT,
            'text-size': 11,
            'text-offset': [0, 1.4],
            'text-anchor': 'top',
            'text-max-width': 10,
            'text-optional': true,
            'text-allow-overlap': false,
          }}
          paint={{
            'text-color': labelTextColor,
            'text-halo-color': labelHaloColor,
            'text-halo-width': 1.6,
          }}
        />
        <Layer
          id="safety-poi-secondary"
          type="symbol"
          minzoom={12.5}
          filter={['!=', ['get', 'priority'], 1]}
          layout={{
            'icon-image': ['get', 'icon'],
            'icon-size': [
              'interpolate',
              ['linear'],
              ['zoom'],
              12.5,
              0.42,
              14.5,
              0.54,
              16,
              0.64,
            ],
            'icon-allow-overlap': false,
            'icon-ignore-placement': false,
            'icon-padding': 5,
            'symbol-sort-key': 2,
            'text-field': preferences.showLabels
              ? ['step', ['zoom'], '', 14, ['get', 'name']]
              : '',
            'text-font': MAP_SYMBOL_TEXT_FONT,
            'text-size': 10.5,
            'text-offset': [0, 1.35],
            'text-anchor': 'top',
            'text-max-width': 10,
            'text-optional': true,
            'text-allow-overlap': false,
          }}
          paint={{
            'text-color': labelTextColor,
            'text-halo-color': labelHaloColor,
            'text-halo-width': 1.6,
          }}
        />
      </GeoJSONSource>
    </>
  );
}

export const SafetyMapLayers = memo(SafetyMapLayersInner);
