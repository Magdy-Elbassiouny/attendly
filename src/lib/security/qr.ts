import { SignJWT, jwtVerify } from "jose";
import { randomUUID } from "node:crypto";
function key() {
  const secret = process.env.QR_SIGNING_SECRET;
  if (!secret || secret.length < 32) throw new Error("SETUP_REQUIRED");
  return new TextEncoder().encode(secret);
}
export async function issueToken(sessionId: string, version: number, ttl = 30) {
  return new SignJWT({ sid: sessionId, version })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer("attendly")
    .setAudience("check-in")
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime(`${ttl}s`)
    .sign(key());
}
export async function verifyToken(token: string) {
  try {
    const { payload } = await jwtVerify(token, key(), {
      algorithms: ["HS256"],
      issuer: "attendly",
      audience: "check-in",
    });
    if (typeof payload.sid !== "string" || typeof payload.version !== "number" || !payload.exp)
      throw new Error();
    return {
      sessionId: payload.sid,
      version: payload.version,
      expiresAt: new Date(payload.exp * 1000).toISOString(),
    };
  } catch {
    throw new Error("INVALID_QR");
  }
}
