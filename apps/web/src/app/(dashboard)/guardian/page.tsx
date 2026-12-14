"use client";

import * as React from "react";
import jsQR from "jsqr";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  KeyRound,
  MapPin,
  Navigation,
  Radio,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  WifiOff,
  X,
} from "lucide-react";
import { GuardianLiveMap } from "@/components/guardian/guardian-live-map";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  useAcknowledgeEmergency,
  useClaimPairingCode,
  useGuardianEmergencies,
  useGuardianRealtime,
  useLinkedMembers,
  usePairingRequests,
} from "@/hooks/use-guardian";
import type { LocationFreshness, MemberNavigationStatus } from "@/types/guardian";

function freshnessBadgeVariant(status: LocationFreshness) {
  switch (status) {
    case "LIVE":
      return "default" as const;
    case "STALE":
      return "warning" as const;
    case "OFFLINE":
      return "destructive" as const;
    default:
      return "secondary" as const;
  }
}

function formatNavStatus(status?: MemberNavigationStatus): string {
  switch (status) {
    case "ACTIVE_NAVIGATION":
      return "Live Turn-by-Turn Navigation";
    case "LOCATION_SHARING":
      return "Live Location Sharing";
    case "COMPLETED":
      return "Trip Completed";
    default:
      return "Idle (No Active Navigation)";
  }
}

interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue?: string }>>;
}

export default function GuardianPortalPage() {
  const { data: members, isLoading: loadingMembers } = useLinkedMembers();
  const { data: emergencies } = useGuardianEmergencies();
  const { data: pairingData } = usePairingRequests();
  const claimCode = useClaimPairingCode();
  const ackEmergency = useAcknowledgeEmergency();

  const wsStatus = useGuardianRealtime(members);

  const [selectedOwnerId, setSelectedOwnerId] = React.useState<string | null>(
    null,
  );
  const [focusedEmergencyCoords, setFocusedEmergencyCoords] = React.useState<{
    lat: number;
    lon: number;
    label: string;
  } | null>(null);

  const [pairingCodeInput, setPairingCodeInput] = React.useState("");
  const [relationshipInput, setRelationshipInput] = React.useState("");
  const [claimMessage, setClaimMessage] = React.useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  // Camera QR Scanner modal state (graceful fallback when BarcodeDetector unsupported)
  const [scannerOpen, setScannerOpen] = React.useState(false);
  const [scannerError, setScannerError] = React.useState<string | null>(null);
  const videoRef = React.useRef<HTMLVideoElement | null>(null);

  const effectiveSelectedOwnerId = React.useMemo(() => {
    if (!members || members.length === 0) {
      return null;
    }
    if (
      selectedOwnerId &&
      members.some((m) => m.ownerUserId === selectedOwnerId)
    ) {
      return selectedOwnerId;
    }
    const priorityMember =
      members.find((m) => m.activeEmergency || m.sharingActive) ?? members[0];
    return priorityMember.ownerUserId;
  }, [members, selectedOwnerId]);

  const selectedMember = React.useMemo(
    () =>
      (members ?? []).find((m) => m.ownerUserId === effectiveSelectedOwnerId) ??
      null,
    [members, effectiveSelectedOwnerId],
  );

  const activeEmergencies = React.useMemo(
    () =>
      (emergencies ?? []).filter(
        (e) => e.state === "ESCALATED" || e.state === "NOTIFIED",
      ),
    [emergencies],
  );

  // Camera QR Scanner effect (native BarcodeDetector with cross-browser jsQR canvas fallback)
  React.useEffect(() => {
    if (!scannerOpen) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let intervalId: ReturnType<typeof setInterval> | null = null;

    const startScan = async () => {
      setScannerError(null);
      const BarcodeDetectorCtor = (
        window as unknown as {
          BarcodeDetector?: new (opts: {
            formats: string[];
          }) => BarcodeDetectorLike;
        }
      ).BarcodeDetector;

      if (!navigator.mediaDevices?.getUserMedia) {
        setScannerError(
          "Camera access is unavailable in this browser context. Enter the 8-character pairing code manually.",
        );
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        const detector = BarcodeDetectorCtor
          ? new BarcodeDetectorCtor({ formats: ["qr_code"] })
          : null;
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", { willReadFrequently: true });

        intervalId = setInterval(() => {
          const video = videoRef.current;
          if (!video || video.readyState < 2) return;
          if (detector) {
            void detector
              .detect(video)
              .then((codes) => {
                const raw = codes[0]?.rawValue;
                if (raw && !cancelled) {
                  setPairingCodeInput(raw);
                  setScannerOpen(false);
                }
              })
              .catch(() => undefined);
            return;
          }
          if (ctx && video.videoWidth > 0 && video.videoHeight > 0) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const decoded = jsQR(imgData.data, imgData.width, imgData.height);
            if (decoded?.data && !cancelled) {
              setPairingCodeInput(decoded.data);
              setScannerOpen(false);
            }
          }
        }, 450);
      } catch {
        setScannerError(
          "Could not access camera. Allow camera permission or enter the pairing code manually.",
        );
      }
    };

    void startScan();

    return () => {
      cancelled = true;
      if (intervalId) clearInterval(intervalId);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [scannerOpen]);

  const handleClaimPairing = async (e: React.FormEvent) => {
    e.preventDefault();
    setClaimMessage(null);
    if (!pairingCodeInput.trim()) {
      setClaimMessage({
        tone: "error",
        text: "Enter the pairing code (e.g. NX7K-4P2M) or QR payload from your family member's NoctOwl mobile app.",
      });
      return;
    }

    try {
      const res = await claimCode.mutateAsync({
        code: pairingCodeInput.trim(),
        relationship: relationshipInput.trim() || undefined,
      });
      setPairingCodeInput("");
      setRelationshipInput("");
      setClaimMessage({
        tone: "success",
        text: res.message,
      });
    } catch (err) {
      setClaimMessage({
        tone: "error",
        text:
          err instanceof Error
            ? err.message
            : "Could not claim pairing code. Verify it has not expired or already been used.",
      });
    }
  };

  const hasLinkedMembers = Boolean(members && members.length > 0);
  const pendingApprovalClaims = (pairingData?.claimedRequests ?? []).filter(
    (r) => r.status === "PENDING_APPROVAL",
  );

  const pairingCard = (
    <Card className={!hasLinkedMembers ? "border-blue-300 bg-blue-50/40" : undefined}>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <UserPlus className="h-4 w-4 text-blue-600" />
          Connect a NoctOwl User
        </CardTitle>
        <CardDescription>
          Enter or scan the 10-minute pairing code generated on your family
          member&apos;s NoctOwl mobile app, then wait for them to approve on their
          phone.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <form onSubmit={handleClaimPairing} className="space-y-3">
          <div className="space-y-1">
            <label
              htmlFor="pairing-code"
              className="text-xs font-semibold text-slate-700"
            >
              Pairing Code or QR Data
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  id="pairing-code"
                  value={pairingCodeInput}
                  onChange={(e) => setPairingCodeInput(e.target.value)}
                  placeholder="e.g. NX7K-4P2M"
                  className="pl-9 font-mono tracking-wider"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => setScannerOpen(true)}
                title="Scan QR Code with Camera"
              >
                <Camera className="mr-1.5 h-4 w-4" />
                Scan QR
              </Button>
            </div>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="relationship"
              className="text-xs font-semibold text-slate-700"
            >
              Relationship (Optional)
            </label>
            <Input
              id="relationship"
              value={relationshipInput}
              onChange={(e) => setRelationshipInput(e.target.value)}
              placeholder="e.g. Mother, Spouse, Brother"
            />
          </div>

          <Button
            type="submit"
            className="w-full"
            disabled={claimCode.isPending}
          >
            {claimCode.isPending
              ? "Validating Pairing Code..."
              : "Connect with Pairing Code"}
          </Button>
        </form>

        {claimMessage && (
          <p
            role="status"
            className={`rounded-lg border px-3 py-2 text-xs ${
              claimMessage.tone === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-red-200 bg-red-50 text-red-900"
            }`}
          >
            {claimMessage.text}
          </p>
        )}

        {pendingApprovalClaims.length > 0 && (
          <div className="space-y-1.5 border-t border-slate-200 pt-2">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Pending Mobile Approval
            </p>
            {pendingApprovalClaims.map((r) => (
              <div
                key={r.id}
                className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900"
              >
                Waiting for <strong>{r.ownerName}</strong> ({r.relationship || "Member"}) to approve this connection on their mobile app.
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header status bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            Guardian Safety &amp; Live Location Portal
          </h2>
          <p className="text-sm text-slate-600">
            Authorized real-time location sharing, trip status, and emergency
            escalation alerts from linked family members.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 shadow-xs">
          {wsStatus === "connected" ? (
            <>
              <Radio className="h-3.5 w-3.5 text-emerald-600" />
              <span>Real-time Sync Connected</span>
            </>
          ) : wsStatus === "reconnecting" || wsStatus === "connecting" ? (
            <>
              <Clock className="h-3.5 w-3.5 text-amber-600" />
              <span>Syncing Real-Time Stream...</span>
            </>
          ) : (
            <>
              <WifiOff className="h-3.5 w-3.5 text-slate-500" />
              <span>Polling Fallback (WS Disconnected)</span>
            </>
          )}
        </div>
      </div>

      {/* Prominent Pairing Section when Guardian has not connected any mobile user yet */}
      {!loadingMembers && !hasLinkedMembers && pairingCard}

      {/* Active Emergency Alerts */}
      {activeEmergencies.length > 0 && (
        <section aria-label="Active Emergency Alerts" className="space-y-3">
          {activeEmergencies.map((alert) => (
            <Card
              key={alert.id}
              className="border-2 border-red-600 bg-red-50/70 shadow-sm"
            >
              <CardContent className="flex flex-col gap-4 p-4 md:flex-row md:items-center md:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="destructive" className="gap-1">
                      <AlertTriangle className="h-3 w-3" />
                      EMERGENCY · {alert.source.replace(/_/g, " ")}
                    </Badge>
                    <span className="text-xs font-semibold text-red-900">
                      State: {alert.state}
                    </span>
                    <span className="text-xs text-red-800">
                      Triggered {new Date(alert.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-base font-bold text-slate-900">
                    {alert.memberName}
                    {alert.relationship ? ` (${alert.relationship})` : ""}
                  </p>
                  {alert.lat != null && alert.lon != null ? (
                    <p className="text-xs font-medium text-slate-700">
                      GPS: {alert.lat.toFixed(5)}, {alert.lon.toFixed(5)}
                      {alert.accuracyMeters != null
                        ? ` (±${Math.round(alert.accuracyMeters)} m accuracy)`
                        : ""}
                    </p>
                  ) : (
                    <p className="text-xs text-slate-600">
                      Location withheld or GPS unavailable when triggered.
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {alert.lat != null && alert.lon != null && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="border-red-300 bg-white text-red-700 hover:bg-red-50"
                      onClick={() => {
                        setSelectedOwnerId(alert.ownerUserId);
                        setFocusedEmergencyCoords({
                          lat: alert.lat!,
                          lon: alert.lon!,
                          label: `${alert.memberName} (${alert.source})`,
                        });
                      }}
                    >
                      <MapPin className="mr-1.5 h-4 w-4" />
                      Open on Map
                    </Button>
                  )}

                  {!alert.acknowledgedAt ? (
                    <Button
                      type="button"
                      size="sm"
                      className="bg-red-600 text-white hover:bg-red-700"
                      disabled={ackEmergency.isPending}
                      onClick={() => ackEmergency.mutate(alert.id)}
                    >
                      <CheckCircle2 className="mr-1.5 h-4 w-4" />
                      {ackEmergency.isPending ? "Acknowledging..." : "Acknowledge Alert"}
                    </Button>
                  ) : (
                    <Badge variant="secondary" className="bg-white text-emerald-700">
                      Acknowledged{" "}
                      {new Date(alert.acknowledgedAt).toLocaleTimeString()}
                    </Badge>
                  )}
                </div>
                {ackEmergency.isError && (
                  <p className="w-full text-xs font-medium text-red-700">
                    {ackEmergency.error instanceof Error
                      ? ackEmergency.error.message
                      : "Could not acknowledge emergency alert."}
                  </p>
                )}
              </CardContent>
            </Card>
          ))}
        </section>
      )}

      {/* Main Split: Left = Linked Members & Pairing | Right = Interactive Live Map */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="h-4 w-4 text-blue-600" />
                Connected Family Members
              </CardTitle>
              <CardDescription>
                Select an approved member to inspect their authorized live GPS,
                navigation status, and safety telemetry.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {loadingMembers ? (
                <div className="space-y-2">
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                </div>
              ) : !hasLinkedMembers ? (
                <p className="rounded-lg border border-dashed border-slate-200 p-4 text-xs text-slate-600">
                  No mobile user is connected yet. Generate a pairing code in
                  the NoctOwl mobile app (Onboarding or Trusted Guardians), submit
                  it in the &ldquo;Connect a NoctOwl User&rdquo; card above, and approve
                  it on the phone.
                </p>
              ) : (
                members!.map((m) => {
                  const selected = m.ownerUserId === effectiveSelectedOwnerId;
                  return (
                    <button
                      key={m.guardianContactId}
                      type="button"
                      onClick={() => {
                        setFocusedEmergencyCoords(null);
                        setSelectedOwnerId(m.ownerUserId);
                      }}
                      className={`w-full rounded-xl border p-3.5 text-left transition-colors ${
                        selected
                          ? "border-blue-600 bg-blue-50/70"
                          : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          {m.memberName}
                        </span>
                        <Badge variant={freshnessBadgeVariant(m.sharingStatus)}>
                          {m.sharingStatus === "NOT_SHARING"
                            ? "Sharing Off"
                            : m.sharingStatus}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-slate-600">
                        Connected ✓ · {m.relationship || "Family Member"}
                        {m.driverSafetyEnabled && m.vehicleCategory
                          ? ` · Driver (${m.vehicleCategory})`
                          : ""}
                      </p>
                      <p className="mt-1 text-[11px] font-medium text-blue-700">
                        {formatNavStatus(m.navigationStatus)}
                      </p>
                      {m.sharingActive && m.latestLocation ? (
                        <p className="mt-1 text-[11px] text-slate-700">
                          Updated{" "}
                          {new Date(
                            m.latestLocation.timestamp,
                          ).toLocaleTimeString()}
                          {m.latestLocation.accuracy != null
                            ? ` · ±${Math.round(m.latestLocation.accuracy)}m`
                            : ""}
                        </p>
                      ) : null}
                    </button>
                  );
                })
              )}
            </CardContent>
          </Card>

          {hasLinkedMembers && pairingCard}
        </div>

        {/* Live Map & Telemetry Panel */}
        <div className="space-y-5 lg:col-span-8">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Navigation className="h-4 w-4 text-blue-600" />
                    {selectedMember
                      ? `${selectedMember.memberName} — Live Map`
                      : "Interactive Guardian Map"}
                  </CardTitle>
                  <CardDescription>
                    {selectedMember?.activeTrip
                      ? `${formatNavStatus(selectedMember.navigationStatus)}: ${selectedMember.activeTrip.title || "Night Journey"} (${selectedMember.activeTrip.status})`
                      : "Blue line = active planned safety route · Green line = traveled GPS path · Red pin = emergency"}
                  </CardDescription>
                </div>

                {focusedEmergencyCoords && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setFocusedEmergencyCoords(null)}
                  >
                    Return to Live Follow
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <GuardianLiveMap
                member={selectedMember}
                focusedEmergencyCoords={focusedEmergencyCoords}
              />

              {selectedMember && (
                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <p className="text-[11px] font-semibold uppercase text-slate-500">
                      Location Sharing
                    </p>
                    <p className="mt-1 text-sm font-bold text-slate-900">
                      {selectedMember.sharingStatus === "NOT_SHARING"
                        ? "Not Sharing"
                        : selectedMember.sharingStatus}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <p className="text-[11px] font-semibold uppercase text-slate-500">
                      Navigation Status
                    </p>
                    <p className="mt-1 text-xs font-bold text-slate-900">
                      {formatNavStatus(selectedMember.navigationStatus)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <p className="text-[11px] font-semibold uppercase text-slate-500">
                      Last GPS Update
                    </p>
                    <p className="mt-1 text-sm font-bold text-slate-900">
                      {selectedMember.sharingActive &&
                      selectedMember.latestLocation
                        ? new Date(
                            selectedMember.latestLocation.timestamp,
                          ).toLocaleTimeString()
                        : "—"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <p className="text-[11px] font-semibold uppercase text-slate-500">
                      GPS Accuracy / Speed
                    </p>
                    <p className="mt-1 text-sm font-bold text-slate-900">
                      {selectedMember.sharingActive &&
                      selectedMember.latestLocation
                        ? `${
                            selectedMember.latestLocation.accuracy != null
                              ? `±${Math.round(selectedMember.latestLocation.accuracy)}m`
                              : "GPS"
                          }${
                            selectedMember.latestLocation.speed != null
                              ? ` · ${Math.round(selectedMember.latestLocation.speed * 3.6)} km/h`
                              : ""
                          }`
                        : "—"}
                    </p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Emergency Event History */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldAlert className="h-4 w-4 text-red-600" />
                Emergency Event History &amp; Delivery Status
              </CardTitle>
              <CardDescription>
                Audited safety escalations for your linked accounts, showing
                honest delivery outcomes per channel.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!emergencies || emergencies.length === 0 ? (
                <p className="text-xs text-slate-600">
                  No emergency escalations have been recorded for your linked
                  family members.
                </p>
              ) : (
                <div className="space-y-3">
                  {emergencies.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">
                            {ev.memberName}
                          </span>
                          <Badge
                            variant={
                              ev.state === "RESOLVED"
                                ? "secondary"
                                : "destructive"
                            }
                          >
                            {ev.source.replace(/_/g, " ")} · {ev.state}
                          </Badge>
                        </div>
                        <p className="text-xs text-slate-600">
                          {new Date(ev.createdAt).toLocaleString()}
                          {ev.lat != null && ev.lon != null
                            ? ` · ${ev.lat.toFixed(5)}, ${ev.lon.toFixed(5)}`
                            : ""}
                        </p>
                        {ev.deliveries.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {ev.deliveries.map((d) => (
                              <span
                                key={d.id}
                                className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                              >
                                {d.channel}: {d.status}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      {ev.lat != null && ev.lon != null && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setSelectedOwnerId(ev.ownerUserId);
                            setFocusedEmergencyCoords({
                              lat: ev.lat!,
                              lon: ev.lon!,
                              label: `${ev.memberName} (${ev.source})`,
                            });
                          }}
                        >
                          Locate on Map
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Camera QR Scanner Modal */}
      {scannerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
        >
          <Card className="w-full max-w-md bg-white">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-base">Scan Pairing QR Code</CardTitle>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setScannerOpen(false)}
                aria-label="Close scanner"
              >
                <X className="h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {scannerError ? (
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                  {scannerError}
                </p>
              ) : (
                <div className="overflow-hidden rounded-lg border border-slate-200 bg-black">
                  <video
                    ref={videoRef}
                    muted
                    playsInline
                    className="h-64 w-full object-cover"
                  />
                </div>
              )}
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => setScannerOpen(false)}
              >
                Close Scanner
              </Button>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
