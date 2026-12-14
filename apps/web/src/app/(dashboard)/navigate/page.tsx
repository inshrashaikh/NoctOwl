"use client";

import * as React from "react";
import {
  AlertTriangle,
  Compass,
  Navigation,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import {
  apiClient,
  type SafeRouteAlternative,
  type SafeRouteResponse,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

const SAMBHAJINAGAR_PRESETS = [
  { label: "Kranti Chowk", lat: 19.8762, lon: 75.3433 },
  { label: "Chhatrapati Sambhajinagar Station", lat: 19.8606, lon: 75.3112 },
  { label: "CIDCO N-6", lat: 19.8794, lon: 75.3665 },
  { label: "Waluj MIDC", lat: 19.8321, lon: 75.2385 },
];

export default function NavigatePage() {
  const [startLat, setStartLat] = React.useState("19.8606");
  const [startLon, setStartLon] = React.useState("75.3112");
  const [endLat, setEndLat] = React.useState("19.8794");
  const [endLon, setEndLon] = React.useState("75.3665");
  const [title, setTitle] = React.useState("Night Journey");
  const [loading, setLoading] = React.useState(false);
  const [sosPending, setSosPending] = React.useState(false);
  const [sosNotice, setSosNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [routeResult, setRouteResult] =
    React.useState<SafeRouteResponse | null>(null);
  const [selectedKind, setSelectedKind] = React.useState<string>(
    "safety_prioritized",
  );
  const [patterns, setPatterns] = React.useState<{
    consentRequired: boolean;
    message?: string;
    disclaimer?: string;
    patterns: {
      totalTripsAnalyzed: number;
      commonDepartureHours: Array<{ window: string; tripCount: number }>;
      frequentDestinations: Array<{
        lat: number;
        lon: number;
        count: number;
        sampleTitle?: string | null;
      }>;
      totalHarshEvents: number;
    } | null;
  } | null>(null);

  React.useEffect(() => {
    apiClient.getJourneyPatterns().then(setPatterns).catch(() => undefined);
  }, []);

  const handleUseCurrentGps = () => {
    if (!navigator.geolocation) {
      setError("Browser geolocation is unavailable; enter start coordinates manually.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setStartLat(pos.coords.latitude.toFixed(6));
        setStartLon(pos.coords.longitude.toFixed(6));
        setError(null);
      },
      () => {
        setError("Location permission denied; select a Chhatrapati Sambhajinagar preset or enter coordinates.");
      },
    );
  };

  const handlePlanRoutes = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const sLat = Number(startLat);
    const sLon = Number(startLon);
    const eLat = Number(endLat);
    const eLon = Number(endLon);

    if (
      !Number.isFinite(sLat) ||
      !Number.isFinite(sLon) ||
      !Number.isFinite(eLat) ||
      !Number.isFinite(eLon)
    ) {
      setError("Enter valid start and destination coordinates.");
      return;
    }

    setLoading(true);
    try {
      const trip = await apiClient.createTrip({
        title: title.trim() || "Night Journey",
        startLat: sLat,
        startLon: sLon,
        endLat: eLat,
        endLon: eLon,
      });
      const res = await apiClient.calculateSafeRoute(trip.id, {
        endLat: eLat,
        endLon: eLon,
      });
      setRouteResult(res);
      setSelectedKind(res.alternatives[0]?.kind ?? "safety_prioritized");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to calculate routes.",
      );
    } finally {
      setLoading(false);
    }
  };

  const activeAlt: SafeRouteAlternative | undefined =
    routeResult?.alternatives.find((a) => a.kind === selectedKind) ??
    routeResult?.recommended;

  const maneuvers = activeAlt?.legs.flatMap((l) => l.maneuvers ?? []) ?? [];

  const handleTriggerSos = async () => {
    if (sosPending) return;
    setSosPending(true);
    setSosNotice(null);
    setError(null);
    try {
      const sLat = Number(startLat);
      const sLon = Number(startLon);
      await apiClient.triggerEmergency(
        routeResult?.tripId,
        Number.isFinite(sLat) && Number.isFinite(sLon)
          ? { lat: sLat, lon: sLon }
          : undefined,
      );
      setSosNotice("Emergency alert dispatched to linked guardians.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to dispatch SOS.");
    } finally {
      setSosPending(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Compass className="h-6 w-6 text-amber-500" />
            Night Journey Planner
          </h1>
          <p className="text-sm text-muted-foreground">
            Initial coverage: Chhatrapati Sambhajinagar (Aurangabad),
            Maharashtra. Compare up to 3 route alternatives.
          </p>
        </div>

        <Button
          type="button"
          variant="destructive"
          disabled={sosPending}
          onClick={() => void handleTriggerSos()}
          className="gap-2"
        >
          <ShieldAlert className="h-4 w-4" />
          {sosPending ? "Sending SOS..." : "Trigger SOS"}
        </Button>
      </div>

      {sosNotice && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
          {sosNotice}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Route Coordinates</CardTitle>
          <CardDescription>
            Use current GPS, pick a Chhatrapati Sambhajinagar landmark, or enter
            coordinates.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handlePlanRoutes} className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleUseCurrentGps}
              >
                Use Current GPS
              </Button>
              {SAMBHAJINAGAR_PRESETS.map((p) => (
                <Button
                  key={p.label}
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setEndLat(String(p.lat));
                    setEndLon(String(p.lon));
                  }}
                >
                  Dest: {p.label}
                </Button>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-5">
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Trip title"
              />
              <Input
                value={startLat}
                onChange={(e) => setStartLat(e.target.value)}
                placeholder="Start Lat"
              />
              <Input
                value={startLon}
                onChange={(e) => setStartLon(e.target.value)}
                placeholder="Start Lon"
              />
              <Input
                value={endLat}
                onChange={(e) => setEndLat(e.target.value)}
                placeholder="End Lat"
              />
              <Input
                value={endLon}
                onChange={(e) => setEndLon(e.target.value)}
                placeholder="End Lon"
              />
            </div>

            {error && <p className="text-sm text-red-500">{error}</p>}

            <Button type="submit" disabled={loading} className="gap-2">
              <Navigation className="h-4 w-4" />
              {loading ? "Evaluating Routes..." : "Compare Route Alternatives"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {routeResult && (
        <>
          {!routeResult.coverage.supported && (
            <Card className="border-amber-300 bg-amber-50">
              <CardContent className="flex items-center gap-3 pt-6 text-sm text-amber-900">
                <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
                <span>{routeResult.coverage.limitationNotice}</span>
              </CardContent>
            </Card>
          )}

          <div className="grid gap-4 md:grid-cols-3">
            {routeResult.alternatives.map((alt, idx) => {
              const isSelected = alt.kind === selectedKind;
              return (
                <Card
                  key={`${alt.kind ?? idx}`}
                  className={`cursor-pointer transition ${
                    isSelected ? "border-amber-500 ring-1 ring-amber-500" : ""
                  }`}
                  onClick={() => setSelectedKind(alt.kind ?? "safety_prioritized")}
                >
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-base">
                        {alt.label ?? alt.kind}
                      </CardTitle>
                      {alt.recommended && (
                        <Badge variant="success">Safety-Prioritized</Badge>
                      )}
                    </div>
                    <CardDescription>
                      {alt.distanceKm} km · {alt.etaMinutes} min
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Estimated Risk</span>
                      <span className="font-semibold">
                        {alt.riskScore !== null && alt.riskScore !== undefined
                          ? `${Math.round(alt.riskScore * 100)}%`
                          : "Unavailable"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Data Confidence</span>
                      <span>
                        {alt.dataConfidence !== undefined
                          ? `${Math.round(alt.dataConfidence * 100)}%`
                          : "—"}
                      </span>
                    </div>
                    {alt.publicPresence && (
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">
                          Lighting / Visibility
                        </span>
                        <span>
                          {alt.publicPresence.lightingSummary} (
                          {Math.round(alt.publicPresence.visibilityScore * 100)}%)
                        </span>
                      </div>
                    )}
                    {alt.riskFactors && alt.riskFactors.length > 0 && (
                      <p className="pt-1 text-muted-foreground">
                        {alt.riskFactors[0]}
                      </p>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Turn-by-Turn Maneuvers ({activeAlt?.label})</CardTitle>
              <CardDescription>
                Sourced directly from Valhalla routing maneuvers (never
                fabricated).
              </CardDescription>
            </CardHeader>
            <CardContent>
              {maneuvers.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No turn-by-turn maneuvers returned by Valhalla for this route.
                </p>
              ) : (
                <ol className="space-y-2 text-sm">
                  {maneuvers.map((m, i) => (
                    <li
                      key={i}
                      className="flex items-center justify-between rounded-md border border-border px-3 py-2"
                    >
                      <span>
                        {i + 1}. {m.instruction}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {m.lengthKm} km
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {patterns && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-amber-500" />
              Journey Pattern Summary
            </CardTitle>
            <CardDescription>
              {patterns.consentRequired
                ? patterns.message
                : patterns.disclaimer}
            </CardDescription>
          </CardHeader>
          {patterns.patterns && (
            <CardContent className="grid gap-4 text-sm sm:grid-cols-3">
              <div>
                <div className="text-muted-foreground">Trips Analyzed</div>
                <div className="text-xl font-bold">
                  {patterns.patterns.totalTripsAnalyzed}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">Common Departure Windows</div>
                <div>
                  {patterns.patterns.commonDepartureHours.length > 0
                    ? patterns.patterns.commonDepartureHours
                        .map((h) => `${h.window} (${h.tripCount})`)
                        .join(", ")
                    : "Not enough trips yet"}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">Recorded Harsh Events</div>
                <div className="text-xl font-bold">
                  {patterns.patterns.totalHarshEvents}
                </div>
              </div>
            </CardContent>
          )}
        </Card>
      )}
    </div>
  );
}
