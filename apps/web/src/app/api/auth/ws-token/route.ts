import { NextRequest, NextResponse } from "next/server";
import {
  attachAuthCookies,
  clearAuthCookies,
  getForwardedClientHeaders,
  isJwtNearExpiry,
  readAuthCookies,
  refreshAuthTokensSingleFlight,
} from "@/lib/server-auth";

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower === "::1" ||
    lower.endsWith(".local")
  ) {
    return true;
  }
  return (
    /^10\./.test(lower) ||
    /^192\.168\./.test(lower) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(lower)
  );
}

function resolveSocketUrl(request: NextRequest): string {
  const configured =
    process.env.PUBLIC_SOCKET_URL || process.env.NEXT_PUBLIC_SOCKET_URL;
  const hostHeader =
    request.headers.get("x-forwarded-host") || request.headers.get("host");

  if (configured) {
    try {
      const parsed = new URL(configured);
      // In LAN dev, if web is visited via another LAN IP/localhost, adapt local hostnames
      if (hostHeader) {
        const hostname = hostHeader.split(":")[0]?.trim();
        if (
          hostname &&
          isPrivateOrLoopbackHost(hostname) &&
          isPrivateOrLoopbackHost(parsed.hostname)
        ) {
          const proto =
            request.headers.get("x-forwarded-proto") ||
            (request.nextUrl.protocol.replace(":", "") || "http");
          return `${proto}://${hostname}:${parsed.port || "3000"}`;
        }
      }
      return configured.replace(/\/+$/, "");
    } catch {
      // Fall through cleanly
    }
  }

  if (hostHeader) {
    const hostname = hostHeader.split(":")[0]?.trim();
    const proto =
      request.headers.get("x-forwarded-proto") ||
      (request.nextUrl.protocol.replace(":", "") || "http");
    if (hostname && isPrivateOrLoopbackHost(hostname)) {
      return `${proto}://${hostname}:3000`;
    }
    if (hostname) {
      return `${proto}://${hostHeader.trim()}`;
    }
  }

  return (
    process.env.NEXT_PUBLIC_API_URL ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");
}

export async function GET(request: NextRequest) {
  const { accessToken, refreshToken } = await readAuthCookies();
  const socketUrl = resolveSocketUrl(request);

  if (accessToken && !isJwtNearExpiry(accessToken, 30)) {
    return NextResponse.json(
      { token: accessToken, socketUrl },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!refreshToken) {
    if (accessToken) {
      return NextResponse.json(
        { token: accessToken, socketUrl },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const tokens = await refreshAuthTokensSingleFlight(
    refreshToken,
    getForwardedClientHeaders(request),
  );
  if (!tokens) {
    const res = NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    clearAuthCookies(res);
    return res;
  }

  const response = NextResponse.json(
    { token: tokens.accessToken, socketUrl },
    { headers: { "Cache-Control": "no-store" } },
  );
  attachAuthCookies(response, tokens.accessToken, tokens.refreshToken);
  return response;
}
