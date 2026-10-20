import "server-only";
import { identity } from "@/lib/auth/session";
export async function portalData() {
  const auth = await identity();
  const { db } = auth;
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
    departments: results[1].data || [],
    levels: results[2].data || [],
    terms: results[3].data || [],
    settings: results[4].data,
  };
}
