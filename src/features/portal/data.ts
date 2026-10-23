import "server-only";
import { identity } from "@/lib/auth/session";
import { localizeRows, requestLocale } from "@/lib/localized";
export async function portalData() {
  const auth = await identity();
  const { db } = auth;
  const locale = await requestLocale();
  const results = await Promise.all([
    db.from("courses").select("*").order("name").limit(1000),
    db.from("departments").select("*").order("name").limit(1000),
    db.from("academic_levels").select("*").order("name").limit(1000),
    db.from("academic_terms").select("*").order("name").limit(1000),
    db.from("system_settings").select("*").single(),
  ]);
  for (const result of results) if (result.error) throw new Error("SERVER_ERROR");
  return {
    ...auth,
    courses: results[0].data || [],
    departments: localizeRows(results[1].data || [], locale),
    levels: localizeRows(results[2].data || [], locale),
    terms: localizeRows(results[3].data || [], locale),
    settings: results[4].data,
  };
}
