import { NextResponse } from "next/server";
import { z } from "zod";
import { identity } from "@/lib/auth/session";
import { serviceClient } from "@/lib/supabase/server";
import { deviceIdentity } from "@/lib/security/device";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";

/** A student on a new device asks the administration to move their account to it. */
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const { user } = await identity(["student"]);
    await rateLimit(`device-request:${user.id}`, 5);
    const parsed = z
      .object({ reason: z.string().trim().max(500).optional() })
      .safeParse(await request.json());
    if (!parsed.success) throw new Error("INVALID_INPUT");
    const device = await deviceIdentity(request.headers.get("user-agent"));
    const { error } = await serviceClient().rpc("request_device_change", {
      p_student: user.id,
      p_device: device.hash,
      p_label: device.label,
      p_reason: parsed.data.reason || null,
    });
    if (error) throw new Error(error.message);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return apiError(e);
  }
}
