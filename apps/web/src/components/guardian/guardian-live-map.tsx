"use client";

import * as React from "react";
import type * as MapLibreType from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { Crosshair, Layers, Loader2, MapPinOff } from "lucide-react";
import { apiClient } from "@/lib/api";
import type {
  LinkedGuardianMember,
  SafetyZoneLevel,
  WebSafetyMarker,
  WebSafetyZoneFeature,
} from "@/types/guardian";

const DEFAULT_CENTER: [number, number] = [75.3433, 19.8762]; // Chhatrapati Sambhajinagar
const VECTOR_STYLE_URL =
  process.env.NEXT_PUBLIC_MAP_STYLE_URL ||
  "https://tiles.openfreemap.org/styles/liberty";
const RASTER_TILE_URL =
  process.env.NEXT_PUBLIC_MAP_TILE_URL ||
  "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

const OSM_FALLBACK_STYLE: MapLibreType.StyleSpecification = {
  version: 8,
  sources: {
    "osm-raster": {
      type: "raster",
      tiles: [RASTER_TILE_URL],
      tileSize: 256,
      attribution: "&copy; OpenStreetMap contributors",
    },
  },
  layers: [
    {
      id: "osm-raster-layer",
      type: "raster",
      source: "osm-raster",
      minzoom: 0,
      maxzoom: 19,
    },
  ],
};

function createCirclePolygon(
  lon: number,
  lat: number,
  radiusMeters: number,
  steps = 36,
): Array<[number, number]> {
  const r = Math.max(5, Math.min(radiusMeters, 500));
  const earthRadius = 6_371_000;
  const latRad = (lat * Math.PI) / 180;
  const ring: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2;
    const dLat = (r / earthRadius) * Math.cos(angle);
    const dLon =
      (r / (earthRadius * Math.max(0.2, Math.cos(latRad)))) * Math.sin(angle);
    ring.push([
      lon + (dLon * 180) / Math.PI,
      lat + (dLat * 180) / Math.PI,
    ]);
  }
  return ring;
}

const SAFETY_ZONE_COLOR: Record<SafetyZoneLevel, string> = {
  HIGH_RISK: "#DC2626",
  MODERATE_RISK: "#D97706",
  POSITIVE_INDICATOR: "#059669",
  UNKNOWN_DATA: "#64748B",
};

type WebSymbolId =
  | "noctowl-hospital"
  | "noctowl-police"
  | "noctowl-hazard"
  | "noctowl-haven";

function resolveMarkerSymbolId(marker: WebSafetyMarker): WebSymbolId {
  if (marker.category === "HOSPITAL") return "noctowl-hospital";
  if (marker.category === "POLICE_STATION") return "noctowl-police";
  if (
    marker.category === "ACCIDENT_BLACK_SPOT" ||
    marker.category === "ROAD_HAZARD"
  ) {
    return "noctowl-hazard";
  }
  return "noctowl-haven";
}

function isPrioritySafetyMarker(marker: WebSafetyMarker): boolean {
  return (
    marker.category === "HOSPITAL" ||
    marker.category === "POLICE_STATION" ||
    marker.category === "ACCIDENT_BLACK_SPOT" ||
    marker.category === "ROAD_HAZARD"
  );
}

function drawBadgeImageData(
  bgColor: string,
  glyph: "cross" | "shield" | "alert" | "haven",
): ImageData | null {
  if (typeof document === "undefined") return null;
  const size = 40;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const cx = size / 2;
  const cy = size / 2;

  ctx.clearRect(0, 0, size, size);
  ctx.beginPath();
  ctx.arc(cx, cy, 16, 0, Math.PI * 2);
  ctx.fillStyle = bgColor;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = "#FFFFFF";
  ctx.stroke();

  ctx.fillStyle = "#FFFFFF";
  ctx.strokeStyle = "#FFFFFF";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (glyph === "cross") {
    ctx.fillRect(cx - 2.2, cy - 7, 4.4, 14);
    ctx.fillRect(cx - 7, cy - 2.2, 14, 4.4);
  } else if (glyph === "shield") {
    ctx.beginPath();
    ctx.moveTo(cx, cy - 7.5);
    ctx.lineTo(cx + 6.5, cy - 4.5);
    ctx.lineTo(cx + 5.5, cy + 2.5);
    ctx.lineTo(cx, cy + 7.5);
    ctx.lineTo(cx - 5.5, cy + 2.5);
    ctx.lineTo(cx - 6.5, cy - 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = bgColor;
    ctx.font = "bold 9px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("P", cx, cy + 0.5);
  } else if (glyph === "alert") {
    ctx.fillRect(cx - 1.8, cy - 6.8, 3.6, 8.2);
    ctx.beginPath();
    ctx.arc(cx, cy + 5.2, 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx - 6, cy + 0.5);
    ctx.lineTo(cx - 1.5, cy + 5);
    ctx.lineTo(cx + 6.5, cy - 4.5);
    ctx.stroke();
  }

  return ctx.getImageData(0, 0, size, size);
}

function registerSafetyMapImages(map: MapLibreType.Map): void {
  const specs: Array<{
    id: WebSymbolId;
    bg: string;
    glyph: "cross" | "shield" | "alert" | "haven";
  }> = [
    { id: "noctowl-hospital", bg: "#059669", glyph: "cross" },
    { id: "noctowl-police", bg: "#2563EB", glyph: "shield" },
    { id: "noctowl-hazard", bg: "#DC2626", glyph: "alert" },
    { id: "noctowl-haven", bg: "#0D9488", glyph: "haven" },
  ];

  for (const spec of specs) {
    if (map.hasImage(spec.id)) continue;
    const imgData = drawBadgeImageData(spec.bg, spec.glyph);
    if (imgData) {
      map.addImage(spec.id, imgData, { pixelRatio: 2 });
    }
  }
}

interface GuardianLiveMapProps {
  member: LinkedGuardianMember | null;
  focusedEmergencyCoords?: { lat: number; lon: number; label: string } | null;
}

export function GuardianLiveMap({
  member,
  focusedEmergencyCoords,
}: GuardianLiveMapProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const mapRef = React.useRef<MapLibreType.Map | null>(null);
  const mlModuleRef = React.useRef<typeof MapLibreType | null>(null);
  const memberMarkerRef = React.useRef<MapLibreType.Marker | null>(null);
  const emergencyMarkerRef = React.useRef<MapLibreType.Marker | null>(null);
  const originMarkerRef = React.useRef<MapLibreType.Marker | null>(null);
  const destMarkerRef = React.useRef<MapLibreType.Marker | null>(null);
  const activePopupRef = React.useRef<MapLibreType.Popup | null>(null);

  const [mapReady, setMapReady] = React.useState(false);
  const [mapLoading, setMapLoading] = React.useState(true);
  const [mapError, setMapError] = React.useState<string | null>(null);
  const [usingFallbackStyle, setUsingFallbackStyle] = React.useState(false);
  const [followEnabled, setFollowEnabled] = React.useState(true);
  const [showSafetyLayers, setShowSafetyLayers] = React.useState(true);
  const [safetyZones, setSafetyZones] = React.useState<WebSafetyZoneFeature[]>([]);
  const [safetyMarkers, setSafetyMarkers] = React.useState<WebSafetyMarker[]>([]);

  const ensureOverlayLayers = React.useCallback((map: MapLibreType.Map) => {
    registerSafetyMapImages(map);

    if (!map.getSource("safety-zones")) {
      map.addSource("safety-zones", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "safety-zones-fill",
        type: "fill",
        source: "safety-zones",
        paint: {
          "fill-color": ["get", "color"],
          "fill-opacity": 0.14,
        },
      });
      map.addLayer({
        id: "safety-zones-stroke",
        type: "line",
        source: "safety-zones",
        paint: {
          "line-color": ["get", "color"],
          "line-width": 1.3,
          "line-opacity": 0.55,
        },
      });
    }

    if (!map.getSource("gps-accuracy")) {
      map.addSource("gps-accuracy", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "gps-accuracy-fill",
        type: "fill",
        source: "gps-accuracy",
        paint: {
          "fill-color": "#2563EB",
          "fill-opacity": 0.14,
        },
      });
      map.addLayer({
        id: "gps-accuracy-stroke",
        type: "line",
        source: "gps-accuracy",
        paint: {
          "line-color": "#2563EB",
          "line-width": 1.2,
          "line-opacity": 0.45,
        },
      });
    }

    if (!map.getSource("planned-route")) {
      map.addSource("planned-route", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "planned-route-line",
        type: "line",
        source: "planned-route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#2563EB",
          "line-width": 4.5,
          "line-opacity": 0.78,
        },
      });
    }

    if (!map.getSource("live-trail")) {
      map.addSource("live-trail", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "live-trail-line",
        type: "line",
        source: "live-trail",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#059669",
          "line-width": 4,
          "line-opacity": 0.9,
        },
      });
    }

    if (!map.getSource("safety-secondary")) {
      map.addSource("safety-secondary", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
        cluster: true,
        clusterRadius: 28,
        clusterMaxZoom: 12.0,
      });
      map.addLayer({
        id: "safety-secondary-cluster",
        type: "circle",
        source: "safety-secondary",
        minzoom: 9.5,
        maxzoom: 12.2,
        filter: ["all", ["has", "point_count"], [">=", ["get", "point_count"], 3]],
        paint: {
          "circle-color": "#FFFFFF",
          "circle-radius": ["step", ["get", "point_count"], 9, 10, 11, 25, 13],
          "circle-opacity": 0.9,
          "circle-stroke-width": 1.4,
          "circle-stroke-color": "#475569",
        },
      });
      map.addLayer({
        id: "safety-secondary-cluster-count",
        type: "symbol",
        source: "safety-secondary",
        minzoom: 9.5,
        maxzoom: 12.2,
        filter: ["all", ["has", "point_count"], [">=", ["get", "point_count"], 3]],
        layout: {
          "text-field": ["get", "point_count_abbreviated"],
          "text-size": 10,
          "text-allow-overlap": true,
        },
        paint: {
          "text-color": "#0F172A",
        },
      });
      map.addLayer({
        id: "safety-secondary-symbol",
        type: "symbol",
        source: "safety-secondary",
        minzoom: 12.0,
        filter: ["!", ["has", "point_count"]],
        layout: {
          "icon-image": ["get", "symbolId"],
          "icon-size": [
            "interpolate",
            ["linear"],
            ["zoom"],
            12.0,
            0.55,
            14,
            0.7,
            16,
            0.85,
          ],
          "icon-allow-overlap": false,
          "icon-ignore-placement": false,
        },
      });
    }

    if (!map.getSource("safety-priority")) {
      map.addSource("safety-priority", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "safety-priority-symbol",
        type: "symbol",
        source: "safety-priority",
        minzoom: 10.2,
        layout: {
          "icon-image": ["get", "symbolId"],
          "icon-size": [
            "interpolate",
            ["linear"],
            ["zoom"],
            10.2,
            0.58,
            13,
            0.74,
            15.5,
            0.9,
          ],
          "icon-allow-overlap": false,
          "icon-ignore-placement": false,
          "symbol-sort-key": 1,
        },
      });
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    let resizeObserver: ResizeObserver | null = null;
    let fallbackTimeout: ReturnType<typeof setTimeout> | null = null;
    let switchedToFallback = false;

    const initMap = async () => {
      const el = containerRef.current;
      if (!el || mapRef.current) return;

      try {
        const ml = await import("maplibre-gl");
        if (!active || !containerRef.current) return;
        mlModuleRef.current = ml;

        // Turbopack sets non-HTTP import.meta.url paths; explicitly serve self-hosted worker
        if (typeof window !== "undefined") {
          ml.setWorkerUrl(
            `${window.location.origin}/workers/maplibre-gl-worker.mjs`,
          );
        }

        const map = new ml.Map({
          container: el,
          style: VECTOR_STYLE_URL,
          center: DEFAULT_CENTER,
          zoom: 12.5,
          attributionControl: { compact: true },
        });
        mapRef.current = map;

        map.addControl(new ml.NavigationControl({ showCompass: true }), "top-right");

        map.on("dragstart", () => {
          setFollowEnabled(false);
        });

        const finishReady = () => {
          if (!active) return;
          if (fallbackTimeout) {
            clearTimeout(fallbackTimeout);
            fallbackTimeout = null;
          }
          try {
            ensureOverlayLayers(map);
            map.resize();
          } catch {
            // Safe if already added or disposing
          }
          setMapReady(true);
          setMapLoading(false);
        };

        map.on("load", finishReady);
        map.on("style.load", () => {
          if (active && map.isStyleLoaded()) {
            finishReady();
          }
        });

        const showFeaturePopup = (
          lngLat: MapLibreType.LngLat,
          title: string,
          subtitle: string,
        ) => {
          activePopupRef.current?.remove();
          activePopupRef.current = new ml.Popup({ offset: 12 })
            .setLngLat(lngLat)
            .setHTML(
              `<div style="font-family:sans-serif;font-size:12px;line-height:1.35"><strong>${title}</strong><br/><span style="color:#475569">${subtitle}</span></div>`,
            )
            .addTo(map);
        };

        const bindMarkerPopup = (layerId: string) => {
          map.on("click", layerId, (ev) => {
            const feat = ev.features?.[0];
            if (!feat) return;
            const props = (feat.properties ?? {}) as Record<string, unknown>;
            const name = String(props.name ?? "Safety Location");
            const category = String(props.category ?? "").replace(/_/g, " ");
            const verification = String(props.verificationStatus ?? "");
            const details = [category, verification].filter(Boolean).join(" · ");
            showFeaturePopup(ev.lngLat, name, details || "Verified POI");
          });
          map.on("mouseenter", layerId, () => {
            map.getCanvas().style.cursor = "pointer";
          });
          map.on("mouseleave", layerId, () => {
            map.getCanvas().style.cursor = "";
          });
        };

        bindMarkerPopup("safety-priority-symbol");
        bindMarkerPopup("safety-secondary-symbol");

        map.on("click", "safety-zones-fill", (ev) => {
          const feat = ev.features?.[0];
          if (!feat) return;
          const props = (feat.properties ?? {}) as Record<string, unknown>;
          const name = String(props.name ?? "Safety Zone");
          const explanation = String(props.explanation ?? props.zoneLevel ?? "");
          showFeaturePopup(ev.lngLat, name, explanation);
        });

        map.on("click", "safety-secondary-cluster", (ev) => {
          const feat = ev.features?.[0];
          if (!feat || feat.geometry.type !== "Point") return;
          const coords = feat.geometry.coordinates as [number, number];
          map.easeTo({
            center: coords,
            zoom: Math.max(map.getZoom() + 1.5, 13.0),
            duration: 320,
          });
        });

        const triggerFallbackStyle = () => {
          if (!active || switchedToFallback) return;
          switchedToFallback = true;
          setUsingFallbackStyle(true);
          setMapError(null);
          try {
            map.setStyle(OSM_FALLBACK_STYLE);
          } catch {
            setMapError(
              "Map renderer could not load tiles. Check network or browser WebGL support.",
            );
            setMapLoading(false);
          }
        };

        // Fallback cleanly to OSM raster if vector style fails or stalls > 5s
        fallbackTimeout = setTimeout(() => {
          if (active && !map.loaded()) {
            triggerFallbackStyle();
          }
        }, 5000);

        map.on("error", (ev) => {
          if (!active) return;
          const message = String(ev?.error?.message ?? "");
          if (!switchedToFallback && /style|fetch|worker|glyph|sprite/i.test(message)) {
            triggerFallbackStyle();
          }
        });

        if (typeof ResizeObserver !== "undefined") {
          resizeObserver = new ResizeObserver(() => {
            try {
              map.resize();
            } catch {
              // Ignore during unmount
            }
          });
          resizeObserver.observe(el);
        }
      } catch {
        if (active) {
          setMapError("WebGL map is unavailable in this browser environment.");
          setMapLoading(false);
        }
      }
    };

    void initMap();

    return () => {
      active = false;
      if (fallbackTimeout) clearTimeout(fallbackTimeout);
      resizeObserver?.disconnect();
      activePopupRef.current?.remove();
      originMarkerRef.current?.remove();
      memberMarkerRef.current?.remove();
      emergencyMarkerRef.current?.remove();
      destMarkerRef.current?.remove();
      mapRef.current?.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, [ensureOverlayLayers]);

  const focusLat = focusedEmergencyCoords
    ? Number(focusedEmergencyCoords.lat.toFixed(3))
    : member?.sharingActive && member.latestLocation
      ? Number(member.latestLocation.lat.toFixed(3))
      : DEFAULT_CENTER[1];
  const focusLon = focusedEmergencyCoords
    ? Number(focusedEmergencyCoords.lon.toFixed(3))
    : member?.sharingActive && member.latestLocation
      ? Number(member.latestLocation.lon.toFixed(3))
      : DEFAULT_CENTER[0];

  React.useEffect(() => {
    let active = true;
    apiClient
      .getMapSafetyLayers({
        lat: focusLat,
        lon: focusLon,
        radiusMeters: 4500,
      })
      .then((data) => {
        if (!active) return;
        setSafetyZones(data.safetyZones ?? []);
        setSafetyMarkers(data.markers ?? []);
      })
      .catch(() => {
        // Optional safety overlay degrades cleanly if user lacks navigation permission
      });
    return () => {
      active = false;
    };
  }, [focusLat, focusLon]);

  // Synchronize safety zones & POI layers cleanly
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    try {
      ensureOverlayLayers(map);
    } catch {
      return;
    }

    const zonesSrc = map.getSource("safety-zones") as
      | MapLibreType.GeoJSONSource
      | undefined;
    const prioritySrc = map.getSource("safety-priority") as
      | MapLibreType.GeoJSONSource
      | undefined;
    const secondarySrc = map.getSource("safety-secondary") as
      | MapLibreType.GeoJSONSource
      | undefined;

    if (!showSafetyLayers) {
      zonesSrc?.setData({ type: "FeatureCollection", features: [] });
      prioritySrc?.setData({ type: "FeatureCollection", features: [] });
      secondarySrc?.setData({ type: "FeatureCollection", features: [] });
      return;
    }

    if (zonesSrc) {
      zonesSrc.setData({
        type: "FeatureCollection",
        features: safetyZones.map((zone) => ({
          type: "Feature",
          id: zone.id,
          properties: {
            id: zone.id,
            name: zone.name,
            zoneLevel: zone.zoneLevel,
            explanation: zone.explanation,
            color: SAFETY_ZONE_COLOR[zone.zoneLevel] ?? "#64748B",
          },
          geometry: {
            type: "Polygon",
            coordinates: [
              createCirclePolygon(zone.lon, zone.lat, zone.radiusMeters, 32),
            ],
          },
        })),
      });
    }

    const priorityFeatures: GeoJSON.Feature[] = [];
    const secondaryFeatures: GeoJSON.Feature[] = [];
    for (const marker of safetyMarkers) {
      const feature: GeoJSON.Feature = {
        type: "Feature",
        id: marker.id,
        properties: {
          id: marker.id,
          name: marker.name,
          category: marker.category,
          verificationStatus: marker.verificationStatus,
          symbolId: resolveMarkerSymbolId(marker),
        },
        geometry: {
          type: "Point",
          coordinates: [marker.lon, marker.lat],
        },
      };
      if (isPrioritySafetyMarker(marker)) {
        priorityFeatures.push(feature);
      } else {
        secondaryFeatures.push(feature);
      }
    }

    prioritySrc?.setData({
      type: "FeatureCollection",
      features: priorityFeatures,
    });
    secondarySrc?.setData({
      type: "FeatureCollection",
      features: secondaryFeatures,
    });
  }, [mapReady, showSafetyLayers, safetyZones, safetyMarkers, ensureOverlayLayers]);

  // Synchronize live GPS marker, accuracy circle, route, breadcrumbs, & emergency pin
  React.useEffect(() => {
    const map = mapRef.current;
    const ml = mlModuleRef.current;
    if (!map || !ml || !mapReady) return;

    try {
      ensureOverlayLayers(map);
    } catch {
      return;
    }

    const accuracySrc = map.getSource("gps-accuracy") as
      | MapLibreType.GeoJSONSource
      | undefined;
    const plannedSrc = map.getSource("planned-route") as
      | MapLibreType.GeoJSONSource
      | undefined;
    const trailSrc = map.getSource("live-trail") as
      | MapLibreType.GeoJSONSource
      | undefined;

    const plannedCoords =
      member?.sharingActive && member.activeTrip?.plannedRouteCoords?.length
        ? member.activeTrip.plannedRouteCoords
        : [];
    const trailCoords =
      member?.sharingActive && member.activeTrip?.trailCoords?.length
        ? member.activeTrip.trailCoords
        : [];

    if (plannedSrc) {
      plannedSrc.setData({
        type: "FeatureCollection",
        features:
          plannedCoords.length >= 2
            ? [
                {
                  type: "Feature",
                  properties: {},
                  geometry: { type: "LineString", coordinates: plannedCoords },
                },
              ]
            : [],
      });
    }

    if (trailSrc) {
      trailSrc.setData({
        type: "FeatureCollection",
        features:
          trailCoords.length >= 2
            ? [
                {
                  type: "Feature",
                  properties: {},
                  geometry: { type: "LineString", coordinates: trailCoords },
                },
              ]
            : [],
      });
    }

    const liveLoc = member?.sharingActive ? member.latestLocation : null;
    if (accuracySrc) {
      accuracySrc.setData({
        type: "FeatureCollection",
        features:
          liveLoc && liveLoc.accuracy != null && liveLoc.accuracy > 0
            ? [
                {
                  type: "Feature",
                  properties: {},
                  geometry: {
                    type: "Polygon",
                    coordinates: [
                      createCirclePolygon(
                        liveLoc.lon,
                        liveLoc.lat,
                        liveLoc.accuracy,
                      ),
                    ],
                  },
                },
              ]
            : [],
      });
    }

    // Origin marker for active trip
    if (
      member?.sharingActive &&
      member.activeTrip?.startLat != null &&
      member.activeTrip?.startLon != null
    ) {
      if (!originMarkerRef.current) {
        const originPin = document.createElement("div");
        originPin.style.cssText =
          "width:14px;height:14px;border-radius:9999px;border:2.5px solid #FFFFFF;background:#059669;box-shadow:0 1px 5px rgba(5,150,105,0.45);";
        originMarkerRef.current = new ml.Marker({ element: originPin });
      }
      originMarkerRef.current
        .setLngLat([member.activeTrip.startLon, member.activeTrip.startLat])
        .setPopup(
          new ml.Popup({ offset: 12 }).setText(
            `Origin (${member.activeTrip.title || "Trip Start"})`,
          ),
        )
        .addTo(map);
    } else {
      originMarkerRef.current?.remove();
    }

    // Proportional destination marker for active route trip (visually distinct from GPS & POIs)
    if (
      member?.sharingActive &&
      member.activeTrip?.endLat != null &&
      member.activeTrip?.endLon != null
    ) {
      if (!destMarkerRef.current) {
        const pin = document.createElement("div");
        pin.style.cssText =
          "width:15px;height:15px;border-radius:9999px 9999px 9999px 2px;transform:rotate(-45deg);border:2.5px solid #FFFFFF;background:#DC2626;box-shadow:0 2px 6px rgba(220,38,38,0.4);";
        destMarkerRef.current = new ml.Marker({ element: pin });
      }
      destMarkerRef.current
        .setLngLat([member.activeTrip.endLon, member.activeTrip.endLat])
        .setPopup(
          new ml.Popup({ offset: 14 }).setText(
            `Destination (${member.activeTrip.title || "Trip"})`,
          ),
        )
        .addTo(map);
    } else {
      destMarkerRef.current?.remove();
    }

    // Linked user's real-time GPS marker
    if (liveLoc) {
      const isStale = member?.sharingStatus === "STALE" || member?.sharingStatus === "OFFLINE";
      if (!memberMarkerRef.current) {
        const dot = document.createElement("div");
        dot.style.cssText = `width:20px;height:20px;border-radius:9999px;border:3px solid #FFFFFF;background:${
          isStale ? "#D97706" : "#2563EB"
        };box-shadow:0 2px 8px rgba(37,99,235,0.45);`;
        memberMarkerRef.current = new ml.Marker({ element: dot });
      } else {
        memberMarkerRef.current.getElement().style.background = isStale
          ? "#D97706"
          : "#2563EB";
      }
      memberMarkerRef.current
        .setLngLat([liveLoc.lon, liveLoc.lat])
        .setPopup(
          new ml.Popup({ offset: 14 }).setText(
            `${member?.memberName || "Member"} · ${
              liveLoc.accuracy != null
                ? `±${Math.round(liveLoc.accuracy)}m`
                : "GPS"
            } · ${new Date(liveLoc.timestamp).toLocaleTimeString()}`,
          ),
        )
        .addTo(map);
    } else {
      memberMarkerRef.current?.remove();
    }

    // Active / focused emergency marker
    const emergencyCoords =
      focusedEmergencyCoords ??
      (member?.sharingActive &&
      member.activeEmergency?.lat != null &&
      member.activeEmergency?.lon != null
        ? {
            lat: member.activeEmergency.lat,
            lon: member.activeEmergency.lon,
            label: `${member.memberName} (${member.activeEmergency.source})`,
          }
        : null);

    if (emergencyCoords) {
      if (!emergencyMarkerRef.current) {
        const alertEl = document.createElement("div");
        alertEl.style.cssText =
          "width:24px;height:24px;border-radius:9999px;border:3px solid #FFFFFF;background:#DC2626;box-shadow:0 2px 10px rgba(220,38,38,0.55);";
        emergencyMarkerRef.current = new ml.Marker({ element: alertEl });
      }
      emergencyMarkerRef.current
        .setLngLat([emergencyCoords.lon, emergencyCoords.lat])
        .setPopup(
          new ml.Popup({ offset: 16 }).setText(
            `Emergency: ${emergencyCoords.label}`,
          ),
        )
        .addTo(map);
    } else {
      emergencyMarkerRef.current?.remove();
    }

    if (followEnabled) {
      const target =
        focusedEmergencyCoords != null
          ? ([focusedEmergencyCoords.lon, focusedEmergencyCoords.lat] as [
              number,
              number,
            ])
          : liveLoc
            ? ([liveLoc.lon, liveLoc.lat] as [number, number])
            : null;
      if (target) {
        map.easeTo({
          center: target,
          zoom: Math.max(map.getZoom(), 14.5),
          duration: 450,
        });
      }
    }
  }, [member, focusedEmergencyCoords, mapReady, followEnabled, ensureOverlayLayers]);

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;
    setFollowEnabled(true);
    const liveLoc = member?.sharingActive ? member.latestLocation : null;
    const center = focusedEmergencyCoords
      ? ([focusedEmergencyCoords.lon, focusedEmergencyCoords.lat] as [number, number])
      : liveLoc
        ? ([liveLoc.lon, liveLoc.lat] as [number, number])
        : DEFAULT_CENTER;
    map.easeTo({ center, zoom: liveLoc || focusedEmergencyCoords ? 15 : 12.5, duration: 400 });
  };

  return (
    <div
      className="relative w-full overflow-hidden rounded-xl border border-border bg-slate-100"
      style={{ height: 440, minHeight: 400 }}
    >
      <div
        ref={containerRef}
        data-testid="guardian-map-canvas"
        style={{ width: "100%", height: "100%" }}
      />

      {mapLoading && !mapError && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-50/85">
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-sm">
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
            <span>Loading interactive map...</span>
          </div>
        </div>
      )}

      {/* Map controls: Recenter + Safety Symbols toggle */}
      {mapReady && (
        <div className="absolute left-3 top-3 z-10 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRecenter}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white/95 px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-sm hover:bg-white"
          >
            <Crosshair className="h-3.5 w-3.5 text-blue-600" />
            <span>Recenter</span>
          </button>
          <button
            type="button"
            onClick={() => setShowSafetyLayers((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold shadow-sm ${
              showSafetyLayers
                ? "border-emerald-200 bg-emerald-50/95 text-emerald-800"
                : "border-slate-200 bg-white/95 text-slate-700"
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>{showSafetyLayers ? "Safety Symbols: On" : "Safety Symbols: Off"}</span>
          </button>
        </div>
      )}

      {/* Compact safety legend bar */}
      {mapReady && showSafetyLayers && (
        <div className="pointer-events-none absolute left-3 bottom-3 z-10 hidden flex-wrap items-center gap-2.5 rounded-lg border border-slate-200/90 bg-white/90 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 shadow-sm sm:flex">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
            Hospital / Origin
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
            Police / Live GPS
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-teal-600" />
            Safe Haven
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-red-600" />
            Risk / Destination
          </span>
        </div>
      )}

      {/* Honest sharing / stale / unavailable status overlay */}
      {!member && (
        <div className="pointer-events-none absolute inset-x-4 bottom-4 z-10 rounded-lg border border-slate-200 bg-white/95 px-4 py-3 shadow-sm">
          <p className="text-xs font-semibold text-slate-900">
            No Linked User Selected
          </p>
          <p className="text-xs text-slate-600">
            Connect a NoctOwl mobile user with a pairing code to view their
            authorized live location on this map.
          </p>
        </div>
      )}

      {member && !member.sharingActive && !focusedEmergencyCoords && (
        <div className="pointer-events-none absolute inset-x-4 bottom-4 z-10 flex items-start gap-2.5 rounded-lg border border-slate-200 bg-white/95 px-4 py-3 shadow-sm">
          <MapPinOff className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
          <div>
            <p className="text-xs font-semibold text-slate-900">
              Location Sharing Not Active
            </p>
            <p className="text-xs text-slate-600">
              {member.memberName} is connected, but has not started live
              location sharing or trip sharing right now.
            </p>
          </div>
        </div>
      )}

      {member?.sharingActive &&
        (member.sharingStatus === "STALE" ||
          member.sharingStatus === "OFFLINE") && (
          <div className="pointer-events-none absolute inset-x-4 bottom-4 z-10 rounded-lg border border-amber-300 bg-amber-50/95 px-4 py-2.5 text-xs text-amber-950 shadow-sm">
            <strong>
              {member.sharingStatus === "STALE"
                ? "Delayed Location"
                : "No Recent GPS Updates"}
            </strong>{" "}
            —{" "}
            {member.latestLocation
              ? `Last GPS ping recorded at ${new Date(member.latestLocation.timestamp).toLocaleTimeString()}. This is not real-time.`
              : "Waiting for the first valid GPS fix from the mobile device."}
          </div>
        )}

      {usingFallbackStyle && !mapError && (
        <span className="pointer-events-none absolute bottom-1 right-2 z-10 rounded bg-white/80 px-1.5 py-0.5 text-[10px] text-slate-500">
          OSM Standard Tiles
        </span>
      )}

      {mapError && (
        <div className="absolute inset-x-4 top-14 z-10 rounded-lg border border-red-200 bg-red-50/95 px-3 py-2 text-xs text-red-900 shadow-sm">
          {mapError}
        </div>
      )}
    </div>
  );
}
