import { ApiError, apiClient } from "@/lib/api";

describe("apiClient (httpOnly cookie proxy)", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = jest.fn();
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it("sends credentials: include on proxy requests without localStorage tokens", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        items: [],
        total: 0,
        page: 1,
        limit: 10,
        totalPages: 1,
      }),
    });

    await apiClient.listUsers({
      page: 1,
      limit: 10,
      search: "bob",
      role: "USER",
    });
    expect(global.fetch).toHaveBeenCalledWith(
      "/api/proxy/admin/users?page=1&limit=10&search=bob&role=USER",
      expect.objectContaining({
        credentials: "include",
      }),
    );

    await apiClient.listTrips({ status: "ACTIVE", page: 2 });
    expect(global.fetch).toHaveBeenLastCalledWith(
      "/api/proxy/admin/trips?page=2&status=ACTIVE",
      expect.objectContaining({ credentials: "include" }),
    );
  });

  it("throws ApiError with server message on failed responses", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ message: "Forbidden resource" }),
    });

    await expect(apiClient.getAnalyticsOverview()).rejects.toEqual(
      expect.objectContaining({
        name: "ApiError",
        status: 403,
        message: "Forbidden resource",
      }),
    );
  });

  it("handles auth, onboarding, routing, mutations, analytics, and CSV export endpoints", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true }),
      blob: async () =>
        new Blob(["id,status\n1,COMPLETED"], { type: "text/csv" }),
    });

    await apiClient.requestOtp("+919876543210");
    await apiClient.verifyOtp("+919876543210", "123456", "req-1");
    expect(global.fetch).toHaveBeenCalledWith(
      "/api/auth/otp/verify",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        body: JSON.stringify({
          phone: "+919876543210",
          otp: "123456",
          requestId: "req-1",
        }),
      }),
    );
    await apiClient.getMe();
    await apiClient.updateOnboarding({ roles: ["NURSE"], complete: true });
    await apiClient.calculateSafeRoute("trip-1", {
      endLat: 19.874,
      endLon: 75.324,
    });
    await apiClient.getUserDetail("u1");
    await apiClient.updateUserRole("u1", "ADMIN");
    await apiClient.deactivateUser("u1");
    await apiClient.getTripDetail("t1");
    await apiClient.forceEndTrip("t1");
    await apiClient.getTripStats({ from: "2026-11-01" });
    await apiClient.getRiskDistribution();
    await apiClient.getNotificationStats();
    const csv = await apiClient.exportTripsCsv();
    expect(csv).toBeInstanceOf(Blob);
    await apiClient.logout();
  });
});
