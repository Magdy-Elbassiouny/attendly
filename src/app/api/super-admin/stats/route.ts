import { NextResponse } from "next/server";
import { identity } from "@/lib/auth/session";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";

export async function GET(request: Request) {
  try {
    sameOrigin(request);
    const { db, user } = await identity(["super_admin"]);
    await rateLimit(`sa:stats:${user.id}`, 60);

    const url = new URL(request.url);
    const days = Math.max(1, Math.min(365, parseInt(url.searchParams.get("days") || "30", 10)));

    const { data, error } = await db.rpc("super_admin_stats", { p_days: days });
    if (error) throw new Error(error.message);

    return NextResponse.json(data, {
      headers: { "Cache-Control": "private, no-cache, no-store, max-age=0" },
    });
  } catch (e) {
    return apiError(e);
  }
}
