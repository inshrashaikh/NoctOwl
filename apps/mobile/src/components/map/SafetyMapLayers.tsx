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
  const clusterFillColor = isNight ? '#0EA5E9' : '#2563EB';
  const clusterStrokeColor = isNight ? '#0F172A' : '#FFFFFF';

  return (
    <>
      <Images images={MAP_ICON_ASSETS} />

      {/* Circular Geographic Safety, Risk & Unknown-Data Zones (compact zoom-scaled + clustered at low zoom) */}
      <GeoJSONSource
        id="safety-zone-circles"
        data={safetyZonesGeoJson}
        cluster
        clusterRadius={38}
        clusterMaxZoom={12}
        tolerance={0.5}
        onPress={(e) => {
          try {
            const feature = e?.nativeEvent?.features?.[0];
            if (!feature) return;
            e.stopPropagation?.();
            const props = (feature.properties ?? {}) as Record<string, unknown>;
            if (props.cluster && feature.geometry?.type === 'Point') {
              const coords = feature.geometry.coordinates;
              if (Array.isArray(coords) && coords.length >= 2) {
                onPressCluster?.(Number(coords[0]), Number(coords[1]));
              }
              return;
            }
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
          id="safety-zone-clusters"
          type="circle"
          filter={['has', 'point_count']}
          paint={{
            'circle-color': isNight ? '#334155' : '#475569',
            'circle-radius': [
              'step',
              ['get', 'point_count'],
              12,
              6,
              15,
              15,
              18,
            ],
            'circle-stroke-width': 2,
            'circle-stroke-color': clusterStrokeColor,
            'circle-opacity': 0.88,
          }}
        />
        <Layer
          id="safety-zone-cluster-count"
          type="symbol"
          filter={['has', 'point_count']}
          layout={{
            'text-field': ['to-string', ['get', 'point_count']],
            'text-font': MAP_SYMBOL_TEXT_FONT,
            'text-size': 11,
            'text-allow-overlap': true,
          }}
          paint={{
            'text-color': '#FFFFFF',
          }}
        />
        <Layer
          id="safety-zone-unknown-fill"
          type="circle"
          minzoom={11}
          filter={[
            'all',
            ['!', ['has', 'point_count']],
            ['==', ['get', 'zoneLevel'], 'UNKNOWN_DATA'],
          ]}
          paint={{
            'circle-radius': [
              'interpolate',
              ['linear'],
              ['zoom'],
              11,
              6,
              13,
              9,
              15,
              13,
              17,
              18,
            ],
            'circle-color': ['get', 'color'],
            'circle-opacity': isNight ? 0.14 : 0.08,
            'circle-stroke-width': 1,
            'circle-stroke-color': ['get', 'color'],
            'circle-stroke-opacity': 0.38,
          }}
        />
        <Layer
          id="safety-zone-circle-fill"
          type="circle"
          minzoom={10}
          filter={[
            'all',
            ['!', ['has', 'point_count']],
            ['!=', ['get', 'zoneLevel'], 'UNKNOWN_DATA'],
          ]}
          paint={{
            'circle-radius': [
              'interpolate',
              ['linear'],
              ['zoom'],
              10,
              5,
              12,
              8,
              13,
              11,
              15,
              16,
              17,
              22,
            ],
            'circle-color': ['get', 'color'],
            'circle-opacity': ['coalesce', ['get', 'fillOpacity'], 0.14],
            'circle-stroke-width': 1.4,
            'circle-stroke-color': ['get', 'color'],
            'circle-stroke-opacity': ['coalesce', ['get', 'strokeOpacity'], 0.58],
          }}
        />
      </GeoJSONSource>

      {/* Clustered POI & Hazard Symbol Markers */}
      <GeoJSONSource
        id="safety-poi-markers"
        data={markersGeoJson}
        cluster
        clusterRadius={46}
        clusterMaxZoom={14}
        tolerance={0.5}
        onPress={(e) => {
          try {
            const feature = e?.nativeEvent?.features?.[0];
            if (!feature) return;
            e.stopPropagation?.();
            const props = (feature.properties ?? {}) as Record<string, unknown>;
            if (props.cluster && feature.geometry?.type === 'Point') {
              const coords = feature.geometry.coordinates;
              if (Array.isArray(coords) && coords.length >= 2) {
                onPressCluster?.(Number(coords[0]), Number(coords[1]));
              }
              return;
            }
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
          id="safety-poi-clusters"
          type="circle"
          filter={['has', 'point_count']}
          paint={{
            'circle-color': clusterFillColor,
            'circle-radius': [
              'step',
              ['get', 'point_count'],
              15,
              10,
              19,
              30,
              24,
            ],
            'circle-stroke-width': 2.5,
            'circle-stroke-color': clusterStrokeColor,
            'circle-opacity': 0.94,
          }}
        />
        <Layer
          id="safety-poi-cluster-count"
          type="symbol"
          filter={['has', 'point_count']}
          layout={{
            'text-field': ['to-string', ['get', 'point_count']],
            'text-font': MAP_SYMBOL_TEXT_FONT,
            'text-size': 12,
            'text-allow-overlap': true,
          }}
          paint={{
            'text-color': '#FFFFFF',
          }}
        />
        <Layer
          id="safety-poi-symbols"
          type="symbol"
          minzoom={10}
          filter={['!', ['has', 'point_count']]}
          layout={{
            'icon-image': ['get', 'icon'],
            'icon-size': [
              'interpolate',
              ['linear'],
              ['zoom'],
              10,
              0.46,
              13,
              0.62,
              16,
              0.78,
            ],
            'icon-allow-overlap': true,
            'icon-ignore-placement': false,
            'symbol-sort-key': ['coalesce', ['get', 'priority'], 2],
            'text-field': preferences.showLabels
              ? ['step', ['zoom'], '', 13.5, ['get', 'name']]
              : '',
            'text-font': MAP_SYMBOL_TEXT_FONT,
            'text-size': 11,
            'text-offset': [0, 1.45],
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
