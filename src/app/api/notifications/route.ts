import { NextResponse } from "next/server";
import { z } from "zod";
import { identity } from "@/lib/auth/session";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";

const noStore = { headers: { "Cache-Control": "no-store" } };

/** The signed-in user's latest notifications and unread count (RLS: own rows only). */
export async function GET(request: Request) {
  try {
    const { db } = await identity();
    const limit = Math.min(100, Math.max(1, Number(new URL(request.url).searchParams.get("limit")) || 30));
    const [list, unread, prefs] = await Promise.all([
      db.from("notifications").select("id, kind, params, link, created_at, read_at").order("created_at", { ascending: false }).limit(limit),
      db.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
      db.from("notification_preferences").select("lecture_reminders, lecture_changes, attendance_updates, email").maybeSingle(),
    ]);
    if (list.error) throw new Error("SERVER_ERROR");
    return NextResponse.json(
      {
        items: list.data || [],
        unread: unread.count || 0,
        preferences: prefs.data || { lecture_reminders: true, lecture_changes: true, attendance_updates: true, email: false },
        emailAvailable: !!process.env.RESEND_API_KEY && !!process.env.NOTIFICATIONS_FROM,
      },
      noStore,
    );
  } catch (e) {
    return apiError(e);
  }
}

/** Mark read (some or all) and update preferences; the database functions act on the caller only. */
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const { db, user } = await identity();
    await rateLimit(`notifications:${user.id}`, 60);
    const body = await request.json();
    const action = z.enum(["read", "read_all", "preferences"]).parse(body.action);
    if (action === "preferences") {
      const p = z
        .object({ lecture_reminders: z.boolean(), lecture_changes: z.boolean(), attendance_updates: z.boolean(), email: z.boolean() })
        .parse(body);
      const { error } = await db.rpc("set_notification_preferences", {
        p_reminders: p.lecture_reminders,
        p_changes: p.lecture_changes,
        p_attendance: p.attendance_updates,
        p_email: p.email,
      });
      if (error) throw new Error(error.message);
      return NextResponse.json({ ok: true }, noStore);
    }
    const ids = action === "read" ? z.array(z.number().int().positive()).min(1).max(200).parse(body.ids) : null;
    const { data, error } = await db.rpc("mark_notifications_read", { p_ids: ids });
    if (error) throw new Error(error.message);
    return NextResponse.json({ ok: true, marked: data }, noStore);
  } catch (e) {
    return apiError(e instanceof z.ZodError ? new Error("INVALID_INPUT") : e);
  }
}
