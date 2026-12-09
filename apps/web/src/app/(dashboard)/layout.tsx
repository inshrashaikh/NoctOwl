"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { useCurrentUser, useLogout } from "@/hooks/use-auth";
import { DashboardErrorBoundary } from "@/components/error-boundary";
import { Header } from "@/components/layout/header";
import { Sidebar } from "@/components/layout/sidebar";
import { Skeleton } from "@/components/ui/skeleton";

const ADMIN_ROUTES = ["/dashboard", "/users", "/trips", "/analytics"];

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const logout = useLogout();
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);

  const { data: currentUser, isLoading, isError } = useCurrentUser();

  React.useEffect(() => {
    const handleUnauthorized = () => {
      router.replace("/login");
    };
    window.addEventListener("noctowl:unauthorized", handleUnauthorized);
    return () =>
      window.removeEventListener("noctowl:unauthorized", handleUnauthorized);
  }, [router]);

  React.useEffect(() => {
    if (isError) {
      router.replace("/login");
      return;
    }
    if (!currentUser) return;

    if (
      currentUser.onboardingStatus !== "COMPLETED" &&
      pathname !== "/onboarding"
    ) {
      router.replace("/onboarding");
      return;
    }

    const isAdminRoute = ADMIN_ROUTES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    );
    if (isAdminRoute && currentUser.role !== "ADMIN") {
      router.replace("/navigate");
    }
  }, [currentUser, isError, pathname, router]);

  if (isLoading || isError || !currentUser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6">
        <div className="w-full max-w-md space-y-4">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      </div>
    );
  }

  const isAdminRoute = ADMIN_ROUTES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  if (isAdminRoute && currentUser.role !== "ADMIN") {
    return null;
  }

  return (
    <div className="flex min-h-screen bg-background">
      <Sidebar
        role={currentUser.role}
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((prev) => !prev)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <Header
          user={currentUser}
          onOpenMobileMenu={() => setMobileOpen(true)}
          onLogout={logout}
        />

        <main className="flex-1 p-4 md:p-6">
          <DashboardErrorBoundary>{children}</DashboardErrorBoundary>
        </main>
      </div>
    </div>
  );
}
