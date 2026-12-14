import { NextRequest, NextResponse } from "next/server";
import {
  getBackendApiBaseUrl,
  getForwardedClientHeaders,
} from "@/lib/server-auth";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const upstream = await fetch(`${getBackendApiBaseUrl()}/auth/otp/request`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...getForwardedClientHeaders(request),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const data = await upstream.json().catch(() => ({}));
    return NextResponse.json(data, { status: upstream.status });
  } catch {
    return NextResponse.json(
      { message: "Authentication service temporarily unavailable." },
      { status: 502 },
    );
  }
}
