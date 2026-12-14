"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { io, Socket } from "socket.io-client";
import { apiClient } from "@/lib/api";
import type {
  GuardianEmergencyItem,
  LinkedGuardianMember,
  PairingRequestsPayload,
} from "@/types/guardian";

export const GUARDIAN_KEYS = {
  linkedMembers: ["guardian", "linked-members"] as const,
  emergencies: ["guardian", "emergencies"] as const,
  pairingRequests: ["guardian", "pairing-requests"] as const,
};

export function useLinkedMembers() {
  return useQuery<LinkedGuardianMember[]>({
    queryKey: GUARDIAN_KEYS.linkedMembers,
    queryFn: () => apiClient.listLinkedMembers(),
    refetchInterval: 20_000,
  });
}

export function useGuardianEmergencies() {
  return useQuery<GuardianEmergencyItem[]>({
    queryKey: GUARDIAN_KEYS.emergencies,
    queryFn: () => apiClient.listGuardianEmergencies(),
    refetchInterval: 15_000,
  });
}

export function usePairingRequests() {
  return useQuery<PairingRequestsPayload>({
    queryKey: GUARDIAN_KEYS.pairingRequests,
    queryFn: () => apiClient.listPairingRequests(),
    refetchInterval: 20_000,
  });
}

export function useClaimPairingCode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      code: string;
      relationship?: string;
      guardianLabel?: string;
    }) => apiClient.claimPairingCode(payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: GUARDIAN_KEYS.pairingRequests });
      void qc.invalidateQueries({ queryKey: GUARDIAN_KEYS.linkedMembers });
    },
  });
}

export function useAcknowledgeEmergency() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (eventId: string) =>
      apiClient.acknowledgeGuardianEmergency(eventId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: GUARDIAN_KEYS.emergencies });
      void qc.invalidateQueries({ queryKey: GUARDIAN_KEYS.linkedMembers });
    },
  });
}

export type RealtimeConnectionStatus =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnected";

/**
 * Authenticates Socket.IO against /tracking via BFF token endpoint, joins active
 * authorized trip rooms, and updates guardian member coordinates/emergencies live.
 */
export function useGuardianRealtime(members: LinkedGuardianMember[] | undefined) {
  const qc = useQueryClient();
  const [status, setStatus] =
    React.useState<RealtimeConnectionStatus>("connecting");
  const socketRef = React.useRef<Socket | null>(null);
  const joinedTripsRef = React.useRef<Set<string>>(new Set());

  React.useEffect(() => {
    let active = true;

    const connectSocket = async () => {
      try {
        setStatus("connecting");
        const initial = await apiClient.getWsToken();
        if (!active || !initial.token) return;

        let lastTokenRefreshAt = Date.now();
        const socket = io(`${initial.socketUrl}/tracking`, {
          auth: async (cb) => {
            try {
              // Avoid redundant requests on initial connect; fetch fresh JWT on reconnects
              if (Date.now() - lastTokenRefreshAt > 15_000) {
                const next = await apiClient.getWsToken();
                lastTokenRefreshAt = Date.now();
                cb({ token: next.token });
                return;
              }
            } catch {
              // Fall back to last known token cleanly
            }
            cb({ token: initial.token });
          },
          transports: ["websocket", "polling"],
          reconnection: true,
        });
        socketRef.current = socket;

        socket.on("connect", () => {
          if (!active) return;
          setStatus("connected");
          for (const tripId of joinedTripsRef.current) {
            socket.emit("trip:join", { tripId });
          }
        });

        socket.on("disconnect", () => {
          if (active) setStatus("disconnected");
        });

        socket.on("connect_error", () => {
          if (active) setStatus("reconnecting");
        });

        socket.on("auth:error", () => {
          if (!active) return;
          setStatus("reconnecting");
          lastTokenRefreshAt = 0;
          socket.disconnect().connect();
        });

        socket.io.on("reconnect_attempt", () => {
          if (active) setStatus("reconnecting");
        });

        socket.on(
          "trip:location",
          (loc: {
            tripId?: string;
            lat: number;
            lon: number;
            accuracy?: number | null;
            speed?: number | null;
            heading?: number | null;
            timestamp: string;
          }) => {
            if (!loc.tripId) return;
            qc.setQueryData<LinkedGuardianMember[]>(
              GUARDIAN_KEYS.linkedMembers,
              (prev) => {
                if (!prev) return prev;
                return prev.map((m): LinkedGuardianMember => {
                  const trip = m.activeTrip;
                  if (!trip || trip.id !== loc.tripId || !m.sharingActive) {
                    return m;
                  }
                  const pointTuple: [number, number] = [loc.lon, loc.lat];
                  const nextTrail: Array<[number, number]> = [
                    ...(trip.trailCoords ?? []),
                    pointTuple,
                  ].slice(-40);
                  return {
                    ...m,
                    sharingStatus: "LIVE",
                    latestLocation: {
                      lat: loc.lat,
                      lon: loc.lon,
                      accuracy: loc.accuracy ?? null,
                      speed: loc.speed ?? null,
                      heading: loc.heading ?? null,
                      timestamp: loc.timestamp || new Date().toISOString(),
                    },
                    activeTrip: {
                      ...trip,
                      trailCoords: nextTrail,
                    },
                  };
                });
              },
            );
          },
        );

        const refreshAll = () => {
          void qc.invalidateQueries({ queryKey: GUARDIAN_KEYS.linkedMembers });
          void qc.invalidateQueries({ queryKey: GUARDIAN_KEYS.emergencies });
          void qc.invalidateQueries({ queryKey: GUARDIAN_KEYS.pairingRequests });
        };

        socket.on("guardian:emergency_alert", refreshAll);
        socket.on("guardian:share_updated", refreshAll);
        socket.on("guardian:share_revoked", refreshAll);
        socket.on("guardian:link_revoked", refreshAll);
        socket.on("pairing:responded", refreshAll);
        socket.on("trip:deviation", refreshAll);
        socket.on("trip:geofence", refreshAll);
      } catch {
        if (active) setStatus("disconnected");
      }
    };

    void connectSocket();

    const joinedTrips = joinedTripsRef.current;
    return () => {
      active = false;
      joinedTrips.clear();
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [qc]);

  // Keep trip room memberships synchronized with authorized shared/emergency trips
  React.useEffect(() => {
    const socket = socketRef.current;
    const authorizedTripIds = new Set(
      (members ?? [])
        .filter((m) => m.sharingActive && m.activeTrip?.id)
        .map((m) => m.activeTrip!.id),
    );

    for (const prevTrip of joinedTripsRef.current) {
      if (!authorizedTripIds.has(prevTrip)) {
        socket?.emit("trip:leave", { tripId: prevTrip });
        joinedTripsRef.current.delete(prevTrip);
      }
    }

    for (const nextTrip of authorizedTripIds) {
      if (!joinedTripsRef.current.has(nextTrip)) {
        joinedTripsRef.current.add(nextTrip);
        if (socket?.connected) {
          socket.emit("trip:join", { tripId: nextTrip });
        }
      }
    }
  }, [members]);

  return status;
}
