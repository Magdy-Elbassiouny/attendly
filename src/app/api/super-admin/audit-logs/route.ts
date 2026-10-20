import { NextResponse } from "next/server";
import { identity } from "@/lib/auth/session";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";

export async function GET(request: Request) {
  try {
    sameOrigin(request);
    const { db, user } = await identity(["super_admin"]);
    await rateLimit(`sa:audit:${user.id}`, 60);

    const url = new URL(request.url);
    const page = Math.max(0, parseInt(url.searchParams.get("page") || "0", 10));
    const pageSize = 25;
    const actionFilter = url.searchParams.get("action");
    const resourceFilter = url.searchParams.get("resource");
    const searchFilter = url.searchParams.get("search");

    let query = db
      .from("audit_logs")
      .select(
        `
        id,
        actor_id,
        action,
        resource,
        resource_id,
        details,
        created_at,
        profiles!audit_logs_actor_id_fkey (
          full_name,
          email,
          role
        )
      `,
        { count: "exact" },
      )
      .order("created_at", { ascending: false });

    if (actionFilter) query = query.eq("action", actionFilter);
    if (resourceFilter) query = query.eq("resource", resourceFilter);
    if (searchFilter) {
      query = query.or(
        `action.ilike.%${searchFilter}%,resource.ilike.%${searchFilter}%,resource_id.ilike.%${searchFilter}%`,
      );
    }

    const { data, count, error } = await query.range(page * pageSize, page * pageSize + pageSize - 1);
    if (error) throw new Error(error.message);

    return NextResponse.json(
      { logs: data || [], count: count || 0, page, pageSize },
      { headers: { "Cache-Control": "private, no-cache, no-store, max-age=0" } },
    );
  } catch (e) {
    return apiError(e);
  }
}
