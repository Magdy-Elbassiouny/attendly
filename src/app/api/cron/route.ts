import { NextResponse } from "next/server";
import { serviceClient } from "@/lib/supabase/server";
export async function GET(request: Request) {
  if (
    !process.env.CRON_SECRET ||
    request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`
  )
    return new Response(null, { status: 401 });
  const { data, error } = await serviceClient().rpc("close_expired_sessions");
  return NextResponse.json(error ? { error: "SERVER_ERROR" } : { closed: data }, {
    status: error ? 500 : 200,
  });
}
