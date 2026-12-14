import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import {
  GUARDIAN_KEYS,
  useAcknowledgeEmergency,
  useClaimPairingCode,
  useGuardianEmergencies,
  useLinkedMembers,
  usePairingRequests,
} from "@/hooks/use-guardian";
import { apiClient } from "@/lib/api";

jest.mock("@/lib/api", () => ({
  apiClient: {
    listLinkedMembers: jest.fn(),
    listGuardianEmergencies: jest.fn(),
    listPairingRequests: jest.fn(),
    claimPairingCode: jest.fn(),
    acknowledgeGuardianEmergency: jest.fn(),
    getWsToken: jest.fn(),
  },
}));

const mockedApi = apiClient as jest.Mocked<typeof apiClient>;

function createWrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  };
}

describe("use-guardian hooks", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("loads linked members and sharing boundaries", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    mockedApi.listLinkedMembers.mockResolvedValueOnce([
      {
        guardianContactId: "gc-1",
        ownerUserId: "u-1",
        memberName: "Sneha",
        relationship: "Sister",
        activeRoleCode: "NURSE",
        driverSafetyEnabled: false,
        vehicleCategory: null,
        sharingActive: true,
        sharingStatus: "LIVE",
        latestLocation: {
          lat: 19.8762,
          lon: 75.3433,
          accuracy: 9,
          speed: 5,
          heading: 90,
          timestamp: new Date().toISOString(),
        },
        activeTrip: null,
        activeEmergency: null,
        linkedAt: new Date().toISOString(),
      },
    ]);

    const { result } = renderHook(() => useLinkedMembers(), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.[0].memberName).toBe("Sneha");
    expect(result.current.data?.[0].sharingStatus).toBe("LIVE");
  });

  it("loads guardian emergencies and acknowledges alert", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateSpy = jest.spyOn(queryClient, "invalidateQueries");
    mockedApi.listGuardianEmergencies.mockResolvedValue([]);
    mockedApi.acknowledgeGuardianEmergency.mockResolvedValueOnce({ id: "ev-1" });

    const { result: listRes } = renderHook(() => useGuardianEmergencies(), {
      wrapper: createWrapper(queryClient),
    });
    await waitFor(() => expect(listRes.current.isSuccess).toBe(true));

    const { result: ackRes } = renderHook(() => useAcknowledgeEmergency(), {
      wrapper: createWrapper(queryClient),
    });
    await act(async () => {
      await ackRes.current.mutateAsync("ev-1");
    });

    expect(mockedApi.acknowledgeGuardianEmergency).toHaveBeenCalledWith("ev-1");
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: GUARDIAN_KEYS.emergencies,
    });
  });

  it("claims pairing code and invalidates pairing requests", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateSpy = jest.spyOn(queryClient, "invalidateQueries");
    mockedApi.listPairingRequests.mockResolvedValue({
      ownedRequests: [],
      claimedRequests: [],
    });
    mockedApi.claimPairingCode.mockResolvedValueOnce({
      requestId: "req-1",
      status: "PENDING_APPROVAL",
      ownerName: "Sneha",
      relationship: "Mother",
      message: "Waiting approval",
    });

    renderHook(() => usePairingRequests(), {
      wrapper: createWrapper(queryClient),
    });

    const { result } = renderHook(() => useClaimPairingCode(), {
      wrapper: createWrapper(queryClient),
    });

    await act(async () => {
      await result.current.mutateAsync({
        code: "NX7K-4P2M",
        relationship: "Mother",
      });
    });

    expect(mockedApi.claimPairingCode).toHaveBeenCalledWith({
      code: "NX7K-4P2M",
      relationship: "Mother",
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: GUARDIAN_KEYS.pairingRequests,
    });
  });
});
