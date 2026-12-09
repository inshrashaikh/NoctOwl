import { NextRequest, NextResponse } from "next/server";
import { attachAuthCookies, getBackendApiBaseUrl } from "@/lib/server-auth";

export async function POST(request: NextRequest) {
  const body = await request.json();
  const upstream = await fetch(`${getBackendApiBaseUrl()}/auth/otp/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await upstream.json().catch(() => ({}))) as {
    accessToken?: string;
    refreshToken?: string;
    userId?: string;
    isNewUser?: boolean;
    onboardingStatus?: string;
    onboardingStep?: string | null;
    roles?: string[];
    permissions?: string[];
    message?: string;
  };

  if (!upstream.ok || !data.accessToken || !data.refreshToken) {
    return NextResponse.json(data, { status: upstream.status });
  }

  const response = NextResponse.json({
    userId: data.userId,
    isNewUser: Boolean(data.isNewUser),
    onboardingStatus: data.onboardingStatus ?? "NOT_STARTED",
    onboardingStep: data.onboardingStep ?? null,
    roles: data.roles ?? [],
    permissions: data.permissions ?? [],
  });
  attachAuthCookies(response, data.accessToken, data.refreshToken);
  return response;
}
