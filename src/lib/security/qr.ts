import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Compact signed token, kept short so the QR code has few, large modules and scans from the
// back of a lecture hall: "q1.<payload>.<mac>", where payload is 30 bytes
// (session uuid 16, version 4, expiry seconds 4, nonce 6) and mac is a 128-bit HMAC-SHA256.
const PREFIX = "q1";
const MAC_BYTES = 16;

function key() {
  const secret = process.env.QR_SIGNING_SECRET;
  if (!secret || secret.length < 32) throw new Error("SETUP_REQUIRED");
  return secret;
}

function mac(body: string) {
  return createHmac("sha256", key()).update(`${PREFIX}.${body}`).digest().subarray(0, MAC_BYTES);
}

export async function issueToken(sessionId: string, version: number, ttl = 30) {
  const payload = Buffer.alloc(30);
  Buffer.from(sessionId.replace(/-/g, ""), "hex").copy(payload, 0);
  payload.writeUInt32BE(version >>> 0, 16);
  payload.writeUInt32BE(Math.floor(Date.now() / 1000) + ttl, 20);
  randomBytes(6).copy(payload, 24);
  const body = payload.toString("base64url");
  return `${PREFIX}.${body}.${mac(body).toString("base64url")}`;
}

export async function verifyToken(token: string) {
  key(); // a missing secret is a setup problem, not a bad code
  try {
    const [prefix, body, sig] = token.split(".");
    if (prefix !== PREFIX || !body || !sig) throw new Error();
    const expected = mac(body);
    const given = Buffer.from(sig, "base64url");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new Error();
    const payload = Buffer.from(body, "base64url");
    if (payload.length !== 30) throw new Error();
    const exp = payload.readUInt32BE(20);
    if (exp * 1000 <= Date.now()) throw new Error();
    const hex = payload.subarray(0, 16).toString("hex");
    return {
      sessionId: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`,
      version: payload.readUInt32BE(16),
      expiresAt: new Date(exp * 1000).toISOString(),
    };
  } catch {
    throw new Error("INVALID_QR");
  }
}

// Confirm ticket: issued by the preview step only after a valid QR code, bound to the signed-in
// student and the exact session version. It lets "Confirm" succeed for CONFIRM_GRACE seconds after
// the code itself expired (slow reading, crowded network), without making old codes usable:
// a forwarded ticket is useless to anyone else, and an expired code never gets a ticket.
const TICKET = "c1";
export const CONFIRM_GRACE = 60;

function ticketMac(body: string) {
  return createHmac("sha256", key()).update(`${TICKET}.${body}`).digest().subarray(0, MAC_BYTES);
}
const uuidBytes = (id: string) => Buffer.from(id.replace(/-/g, ""), "hex");
const uuidString = (b: Buffer) => {
  const hex = b.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

export function issueConfirmTicket(studentId: string, qr: { sessionId: string; version: number; expiresAt: string }) {
  const payload = Buffer.alloc(40);
  uuidBytes(qr.sessionId).copy(payload, 0);
  payload.writeUInt32BE(qr.version >>> 0, 16);
  payload.writeUInt32BE(Math.floor(new Date(qr.expiresAt).getTime() / 1000) + CONFIRM_GRACE, 20);
  uuidBytes(studentId).copy(payload, 24);
  const body = payload.toString("base64url");
  return `${TICKET}.${body}.${ticketMac(body).toString("base64url")}`;
}

export function verifyConfirmTicket(ticket: string, studentId: string) {
  key();
  try {
    const [prefix, body, sig] = ticket.split(".");
    if (prefix !== TICKET || !body || !sig) throw new Error();
    const expected = ticketMac(body);
    const given = Buffer.from(sig, "base64url");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new Error();
    const payload = Buffer.from(body, "base64url");
    if (payload.length !== 40) throw new Error();
    if (uuidString(payload.subarray(24, 40)) !== studentId) throw new Error();
    const exp = payload.readUInt32BE(20);
    if (exp * 1000 <= Date.now()) throw new Error();
    return {
      sessionId: uuidString(payload.subarray(0, 16)),
      version: payload.readUInt32BE(16),
      expiresAt: new Date(exp * 1000).toISOString(),
    };
  } catch {
    throw new Error("INVALID_QR");
  }
}
