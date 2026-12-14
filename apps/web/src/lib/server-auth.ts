import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

export const ACCESS_COOKIE = "noctowl_access_token";
export const REFRESH_COOKIE = "noctowl_refresh_token";

export interface RefreshedTokens {
  accessToken: string;
  refreshToken: string;
}

const inFlightRefreshes = new Map<string, Promise<RefreshedTokens | null>>();

export function getBackendApiBaseUrl(): string {
  return (
    process.env.API_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://localhost:3000"
  );
}

export function getForwardedClientHeaders(
  request: NextRequest,
): Record<string, string> {
  const headers: Record<string, string> = {};
  const xff = request.headers.get("x-forwarded-for");
  const realIp = request.headers.get("x-real-ip");
  const ua = request.headers.get("user-agent");
  if (xff) headers["X-Forwarded-For"] = xff;
  if (realIp) headers["X-Real-IP"] = realIp;
  if (ua) headers["User-Agent"] = ua;
  return headers;
}

export function isJwtNearExpiry(token: string, bufferSec = 30): boolean {
  try {
    const [, payloadB64] = token.split(".");
    if (!payloadB64) return true;
    const json = Buffer.from(payloadB64, "base64url").toString("utf8");
    const parsed = JSON.parse(json) as { exp?: number };
    if (typeof parsed.exp !== "number") return false;
    return parsed.exp * 1000 <= Date.now() + bufferSec * 1000;
  } catch {
    return true;
  }
}

export async function refreshAuthTokensSingleFlight(
  refreshToken: string,
  forwardedHeaders: Record<string, string> = {},
): Promise<RefreshedTokens | null> {
  const existing = inFlightRefreshes.get(refreshToken);
  if (existing) {
    return existing;
  }

  const job = (async (): Promise<RefreshedTokens | null> => {
    try {
      const res = await fetch(`${getBackendApiBaseUrl()}/auth/refresh`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...forwardedHeaders,
        },
        body: JSON.stringify({ refreshToken }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        return null;
      }
      const data = (await res.json()) as Partial<RefreshedTokens>;
      if (!data.accessToken || !data.refreshToken) {
        return null;
      }
      return {
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
      };
    } catch {
      return null;
    } finally {
      inFlightRefreshes.delete(refreshToken);
    }
  })();

  inFlightRefreshes.set(refreshToken, job);
  return job;
}

export function attachAuthCookies(
  response: NextResponse,
  accessToken: string,
  refreshToken: string,
): void {
  const isProd = process.env.NODE_ENV === "production";
  response.cookies.set(ACCESS_COOKIE, accessToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProd && process.env.ALLOW_INSECURE_COOKIES !== "true",
    path: "/",
    maxAge: 60 * 15,
  });
  response.cookies.set(REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProd && process.env.ALLOW_INSECURE_COOKIES !== "true",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export function clearAuthCookies(response: NextResponse): void {
  response.cookies.delete(ACCESS_COOKIE);
  response.cookies.delete(REFRESH_COOKIE);
}

export async function readAuthCookies(): Promise<{
  accessToken: string | undefined;
  refreshToken: string | undefined;
}> {
  const store = await cookies();
  return {
    accessToken: store.get(ACCESS_COOKIE)?.value,
    refreshToken: store.get(REFRESH_COOKIE)?.value,
  };
}
