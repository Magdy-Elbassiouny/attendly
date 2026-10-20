import { NextResponse } from "next/server";
import { z } from "zod";
import { identity } from "@/lib/auth/session";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";
import { issueToken } from "@/lib/security/qr";
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    sameOrigin(request);
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) throw new Error("INVALID_INPUT");
    const { db, user } = await identity(["doctor", "admin"]);
    await rateLimit(`session:${user.id}`, 60);
    const parsed = z
      .object({ action: z.enum(["start", "pause", "resume", "close", "cancel", "qr"]) })
      .safeParse(await request.json());
    if (!parsed.success) throw new Error("INVALID_INPUT");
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
