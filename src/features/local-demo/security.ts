import "server-only";
import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { demoConfig, demoEnabled, type DemoUser } from "./database";
export function demoRequest(request: Request) {
  // Next's internal request URL may use localhost while the browser uses 127.0.0.1.
  // Accept only an explicit loopback Host and require its exact browser origin.
  const url = new URL(`http://${request.headers.get("host") || ""}`);
  if (!demoEnabled() || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    throw new Error("FORBIDDEN");
  if (request.method !== "GET" && request.headers.get("origin") !== url.origin)
    throw new Error("FORBIDDEN");
}
export async function demoSign(payload: Record<string, unknown>, audience: string, ttl: string) {
  const cfg = await demoConfig();
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer("attendly-local-demo")
    .setAudience(audience)
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime(ttl)
    .sign(new TextEncoder().encode(cfg.secret));
}
export async function demoVerify(token: string, audience: string) {
  const cfg = await demoConfig();
  const { payload } = await jwtVerify(token, new TextEncoder().encode(cfg.secret), {
    algorithms: ["HS256"],
    issuer: "attendly-local-demo",
    audience,
  });
  return payload;
}
export async function demoIdentity(): Promise<DemoUser> {
  try {
    const token = (await cookies()).get("attendly_demo")?.value;
    if (!token) throw new Error();
    const payload = await demoVerify(token, "session");
    const cfg = await demoConfig(),
      user = cfg.users.find((u) => u.id === payload.sub);
    if (!user) throw new Error();
    return user;
  } catch {
    throw new Error("UNAUTHENTICATED");
  }
}
export function passwordMatches(password: string, user: DemoUser) {
  return timingSafeEqual(scryptSync(password, user.salt, 64), Buffer.from(user.hash, "hex"));
}
