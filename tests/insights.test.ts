import { beforeAll, afterAll, describe, it, expect } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDatabase, actor } from "./helpers/pglite";

// Rule-based insights on a fixture with known answers (threshold 75%).
let db: PGlite;
let as: ReturnType<typeof actor>;
const u: Record<string, string> = {};
let course: string, other: string;
const id = async (sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0].id;
type Insights = {
  threshold: number;
  totals: Record<string, number>;
  students: { university_id: string; status: string; rate: number; best_possible: number; recent_absent: number; remaining: number }[];
  courses: { code: string; rate: number; breaches: number }[];
  weekly: unknown[];
  lectures: unknown[];
  rejected: { university_id: string; total: number }[];
  spikes: unknown[];
};

async function closed(c: string, day: number, statuses: Record<string, string>) {
  const at = new Date(Date.UTC(2026, 8, 1 + day, 8)).toISOString();
  const sid = await id("insert into lecture_sessions(course_id,title,scheduled_at,created_by,state,started_at,closes_at,closed_at) values($1,'L',$2,$3,'closed',$2,$2,$2) returning id", [c, at, u.doc]);
  for (const [k, s] of Object.entries(statuses)) {
    await db.query("insert into session_roster values($1,$2)", [sid, u[k]]);
    await db.query("insert into attendance_records(student_id,session_id,status,method) values($1,$2,$3,'system')", [u[k], sid, s]);
  }
}

beforeAll(async () => {
  db = await migratedDatabase();
  as = actor(db);
  await db.query("update system_settings set allowed_email_domains=$1, low_attendance_threshold=75", [["t.edu"]]);
  const dep = await id("insert into departments(name) values('d') returning id");
  const term = await id("insert into academic_terms(name,academic_year) values('t','2026') returning id");
  for (const k of ["doc", "doc2", "admin", "good", "risky", "bad", "new"]) {
    u[k] = crypto.randomUUID();
    await db.query("insert into auth.users values($1,$2,$3,now())", [u[k], `${k}@t.edu`, JSON.stringify({ full_name: `${k} name`, university_id: k, phone: "01012345678" })]);
  }
  await db.query("update profiles set role='doctor' where id=any($1::uuid[])", [[u.doc, u.doc2]]);
  await db.query("update profiles set role='super_admin' where id=$1", [u.admin]);
  course = await id("insert into courses(code,name,department_id,term_id) values('SE','Software',$1,$2) returning id", [dep, term]);
  other = await id("insert into courses(code,name,department_id,term_id) values('OT','Other',$1,$2) returning id", [dep, term]);
  await db.query("insert into doctor_course_assignments values($1,$2)", [u.doc, course]);
  await db.query("insert into doctor_course_assignments values($1,$2)", [u.doc2, other]);
  for (const k of ["good", "risky", "bad", "new"]) await db.query("insert into course_enrollments(student_id,course_id,approved) values($1,$2,true)", [u[k], course]);
  // 5 closed lectures. good: 5/5. risky: 4/5 but absent in 2 of the last 3 -> wait, 4/5 has one absence:
  // risky: P P P A P = 80% (within 10 of 75) -> at_risk. bad: P A A P A = 40% -> breach.
  const plan: Record<string, string[]> = {
    good: ["present", "present", "late", "present", "present"],
    risky: ["present", "present", "present", "absent", "present"],
    bad: ["present", "absent", "absent", "present", "absent"],
  };
  for (let i = 0; i < 5; i++) await closed(course, i, Object.fromEntries(Object.entries(plan).map(([k, v]) => [k, v[i]])));
  await closed(course, 5, { new: "absent" }); // only one eligible lecture -> insufficient
  await closed(other, 0, { good: "absent" });
  // Two scheduled lectures left in SE.
  for (const d of [1, 2]) await db.query("insert into lecture_sessions(course_id,title,scheduled_at,created_by) values($1,'Next',now()+($2||' days')::interval,$3)", [course, d, u.doc]);
  // Review signals: repeated invalid QR submissions by 'bad'.
  for (let i = 0; i < 4; i++) await db.query("insert into attendance_security_events(student_id,code) values($1,'INVALID_QR')", [u.bad]);
}, 60_000);
afterAll(async () => db?.close());

const insights = async (who: string, courseId: string | null = null) =>
  (await as(u[who], "select attendance_insights($1) i", [courseId])).rows[0].i as Insights;

describe("attendance insights", () => {
  it("separates confirmed breaches from rule-based risk, with the arithmetic shown", async () => {
    const i = await insights("doc");
    const byId = Object.fromEntries(i.students.map((s) => [s.university_id, s]));
    expect(byId.bad).toMatchObject({ status: "breach", rate: 40, remaining: 2, best_possible: 57 });
    expect(byId.risky).toMatchObject({ status: "at_risk", rate: 80 });
    expect(byId.good).toBeUndefined();
    expect(byId.new).toBeUndefined(); // one lecture is not enough to judge
    expect(i.totals).toMatchObject({ breach: 1, at_risk: 1, insufficient: 1, cannot_reach: 1 });
    expect(i.threshold).toBe(75);
  });
  it("keeps lecturers to their own courses", async () => {
    const mine = await insights("doc");
    expect(mine.courses.map((c) => c.code)).toEqual(["SE"]);
    const theirs = await insights("doc2");
    expect(theirs.courses.map((c) => c.code)).toEqual(["OT"]);
    expect(theirs.students).toEqual([]);
  });
  it("shows review signals to admins only", async () => {
    expect((await insights("doc")).rejected).toEqual([]);
    const admin = await insights("admin");
    expect(admin.rejected.map((r) => [r.university_id, Number(r.total)])).toEqual([["bad", 4]]);
    expect(admin.courses.map((c) => c.code).sort()).toEqual(["OT", "SE"]);
  });
  it("returns empty structures, not invented numbers, when there is no data", async () => {
    const empty = (await as(u.doc, "select attendance_insights($1) i", [crypto.randomUUID()])).rows[0].i as Insights;
    expect(empty.students).toEqual([]);
    expect(empty.courses).toEqual([]);
    expect(empty.weekly).toEqual([]);
    expect(empty.totals.rate).toBeNull();
  });
  it("only changes nothing: insights are read-only", async () => {
    const before = (await db.query("select count(*)::int n from attendance_records")).rows[0];
    await insights("admin");
    expect((await db.query("select count(*)::int n from attendance_records")).rows[0]).toEqual(before);
  });
});
