import { beforeAll, afterAll, describe, it, expect } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDatabase, actor } from "./helpers/pglite";

// Notification events, recipients, deduplication, preferences, read state and email queueing.
let db: PGlite;
let as: ReturnType<typeof actor>;
const u: Record<string, string> = {};
let course: string;
const id = async (sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0].id;
const inbox = async (who: string, kind?: string) =>
  (
    await db.query<{ kind: string; params: Record<string, unknown>; read_at: string | null }>(
      "select kind, params, read_at from notifications where user_id=$1 and ($2::text is null or kind=$2) order by id",
      [u[who], kind ?? null],
    )
  ).rows;

beforeAll(async () => {
  db = await migratedDatabase();
  as = actor(db);
  await db.query("update system_settings set allowed_email_domains=$1, low_attendance_threshold=75", [["t.edu"]]);
  const dep = await id("insert into departments(name) values('d') returning id");
  const term = await id("insert into academic_terms(name,academic_year) values('t','2026') returning id");
  for (const k of ["doc", "admin", "s1", "s2", "out"]) {
    u[k] = crypto.randomUUID();
    await db.query("insert into auth.users values($1,$2,$3,now())", [u[k], `${k}@t.edu`, JSON.stringify({ full_name: `${k} name`, university_id: k, phone: "01012345678" })]);
  }
  await db.query("update profiles set role='doctor' where id=$1", [u.doc]);
  await db.query("update profiles set role='super_admin' where id=$1", [u.admin]);
  course = await id("insert into courses(code,name,department_id,term_id) values('SE','Software',$1,$2) returning id", [dep, term]);
  await db.query("insert into doctor_course_assignments values($1,$2)", [u.doc, course]);
  for (const s of ["s1", "s2"]) await db.query("insert into course_enrollments(student_id,course_id,approved) values($1,$2,true)", [u[s], course]);
}, 60_000);
afterAll(async () => db?.close());

const lecture = async (minutesFromNow: number) =>
  (await as(u.doc, `select create_lecture($1,'Lecture',now() + interval '${minutesFromNow} minutes',60,10) id`, [course])).rows[0].id as string;

describe("notifications", () => {
  it("opens attendance for the roster only and records check-ins after they exist", async () => {
    const sid = await lecture(5);
    await as(u.doc, "select transition_session($1,'start')", [sid]);
    expect((await inbox("s1", "attendance_opened")).length).toBe(1);
    expect((await inbox("out")).length).toBe(0);
    expect((await inbox("s1", "attendance_recorded")).length).toBe(0);
    const v = (await db.query<{ v: number }>("select qr_version v from lecture_sessions where id=$1", [sid])).rows[0].v;
    await db.query("select check_in($1,$2,$3,now()+interval '1 minute')", [u.s1, sid, v]);
    const rec = await inbox("s1", "attendance_recorded");
    expect(rec).toHaveLength(1);
    expect(rec[0].params).toMatchObject({ course_code: "SE", status: "present" });
  });
  it("never duplicates a notification when an event repeats", async () => {
    const sid = await lecture(30);
    for (let i = 0; i < 3; i++) await db.query("select send_lecture_reminders()");
    expect((await inbox("s2", "lecture_reminder")).filter((n) => n.params.lecture_id === sid)).toHaveLength(1);
    expect((await inbox("doc", "lecture_reminder")).filter((n) => n.params.lecture_id === sid)).toHaveLength(1);
  });
  it("tells enrolled students about reschedules and cancellations", async () => {
    const sid = await lecture(24 * 60);
    await as(u.doc, "select update_lecture($1,'Lecture',now() + interval '2 days',60,10,'Hall 2',null)", [sid]);
    const moved = (await inbox("s1", "lecture_rescheduled")).filter((n) => n.params.lecture_id === sid);
    expect(moved).toHaveLength(1);
    expect(moved[0].params).toMatchObject({ room: "Hall 2", previous_room: null });
    await as(u.doc, "select transition_session($1,'cancel')", [sid]);
    expect((await inbox("s2", "lecture_cancelled")).filter((n) => n.params.lecture_id === sid)).toHaveLength(1);
    expect((await inbox("out", "lecture_cancelled")).length).toBe(0);
  });
  it("respects preferences and queues email only for opted-in users", async () => {
    expect((await as(u.s2, "select set_notification_preferences(false,true,true,true)")).ok).toBe(true);
    const sid = await lecture(20);
    await db.query("select send_lecture_reminders()");
    expect((await inbox("s2", "lecture_reminder")).filter((n) => n.params.lecture_id === sid)).toHaveLength(0);
    await as(u.doc, "select transition_session($1,'cancel')", [sid]);
    const queued = await db.query("select d.status from notification_deliveries d join notifications n on n.id=d.notification_id where n.user_id=$1", [u.s2]);
    expect(queued.rows).toEqual([{ status: "pending" }]);
    expect((await db.query("select count(*)::int n from notification_deliveries d join notifications n on n.id=d.notification_id where n.user_id=$1", [u.s1])).rows[0]).toEqual({ n: 0 });
  });
  it("alerts students below the threshold and their lecturer once per week", async () => {
    // s2 misses three closed lectures (0%), s1 attends them (100%).
    for (let i = 0; i < 3; i++) {
      const sid = await lecture(1);
      await as(u.doc, "select transition_session($1,'start')", [sid]);
      const v = (await db.query<{ v: number }>("select qr_version v from lecture_sessions where id=$1", [sid])).rows[0].v;
      await db.query("select check_in($1,$2,$3,now()+interval '1 minute')", [u.s1, sid, v]);
      await as(u.doc, "select transition_session($1,'close')", [sid]);
    }
    expect((await inbox("s2", "attendance_low")).length).toBe(1);
    expect((await inbox("s1", "attendance_low")).length).toBe(0);
    const doc = await inbox("doc", "attendance_low_course");
    expect(doc).toHaveLength(1);
    expect(doc[0].params).toMatchObject({ count: 1, threshold: 75 });
  });
  it("lets users read and mark only their own notifications", async () => {
    const mine = await as(u.s1, "select count(*)::int n from notifications");
    expect((mine.rows[0].n as number) > 0).toBe(true);
    expect((await as(u.s1, "select count(*)::int n from notifications where user_id<>auth.uid()")).rows[0]).toEqual({ n: 0 });
    const other = (await db.query<{ id: number }>("select id from notifications where user_id=$1 limit 1", [u.s2])).rows[0].id;
    expect((await as(u.s1, "select mark_notifications_read($1) n", [[other]])).rows[0].n).toBe(0);
    expect((await as(u.s1, "select mark_notifications_read() n")).rows[0].n as number).toBeGreaterThan(0);
    expect((await inbox("s1")).every((n) => n.read_at)).toBe(true);
    expect((await inbox("s2")).some((n) => !n.read_at)).toBe(true);
    expect((await as(u.s1, "update notifications set read_at=null")).ok).toBe(false);
  });
  it("tells super admins about device change requests", async () => {
    await db.query("insert into student_devices(student_id,device_hash,label) values($1,'old','Android')", [u.s1]);
    await db.query("select request_device_change($1,'new','iPhone','new phone')", [u.s1]);
    expect((await inbox("admin", "device_request")).length).toBe(1);
  });
});
