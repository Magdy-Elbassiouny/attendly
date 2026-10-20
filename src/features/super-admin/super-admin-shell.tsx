"use client";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { Profile } from "@/types/domain";
import { AppShell } from "@/components/app-shell";
import { post } from "@/lib/http-client";

export function SuperAdminShell({
  profile,
  children,
}: {
  profile: Profile;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const t = useTranslations();
  return (
    <AppShell
      profile={profile}
      role="super_admin"
      basePath="/super-admin"
      workspaceLabel={t("super_admin")}
      searchStudents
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
