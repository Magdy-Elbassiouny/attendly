import { beforeAll, afterAll, describe, it, expect } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDatabase, actor } from "./helpers/pglite";

// Teaching assistants run sections of their courses only; lecture and section rates are separate.
let db: PGlite;
let as: ReturnType<typeof actor>;
const u: Record<string, string> = {};
let course: string, other: string;
const id = async (sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0].id;
const fails = async (p: Promise<unknown>, code: string) => {
  try {
    const r = (await p) as { ok?: boolean; err?: string };
    if (r && r.ok === false) return expect(r.err).toContain(code);
    throw new Error("expected a failure");
  } catch (e) {
    expect((e as Error).message).toContain(code);
  }
};

async function closed(kind: string, day: number, statuses: Record<string, string>) {
  const at = new Date(Date.UTC(2026, 8, 1 + day, 8)).toISOString();
  const sid = await id(
    "insert into lecture_sessions(course_id,title,scheduled_at,created_by,state,started_at,closes_at,closed_at,kind) values($1,'L',$2,$3,'closed',$2,$2,$2,$4) returning id",
    [course, at, u.doc, kind],
  );
  for (const [k, s] of Object.entries(statuses)) {
    await db.query("insert into session_roster values($1,$2)", [sid, u[k]]);
    await db.query("insert into attendance_records(student_id,session_id,status,method) values($1,$2,$3,'system')", [u[k], sid, s]);
  }
  return sid;
}

beforeAll(async () => {
  db = await migratedDatabase();
  as = actor(db);
  await db.query("update system_settings set allowed_email_domains=$1, low_attendance_threshold=75", [["t.edu"]]);
  const dep = await id("insert into departments(name) values('d') returning id");
  const term = await id("insert into academic_terms(name,academic_year) values('t','2026') returning id");
  for (const k of ["doc", "ta", "ta2", "admin", "stu"]) {
    u[k] = crypto.randomUUID();
    await db.query("insert into auth.users values($1,$2,$3,now())", [u[k], `${k}@t.edu`, JSON.stringify({ full_name: `${k} name`, university_id: k, phone: "01012345678" })]);
  }
  await db.query("update profiles set role='doctor' where id=$1", [u.doc]);
  await db.query("update profiles set role='assistant' where id=any($1::uuid[])", [[u.ta, u.ta2]]);
  await db.query("update profiles set role='super_admin' where id=$1", [u.admin]);
  course = await id("insert into courses(code,name,department_id,term_id) values('SE','Software',$1,$2) returning id", [dep, term]);
  other = await id("insert into courses(code,name,department_id,term_id) values('OT','Other',$1,$2) returning id", [dep, term]);
  await db.query("insert into doctor_course_assignments values($1,$2)", [u.doc, course]);
  await db.query("insert into course_assistants(assistant_id,course_id) values($1,$2)", [u.ta, course]);
  await db.query("insert into course_assistants(assistant_id,course_id) values($1,$2)", [u.ta2, other]);
  await db.query("insert into course_enrollments(student_id,course_id,approved) values($1,$2,true)", [u.stu, course]);
  // Lectures 4/4 attended; sections 1/4 -> 100% lectures, 25% sections.
  for (let i = 0; i < 4; i++) await closed("lecture", i, { stu: "present" });
  for (let i = 0; i < 4; i++) await closed("section", i, { stu: i === 0 ? "present" : "absent" });
}, 60_000);
afterAll(async () => db?.close());

describe("teaching assistants", () => {
  it("only assistant accounts can be assigned as assistants", async () => {
    await fails(db.query("insert into course_assistants(assistant_id,course_id) values($1,$2)", [u.doc, other]), "INVALID_INPUT");
  });

  it("create sections of their own courses, never lectures", async () => {
    const at = new Date(Date.now() + 86400_000).toISOString();
    const r = await as(u.ta, "select create_lecture($1,'Section 1',$2,60,10,'section') id", [course, at]);
    expect(r.rows[0].id).toBeTruthy();
    await fails(as(u.ta, "select create_lecture($1,'Lecture',$2,60,10,'lecture')", [course, at]), "FORBIDDEN");
    await fails(as(u.ta, "select create_lecture($1,'Lecture',$2,60,10)", [course, at]), "FORBIDDEN");
    await fails(as(u.ta2, "select create_lecture($1,'Section',$2,60,10,'section')", [course, at]), "FORBIDDEN");
    // Lecturers can schedule sections too.
    const d = await as(u.doc, "select create_lecture($1,'Doctor section',$2,60,10,'section') id", [course, at]);
    expect(d.rows[0].id).toBeTruthy();
  });

  it("run a section end to end, but not a lecture", async () => {
    const at = new Date().toISOString();
    const sec = (await as(u.ta, "select create_lecture($1,'Live section',$2,60,10,'section') id", [course, at])).rows[0].id as string;
    await as(u.ta, "select transition_session($1,'start')", [sec]);
    await as(u.ta, "select manual_check_in($1,$2,'present','Phone battery died')", [sec, u.stu]);
    await as(u.ta, "select transition_session($1,'close')", [sec]);
    const rec = await db.query<{ status: string }>("select status from attendance_records where session_id=$1 and student_id=$2", [sec, u.stu]);
    expect(rec.rows[0].status).toBe("present");
    const lec = (await as(u.doc, "select create_lecture($1,'Lecture',$2,60,10) id", [course, at])).rows[0].id as string;
    await fails(as(u.ta, "select transition_session($1,'start')", [lec]), "FORBIDDEN");
  });

  it("see sections and their attendance, not lectures", async () => {
    const kinds = (await as(u.ta, "select distinct kind from lecture_sessions")).rows.map((r) => r.kind);
    expect(kinds).toEqual(["section"]);
    const recs = await as(u.ta, "select count(*)::int n from attendance_records a join lecture_sessions s on s.id=a.session_id where s.kind='lecture'");
    expect(recs.rows[0].n).toBe(0);
    expect((await as(u.ta, "select count(*)::int n from attendance_records")).rows[0].n).toBeGreaterThan(0);
    expect((await as(u.ta2, "select count(*)::int n from lecture_sessions where course_id=$1", [course])).rows[0].n).toBe(0);
    // The roster is visible for manual check-in; lecturers still see everything.
    expect((await as(u.ta, "select count(*)::int n from course_enrollments")).rows[0].n).toBe(1);
    expect((await as(u.doc, "select count(distinct kind)::int n from lecture_sessions")).rows[0].n).toBe(2);
  });

  it("can't change course settings or delete sessions", async () => {
    await fails(as(u.ta, "select set_course_attendance($1,false)", [course]), "FORBIDDEN");
    const sec = (await as(u.ta, "select id from lecture_sessions limit 1")).rows[0].id;
    await fails(as(u.ta, "select delete_session($1)", [sec]), "FORBIDDEN");
  });

  it("lecture and section attendance are separate rates", async () => {
    const stats = (await as(u.stu, "select dashboard_stats() s")).rows[0].s as { totals: Record<string, number> };
    expect(stats.totals.lecture_percentage).toBe(100);
    // 1 of 4 seeded sections plus the live section attended by hand: 2/5.
    expect(stats.totals.section_percentage).toBe(40);
    const ins = (await as(u.doc, "select attendance_insights() i")).rows[0].i as {
      students: { kind: string; status: string; rate: number }[];
      courses: { lecture_rate: number; section_rate: number }[];
    };
    expect(ins.students.map((s) => [s.kind, s.status])).toEqual([["section", "breach"]]);
    expect(ins.courses[0]).toMatchObject({ lecture_rate: 100, section_rate: 40 });
  });

  it("assistants see only section insights", async () => {
    const ins = (await as(u.ta, "select attendance_insights() i")).rows[0].i as { courses: { lecture_rate: number | null; section_rate: number }[] };
    expect(ins.courses[0].lecture_rate).toBeNull();
    expect(ins.courses[0].section_rate).toBe(40);
  });

  it("an assigned assistant keeps their role", async () => {
    await fails(as(u.admin, "select set_user_role($1,'doctor')", [u.ta]), "INVALID_INPUT");
  });
});
