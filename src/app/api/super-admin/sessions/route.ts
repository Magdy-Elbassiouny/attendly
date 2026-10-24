import { NextResponse } from "next/server";
import { z } from "zod";
import { identity } from "@/lib/auth/session";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";
import { uuid } from "@/lib/validation/schemas";

export async function GET(request: Request) {
  try {
    sameOrigin(request);
    const { db } = await identity(["super_admin"]);

    // Fetch all active sessions with live check-in counts
    const { data, error } = await db
      .from("lecture_sessions")
      .select(
        `
        id,
        title,
        scheduled_at,
        started_at,
        closes_at,
        state,
        paused,
        duration_minutes,
        late_after_minutes,
        qr_version,
        created_by,
        courses (
          id,
          name,
          code
        ),
        profiles!lecture_sessions_created_by_fkey (
          id,
          full_name,
          email
        )
      `,
      )
      .eq("state", "active")
      .gt("closes_at", new Date().toISOString())
      .order("started_at", { ascending: false });

    if (error) throw new Error(error.message);

    // Get attendance check-ins count and roster count for each active session
    const sessionIds = (data || []).map((s) => s.id);
    const checkInsMap: Record<string, number> = {};
    const rosterMap: Record<string, number> = {};

    if (sessionIds.length > 0) {
      const [recordsRes, rosterRes] = await Promise.all([
        db
          .from("attendance_records")
          .select("session_id")
          .in("session_id", sessionIds),
        db
          .from("session_roster")
          .select("session_id")
          .in("session_id", sessionIds),
      ]);

      if (recordsRes.data) {
        for (const r of recordsRes.data) {
          checkInsMap[r.session_id] = (checkInsMap[r.session_id] || 0) + 1;
        }
      }
      if (rosterRes.data) {
        for (const r of rosterRes.data) {
          rosterMap[r.session_id] = (rosterMap[r.session_id] || 0) + 1;
        }
      }
    }

    const sessions = (data || []).map((s) => ({
      ...s,
      check_ins: checkInsMap[s.id] || 0,
      roster_count: rosterMap[s.id] || 0,
    }));

    return NextResponse.json({ sessions }, {
      headers: { "Cache-Control": "private, no-cache, no-store, max-age=0" },
    });
  } catch (e) {
    return apiError(e);
  }
}

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const { db, user } = await identity(["super_admin"]);
    await rateLimit(`sa:sessions:${user.id}`, 60);

    const body = await request.json();
    const parsed = z
      .object({
        session_id: uuid,
        action: z.enum(["close", "cancel", "pause", "resume", "delete"]),
      })
      .parse(body);

    // Deleting is only allowed for cancelled lectures; the function writes its own audit entry.
    if (parsed.action === "delete") {
      const { error } = await db.rpc("delete_cancelled_session", { p_session: parsed.session_id });
      if (error) throw new Error(error.message);
      return NextResponse.json({ ok: true });
    }

    const { error } = await db.rpc("transition_session", {
      p_session: parsed.session_id,
      p_action: parsed.action,
    });
    if (error) throw new Error(error.message);

    await db.from("audit_logs").insert({
      actor_id: user.id,
      action: `SESSION_${parsed.action.toUpperCase()}`,
      resource: "lecture_sessions",
      resource_id: parsed.session_id,
      details: { action: parsed.action, triggered_by: "super_admin" },
    });

    return NextResponse.json({ ok: true });
  } catch (e) {
    return apiError(e instanceof z.ZodError ? new Error("INVALID_INPUT") : e);
  }
}
