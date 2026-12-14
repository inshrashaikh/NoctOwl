"use client";

import * as React from "react";
import type * as MapLibreType from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { Crosshair, Loader2, MapPinOff } from "lucide-react";
import type { LinkedGuardianMember } from "@/types/guardian";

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
  const destMarkerRef = React.useRef<MapLibreType.Marker | null>(null);

  const [mapReady, setMapReady] = React.useState(false);
  const [mapLoading, setMapLoading] = React.useState(true);
  const [mapError, setMapError] = React.useState<string | null>(null);
  const [usingFallbackStyle, setUsingFallbackStyle] = React.useState(false);
  const [followEnabled, setFollowEnabled] = React.useState(true);

  const ensureOverlayLayers = React.useCallback((map: MapLibreType.Map) => {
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
      memberMarkerRef.current?.remove();
      emergencyMarkerRef.current?.remove();
      destMarkerRef.current?.remove();
      mapRef.current?.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, [ensureOverlayLayers]);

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

    // Destination marker for active route trip
    if (
      member?.sharingActive &&
      member.activeTrip?.endLat != null &&
      member.activeTrip?.endLon != null
    ) {
      if (!destMarkerRef.current) {
        const pin = document.createElement("div");
        pin.style.cssText =
          "width:16px;height:16px;border-radius:9999px;border:3px solid #FFFFFF;background:#0F172A;box-shadow:0 2px 6px rgba(0,0,0,0.35);";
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

      {/* Recenter button */}
      {mapReady && (
        <button
          type="button"
          onClick={handleRecenter}
          className="absolute left-3 top-3 z-10 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white/95 px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-sm hover:bg-white"
        >
          <Crosshair className="h-3.5 w-3.5 text-blue-600" />
          <span>Recenter</span>
        </button>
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
