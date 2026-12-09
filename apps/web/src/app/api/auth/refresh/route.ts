import { NextResponse } from "next/server";
import {
  attachAuthCookies,
  clearAuthCookies,
  getBackendApiBaseUrl,
  readAuthCookies,
} from "@/lib/server-auth";

export async function POST() {
  const { refreshToken } = await readAuthCookies();
  if (!refreshToken) {
    const res = NextResponse.json({ message: "No refresh token" }, { status: 401 });
    clearAuthCookies(res);
    return res;
  }

  const upstream = await fetch(`${getBackendApiBaseUrl()}/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken }),
  });

  if (!upstream.ok) {
    const res = NextResponse.json({ message: "Refresh failed" }, { status: 401 });
    clearAuthCookies(res);
    return res;
  }

  const tokens = (await upstream.json()) as {
    accessToken: string;
    refreshToken: string;
  };
  const response = NextResponse.json({ refreshed: true });
  attachAuthCookies(response, tokens.accessToken, tokens.refreshToken);
  return response;
}
