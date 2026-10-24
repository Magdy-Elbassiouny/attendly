import "server-only";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import type { Role } from "@/types/domain";
export type DemoUser = {
  id: string;
  email: string;
  role: Role;
  name: string;
  salt: string;
  hash: string;
};
type Configuration = { secret: string; users: DemoUser[] };
export function demoEnabled() {
  return process.env.NODE_ENV === "development" && process.env.ENABLE_LOCAL_DEMO === "true";
}
export async function demoConfig(): Promise<Configuration> {
  if (!demoEnabled()) throw new Error("FORBIDDEN");
  return JSON.parse(await readFile(path.join(process.cwd(), ".demo/config.json"), "utf8"));
}
const globals = globalThis as typeof globalThis & {
  attendlyDemoDb?: { db: Promise<PGlite>; tail: Promise<unknown> };
};
async function initialize() {
  const cfg = await demoConfig();
  const db = new PGlite(path.join(process.cwd(), ".demo/database"));
  const initialized = await db.query<{ ready: string | null }>(
    "select to_regclass('public.demo_ready')::text as ready",
  );
  if (!initialized.rows[0].ready) {
    // Seed atomically: a failure (e.g. a malformed account id) must not leave a half-built database.
    await db.exec("begin");
    try {
      await seed(db, cfg);
      await db.exec("commit");
    } catch (e) {
      await db.exec("rollback");
      await db.close();
      throw e;
    }
  }
  // Idempotent migrations added after a demo database may already have been seeded.
  for (const file of [
    "202610230008_english_names.sql",
    "202610230009_phone_numbers.sql",
    "202610230010_self_university_id.sql",
    "202610230011_device_binding.sql",
    "202610230012_courses_all_levels.sql",
    "202610240013_self_enrollment.sql",
    "202610240014_delete_cancelled_lectures.sql",
    "202610240015_weekly_lectures.sql",
    "202610240016_delete_any_lecture.sql",
    "202610240017_doctor_attendance_toggle.sql",
    "202610240018_manual_check_in.sql",
    "202610240019_attendance_security_events.sql",
    "202610240020_lecture_schedules.sql",
    "202610240021_metric_contract.sql",
    "202610240022_notifications.sql",
    "202610240023_attendance_insights.sql",
    "202610240024_check_in_concurrency.sql",
    "202610240025_assistant_role.sql",
    "202610240026_assistants_sections.sql",
    "202610240027_admin_created_accounts.sql",
    "202610240028_staff_signup_grants.sql",
    "202610240029_admin_update_profile.sql",
  ])
    await db.exec(await readFile(path.join(process.cwd(), "supabase/migrations", file), "utf8"));
  return db;
}
async function seed(db: PGlite, cfg: Configuration) {
  {
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
      create schema auth;create schema extensions;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb,email_confirmed_at timestamptz);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema auth,public to anon,authenticated,service_role;
      grant execute on function auth.uid() to authenticated,service_role;`);
    const dir = path.join(process.cwd(), "supabase/migrations");
    for (const file of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
      const sql = (await readFile(path.join(dir, file), "utf8"))
        .replace(/create extension if not exists pgcrypto with schema extensions;/g, "")
        .replace(/alter publication supabase_realtime add table public\.\w+;/g, "");
      await db.exec(sql);
    }
    await db.query("update system_settings set allowed_email_domains=$1", [
      [...new Set(cfg.users.map((u) => u.email.split("@")[1]))],
    ]);
    const department = (
      await db.query<{ id: string }>(
        "insert into departments(name) values('قسم الحاسب — تجربة محلية') returning id",
      )
    ).rows[0].id;
    const level = (
      await db.query<{ id: string }>(
        "insert into academic_levels(name) values('المستوى الأول') returning id",
      )
    ).rows[0].id;
    const term = (
      await db.query<{ id: string }>(
        "insert into academic_terms(name,academic_year) values('فصل تجريبي','2026 / 2027') returning id",
      )
    ).rows[0].id;
    const seen: Partial<Record<Role, number>> = {};
    for (const user of cfg.users) {
      // University IDs are unique, so later accounts of the same role get a numeric suffix.
      const n = (seen[user.role] = (seen[user.role] ?? 0) + 1);
      await db.query("insert into auth.users values($1,$2,$3,now())", [
        user.id,
        user.email,
        JSON.stringify({
          full_name: user.name,
          university_id: n === 1 ? `DEMO-${user.role}` : `DEMO-${user.role}-${n}`,
          department_id: department,
          academic_level_id: level,
        }),
      ]);
      if (user.role === "doctor") {
        await db.query("update profiles set role='doctor' where id=$1", [user.id]);
        await db.query("delete from student_profiles where id=$1", [user.id]);
        await db.query("insert into doctor_profiles(id) values($1)", [user.id]);
      }
    }
    const course = (
      await db.query<{ id: string }>(
        "insert into courses(code,name,department_id,academic_level_id,term_id) values('DEMO-CS101','مقدمة في البرمجة',$1,$2,$3) returning id",
        [department, level, term],
      )
    ).rows[0].id;
    const doctor = cfg.users.find((u) => u.role === "doctor")!;
    await db.query("insert into doctor_course_assignments values($1,$2)", [doctor.id, course]);
    for (const student of cfg.users.filter((u) => u.role === "student"))
      await db.query("insert into course_enrollments(student_id,course_id) values($1,$2)", [
        student.id,
        course,
      ]);
    await db.query(
      "insert into lecture_sessions(course_id,title,scheduled_at,created_by) values($1,'المحاضرة التجريبية الأولى',now(),$2)",
      [course, doctor.id],
    );
    await db.exec(
      "create table demo_ready(id boolean primary key default true);insert into demo_ready values(true)",
    );
  }
}
export async function withDemo<T>(run: (db: PGlite) => Promise<T>): Promise<T> {
  if (!demoEnabled()) throw new Error("FORBIDDEN");
  if (!globals.attendlyDemoDb) {
    const db = initialize();
    // Forget a failed initialization so the next request retries instead of failing forever.
    db.catch(() => {
      if (globals.attendlyDemoDb?.db === db) globals.attendlyDemoDb = undefined;
    });
    globals.attendlyDemoDb = { db, tail: Promise.resolve() };
  }
  const state = globals.attendlyDemoDb;
  const task = state.tail.then(async () => run(await state.db));
  state.tail = task.catch(() => {});
  return task;
}
export async function asDemoUser<T>(
  db: PGlite,
  id: string,
  run: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [id]);
    await tx.exec("set local role authenticated");
    return run(tx);
  });
}
