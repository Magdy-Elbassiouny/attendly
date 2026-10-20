import { NextResponse } from "next/server";
import { z } from "zod";
import { identity } from "@/lib/auth/session";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";
import { adminSchemas } from "@/lib/validation/schemas";

export async function GET(request: Request) {
  try {
    sameOrigin(request);
    const { db } = await identity(["super_admin"]);

    const { data, error } = await db.from("system_settings").select("*").eq("id", true).single();
    if (error) throw new Error(error.message);

    return NextResponse.json(data);
  } catch (e) {
    return apiError(e);
  }
}

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const { db, user } = await identity(["super_admin"]);
    await rateLimit(`sa:settings:${user.id}`, 30);

    const body = await request.json();
    const validated = adminSchemas.system_settings.parse(body);

    const { data: oldSettings } = await db
      .from("system_settings")
      .select("*")
      .eq("id", true)
      .single();

    const { error } = await db.from("system_settings").update(validated).eq("id", true);
    if (error) throw new Error("INVALID_INPUT");

    await db.from("audit_logs").insert({
      actor_id: user.id,
      action: "SETTINGS_UPDATED",
      resource: "system_settings",
      resource_id: "true",
      details: { old: oldSettings, updated: validated },
    });

    return NextResponse.json({ ok: true });
  } catch (e) {
    return apiError(e instanceof z.ZodError ? new Error("INVALID_INPUT") : e);
  }
}
