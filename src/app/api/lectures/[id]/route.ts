import { NextResponse } from "next/server";
import { z } from "zod";
import { identity } from "@/lib/auth/session";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";
import { issueToken } from "@/lib/security/qr";
import { lectureUpdateSchema } from "@/lib/validation/schemas";
import { zoned } from "@/lib/schedule";
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    sameOrigin(request);
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) throw new Error("INVALID_INPUT");
    const { db, user } = await identity(["doctor", "assistant", "admin"]);
    await rateLimit(`session:${user.id}`, 60);
    const body = await request.json();
    const parsed = z
      .object({ action: z.enum(["start", "pause", "resume", "close", "cancel", "qr", "update", "cancel_following"]) })
      .safeParse(body);
    if (!parsed.success) throw new Error("INVALID_INPUT");
    if (parsed.data.action === "update" || parsed.data.action === "cancel_following") {
      const { data: s } = await db
        .from("lecture_sessions")
        .select("id, series_id, occurrence_date, state")
        .eq("id", id)
        .single();
      if (!s) throw new Error("FORBIDDEN");
      if (parsed.data.action === "cancel_following") {
        if (!s.series_id || !s.occurrence_date) throw new Error("INVALID_INPUT");
        const { data, error } = await db.rpc("cancel_series_from", { p_series: s.series_id, p_from: s.occurrence_date });
        if (error) throw new Error(error.message);
        return NextResponse.json({ ok: true, cancelled: data });
      }
      const v = lectureUpdateSchema.safeParse(body);
      if (!v.success) throw new Error("INVALID_INPUT");
      const u = v.data;
      if (u.scope === "following" && s.series_id && s.occurrence_date) {
        // The series keeps its days; the new local start time applies from this lecture on.
        const { data: settings } = await db.from("system_settings").select("timezone").single();
        const { error } = await db.rpc("update_series_from", {
          p_series: s.series_id,
          p_from: s.occurrence_date,
          p_title: u.title,
          p_start: zoned(u.scheduled_at, settings?.timezone || "Africa/Cairo").time,
          p_duration: u.duration_minutes,
          p_late: u.late_after_minutes,
          p_room: u.room || null,
          p_description: u.description || null,
        });
        if (error) throw new Error(error.message);
        return NextResponse.json({ ok: true });
      }
      const { error } = await db.rpc("update_lecture", {
        p_session: id,
        p_title: u.title,
        p_scheduled: u.scheduled_at,
        p_duration: u.duration_minutes,
        p_late: u.late_after_minutes,
        p_room: u.room || null,
        p_description: u.description || null,
      });
      if (error) throw new Error(error.message);
      return NextResponse.json({ ok: true });
    }
    if (parsed.data.action === "qr") {
      const { data: s } = await db.from("lecture_sessions").select("*").eq("id", id).single();
      if (!s) throw new Error("FORBIDDEN");
      // Database read is RLS-scoped; role is checked above.
      if (s.state !== "active" || s.paused || new Date(s.closes_at).getTime() <= Date.now())
        throw new Error("SESSION_CLOSED");
      const { data: settings } = await db.from("system_settings").select("qr_ttl_seconds").single();
      const ttl = settings?.qr_ttl_seconds || 30;
      const token = await issueToken(id, s.qr_version, ttl);
      return NextResponse.json(
        { url: `${process.env.APP_URL}/attendance/check-in?token=${token}`, ttl },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    const { error } = await db.rpc("transition_session", {
      p_session: id,
      p_action: parsed.data.action,
    });
    if (error) throw new Error(error.message);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
