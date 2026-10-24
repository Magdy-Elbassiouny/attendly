import { NextResponse } from "next/server";
import { serviceClient } from "@/lib/supabase/server";
import { processEmailDeliveries } from "@/lib/notifications/email";
export async function GET(request: Request) {
  if (
    !process.env.CRON_SECRET ||
    request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`
  )
    return new Response(null, { status: 401 });
  const db = serviceClient();
  const { data, error } = await db.rpc("close_expired_sessions");
  // Housekeeping and notifications; failures here don't fail the job.
  await db.rpc("prune_security_events").then(
    () => {},
    () => {},
  );
  // Reminders normally run every 5 minutes via pg_cron in the database; this is a fallback.
  const reminders = await db.rpc("send_lecture_reminders").then(
    (r) => r.data ?? 0,
    () => 0,
  );
  const { data: settings } = await db.from("system_settings").select("timezone").single();
  const email = await processEmailDeliveries(db, settings?.timezone || "Africa/Cairo").catch(() => null);
  return NextResponse.json(error ? { error: "SERVER_ERROR" } : { closed: data, reminders, email }, {
    status: error ? 500 : 200,
  });
}
