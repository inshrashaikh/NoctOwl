"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ShieldCheck, CheckCircle2 } from "lucide-react";
import { useCurrentUser } from "@/hooks/use-auth";
import { apiClient } from "@/lib/api";
import { adminKeys } from "@/lib/query-keys";
import type { AppRoleCode, CurrentUser, ShiftType } from "@/types/admin";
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

const ROLE_OPTIONS: Array<{ code: AppRoleCode; label: string; desc: string }> = [
  { code: "DRIVER", label: "Driver", desc: "Cab, auto, or commercial vehicle" },
  { code: "DELIVERY_PARTNER", label: "Delivery Partner", desc: "Food, parcel, or last-mile delivery" },
  { code: "NURSE", label: "Nurse", desc: "Hospital or clinic nursing staff" },
  { code: "DOCTOR", label: "Doctor", desc: "Physician or medical practitioner" },
  { code: "HOSPITAL_STAFF", label: "Hospital Staff", desc: "Healthcare support staff" },
  { code: "NIGHT_SHIFT_WORKER", label: "Night-Shift Worker", desc: "Late-hour shift commuter" },
  { code: "STUDENT", label: "Student", desc: "College or coaching commute" },
  { code: "GENERAL_COMMUTER", label: "General Commuter", desc: "Everyday night travel" },
  { code: "PASSENGER", label: "Passenger", desc: "Shared or public transit rider" },
  { code: "GUARDIAN", label: "Guardian", desc: "Monitor shared family trips" },
];

const SHIFT_OPTIONS: ShiftType[] = ["DAY", "EVENING", "NIGHT", "ROTATIONAL"];

export default function OnboardingPage() {
  const { data: user } = useCurrentUser();
  return <OnboardingForm key={user?.id ?? "loading"} user={user} />;
}

function OnboardingForm({ user }: { user?: CurrentUser }) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [name, setName] = React.useState(user?.name ?? "");
  const [selectedRoles, setSelectedRoles] = React.useState<AppRoleCode[]>(() =>
    user?.roles && user.roles.length > 0
      ? user.roles.filter((r) => r !== "ADMIN")
      : ["GENERAL_COMMUTER"],
  );
  const [activeRole, setActiveRole] = React.useState<AppRoleCode>(() =>
    user?.activeRoleCode && user.activeRoleCode !== "ADMIN"
      ? user.activeRoleCode
      : "GENERAL_COMMUTER",
  );
  const [workplaceName, setWorkplaceName] = React.useState("");
  const [workLocation, setWorkLocation] = React.useState("");
  const [shiftType, setShiftType] = React.useState<ShiftType>("NIGHT");
  const [deliveryPlatform, setDeliveryPlatform] = React.useState("");
  const [driverCategory, setDriverCategory] = React.useState("");
  const [vehicleType, setVehicleType] = React.useState("");
  const [institution, setInstitution] = React.useState("");
  const [preferWellLit, setPreferWellLit] = React.useState(
    user?.routePreferences?.preferWellLit !== false,
  );
  const [preferPublicRoads, setPreferPublicRoads] = React.useState(
    user?.routePreferences?.preferPublicRoads !== false,
  );
  const [womenFocusedSafety, setWomenFocusedSafety] = React.useState(
    user?.routePreferences?.womenFocusedSafety === true,
  );
  const [termsConsent, setTermsConsent] = React.useState(true);
  const [patternConsent, setPatternConsent] = React.useState(() => {
    const pConsent = user?.consents?.find(
      (c) => c.consentType === "PATTERN_ANALYSIS",
    );
    return pConsent ? pConsent.granted : false;
  });
  const [saving, setSaving] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);

  const toggleRole = (code: AppRoleCode) => {
    setSelectedRoles((prev) => {
      const next = prev.includes(code)
        ? prev.filter((r) => r !== code)
        : [...prev, code];
      if (next.length === 0) return prev;
      if (!next.includes(activeRole)) setActiveRole(next[0]);
      return next;
    });
  };

  const hasHealthcare = selectedRoles.some((r) =>
    ["NURSE", "DOCTOR", "HOSPITAL_STAFF"].includes(r),
  );
  const hasDelivery = selectedRoles.includes("DELIVERY_PARTNER");
  const hasDriver = selectedRoles.includes("DRIVER");
  const hasStudent = selectedRoles.includes("STUDENT");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!termsConsent) {
      setMessage("Please accept terms and location consent to continue.");
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      const occupationProfiles = selectedRoles.map((roleCode) => ({
        roleCode,
        ...(hasHealthcare
          ? { workplaceName, workLocation, shiftType }
          : {}),
        ...(hasDelivery ? { deliveryPlatform } : {}),
        ...(hasDriver ? { driverCategory, vehicleType } : {}),
        ...(hasStudent ? { institution } : {}),
      }));

      await apiClient.updateOnboarding({
        name: name.trim() || undefined,
        roles: selectedRoles,
        activeRoleCode: activeRole,
        occupationProfiles,
        routePreferences: {
          preferWellLit,
          preferPublicRoads,
          avoidIsolated: true,
          womenFocusedSafety,
        },
        consents: [
          { consentType: "TERMS", granted: termsConsent, version: "1.0" },
          { consentType: "LOCATION", granted: true, version: "1.0" },
          {
            consentType: "PATTERN_ANALYSIS",
            granted: patternConsent,
            version: "1.0",
          },
        ],
        complete: true,
      });

      await queryClient.invalidateQueries({ queryKey: adminKeys.authUser() });
      setMessage("Profile & roles saved.");
      router.replace(activeRole === "GUARDIAN" ? "/guardian" : "/navigate");
    } catch (err) {
      setMessage(
        err instanceof Error ? err.message : "Failed to save onboarding.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Roles, Occupation &amp; Safety Preferences
          </h1>
          <p className="text-sm text-muted-foreground">
            Select one or more roles you use NoctOwl for. Common navigation is
            available to every eligible user.
          </p>
        </div>
        {user?.onboardingStatus === "COMPLETED" && (
          <Badge variant="success" className="gap-1">
            <CheckCircle2 className="h-3.5 w-3.5" /> Onboarded
          </Badge>
        )}
      </div>

      <Card className="border-blue-200 bg-blue-50/70">
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-slate-900">
              Signing in as a Family Guardian?
            </p>
            <p className="text-xs text-slate-600">
              Select the Guardian preset to proceed straight to the Guardian Live
              Portal &amp; Pairing Code input.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            className="border-blue-300 bg-white text-blue-700 hover:bg-blue-50"
            onClick={() => {
              setSelectedRoles(["GUARDIAN"]);
              setActiveRole("GUARDIAN");
            }}
          >
            Select Guardian Role
          </Button>
        </CardContent>
      </Card>

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>1. Account &amp; Roles (Multi-select)</CardTitle>
            <CardDescription>
              You can hold multiple roles (e.g. Nurse + General Commuter) and
              switch active journey context anytime.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Display Name (optional)</label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
              />
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {ROLE_OPTIONS.map((role) => {
                const active = selectedRoles.includes(role.code);
                return (
                  <button
                    key={role.code}
                    type="button"
                    onClick={() => toggleRole(role.code)}
                    className={`rounded-lg border p-3 text-left transition ${
                      active
                        ? "border-amber-500 bg-amber-500/10"
                        : "border-border hover:bg-muted/50"
                    }`}
                  >
                    <div className="font-medium">{role.label}</div>
                    <div className="text-xs text-muted-foreground">
                      {role.desc}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium">Active Journey Context</label>
              <div className="flex flex-wrap gap-2">
                {selectedRoles.map((code) => (
                  <Button
                    key={code}
                    type="button"
                    size="sm"
                    variant={activeRole === code ? "default" : "outline"}
                    onClick={() => setActiveRole(code)}
                  >
                    {code.replace(/_/g, " ")}
                  </Button>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        {(hasHealthcare ||
          hasDelivery ||
          hasDriver ||
          hasStudent) && (
          <Card>
            <CardHeader>
              <CardTitle>2. Occupation Context (Optional)</CardTitle>
              <CardDescription>
                Shown dynamically for your selected occupations. Never required
                for common navigation.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              {hasHealthcare && (
                <>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">
                      Hospital / Workplace Name
                    </label>
                    <Input
                      value={workplaceName}
                      onChange={(e) => setWorkplaceName(e.target.value)}
                      placeholder="e.g. MGM Hospital, CIDCO"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">
                      Work Area (Chhatrapati Sambhajinagar)
                    </label>
                    <Input
                      value={workLocation}
                      onChange={(e) => setWorkLocation(e.target.value)}
                      placeholder="e.g. Jalna Road / Waluj"
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <label className="text-sm font-medium">Shift Type</label>
                    <div className="flex flex-wrap gap-2">
                      {SHIFT_OPTIONS.map((s) => (
                        <Button
                          key={s}
                          type="button"
                          size="sm"
                          variant={shiftType === s ? "default" : "outline"}
                          onClick={() => setShiftType(s)}
                        >
                          {s}
                        </Button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {hasDelivery && (
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Delivery Platform</label>
                  <Input
                    value={deliveryPlatform}
                    onChange={(e) => setDeliveryPlatform(e.target.value)}
                    placeholder="e.g. Swiggy / Zomato / Independent"
                  />
                </div>
              )}

              {hasDriver && (
                <>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Driver Category</label>
                    <Input
                      value={driverCategory}
                      onChange={(e) => setDriverCategory(e.target.value)}
                      placeholder="e.g. Auto / Cab / Commercial"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Vehicle Type</label>
                    <Input
                      value={vehicleType}
                      onChange={(e) => setVehicleType(e.target.value)}
                      placeholder="e.g. 3-Wheeler / Sedan"
                    />
                  </div>
                </>
              )}

              {hasStudent && (
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Institution</label>
                  <Input
                    value={institution}
                    onChange={(e) => setInstitution(e.target.value)}
                    placeholder="e.g. Dr. BAMU / GECA"
                  />
                </div>
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-amber-500" />
              3. Route Preferences &amp; Consents
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <label className="flex items-center gap-2.5">
              <input
                type="checkbox"
                checked={preferWellLit}
                onChange={(e) => setPreferWellLit(e.target.checked)}
              />
              Prefer well-lit arterial corridors
            </label>
            <label className="flex items-center gap-2.5">
              <input
                type="checkbox"
                checked={preferPublicRoads}
                onChange={(e) => setPreferPublicRoads(e.target.checked)}
              />
              Prefer active public roads over isolated shortcuts
            </label>
            <label className="flex items-center gap-2.5">
              <input
                type="checkbox"
                checked={womenFocusedSafety}
                onChange={(e) => setWomenFocusedSafety(e.target.checked)}
              />
              Enable women-focused public-visibility routing preference (optional)
            </label>
            <hr className="border-border" />
            <label className="flex items-center gap-2.5 font-medium">
              <input
                type="checkbox"
                checked={termsConsent}
                onChange={(e) => setTermsConsent(e.target.checked)}
              />
              I consent to NoctOwl terms &amp; GPS processing for safety routing
            </label>
            <label className="flex items-center gap-2.5">
              <input
                type="checkbox"
                checked={patternConsent}
                onChange={(e) => setPatternConsent(e.target.checked)}
              />
              Allow explainable descriptive journey pattern summaries (optional)
            </label>
          </CardContent>
        </Card>

        {message && (
          <p className="text-sm font-medium text-amber-500">{message}</p>
        )}

        <div className="flex justify-end gap-3">
          <Button type="submit" disabled={saving}>
            {saving ? "Saving..." : "Save & Open Night Navigation"}
          </Button>
        </div>
      </form>
    </div>
  );
}
