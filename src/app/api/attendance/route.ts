import { NextResponse } from "next/server";
import { z } from "zod";
import { identity } from "@/lib/auth/session";
import { serviceClient } from "@/lib/supabase/server";
import { verifyToken } from "@/lib/security/qr";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";
import { deviceIdentity } from "@/lib/security/device";
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const { user } = await identity(["student"]);
    await rateLimit(`attendance:${user.id}`);
    const parsed = z
      .object({ token: z.string().min(20).max(2048), preview: z.boolean().default(false) })
      .safeParse(await request.json());
    if (!parsed.success) throw new Error("INVALID_QR");
    const qr = await verifyToken(parsed.data.token);
    const device = await deviceIdentity(request.headers.get("user-agent"));
    const { data, error } = await serviceClient().rpc("check_in", {
      p_student: user.id,
      p_session: qr.sessionId,
      p_version: qr.version,
      p_expires: qr.expiresAt,
      p_preview: parsed.data.preview,
      p_device: device.hash,
      p_device_label: device.label,
    });
    if (error) throw new Error(error.message);
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return apiError(e);
  }
}
