import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { asDemoUser, demoConfig, withDemo } from "@/features/local-demo/database";
import {
  demoIdentity,
  demoRequest,
  demoSign,
  demoVerify,
  passwordMatches,
} from "@/features/local-demo/security";
import { apiError } from "@/lib/security/http";
import { lectureSchema, lectureWeekSchema } from "@/lib/validation/schemas";
export async function GET(request: Request) {
  try {
    demoRequest(request);
    const user = await demoIdentity();
    const result = await withDemo(async (db) => {
      await db.query("select close_expired_sessions()");
      return asDemoUser(db, user.id, async (tx) => {
        const profile = (await tx.query("select * from profiles where id=$1", [user.id])).rows[0];
        const stats = (await tx.query<{ stats: unknown }>("select dashboard_stats() stats")).rows[0]
          .stats;
        const courses = (await tx.query("select * from courses order by name")).rows;
        const lectures = (
          await tx.query("select * from lecture_sessions order by scheduled_at desc limit 100")
        ).rows;
        const records = (
          await tx.query(
            "select a.id,a.status,a.recorded_at,p.full_name,p.university_id,s.title from attendance_records a join profiles p on p.id=a.student_id join lecture_sessions s on s.id=a.session_id where s.state<>'cancelled' order by a.recorded_at desc limit 500",
          )
        ).rows;
        return { profile, stats, courses, lectures, records };
      });
    });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return apiError(e);
  }
}
export async function POST(request: Request) {
  try {
    demoRequest(request);
    const body = await request.json(),
      action = z.string().parse(body.action);
    const jar = await cookies();
    if (action === "login") {
      const input = z
        .object({ email: z.email(), password: z.string().min(1).max(128) })
        .parse(body);
      const allowed = await withDemo(
        async (db) =>
          (await db.query<{ allowed: boolean }>("select take_rate_limit('local-login',20) allowed"))
            .rows[0].allowed,
      );
      if (!allowed) throw new Error("RATE_LIMIT");
      const cfg = await demoConfig(),
        user = cfg.users.find((u) => u.email === input.email.toLowerCase());
      if (!user || !passwordMatches(input.password, user)) throw new Error("UNAUTHENTICATED");
      jar.set("attendly_demo", await demoSign({ sub: user.id }, "session", "8h"), {
        httpOnly: true,
        sameSite: "strict",
        path: "/",
        maxAge: 28800,
      });
      return NextResponse.json({ redirect: `/demo/${user.role}/dashboard` });
    }
    const user = await demoIdentity();
    if (action === "logout") {
      jar.delete("attendly_demo");
      return NextResponse.json({ ok: true });
    }
    const allowed = await withDemo(
      async (db) =>
        (
          await db.query<{ allowed: boolean }>("select take_rate_limit($1,60) allowed", [
            `demo-${user.id}`,
          ])
        ).rows[0].allowed,
    );
    if (!allowed) throw new Error("RATE_LIMIT");
    if (action === "check-in" || action === "preview") {
      if (user.role !== "student") throw new Error("FORBIDDEN");
      let qr;
      try {
        qr = await demoVerify(z.string().max(2048).parse(body.token), "check-in");
      } catch {
        throw new Error("INVALID_QR");
      }
      if (typeof qr.sid !== "string" || typeof qr.version !== "number" || !qr.exp)
        throw new Error("INVALID_QR");
      const result = await withDemo(
        async (db) =>
          (
            await db.query<{ result: unknown }>("select check_in($1,$2,$3,$4,$5) result", [
              user.id,
              qr.sid,
              qr.version,
              new Date(qr.exp! * 1000).toISOString(),
              action === "preview",
            ])
          ).rows[0].result,
      );
      return NextResponse.json(result);
    }
    if (user.role !== "doctor") throw new Error("FORBIDDEN");
    if (action === "create_week") {
      const w = lectureWeekSchema.parse(body);
      const ids = await withDemo((db) =>
        asDemoUser(
          db,
          user.id,
          async (tx) =>
            (
              await tx.query<{ ids: string[] }>("select create_lecture_week($1,$2,$3,$4,$5,$6) ids", [
                w.course_id,
                w.week_number,
                w.slots.map((s) => s.title),
                w.slots.map((s) => s.scheduled_at),
                w.duration_minutes,
                w.late_after_minutes,
              ])
            ).rows[0].ids,
        ),
      );
      return NextResponse.json({ id: ids[0], ids });
    }
    if (action === "create") {
      const v = lectureSchema.parse(body);
      const id = await withDemo((db) =>
        asDemoUser(
          db,
          user.id,
          async (tx) =>
            (
              await tx.query<{ id: string }>("select create_lecture($1,$2,$3,$4,$5) id", [
                v.course_id,
                v.title,
                v.scheduled_at,
                v.duration_minutes,
                v.late_after_minutes,
              ])
            ).rows[0].id,
        ),
      );
      return NextResponse.json({ id });
    }
    const id = z.uuid().parse(body.id);
    if (action === "qr") {
      const s = await withDemo((db) =>
        asDemoUser(
          db,
          user.id,
          async (tx) =>
            (
              await tx.query<{
                state: string;
                paused: boolean;
                closes_at: Date;
                qr_version: number;
              }>("select state,paused,closes_at,qr_version from lecture_sessions where id=$1", [id])
            ).rows[0],
        ),
      );
      if (!s || s.state !== "active" || s.paused || new Date(s.closes_at).getTime() <= Date.now())
        throw new Error("SESSION_CLOSED");
      const token = await demoSign({ sid: id, version: s.qr_version }, "check-in", "30s");
      return NextResponse.json({
        url: `${request.headers.get("origin")}/demo/student/check-in?token=${token}`,
        ttl: 30,
      });
    }
    const transition = z.enum(["start", "pause", "resume", "close", "cancel"]).parse(action);
    await withDemo((db) =>
      asDemoUser(db, user.id, async (tx) => {
        await tx.query("select transition_session($1,$2)", [id, transition]);
      }),
    );
    return NextResponse.json({ ok: true });
  } catch (e) {
    return apiError(e instanceof z.ZodError ? new Error("INVALID_INPUT") : e);
  }
}
