import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
const ids = {
  admin: crypto.randomUUID(),
  doctor: crypto.randomUUID(),
  otherDoctor: crypto.randomUUID(),
  student: crypto.randomUUID(),
  otherStudent: crypto.randomUUID(),
  outsider: crypto.randomUUID(),
  superAdmin: crypto.randomUUID(),
  department: crypto.randomUUID(),
  level: crypto.randomUUID(),
  term: crypto.randomUUID(),
  course: crypto.randomUUID(),
};
let db: PGlite, session: string;
async function asUser<T = Record<string, unknown>>(
  id: string,
  sql: string,
  params: unknown[] = [],
) {
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  await db.exec("set role authenticated");
  try {
    return await db.query<T>(sql, params);
  } finally {
    await db.exec("reset role");
  }
}
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create schema extensions;
 create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth,public to anon,authenticated,service_role; grant execute on function auth.uid() to authenticated,service_role;`);
  for (const name of [
    "202610200001_initial.sql",
    "202610200002_analytics.sql",
    "202610200003_registration_policy.sql",
    "202610200004_report_summary.sql",
    "202610200005_course_lecturers.sql",
    "202610200006_super_admin_role.sql",
    "202610200007_super_admin.sql",
  ]) {
    const sql = readFileSync(`supabase/migrations/${name}`, "utf8")
      .replace(/create extension if not exists pgcrypto with schema extensions;/, "")
      .replace(/alter publication supabase_realtime add table public\.\w+;/g, "");
    await db.exec(sql);
  }
  await db.exec("update system_settings set allowed_email_domains=ARRAY['example.edu']");
  await db.query("insert into departments values($1,'Computer Science')", [ids.department]);
  await db.query("insert into academic_levels values($1,'Level 1')", [ids.level]);
  await db.query("insert into academic_terms values($1,'Fall','2026')", [ids.term]);
  for (const name of [
    "admin",
    "doctor",
    "otherDoctor",
    "student",
    "otherStudent",
    "outsider",
    "superAdmin",
  ] as const) {
    await db.query("insert into auth.users values($1,$2,$3,now())", [
      ids[name],
      `${name}@example.edu`,
      JSON.stringify({
        full_name: `Test ${name}`,
        university_id: name,
        department_id: ids.department,
        academic_level_id: ids.level,
        role: "admin",
      }),
    ]);
  }
  await db.query("update profiles set role='admin' where id=$1", [ids.admin]);
  await db.query("update profiles set role='super_admin' where id=$1", [ids.superAdmin]);
  await db.query("delete from student_profiles where id=$1", [ids.superAdmin]);
  await db.query("update profiles set role='doctor' where id=any($1::uuid[])", [
    [ids.doctor, ids.otherDoctor],
  ]);
  await db.query("insert into courses values($1,'CS101','Introduction',$2,$3,$4)", [
    ids.course,
    ids.department,
    ids.level,
    ids.term,
  ]);
  await db.query("insert into doctor_course_assignments values($1,$2)", [ids.doctor, ids.course]);
  await db.query("insert into course_enrollments(student_id,course_id) values($1,$3),($2,$3)", [
    ids.student,
    ids.otherStudent,
    ids.course,
  ]);
}, 60000);
afterAll(async () => {
  await db?.close();
});
describe("PostgreSQL authorization and attendance transactions", () => {
  it("ignores privileged role claims during registration", async () => {
    const result = await db.query<{ role: string }>("select role from profiles where id=$1", [
      ids.student,
    ]);
    expect(result.rows[0].role).toBe("student");
  });
  it("enforces unique university IDs", async () => {
    await expect(
      db.query("insert into auth.users values($1,'duplicate@example.edu',$2,now())", [
        crypto.randomUUID(),
        JSON.stringify({ full_name: "Duplicate", university_id: "student" }),
      ]),
    ).rejects.toThrow();
  });
  it("prevents student role escalation", async () => {
    await expect(
      asUser(ids.student, "select set_user_role($1,'admin')", [ids.otherStudent]),
    ).rejects.toThrow("FORBIDDEN");
  });
  it("prevents lecturers assigning themselves", async () => {
    await expect(
      asUser(ids.otherDoctor, "insert into doctor_course_assignments values($1,$2)", [
        ids.otherDoctor,
        ids.course,
      ]),
    ).rejects.toThrow();
  });
  it("rejects lecture creation by an unassigned doctor", async () => {
    await expect(
      asUser(ids.otherDoctor, "select create_lecture($1,'Hidden',now(),60,10)", [ids.course]),
    ).rejects.toThrow("FORBIDDEN");
  });
  it("creates a lecture and snapshots approved enrollment on start", async () => {
    const result = await asUser(
      ids.doctor,
      "select create_lecture($1,'Lecture 1',now(),60,10) as id",
      [ids.course],
    );
    session = result.rows[0].id as string;
    await asUser(ids.doctor, "select transition_session($1,'start')", [session]);
    const roster = await db.query("select * from session_roster where session_id=$1", [session]);
    expect(roster.rows).toHaveLength(2);
  });
  it("rejects expired tokens at database time", async () => {
    await expect(
      db.query("select check_in($1,$2,1,now()-interval '1 second')", [ids.student, session]),
    ).rejects.toThrow("INVALID_QR");
  });
  it("rejects unenrolled students", async () => {
    await expect(
      db.query("select check_in($1,$2,1,now()+interval '30 seconds')", [ids.outsider, session]),
    ).rejects.toThrow("NOT_ENROLLED");
  });
  it("rejects unconfirmed users", async () => {
    await db.query("update auth.users set email_confirmed_at=null where id=$1", [ids.student]);
    await expect(
      db.query("select check_in($1,$2,1,now()+interval '30 seconds')", [ids.student, session]),
    ).rejects.toThrow("FORBIDDEN");
    await db.query("update auth.users set email_confirmed_at=now() where id=$1", [ids.student]);
  });
  it("previews without creating attendance", async () => {
    const r = await db.query<{ result: { title: string } }>(
      "select check_in($1,$2,1,now()+interval '30 seconds',true) result",
      [ids.student, session],
    );
    expect(r.rows[0].result.title).toBe("Lecture 1");
    expect((await db.query("select * from attendance_records")).rows).toHaveLength(0);
  });
  it("preserves one attendance record for simultaneous duplicate submissions", async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () =>
        db.query("select check_in($1,$2,1,now()+interval '30 seconds')", [ids.student, session]),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await db.query("select * from attendance_records")).rows).toHaveLength(1);
  });
  it("does not overwrite the first check-in time", async () => {
    const before = await db.query("select recorded_at from attendance_records");
    await expect(
      db.query("select check_in($1,$2,1,now()+interval '30 seconds')", [ids.student, session]),
    ).rejects.toThrow("ALREADY_RECORDED");
    expect((await db.query("select recorded_at from attendance_records")).rows).toEqual(
      before.rows,
    );
  });
  it("rejects direct student attendance mutation and privileged RPC access", async () => {
    await expect(
      asUser(
        ids.student,
        "insert into attendance_records(student_id,session_id,status,method) values($1,$2,'present','qr')",
        [ids.otherStudent, session],
      ),
    ).rejects.toThrow();
    await expect(
      asUser(ids.student, "select check_in($1,$2,1,now()+interval '30 seconds')", [
        ids.student,
        session,
      ]),
    ).rejects.toThrow("permission denied");
  });
  it("isolates student and unassigned lecturer reads", async () => {
    expect((await asUser(ids.otherStudent, "select * from attendance_records")).rows).toHaveLength(
      0,
    );
    expect((await asUser(ids.otherDoctor, "select * from attendance_records")).rows).toHaveLength(
      0,
    );
    expect((await asUser(ids.student, "select * from attendance_records")).rows).toHaveLength(1);
  });
  it("revokes QR versions when pausing and resuming", async () => {
    await asUser(ids.doctor, "select transition_session($1,'pause')", [session]);
    await expect(
      db.query("select check_in($1,$2,1,now()+interval '30 seconds')", [ids.otherStudent, session]),
    ).rejects.toThrow("SESSION_CLOSED");
    await asUser(ids.doctor, "select transition_session($1,'resume')", [session]);
    await expect(
      db.query("select check_in($1,$2,1,now()+interval '30 seconds')", [ids.otherStudent, session]),
    ).rejects.toThrow("INVALID_QR");
  });
  it("closes attendance and records exactly one absence per missing student", async () => {
    await asUser(ids.doctor, "select transition_session($1,'close')", [session]);
    const rows = await db.query<{ status: string }>(
      "select status from attendance_records order by status",
    );
    expect(rows.rows.map((r) => r.status).sort()).toEqual(["absent", "present"]);
    await expect(
      db.query("select check_in($1,$2,3,now()+interval '30 seconds')", [ids.otherStudent, session]),
    ).rejects.toThrow("SESSION_CLOSED");
  });
  it("requires reasons and audits authorized corrections", async () => {
    const row = await db.query<{ id: string }>(
      "select id from attendance_records where student_id=$1",
      [ids.otherStudent],
    );
    await expect(
      asUser(ids.doctor, "select adjust_attendance($1,'excused','')", [row.rows[0].id]),
    ).rejects.toThrow();
    await asUser(ids.doctor, "select adjust_attendance($1,'excused','Approved medical absence')", [
      row.rows[0].id,
    ]);
    expect((await db.query("select * from attendance_adjustments")).rows).toHaveLength(1);
  });
  it("scopes aggregate reports and excludes excused from denominator", async () => {
    const result = await asUser(ids.student, "select dashboard_stats() as stats");
    const stats = result.rows[0].stats as { totals: { percentage: number } };
    expect(stats.totals.percentage).toBe(100);
    const other = await asUser(ids.otherDoctor, "select dashboard_stats() as stats");
    expect((other.rows[0].stats as { courses: number }).courses).toBe(0);
  });
  it("limits requests atomically", async () => {
    expect(
      (await db.query<{ ok: boolean }>("select take_rate_limit('test',1) ok")).rows[0].ok,
    ).toBe(true);
    expect(
      (await db.query<{ ok: boolean }>("select take_rate_limit('test',1) ok")).rows[0].ok,
    ).toBe(false);
  });
  it("enforces domain policy even for direct Auth signup", async () => {
    await expect(
      db.query("insert into auth.users values($1,'outsider@other.example',$2,now())", [
        crypto.randomUUID(),
        JSON.stringify({ full_name: "External Student", university_id: "external" }),
      ]),
    ).rejects.toThrow("INVALID_INPUT");
  });
  it("exposes lecturer names only to authorized course members", async () => {
    expect(
      (await asUser(ids.student, "select * from course_lecturers($1)", [ids.course])).rows,
    ).toHaveLength(1);
    expect(
      (await asUser(ids.outsider, "select * from course_lecturers($1)", [ids.course])).rows,
    ).toHaveLength(0);
  });
  it("rejects a mismatched session version", async () => {
    const r = await asUser(
      ids.doctor,
      "select create_lecture($1,'Second lecture',now(),60,10) as id",
      [ids.course],
    );
    const next = r.rows[0].id;
    await asUser(ids.doctor, "select transition_session($1,'start')", [next]);
    await expect(
      db.query("select check_in($1,$2,900,now()+interval '30 seconds')", [ids.student, next]),
    ).rejects.toThrow("INVALID_QR");
    await db.query(
      "update lecture_sessions set started_at=now()-interval '11 minutes' where id=$1",
      [next],
    );
    const late = await db.query<{ record: { status: string } }>(
      "select check_in($1,$2,1,now()+interval '30 seconds') record",
      [ids.student, next],
    );
    expect(late.rows[0].record.status).toBe("late");
    await db.query("update course_enrollments set approved=false where student_id=$1", [
      ids.otherStudent,
    ]);
    await expect(
      db.query("select check_in($1,$2,1,now()+interval '30 seconds')", [ids.otherStudent, next]),
    ).rejects.toThrow("NOT_ENROLLED");
    await db.query("update lecture_sessions set closes_at=now()-interval '1 second' where id=$1", [
      next,
    ]);
    await expect(
      db.query("select check_in($1,$2,1,now()+interval '30 seconds')", [ids.otherStudent, next]),
    ).rejects.toThrow("SESSION_CLOSED");
    const closed = await db.query<{ n: number }>("select close_expired_sessions() n");
    expect(closed.rows[0].n).toBe(1);
    expect((await db.query<{ n: number }>("select close_expired_sessions() n")).rows[0].n).toBe(0);
    await db.query("update course_enrollments set approved=true where student_id=$1", [
      ids.otherStudent,
    ]);
  });
  it("keeps filtered report aggregates within caller RLS", async () => {
    const result = await asUser(ids.otherDoctor, "select report_summary('{}') as summary");
    expect((result.rows[0].summary as { students: number }).students).toBe(0);
    const own = await asUser(ids.student, "select report_summary($1) as summary", [
      JSON.stringify({ lecture: session, status: "present" }),
    ]);
    expect((own.rows[0].summary as { present: number }).present).toBe(1);
  });
  it("rejects anonymous reads and profile role updates", async () => {
    await db.exec("set role anon");
    try {
      await expect(db.query("select * from attendance_records")).rejects.toThrow();
    } finally {
      await db.exec("reset role");
    }
    await expect(
      asUser(ids.student, "update profiles set role='admin' where id=$1", [ids.student]),
    ).rejects.toThrow();
  });
  it("rolls back a roster import containing any invalid account", async () => {
    const before = await db.query("select count(*) from course_enrollments");
    await expect(
      asUser(ids.admin, "select import_enrollments($1)", [
        JSON.stringify([
          { student_id: ids.outsider, course_id: ids.course },
          { student_id: ids.doctor, course_id: ids.course },
        ]),
      ]),
    ).rejects.toThrow("INVALID_INPUT");
    expect((await db.query("select count(*) from course_enrollments")).rows).toEqual(before.rows);
  });
  it("enforces super_admin role hierarchy and permissions", async () => {
    // Admin cannot promote a student to super_admin
    await expect(
      asUser(ids.admin, "select set_user_role($1, 'super_admin'::app_role)", [ids.otherStudent]),
    ).rejects.toThrow("FORBIDDEN");

    // Admin cannot demote a super_admin
    await expect(
      asUser(ids.admin, "select set_user_role($1, 'student'::app_role)", [ids.superAdmin]),
    ).rejects.toThrow("FORBIDDEN");

    // Super admin can query super_admin_stats
    const statsResult = await asUser(ids.superAdmin, "select super_admin_stats(30) as stats");
    const stats = statsResult.rows[0].stats as { kpi: { total_doctors: number } };
    expect(stats.kpi.total_doctors).toBeGreaterThanOrEqual(1);

    // Regular student or doctor cannot query super_admin_stats
    await expect(asUser(ids.student, "select super_admin_stats(30)")).rejects.toThrow("FORBIDDEN");

    // Admin cannot deactivate a super_admin
    await expect(
      asUser(ids.admin, "select toggle_user_active($1, false)", [ids.superAdmin]),
    ).rejects.toThrow("FORBIDDEN");

    // Super admin can toggle user active state
    await asUser(ids.superAdmin, "select toggle_user_active($1, false)", [ids.otherStudent]);
    const inactiveCheck = await db.query<{ is_active: boolean }>(
      "select is_active from profiles where id=$1",
      [ids.otherStudent],
    );
    expect(inactiveCheck.rows[0].is_active).toBe(false);

    // Reactivate for further tests
    await asUser(ids.superAdmin, "select toggle_user_active($1, true)", [ids.otherStudent]);
  });
  it("enforces course attendance enablement policy", async () => {
    const disabledCourse = crypto.randomUUID();
    await db.query(
      "insert into courses values($1,'DIS101','Disabled Course',$2,$3,$4,false)",
      [disabledCourse, ids.department, ids.level, ids.term],
    );
    await db.query("insert into doctor_course_assignments values($1,$2)", [
      ids.doctor,
      disabledCourse,
    ]);
    const lectureId = (
      await asUser<{ create_lecture: string }>(
        ids.doctor,
        "select create_lecture($1,'Disabled Attendance Lecture',now(),60,10)",
        [disabledCourse],
      )
    ).rows[0].create_lecture;

    // Starting a lecture on a course with attendance disabled must throw COURSE_ATTENDANCE_DISABLED
    await expect(
      asUser(ids.doctor, "select transition_session($1,'start')", [lectureId]),
    ).rejects.toThrow("COURSE_ATTENDANCE_DISABLED");
  });
});
