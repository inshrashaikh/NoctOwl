import { NextRequest, NextResponse } from "next/server";

const PROTECTED_PREFIXES = [
  "/dashboard",
  "/guardian",
  "/navigate",
  "/onboarding",
  "/users",
  "/trips",
  "/analytics",
];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  if (!isProtected) {
    return NextResponse.next();
  }

  const hasAccess = Boolean(request.cookies.get("noctowl_access_token")?.value);
  const hasRefresh = Boolean(request.cookies.get("noctowl_refresh_token")?.value);

  if (!hasAccess && !hasRefresh) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/guardian/:path*",
    "/navigate/:path*",
    "/onboarding/:path*",
    "/users/:path*",
    "/trips/:path*",
    "/analytics/:path*",
  ],
};
