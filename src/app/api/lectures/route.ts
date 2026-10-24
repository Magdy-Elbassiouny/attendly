import { NextResponse } from "next/server";
import { identity } from "@/lib/auth/session";
import { lectureSchema, lectureWeekSchema } from "@/lib/validation/schemas";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const { db, user, profile } = await identity(["doctor", "assistant", "admin"]);
    // Teaching assistants only ever create sections (the database enforces it too).
    const kindFor = (kind: "lecture" | "section") => (profile.role === "assistant" ? "section" : kind);
    await rateLimit(`lecture:${user.id}`);
    const body = await request.json();
    if (Array.isArray(body?.slots)) {
      const week = lectureWeekSchema.safeParse(body);
      if (!week.success) throw new Error("INVALID_INPUT");
      const w = week.data;
      const { data, error } = await db.rpc("create_lecture_week", {
        p_course: w.course_id,
        p_week: w.week_number,
        p_titles: w.slots.map((s) => s.title),
        p_slots: w.slots.map((s) => s.scheduled_at),
        p_duration: w.duration_minutes,
        p_late: w.late_after_minutes,
        p_room: w.room || null,
        p_description: w.description || null,
        p_kind: kindFor(w.kind),
      });
      if (error) throw new Error(error.message);
      const ids = (data || []) as string[];
      return NextResponse.json({ id: ids[0], ids });
    }
    const parsed = lectureSchema.safeParse(body);
    if (!parsed.success) throw new Error("INVALID_INPUT");
    const v = parsed.data;
    const { data, error } = await db.rpc("create_lecture", {
      p_course: v.course_id,
      p_title: v.title,
      p_scheduled: v.scheduled_at,
      p_duration: v.duration_minutes,
      p_late: v.late_after_minutes,
      p_kind: kindFor(v.kind),
    });
    if (error) throw new Error(error.message);
    return NextResponse.json({ id: data });
  } catch (e) {
    return apiError(e);
  }
}
