import { NextResponse } from "next/server";
import {
  clearAuthCookies,
  getBackendApiBaseUrl,
  readAuthCookies,
} from "@/lib/server-auth";

export async function POST() {
  const { accessToken } = await readAuthCookies();
  if (accessToken) {
    await fetch(`${getBackendApiBaseUrl()}/auth/logout`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
    }).catch(() => undefined);
  }

  const response = NextResponse.json({ success: true });
  clearAuthCookies(response);
  return response;
}
