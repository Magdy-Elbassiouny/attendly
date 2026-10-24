import { beforeAll, afterAll, describe, it, expect } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDatabase, actor } from "./helpers/pglite";

// Weekly recurring schedules: generation, timezone/DST, duplicates, edits and cancellations.
let db: PGlite;
let as: ReturnType<typeof actor>;
const u: Record<string, string> = {};
let course: string;
const id = async (sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0].id;
const occurrences = async (series: string) =>
  (
    await db.query<{ d: string; utc: string; state: string; room: string | null; title: string }>(
      "select to_char(occurrence_date,'YYYY-MM-DD') d, to_char(scheduled_at at time zone 'UTC','HH24:MI') utc, state::text state, room, title from lecture_sessions where series_id=$1 order by occurrence_date",
      [series],
    )
  ).rows;
const create = (who: string, args: string) =>
  as(u[who], `select create_lecture_series(${args}) id`, [course]);

beforeAll(async () => {
  db = await migratedDatabase();
  as = actor(db);
  await db.query("update system_settings set allowed_email_domains=$1, timezone='Africa/Cairo'", [["t.edu"]]);
  const dep = await id("insert into departments(name) values('d') returning id");
  const term = await id("insert into academic_terms(name,academic_year) values('t','2026') returning id");
  for (const k of ["doc", "doc2", "stu"]) {
    u[k] = crypto.randomUUID();
    await db.query("insert into auth.users values($1,$2,$3,now())", [
      u[k],
      `${k}@t.edu`,
      JSON.stringify({ full_name: `${k} name`, university_id: k, phone: "01012345678" }),
    ]);
  }
  await db.query("update profiles set role='doctor' where id=any($1::uuid[])", [[u.doc, u.doc2]]);
  course = await id("insert into courses(code,name,department_id,term_id) values('SE','Software Engineering',$1,$2) returning id", [dep, term]);
  await db.query("insert into doctor_course_assignments(doctor_id,course_id) values($1,$2)", [u.doc, course]);
}, 60_000);
afterAll(async () => db?.close());

describe("weekly schedules", () => {
  let series: string;
  it("generates one lecture per matching weekday and keeps local time across DST", async () => {
    // Mondays 10:00 Cairo time, 19 Oct to 9 Nov 2026. Egypt leaves summer time on 29 Oct 2026.
    const r = await create("doc", "$1,'Software Engineering','{1}',time '10:00',120,15,'Hall B','',date '2026-10-19',date '2026-11-09'");
    expect(r.err).toBe("");
    series = r.rows[0].id as string;
    expect(await occurrences(series)).toEqual([
      { d: "2026-10-19", utc: "07:00", state: "scheduled", room: "Hall B", title: "Software Engineering" },
      { d: "2026-10-26", utc: "07:00", state: "scheduled", room: "Hall B", title: "Software Engineering" },
      { d: "2026-11-02", utc: "08:00", state: "scheduled", room: "Hall B", title: "Software Engineering" },
      { d: "2026-11-09", utc: "08:00", state: "scheduled", room: "Hall B", title: "Software Engineering" },
    ]);
  });
  it("supports several weekdays and never duplicates an occurrence", async () => {
    const r = await create("doc", "$1,'Lab','{0,3}',time '12:00',60,10,null,null,date '2026-11-01',date '2026-11-14'");
    const lab = r.rows[0].id as string;
    expect((await occurrences(lab)).map((o) => o.d)).toEqual(["2026-11-01", "2026-11-04", "2026-11-08", "2026-11-11"]);
    const dup = await db
      .query("insert into lecture_sessions(course_id,title,scheduled_at,created_by,series_id,occurrence_date) values($1,'x',now(),$2,$3,'2026-11-04')", [course, u.doc, lab])
      .then(() => "inserted", (e: Error) => e.message);
    expect(dup).toMatch(/duplicate key/);
  });
  it("rejects unassigned doctors, students and invalid ranges", async () => {
    const args = "$1,'x','{1}',time '10:00',60,10,null,null,date '2026-10-19',date '2026-10-30'";
    expect((await create("doc2", args)).err).toBe("FORBIDDEN");
    expect((await create("stu", args)).err).toBe("FORBIDDEN");
    expect((await create("doc", "$1,'x','{1}',time '10:00',60,10,null,null,date '2026-10-30',date '2026-10-19'")).err).toBe("INVALID_INPUT");
    expect((await create("doc", "$1,'x','{1}',time '10:00',60,10,null,null,date '2026-01-01',date '2026-12-31'")).err).toBe("INVALID_INPUT");
  });
  it("edits one occurrence only while it's scheduled", async () => {
    const first = await id("select id from lecture_sessions where series_id=$1 and occurrence_date='2026-10-19'", [series]);
    expect((await as(u.doc, "select update_lecture($1,'Moved',timestamptz '2026-10-19 09:00+00',90,10,'Room 3',null)", [first])).ok).toBe(true);
    expect((await occurrences(series))[0]).toEqual({ d: "2026-10-19", utc: "09:00", state: "scheduled", room: "Room 3", title: "Moved" });
    expect((await as(u.doc2, "select update_lecture($1,'x',now(),60,10,null,null)", [first])).err).toBe("FORBIDDEN");
    await as(u.doc, "select transition_session($1,'start')", [first]);
    expect((await as(u.doc, "select update_lecture($1,'x',now(),60,10,null,null)", [first])).err).toBe("INVALID_TRANSITION");
  });
  it("edits this and following occurrences, leaving started ones alone", async () => {
    const r = await as(u.doc, "select update_series_from($1,date '2026-10-19','SE',time '11:00',120,15,'Hall C',null) n", [series]);
    expect(r.rows[0].n).toBe(3);
    const occ = await occurrences(series);
    expect(occ[0].title).toBe("Moved"); // already started
    expect(occ.slice(1).map((o) => [o.utc, o.room])).toEqual([
      ["08:00", "Hall C"],
      ["09:00", "Hall C"],
      ["09:00", "Hall C"],
    ]);
  });
  it("cancels this and following occurrences and ends the series", async () => {
    const r = await as(u.doc, "select cancel_series_from($1,date '2026-11-02') n", [series]);
    expect(r.rows[0].n).toBe(2);
    expect((await occurrences(series)).map((o) => o.state)).toEqual(["active", "scheduled", "cancelled", "cancelled"]);
    expect((await db.query("select to_char(ends_on,'YYYY-MM-DD') e from lecture_series where id=$1", [series])).rows[0]).toEqual({ e: "2026-11-01" });
  });
  it("lets enrolled students read schedules of their courses only", async () => {
    await db.exec("set role authenticated");
    try {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [u.stu]);
      expect((await db.query("select count(*)::int n from lecture_series")).rows[0]).toEqual({ n: 0 });
      await db.exec("reset role");
      await db.query("insert into course_enrollments(student_id,course_id,approved) values($1,$2,true)", [u.stu, course]);
      await db.exec("set role authenticated");
      expect(((await db.query<{ n: number }>("select count(*)::int n from lecture_series")).rows[0].n) > 0).toBe(true);
    } finally {
      await db.exec("reset role");
    }
  });
});
