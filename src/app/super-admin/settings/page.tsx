import { identity } from "@/lib/auth/session";
import { SettingsView } from "@/features/super-admin/settings/settings-view";
import type { SystemSettings } from "@/types/domain";

export const dynamic = "force-dynamic";

export default async function SuperAdminSettingsPage() {
  const { db } = await identity(["super_admin"]);

  const { data: settings, error } = await db
    .from("system_settings")
    .select("*")
    .eq("id", true)
    .single();

  if (error || !settings) {
    throw new Error(error?.message || "SERVER_ERROR");
  }

  return <SettingsView initialSettings={settings as SystemSettings} />;
}
