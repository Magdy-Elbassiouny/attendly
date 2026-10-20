import "server-only";
import { configured } from "@/lib/supabase/server";
import { demoConfig, demoEnabled } from "./database";
import type { Role } from "@/types/domain";

export type QuickAccount = { email: string; password: string; role: Role; name: string };

/**
 * Test credentials created by scripts/setup-demo-accounts.mjs (keep in sync).
 * Server-only: never bundled into client code, and only exposed while the
 * local demo is active (development + ENABLE_LOCAL_DEMO, no Supabase).
 */
const DEMO_PASSWORDS: Record<string, string> = {
  "doctor@attendly.edu": "Password123!",
  "student@attendly.edu": "Password123!",
  "admin@attendly.edu": "Password123!",
};

export async function demoQuickAccounts(): Promise<QuickAccount[]> {
  if (!demoEnabled() || configured()) return [];
  try {
    const { users } = await demoConfig();
    return users
      .filter((u) => DEMO_PASSWORDS[u.email])
      .map((u) => ({ email: u.email, password: DEMO_PASSWORDS[u.email], role: u.role, name: u.name }));
  } catch {
    return [];
  }
}
