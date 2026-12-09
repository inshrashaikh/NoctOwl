import { NextRequest, NextResponse } from "next/server";
import {
  attachAuthCookies,
  clearAuthCookies,
  getBackendApiBaseUrl,
  readAuthCookies,
} from "@/lib/server-auth";

async function handleProxy(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  const targetPath = `/${path.join("/")}${request.nextUrl.search}`;
  const targetUrl = `${getBackendApiBaseUrl()}${targetPath}`;
  const { accessToken, refreshToken } = await readAuthCookies();

  const bodyText =
    request.method === "GET" || request.method === "HEAD"
      ? undefined
      : await request.text();

  const forward = async (token?: string) => {
    const headers = new Headers();
    const contentType = request.headers.get("content-type");
    if (contentType) {
      headers.set("Content-Type", contentType);
    }
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    return fetch(targetUrl, {
      method: request.method,
      headers,
      body: bodyText,
    });
  };

  let upstream = await forward(accessToken);
  let rotatedTokens: { accessToken: string; refreshToken: string } | null = null;

  if (upstream.status === 401 && refreshToken) {
    const refreshRes = await fetch(`${getBackendApiBaseUrl()}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    });
    if (refreshRes.ok) {
      rotatedTokens = (await refreshRes.json()) as {
        accessToken: string;
        refreshToken: string;
      };
      upstream = await forward(rotatedTokens.accessToken);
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
  } else if (upstream.status === 401) {
    clearAuthCookies(res);
  }

  return res;
}

export const GET = handleProxy;
export const POST = handleProxy;
export const PATCH = handleProxy;
export const PUT = handleProxy;
export const DELETE = handleProxy;
