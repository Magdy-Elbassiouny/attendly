// Load test: N students check in to the same running lecture at the same moment.
// Run ONLY against an isolated test project, never production:
//
//   LOAD_SUPABASE_URL=https://<test-ref>.supabase.co \
//   LOAD_SERVICE_ROLE_KEY=<test service role key> \
//   LOAD_SESSION_ID=<uuid of an ACTIVE lecture> \
//   LOAD_STUDENTS=students.txt \        # one enrolled, confirmed test student uuid per line
//   node scripts/load-check-in.mjs
//
// It calls the same check_in database function the app uses (all requests fired together, then
// once more to prove duplicates are refused), and prints result counts and latency percentiles.
// Device binding is skipped (no device hash) so test students don't get bound to one machine.
import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";

const { LOAD_SUPABASE_URL: url, LOAD_SERVICE_ROLE_KEY: key, LOAD_SESSION_ID: session, LOAD_STUDENTS: file } = process.env;
if (!url || !key || !session || !file) {
  console.error("Set LOAD_SUPABASE_URL, LOAD_SERVICE_ROLE_KEY, LOAD_SESSION_ID and LOAD_STUDENTS.");
  process.exit(1);
}
if (/attendx-pied|afbdjlmrezikoxjnphkx/.test(url)) {
  console.error("Refusing to run against the production project.");
  process.exit(1);
}

const students = (await readFile(file, "utf8")).split(/\s+/).filter(Boolean);
const db = createClient(url, key, { auth: { persistSession: false } });
const { data: s, error } = await db.from("lecture_sessions").select("state, qr_version, closes_at").eq("id", session).single();
if (error || !s || s.state !== "active") {
  console.error("The lecture must exist and be running.", error?.message || s?.state);
  process.exit(1);
}
const expires = new Date(Date.now() + 60_000).toISOString();

async function round(label) {
  const started = Date.now();
  const results = await Promise.all(
    students.map(async (student) => {
      const t0 = performance.now();
      const { error: e } = await db.rpc("check_in", {
        p_student: student,
        p_session: session,
        p_version: s.qr_version,
        p_expires: expires,
        p_preview: false,
        p_device: null,
        p_device_label: null,
      });
      return { code: e ? e.message.match(/[A-Z_]{5,}/)?.[0] || e.message : "OK", ms: performance.now() - t0 };
    }),
  );
  const ms = results.map((r) => r.ms).sort((a, b) => a - b);
  const pct = (p) => Math.round(ms[Math.min(ms.length - 1, Math.floor((p / 100) * ms.length))]);
  const counts = results.reduce((acc, r) => ({ ...acc, [r.code]: (acc[r.code] || 0) + 1 }), {});
  console.log(`${label}: ${students.length} requests in ${Date.now() - started} ms`, counts, `p50 ${pct(50)} ms · p95 ${pct(95)} ms · max ${pct(100)} ms`);
}

await round("Simultaneous check-ins");
await round("Same students again (expect ALREADY_RECORDED)");
const { count } = await db.from("attendance_records").select("id", { count: "exact", head: true }).eq("session_id", session);
console.log(`Attendance rows for the lecture: ${count} (expected ${students.length})`);
