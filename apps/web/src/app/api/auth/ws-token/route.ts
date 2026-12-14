import { NextRequest, NextResponse } from "next/server";
import {
  attachAuthCookies,
  clearAuthCookies,
  getBackendApiBaseUrl,
  readAuthCookies,
} from "@/lib/server-auth";

function resolveSocketUrl(request: NextRequest): string {
  const hostHeader =
    request.headers.get("x-forwarded-host") || request.headers.get("host");
  if (hostHeader) {
    const hostname = hostHeader.split(":")[0]?.trim();
    if (hostname) {
      const proto =
        request.headers.get("x-forwarded-proto") ||
        (request.nextUrl.protocol.replace(":", "") || "http");
      return `${proto}://${hostname}:3000`;
    }
  }
  return (
    process.env.NEXT_PUBLIC_SOCKET_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://localhost:3000"
  );
}

export async function GET(request: NextRequest) {
  const { accessToken, refreshToken } = await readAuthCookies();
  const socketUrl = resolveSocketUrl(request);

  if (accessToken) {
    return NextResponse.json(
      { token: accessToken, socketUrl },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!refreshToken) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const upstream = await fetch(`${getBackendApiBaseUrl()}/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken }),
  });

  if (!upstream.ok) {
    const res = NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    clearAuthCookies(res);
    return res;
  }

  const tokens = (await upstream.json()) as {
    accessToken: string;
    refreshToken: string;
  };
  const response = NextResponse.json(
    { token: tokens.accessToken, socketUrl },
    { headers: { "Cache-Control": "no-store" } },
  );
  attachAuthCookies(response, tokens.accessToken, tokens.refreshToken);
  return response;
}
