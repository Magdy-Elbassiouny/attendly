import { beforeAll, afterAll, describe, it, expect } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDatabase, actor } from "./helpers/pglite";

// Metric contract (docs/metrics.md) checked against a fixture with known answers.
let db: PGlite;
let as: ReturnType<typeof actor>;
const u: Record<string, string> = {};
let c1: string, c2: string;
const id = async (sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0].id;

/** A closed lecture at `iso` with the given statuses per student key. */
async function closedLecture(course: string, iso: string, statuses: Record<string, string>) {
  const sid = await id("insert into lecture_sessions(course_id,title,scheduled_at,created_by,state,started_at,closes_at,closed_at) values($1,'L',$2,$3,'closed',$2,$2,$2) returning id", [course, iso, u.doc]);
  for (const [k, status] of Object.entries(statuses)) {
    await db.query("insert into session_roster(session_id,student_id) values($1,$2)", [sid, u[k]]);
    await db.query("insert into attendance_records(student_id,session_id,status,method) values($1,$2,$3,'system')", [u[k], sid, status]);
  }
  return sid;
}

beforeAll(async () => {
  db = await migratedDatabase();
  as = actor(db);
  await db.query("update system_settings set allowed_email_domains=$1, timezone='Africa/Cairo', low_attendance_threshold=60", [["t.edu"]]);
  const dep = await id("insert into departments(name) values('d') returning id");
  const term = await id("insert into academic_terms(name,academic_year) values('t','2026') returning id");
  for (const k of ["doc", "admin", "s1", "s2", "s3"]) {
    u[k] = crypto.randomUUID();
    await db.query("insert into auth.users values($1,$2,$3,now())", [u[k], `${k}@t.edu`, JSON.stringify({ full_name: `${k} name`, university_id: k, phone: "01012345678" })]);
  }
  await db.query("update profiles set role='doctor' where id=$1", [u.doc]);
  await db.query("update profiles set role='super_admin' where id=$1", [u.admin]);
  c1 = await id("insert into courses(code,name,department_id,term_id) values('C1','one',$1,$2) returning id", [dep, term]);
  c2 = await id("insert into courses(code,name,department_id,term_id) values('C2','two',$1,$2) returning id", [dep, term]);
  for (const c of [c1, c2]) await db.query("insert into doctor_course_assignments values($1,$2)", [u.doc, c]);
  // s1 and s2 take both courses, s3 only C1: 3 unique students, 5 enrollments.
  for (const [s, c] of [["s1", c1], ["s1", c2], ["s2", c1], ["s2", c2], ["s3", c1]])
    await db.query("insert into course_enrollments(student_id,course_id,approved) values($1,$2,true)", [u[s], c === c1 ? c1 : c2]);
  await closedLecture(c1, "2026-10-19T07:00:00Z", { s1: "present", s2: "late", s3: "absent" });
  await closedLecture(c1, "2026-10-26T07:00:00Z", { s1: "present", s2: "excused", s3: "absent" });
  // 01:00 Cairo on 27 Oct is still 26 Oct in UTC.
  await closedLecture(c2, "2026-10-26T22:30:00Z", { s1: "absent", s2: "present" });
}, 60_000);
afterAll(async () => db?.close());

describe("metric contract", () => {
  it("counts unique students, not enrollments", async () => {
    const r = await as(u.doc, "select dashboard_stats() s");
    expect((r.rows[0].s as { students: number }).students).toBe(3);
    expect((await db.query("select count(*)::int n from course_enrollments where approved")).rows[0]).toEqual({ n: 5 });
  });
  it("treats Late as attended and leaves Excused out of the rate", async () => {
    // attended: present 3 + late 1 = 4; eligible = 8 records - 1 excused = 7 -> 57%
    const t = ((await as(u.doc, "select dashboard_stats() s")).rows[0].s as { totals: Record<string, number> }).totals;
    expect(t).toMatchObject({ present: 3, late: 1, absent: 3, excused: 1, percentage: 57 });
    const r = (await as(u.doc, "select report_summary('{}'::jsonb) s")).rows[0].s as Record<string, number>;
    expect(r).toMatchObject({ students: 3, lectures: 3, present: 3, late: 1, absent: 3, excused: 1, percentage: 57 });
  });
  it("lists students under the configured threshold (60%)", async () => {
    const low = ((await as(u.doc, "select dashboard_stats() s")).rows[0].s as { low: { name: string; percentage: number }[] }).low;
    // s1: 2 of 3 = 67% (above); s2: 2 of 2 = 100%; s3: 0 of 2 = 0% (below)
    expect(low.map((l) => [l.name, Number(l.percentage)])).toEqual([["s3 name", 0]]);
  });
  it("filters report dates by university-timezone days", async () => {
    const on27 = (await as(u.doc, `select report_summary('{"from":"2026-10-27","to":"2026-10-27"}'::jsonb) s`)).rows[0].s as Record<string, number>;
    expect(on27).toMatchObject({ lectures: 1, present: 1, absent: 1 });
    const on26 = (await as(u.doc, `select report_summary('{"from":"2026-10-26","to":"2026-10-26"}'::jsonb) s`)).rows[0].s as Record<string, number>;
    expect(on26).toMatchObject({ lectures: 1, present: 1, excused: 1, absent: 1 });
  });
  it("buckets the super-admin daily trend by local day and restricts it to admins", async () => {
    expect((await as(u.doc, "select super_admin_stats(3650)")).err).toBe("FORBIDDEN");
    const daily = ((await as(u.admin, "select super_admin_stats(3650) s")).rows[0].s as { daily: { date: string }[] }).daily;
    expect(daily.map((d) => d.date)).toEqual(["2026-10-19", "2026-10-26", "2026-10-27"]);
  });
  it("keeps other students' records private", async () => {
    const r = await as(u.s3, "select count(*)::int n from attendance_records");
    expect(r.rows[0]).toEqual({ n: 2 });
  });
});
