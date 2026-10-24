import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";

/** An in-memory Postgres with every migration applied, Supabase-style roles and auth.uid(). */
export async function migratedDatabase() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema extensions;
    create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb,email_confirmed_at timestamptz,raw_app_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth,public to anon,authenticated,service_role;
    grant execute on function auth.uid() to authenticated,service_role;`);
  for (const file of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
    const sql = readFileSync(`supabase/migrations/${file}`, "utf8")
      .replace(/create extension if not exists pgcrypto with schema extensions;/g, "")
      .replace(/alter publication supabase_realtime add table public\.\w+;/g, "");
    await db.exec(sql);
  }
  return db;
}

/**
 * Runs SQL as a signed-in user under the `authenticated` role, so grants and RLS apply exactly as
 * for the app. `null` runs as the trusted server (like the service role) with no user.
 * Returns the error message instead of throwing.
 */
export function actor(db: PGlite) {
  return async function as(userId: string | null, sql: string, params: unknown[] = []) {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [userId ?? ""]);
    if (userId) await db.exec("set role authenticated");
    try {
      return { ok: true as const, rows: (await db.query<Record<string, unknown>>(sql, params)).rows, err: "" };
    } catch (e) {
      return { ok: false as const, rows: [] as Record<string, unknown>[], err: (e as Error).message };
    } finally {
      if (userId) await db.exec("reset role");
      await db.exec("reset request.jwt.claim.sub");
    }
  };
}
