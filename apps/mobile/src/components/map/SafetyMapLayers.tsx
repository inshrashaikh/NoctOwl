import {
  GeoJSONSource,
  Images,
  Layer,
} from '@maplibre/maplibre-react-native';
import React, { useMemo } from 'react';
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

export const MAP_ICON_ASSETS = {
  'user-arrow': require('../../../assets/map-icons/user-arrow.png'),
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

export function SafetyMapLayers({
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
    () => filterMarkersByPreferences(markers, preferences),
    [markers, preferences],
  );

  const visibleZones = useMemo(
    () =>
      showHeatmaps ? filterSafetyZonesByPreferences(safetyZones, preferences) : [],
    [safetyZones, preferences, showHeatmaps],
  );

  const safetyZonesGeoJson = useMemo(
    () => safetyZonesToGeoJson(visibleZones),
    [visibleZones],
  );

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

      {/* Circular Geographic Safety, Risk & Unknown-Data Zones */}
      <GeoJSONSource
        id="safety-zone-circles"
        data={safetyZonesGeoJson}
        onPress={(e) => {
          const feature = e.nativeEvent.features?.[0];
          if (!feature) return;
          e.stopPropagation();
          const props = (feature.properties ?? {}) as Record<string, unknown>;
          const id = String(props.id ?? '');
          const found = visibleZones.find((z) => z.id === id);
          if (found) {
            onPressSafetyZone?.(found);
          }
        }}
      >
        <Layer
          id="safety-zone-circle-fill"
          type="circle"
          minzoom={9}
          paint={{
            'circle-radius': [
              '*',
              ['coalesce', ['get', 'radiusScale'], 1],
              [
                'interpolate',
                ['linear'],
                ['zoom'],
                9,
                8,
                11,
                14,
                13,
                24,
                15,
                40,
                17,
                62,
              ],
            ],
            'circle-color': ['get', 'color'],
            'circle-opacity': isNight
              ? ['min', 0.34, ['*', ['coalesce', ['get', 'fillOpacity'], 0.16], 1.4]]
              : ['coalesce', ['get', 'fillOpacity'], 0.16],
            'circle-stroke-width': [
              'case',
              ['==', ['get', 'zoneLevel'], 'UNKNOWN_DATA'],
              1.2,
              1.8,
            ],
            'circle-stroke-color': ['get', 'color'],
            'circle-stroke-opacity': ['coalesce', ['get', 'strokeOpacity'], 0.65],
          }}
        />
      </GeoJSONSource>

      {/* Clustered POI & Hazard Symbol Markers */}
      <GeoJSONSource
        id="safety-poi-markers"
        data={markersGeoJson}
        cluster
        clusterRadius={44}
        clusterMaxZoom={13}
        onPress={(e) => {
          const feature = e.nativeEvent.features?.[0];
          if (!feature) return;
          e.stopPropagation();
          const props = (feature.properties ?? {}) as Record<string, unknown>;
          if (props.cluster && feature.geometry.type === 'Point') {
            const [lon, lat] = feature.geometry.coordinates;
            onPressCluster?.(lon, lat);
            return;
          }
          const id = String(props.id ?? '');
          const found = visibleMarkers.find((m) => m.id === id);
          if (found) {
            onPressMarker?.(found);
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
              0.42,
              13,
              0.54,
              16,
              0.7,
            ],
            'icon-allow-overlap': true,
            'symbol-sort-key': ['coalesce', ['get', 'priority'], 2],
            'text-field': preferences.showLabels
              ? ['step', ['zoom'], '', 13.5, ['get', 'name']]
              : '',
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
