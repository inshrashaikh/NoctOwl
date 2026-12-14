import {
  GeoJSONSource,
  Images,
  Layer,
} from '@maplibre/maplibre-react-native';
import React, { memo, useMemo } from 'react';
import {
  AggregatedGridCellDto,
  heatmapCellsToGeoJson,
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
  activityCells = [],
  incidentCells = [],
  showHeatmaps = true,
  onPressMarker,
  onPressSafetyZone,
  onPressCluster,
}: SafetyMapLayersProps): React.JSX.Element {
  const isNight = mapTheme === 'night';

  const visibleMarkers = useMemo(() => {
    const filtered = filterMarkersByPreferences(markers, preferences);
    const prioritized = [...filtered].sort((a, b) => {
      const rankA =
        a.category === 'HOSPITAL' ||
        a.category === 'POLICE_STATION' ||
        a.category === 'ACCIDENT_BLACK_SPOT'
          ? 0
          : 1;
      const rankB =
        b.category === 'HOSPITAL' ||
        b.category === 'POLICE_STATION' ||
        b.category === 'ACCIDENT_BLACK_SPOT'
          ? 0
          : 1;
      return rankA - rankB;
    });
    return prioritized.slice(0, 320);
  }, [markers, preferences]);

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

  const { priorityMarkers, secondaryMarkers } = useMemo(() => {
    const priority: IntelligenceMarkerDto[] = [];
    const secondary: IntelligenceMarkerDto[] = [];
    for (const marker of visibleMarkers) {
      if (
        marker.category === 'HOSPITAL' ||
        marker.category === 'POLICE_STATION' ||
        marker.category === 'ACCIDENT_BLACK_SPOT' ||
        marker.category === 'ROAD_HAZARD'
      ) {
        priority.push(marker);
      } else {
        secondary.push(marker);
      }
    }
    return { priorityMarkers: priority, secondaryMarkers: secondary };
  }, [visibleMarkers]);

  const priorityMarkersGeoJson = useMemo(
    () => markersToGeoJson(priorityMarkers),
    [priorityMarkers],
  );

  const secondaryMarkersGeoJson = useMemo(
    () => markersToGeoJson(secondaryMarkers),
    [secondaryMarkers],
  );

  const activityCellsGeoJson = useMemo(
    () =>
      heatmapCellsToGeoJson(
        showHeatmaps && preferences.activityHeatmap ? activityCells : [],
      ),
    [activityCells, preferences.activityHeatmap, showHeatmaps],
  );

  const incidentCellsGeoJson = useMemo(
    () =>
      heatmapCellsToGeoJson(
        showHeatmaps && (preferences.highRiskZones || preferences.blackSpots)
          ? incidentCells
          : [],
      ),
    [incidentCells, preferences.blackSpots, preferences.highRiskZones, showHeatmaps],
  );

  const labelTextColor = isNight ? '#F8FAFC' : '#0F172A';
  const labelHaloColor = isNight ? '#040814' : '#FFFFFF';

  return (
    <>
      <Images images={MAP_ICON_ASSETS} />

      {/* Subtle area heatmap density cells (when toggled on) */}
      <GeoJSONSource id="safety-activity-cells" data={activityCellsGeoJson}>
        <Layer
          id="safety-activity-cells-fill"
          type="fill"
          minzoom={11.5}
          paint={{
            'fill-color': '#10B981',
            'fill-opacity': [
              'min',
              isNight ? 0.22 : 0.14,
              ['*', ['coalesce', ['get', 'intensity'], 0.2], 0.22],
            ],
          }}
        />
      </GeoJSONSource>

      <GeoJSONSource id="safety-incident-cells" data={incidentCellsGeoJson}>
        <Layer
          id="safety-incident-cells-fill"
          type="fill"
          minzoom={11.5}
          paint={{
            'fill-color': '#EF4444',
            'fill-opacity': [
              'min',
              isNight ? 0.24 : 0.15,
              ['*', ['coalesce', ['get', 'intensity'], 0.2], 0.24],
            ],
          }}
        />
      </GeoJSONSource>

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

      {/* Priority safety symbols (hospitals, police stations, hazards): always render icons without numbered clusters */}
      <GeoJSONSource
        id="safety-poi-priority-source"
        data={priorityMarkersGeoJson}
        onPress={(e) => {
          try {
            const feature = e?.nativeEvent?.features?.[0];
            if (!feature) return;
            e.stopPropagation?.();
            const props = (feature.properties ?? {}) as Record<string, unknown>;
            const id = String(props.id ?? '');
            const found = priorityMarkers.find((m) => m.id === id);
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
          minzoom={10.2}
          layout={{
            'icon-image': ['get', 'icon'],
            'icon-size': [
              'interpolate',
              ['linear'],
              ['zoom'],
              10.2,
              0.22,
              12.8,
              0.29,
              15.2,
              0.36,
              17,
              0.42,
            ],
            'icon-allow-overlap': false,
            'icon-ignore-placement': false,
            'symbol-sort-key': 1,
            'text-field': preferences.showLabels
              ? ['step', ['zoom'], '', 13.8, ['get', 'name']]
              : '',
            'text-font': MAP_SYMBOL_TEXT_FONT,
            'text-size': 10,
            'text-offset': [0, 1.15],
            'text-anchor': 'top',
            'text-max-width': 9,
            'text-optional': true,
            'text-allow-overlap': false,
          }}
          paint={{
            'text-color': labelTextColor,
            'text-halo-color': labelHaloColor,
            'text-halo-width': 1.5,
          }}
        />
      </GeoJSONSource>

      {/* Secondary POIs & reports: cluster only when regionally zoomed out (< 12.0), individual safety symbols at city zoom */}
      <GeoJSONSource
        id="safety-poi-markers"
        data={secondaryMarkersGeoJson}
        cluster
        clusterRadius={26}
        clusterMaxZoom={11.8}
        tolerance={0.5}
        onPress={(e) => {
          try {
            const feature = e?.nativeEvent?.features?.[0];
            if (!feature) return;
            e.stopPropagation?.();
            const props = (feature.properties ?? {}) as Record<string, unknown>;
            if (props.cluster || props.point_count != null) {
              const geom = feature.geometry as
                | { coordinates?: [number, number] }
                | undefined;
              const coords = geom?.coordinates;
              if (
                Array.isArray(coords) &&
                coords.length >= 2 &&
                typeof coords[0] === 'number' &&
                typeof coords[1] === 'number'
              ) {
                onPressCluster?.(coords[0], coords[1]);
              }
              return;
            }
            const id = String(props.id ?? '');
            const found = secondaryMarkers.find((m) => m.id === id);
            if (found) {
              onPressMarker?.(found);
            }
          } catch {
            // Ignore transient native hit-test misses
          }
        }}
      >
        <Layer
          id="safety-poi-cluster-circle"
          type="circle"
          minzoom={9.5}
          maxzoom={12.0}
          filter={['all', ['has', 'point_count'], ['>=', ['get', 'point_count'], 3]]}
          paint={{
            'circle-color': isNight ? '#1E293B' : '#FFFFFF',
            'circle-radius': ['step', ['get', 'point_count'], 8.5, 10, 10.5, 30, 12],
            'circle-opacity': 0.88,
            'circle-stroke-width': 1.2,
            'circle-stroke-color': isNight ? '#64748B' : '#64748B',
          }}
        />
        <Layer
          id="safety-poi-cluster-count"
          type="symbol"
          minzoom={9.5}
          maxzoom={12.0}
          filter={['all', ['has', 'point_count'], ['>=', ['get', 'point_count'], 3]]}
          layout={{
            'text-field': ['get', 'point_count_abbreviated'],
            'text-font': MAP_SYMBOL_TEXT_FONT,
            'text-size': 9.5,
            'text-allow-overlap': true,
            'text-ignore-placement': true,
          }}
          paint={{
            'text-color': isNight ? '#F8FAFC' : '#334155',
          }}
        />
        <Layer
          id="safety-poi-secondary"
          type="symbol"
          minzoom={12.0}
          filter={['!', ['has', 'point_count']]}
          layout={{
            'icon-image': ['get', 'icon'],
            'icon-size': [
              'interpolate',
              ['linear'],
              ['zoom'],
              12.0,
              0.20,
              14,
              0.26,
              16,
              0.33,
            ],
            'icon-allow-overlap': false,
            'icon-ignore-placement': false,
            'symbol-sort-key': 2,
            'text-field': preferences.showLabels
              ? ['step', ['zoom'], '', 14.5, ['get', 'name']]
              : '',
            'text-font': MAP_SYMBOL_TEXT_FONT,
            'text-size': 9.5,
            'text-offset': [0, 1.1],
            'text-anchor': 'top',
            'text-max-width': 9,
            'text-optional': true,
            'text-allow-overlap': false,
          }}
          paint={{
            'text-color': labelTextColor,
            'text-halo-color': labelHaloColor,
            'text-halo-width': 1.5,
          }}
        />
      </GeoJSONSource>
    </>
  );
}

export const SafetyMapLayers = memo(SafetyMapLayersInner);
