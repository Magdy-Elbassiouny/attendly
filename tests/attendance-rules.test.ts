import { beforeAll, afterAll, describe, it, expect } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDatabase, actor } from "./helpers/pglite";

// Database rules for check-in, device binding, weekly lectures, manual attendance, deletion,
// self-enrollment and course attendance switches. Runs on an in-memory Postgres (PGlite).
let db: PGlite;
let as: ReturnType<typeof actor>;
const u: Record<string, string> = {};
let dep: string, term: string, course: string, closedCourse: string;
const future = () => new Date(Date.now() + 60_000).toISOString();
const id = async (sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0].id;

beforeAll(async () => {
  db = await migratedDatabase();
  as = actor(db);
  await db.query("update system_settings set allowed_email_domains=$1", [["t.edu"]]);
  dep = await id("insert into departments(name) values('d') returning id");
  const lvl = await id("insert into academic_levels(name) values('l') returning id");
  term = await id("insert into academic_terms(name,academic_year) values('t','2026') returning id");
  for (const [k, uid] of [["A", "S-A"], ["B", "S-B"], ["admin", "ADM"], ["doc", "DOC"], ["doc2", "DOC2"]]) {
    u[k] = crypto.randomUUID();
    await db.query("insert into auth.users values($1,$2,$3,now())", [
      u[k],
      `${k}@t.edu`,
      JSON.stringify({ full_name: `${k} name`, university_id: uid, phone: "01012345678", department_id: dep, academic_level_id: lvl }),
    ]);
  }
  await db.query("update profiles set role='super_admin' where id=$1", [u.admin]);
  await db.query("update profiles set role='doctor' where id=any($1::uuid[])", [[u.doc, u.doc2]]);
  course = await id("insert into courses(code,name,department_id,academic_level_id,term_id) values('C1','c',$1,$2,$3) returning id", [dep, lvl, term]);
  closedCourse = await id("insert into courses(code,name,department_id,term_id,attendance_enabled) values('C2','closed',$1,$2,false) returning id", [dep, term]);
  await db.query("insert into doctor_course_assignments(doctor_id,course_id) values($1,$2)", [u.doc, course]);
  for (const s of [u.A, u.B]) await db.query("insert into course_enrollments(student_id,course_id,approved) values($1,$2,true)", [s, course]);
}, 60_000);
afterAll(async () => db?.close());

/** Creates and starts a single lecture; returns its id. */
async function runningLecture(title = "L") {
  const sid = (await as(u.doc, "select create_lecture($1,$2,now(),60,10) id", [course, title])).rows[0].id as string;
  expect((await as(u.doc, "select transition_session($1,'start')", [sid])).ok).toBe(true);
  return sid;
}
const version = async (sid: string) => (await db.query<{ v: number }>("select qr_version v from lecture_sessions where id=$1", [sid])).rows[0].v;
async function checkIn(student: string, sid: string, device: string | null = null, opts: { preview?: boolean; version?: number; expires?: string } = {}) {
  try {
    await db.query("select check_in($1,$2,$3,$4,$5,$6,$7)", [
      u[student], sid, opts.version ?? (await version(sid)), opts.expires ?? future(), opts.preview ?? false, device, "Android · Chrome",
    ]);
    return "OK";
  } catch (e) {
    return (e as Error).message;
  }
}

describe("QR check-in", () => {
  it("records once and preserves the original record", async () => {
    const sid = await runningLecture("dup");
    expect(await checkIn("A", sid)).toBe("OK");
    const first = (await db.query<{ recorded_at: string; status: string }>("select recorded_at,status from attendance_records where session_id=$1 and student_id=$2", [sid, u.A])).rows[0];
    expect(await checkIn("A", sid)).toBe("ALREADY_RECORDED");
    const after = (await db.query<{ recorded_at: string; status: string }>("select recorded_at,status from attendance_records where session_id=$1 and student_id=$2", [sid, u.A])).rows;
    expect(after).toHaveLength(1);
    expect(after[0]).toEqual(first);
  });
  it("rejects an expired token and a replayed token after the QR rotates", async () => {
    const sid = await runningLecture("replay");
    expect(await checkIn("B", sid, null, { expires: new Date(Date.now() - 1000).toISOString() })).toBe("INVALID_QR");
    const old = await version(sid);
    await as(u.doc, "select transition_session($1,'pause')", [sid]);
    await as(u.doc, "select transition_session($1,'resume')", [sid]);
    expect(await checkIn("B", sid, null, { version: old })).toBe("INVALID_QR");
  });
  it("accepts a confirm in the grace window only while the lecture and its code version stand", async () => {
    // The API passes the ticket's expiry (code expiry + 60s); the database still checks the rest.
    const sid = await runningLecture("grace");
    const ticketExpiry = new Date(Date.now() + 40_000).toISOString();
    expect(await checkIn("A", sid, null, { expires: ticketExpiry })).toBe("OK");
    const old = await version(sid);
    await as(u.doc, "select transition_session($1,'pause')", [sid]);
    await as(u.doc, "select transition_session($1,'resume')", [sid]);
    expect(await checkIn("B", sid, null, { version: old, expires: ticketExpiry })).toBe("INVALID_QR");
    await as(u.doc, "select transition_session($1,'close')", [sid]);
    expect(await checkIn("B", sid, null, { expires: ticketExpiry })).toBe("SESSION_CLOSED");
  });
  it("rejects closed sessions, unenrolled students and non-students", async () => {
    const sid = await runningLecture("closed");
    await as(u.doc, "select transition_session($1,'close')", [sid]);
    expect(await checkIn("B", sid)).toBe("SESSION_CLOSED");
    const open = await runningLecture("roles");
    expect(await checkIn("doc", open)).toBe("FORBIDDEN");
    const C = crypto.randomUUID();
    await db.query("insert into auth.users values($1,'c1@t.edu',$2,now())", [C, JSON.stringify({ full_name: "Outsider", university_id: "S-C1", phone: "01000000001" })]);
    u.C1 = C;
    expect(await checkIn("C1", open)).toBe("NOT_ENROLLED");
  });
  it("refuses unconfirmed email addresses", async () => {
    const sid = await runningLecture("unconfirmed");
    await db.query("update auth.users set email_confirmed_at=null where id=$1", [u.B]);
    expect(await checkIn("B", sid)).toBe("FORBIDDEN");
    await db.query("update auth.users set email_confirmed_at=now() where id=$1", [u.B]);
  });
});

describe("device binding", () => {
  it("binds the first device and blocks others", async () => {
    await db.query("delete from student_devices");
    const s1 = await runningLecture("d1"), s2 = await runningLecture("d2");
    expect(await checkIn("A", s1, "devA", { preview: true })).toBe("OK");
    expect((await db.query("select count(*)::int n from student_devices")).rows[0]).toEqual({ n: 0 });
    expect(await checkIn("A", s1, "devA")).toBe("OK");
    expect(await checkIn("A", s2, "devB")).toBe("DEVICE_MISMATCH");
    expect(await checkIn("B", s1, "devA")).toBe("DEVICE_IN_USE");
    expect(await checkIn("B", s1, "devC")).toBe("OK");
  });
  it("moves a student to a new phone only through an approved request", async () => {
    const s3 = await runningLecture("d3");
    expect((await as(null, "select request_device_change($1,'devC','x','r')", [u.A])).err).toBe("DEVICE_IN_USE");
    await db.query("select request_device_change($1,'devB','iPhone','new phone')", [u.A]);
    const req = (await db.query<{ id: string }>("select id from device_change_requests where status='pending' and student_id=$1", [u.A])).rows[0].id;
    expect((await as(u.doc, "select decide_device_request($1,true)", [req])).err).toBe("FORBIDDEN");
    expect((await as(u.admin, "select decide_device_request($1,true)", [req])).ok).toBe(true);
    expect(await checkIn("A", s3, "devB")).toBe("OK");
    expect((await as(u.admin, "select reset_student_device($1)", [u.A])).ok).toBe(true);
    expect((await db.query("select count(*)::int n from student_devices where student_id=$1", [u.A])).rows[0]).toEqual({ n: 0 });
  });
});

describe("weekly lectures", () => {
  let ids: string[];
  const absences = async () =>
    (await db.query<{ slot_number: number; university_id: string }>(
      "select s.slot_number, p.university_id from attendance_records a join lecture_sessions s on s.id=a.session_id join profiles p on p.id=a.student_id where s.lecture_group=(select lecture_group from lecture_sessions where id=$1) and a.status='absent' order by 1,2",
      [ids[0]],
    )).rows.map((x) => [x.slot_number, x.university_id]);

  it("creates linked slots and lets a student check in once per week", async () => {
    const t0 = new Date(Date.now() + 3600e3).toISOString();
    const r = await as(u.doc, "select create_lecture_week($1,3,$2,$3,60,10) ids", [course, ["W3 G1", "W3 G2", "W3 G3"], [t0, t0, t0]]);
    ids = r.rows[0].ids as string[];
    expect((await as(u.A, "select create_lecture_week($1,3,$2,$3,60,10)", [course, ["x"], [t0]])).err).toBe("FORBIDDEN");
    await as(u.doc, "select transition_session($1,'start')", [ids[0]]);
    await as(u.doc, "select transition_session($1,'start')", [ids[1]]);
    expect(await checkIn("A", ids[0])).toBe("OK");
    expect(await checkIn("A", ids[1])).toBe("ALREADY_RECORDED");
  });
  it("writes absences once, when the last slot ends", async () => {
    await as(u.doc, "select transition_session($1,'close')", [ids[0]]);
    expect(await absences()).toEqual([]);
    await as(u.doc, "select transition_session($1,'close')", [ids[1]]);
    expect(await absences()).toEqual([]);
    await as(u.doc, "select transition_session($1,'cancel')", [ids[2]]);
    expect(await absences()).toEqual([[2, "S-B"]]);
  });
  it("manual attendance replaces the week's absence and logs a reason", async () => {
    expect((await as(u.A, "select manual_check_in($1,$2,'present','No internet')", [ids[0], u.B])).err).toBe("FORBIDDEN");
    expect((await as(u.doc, "select manual_check_in($1,$2,'present','x')", [ids[0], u.B])).err).toBe("INVALID_INPUT");
    expect((await as(u.doc, "select manual_check_in($1,$2,'present','No internet')", [ids[1], u.A])).err).toBe("ALREADY_RECORDED");
    expect((await as(u.doc, "select manual_check_in($1,$2,'present','No internet on phone')", [ids[0], u.B])).ok).toBe(true);
    expect(await absences()).toEqual([]);
    const rec = (await db.query("select status, method from attendance_records where session_id=$1 and student_id=$2", [ids[0], u.B])).rows[0];
    expect(rec).toEqual({ status: "present", method: "manual" });
  });
  it("deleting a slot re-homes the week's absences", async () => {
    // Undo the manual record so the week has an absence again, then delete the slot holding it.
    await db.query("delete from attendance_adjustments where attendance_id in (select id from attendance_records where session_id=$1 and student_id=$2)", [ids[0], u.B]);
    await db.query("delete from attendance_records where session_id=$1 and student_id=$2", [ids[0], u.B]);
    await db.query("select finalize_lecture_group(lecture_group) from lecture_sessions where id=$1", [ids[0]]);
    expect(await absences()).toEqual([[2, "S-B"]]);
    expect((await as(u.doc, "select delete_session($1)", [ids[1]])).err).toBe("FORBIDDEN");
    expect((await as(u.admin, "select delete_session($1)", [ids[1]])).ok).toBe(true);
    expect(await absences()).toEqual([[1, "S-B"]]);
  });
});

describe("courses and enrollment", () => {
  it("students self-enroll only while registration is open", async () => {
    const C = crypto.randomUUID();
    await db.query("insert into auth.users values($1,'self@t.edu',$2,now())", [C, JSON.stringify({ full_name: "Self", university_id: "S-SELF", phone: "01000000002" })]);
    expect((await as(C, "select self_enroll($1)", [course])).ok).toBe(true);
    expect((await as(C, "select self_enroll($1)", [closedCourse])).err).toBe("ENROLLMENT_CLOSED");
    expect((await as(u.doc, "select self_enroll($1)", [course])).err).toBe("FORBIDDEN");
    const listed = (await as(C, "select code, enrolled from available_courses() order by code")).rows;
    expect(listed).toEqual([{ code: "C1", enrolled: true }, { code: "C2", enrolled: false }]);
  });
  it("only the course's lecturer or an admin switches attendance", async () => {
    expect((await as(u.doc, "select set_course_attendance($1,false)", [course])).ok).toBe(true);
    expect((await as(u.doc2, "select set_course_attendance($1,true)", [course])).err).toBe("FORBIDDEN");
    expect((await as(u.A, "select set_course_attendance($1,true)", [course])).err).toBe("FORBIDDEN");
    expect((await as(u.admin, "select set_course_attendance($1,true)", [course])).ok).toBe(true);
  });
});

describe("accounts", () => {
  it("adds a university ID once, then locks it", async () => {
    const S = crypto.randomUUID();
    await db.query("insert into auth.users values($1,'noid@t.edu',$2,now())", [S, JSON.stringify({ full_name: "No ID", university_id: "", phone: "01000000003" })]);
    expect((await as(S, "select set_my_university_id('S-A')")).err).toBe("UNIVERSITY_ID_TAKEN");
    expect((await as(S, "select set_my_university_id('S-NEW')")).ok).toBe(true);
    expect((await as(S, "select set_my_university_id('S-NEW2')")).err).toBe("FORBIDDEN");
  });
  it("only admins read attendance security events", async () => {
    await db.query("insert into attendance_security_events(student_id,code) values($1,'INVALID_QR')", [u.A]);
    await db.exec("set role authenticated");
    try {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [u.A]);
      expect((await db.query("select count(*)::int n from attendance_security_events")).rows[0]).toEqual({ n: 0 });
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [u.admin]);
      expect((await db.query<{ n: number }>("select count(*)::int n from attendance_security_events")).rows[0].n).toBeGreaterThan(0);
    } finally {
      await db.exec("reset role");
    }
  });
});
