import { NextResponse } from "next/server";
import { z } from "zod";
import { identity } from "@/lib/auth/session";
import { serviceClient } from "@/lib/supabase/server";
import { apiError, rateLimit, sameOrigin } from "@/lib/security/http";
import { SUMMARY_MODEL, aggregateForModel, aiConfigured, hashAggregate, writeSummary } from "@/lib/insights/summary";
import type { Insights } from "@/features/insights/insights-view";

const DAILY_LIMIT = 10;

/**
 * Optional AI-written summary of the caller's insights. Only runs when ANTHROPIC_API_KEY is set,
 * sends de-identified aggregates only, and caches by scope, day, input and language.
 */
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    if (!aiConfigured()) return NextResponse.json({ error: "SETUP_REQUIRED" }, { status: 404 });
    const { db, user, profile } = await identity(["doctor", "super_admin", "admin"]);
    const body = z.object({ locale: z.enum(["en", "ar"]) }).parse(await request.json());
    const scope = profile.role === "doctor" ? "doctor" : "platform";
    await rateLimit(`insights-summary:${user.id}`, 6);

    const { data, error } = await db.rpc("attendance_insights");
    if (error) throw new Error("SERVER_ERROR");
    const aggregate = aggregateForModel(data as Insights);
    const inputHash = hashAggregate({ scope, aggregate });
    const day = new Date().toISOString().slice(0, 10);
    const admin = serviceClient();

    // Same numbers already summarised today: reuse (a doctor's cache is their own).
    let cached = admin
      .from("ai_insight_snapshots")
      .select("summary, model")
      .eq("scope", scope)
      .eq("day", day)
      .eq("input_hash", inputHash)
      .eq("locale", body.locale);
    if (scope === "doctor") cached = cached.eq("owner_id", user.id);
    const { data: hit } = await cached.limit(1).maybeSingle();
    if (hit) return NextResponse.json({ ...hit, cached: true });

    const { count } = await admin
      .from("ai_insight_snapshots")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", user.id)
      .eq("day", day);
    if ((count || 0) >= DAILY_LIMIT) throw new Error("RATE_LIMIT");

    const summary = await writeSummary(aggregate, body.locale);
    await admin.from("ai_insight_snapshots").insert({
      scope,
      owner_id: user.id,
      day,
      input_hash: inputHash,
      locale: body.locale,
      summary,
      model: SUMMARY_MODEL,
    });
    return NextResponse.json({ summary, model: SUMMARY_MODEL, cached: false });
  } catch (e) {
    return apiError(e);
  }
}
