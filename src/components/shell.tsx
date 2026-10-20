"use client";
import { useRouter } from "next/navigation";
import type { Profile } from "@/types/domain";
import { post } from "@/lib/http-client";
import { AppShell } from "./app-shell";
export function Shell({ profile, children }: { profile: Profile; children: React.ReactNode }) {
  const router = useRouter();
  return (
    <AppShell
      profile={profile}
      role={profile.role}
      basePath={`/${profile.role}`}
      onLogout={async () => {
        await post("/api/auth/logout", {});
        router.replace("/login");
        router.refresh();
      }}
    >
      {children}
    </AppShell>
  );
}
