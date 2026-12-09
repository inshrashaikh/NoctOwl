"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { apiClient } from "@/lib/api";
import { adminKeys } from "@/lib/query-keys";
import type { CurrentUser } from "@/types/admin";

export function useCurrentUser() {
  return useQuery<CurrentUser>({
    queryKey: adminKeys.authUser(),
    queryFn: () => apiClient.getMe(),
    staleTime: 60_000,
    retry: false,
  });
}

export function useRequestOtp() {
  return useMutation({
    mutationFn: (phone: string) => apiClient.requestOtp(phone),
  });
}

export function useVerifyOtp() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      phone,
      otp,
      requestId,
    }: {
      phone: string;
      otp: string;
      requestId: string;
    }) => {
      const auth = await apiClient.verifyOtp(phone, otp, requestId);
      const user = await apiClient.getMe();
      queryClient.setQueryData(adminKeys.authUser(), user);
      return { auth, user };
    },
  });
}

export const useVerifyAdminOtp = useVerifyOtp;

export function useLogout() {
  const queryClient = useQueryClient();
  const router = useRouter();

  return async () => {
    await apiClient.logout().catch(() => undefined);
    queryClient.clear();
    router.replace("/login");
  };
}
