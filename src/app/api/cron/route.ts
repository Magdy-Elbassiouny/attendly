import { NextResponse } from "next/server";
import { serviceClient } from "@/lib/supabase/server";
export async function GET(request: Request) {
  if (
    !process.env.CRON_SECRET ||
    request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`
  )
    return new Response(null, { status: 401 });
  const db = serviceClient();
  const { data, error } = await db.rpc("close_expired_sessions");
  // Housekeeping; failures here don't fail the job.
  await db.rpc("prune_security_events").then(
    () => {},
    () => {},
  );
  return NextResponse.json(error ? { error: "SERVER_ERROR" } : { closed: data }, {
    status: error ? 500 : 200,
  });
}
