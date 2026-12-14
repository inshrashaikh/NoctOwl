import { NextRequest, NextResponse } from "next/server";
import {
  attachAuthCookies,
  clearAuthCookies,
  getBackendApiBaseUrl,
  getForwardedClientHeaders,
  readAuthCookies,
  refreshAuthTokensSingleFlight,
} from "@/lib/server-auth";

const ALLOWED_PROXY_PREFIXES = new Set([
  "users",
  "trips",
  "routes",
  "maps",
  "safety",
  "guardians",
  "emergency",
  "notifications",
  "admin",
  "role-modules",
  "sync",
  "ai",
  "geofencing",
  "collective",
]);

function isAllowedProxySegments(segments: string[]): boolean {
  if (segments.length === 0) return false;
  if (segments.some((seg) => !seg || seg === "." || seg === ".." || seg.includes(".."))) {
    return false;
  }
  return ALLOWED_PROXY_PREFIXES.has(segments[0]);
}

async function handleProxy(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  if (!isAllowedProxySegments(path)) {
    return NextResponse.json({ message: "Forbidden proxy path" }, { status: 403 });
  }

  const targetPath = `/${path.join("/")}${request.nextUrl.search}`;
  const targetUrl = `${getBackendApiBaseUrl()}${targetPath}`;
  const { accessToken, refreshToken } = await readAuthCookies();
  const clientHeaders = getForwardedClientHeaders(request);

  const bodyText =
    request.method === "GET" || request.method === "HEAD"
      ? undefined
      : await request.text();

  const forward = async (token?: string) => {
    const headers = new Headers(clientHeaders);
    const contentType = request.headers.get("content-type");
    if (contentType) {
      headers.set("Content-Type", contentType);
    }
    const accept = request.headers.get("accept");
    if (accept) {
      headers.set("Accept", accept);
    }
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    return fetch(targetUrl, {
      method: request.method,
      headers,
      body: bodyText,
      signal: AbortSignal.timeout(20_000),
    });
  };

  let upstream: Response;
  try {
    upstream = await forward(accessToken);
  } catch {
    return NextResponse.json(
      { message: "Upstream API unreachable" },
      { status: 502 },
    );
  }

  let rotatedTokens: { accessToken: string; refreshToken: string } | null = null;

  if (upstream.status === 401 && refreshToken) {
    rotatedTokens = await refreshAuthTokensSingleFlight(
      refreshToken,
      clientHeaders,
    );
    if (rotatedTokens) {
      try {
        upstream = await forward(rotatedTokens.accessToken);
      } catch {
        const res = NextResponse.json(
          { message: "Upstream API unreachable" },
          { status: 502 },
        );
        attachAuthCookies(
          res,
          rotatedTokens.accessToken,
          rotatedTokens.refreshToken,
        );
        return res;
      }
    }
  }

  const upstreamContentType = upstream.headers.get("content-type") ?? "";
  if (upstreamContentType.includes("text/csv")) {
    const text = await upstream.text();
    const res = new NextResponse(text, {
      status: upstream.status,
      headers: { "Content-Type": upstreamContentType },
    });
    if (rotatedTokens) {
      attachAuthCookies(res, rotatedTokens.accessToken, rotatedTokens.refreshToken);
    }
    return res;
  }

  const payload =
    upstream.status === 204 ? null : await upstream.json().catch(() => ({}));
  const res =
    upstream.status === 204
      ? new NextResponse(null, { status: 204 })
      : NextResponse.json(payload, { status: upstream.status });

  if (rotatedTokens) {
    attachAuthCookies(res, rotatedTokens.accessToken, rotatedTokens.refreshToken);
  } else if (upstream.status === 401 && !rotatedTokens) {
    clearAuthCookies(res);
  }

  return res;
}

export const GET = handleProxy;
export const POST = handleProxy;
export const PATCH = handleProxy;
export const PUT = handleProxy;
export const DELETE = handleProxy;
