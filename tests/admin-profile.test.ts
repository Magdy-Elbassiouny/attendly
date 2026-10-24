import { beforeAll, afterAll, describe, it, expect } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDatabase, actor } from "./helpers/pglite";

// Super-admin profile edits go through admin_update_profile: they persist, fail loudly, and are audited.
let db: PGlite;
let as: ReturnType<typeof actor>;
const u: Record<string, string> = {};
const profile = async (k: string) =>
  (await db.query<Record<string, string | null>>("select full_name, university_id, phone from profiles where id=$1", [u[k]])).rows[0];

beforeAll(async () => {
  db = await migratedDatabase();
  as = actor(db);
  await db.query("update system_settings set allowed_email_domains=$1", [["t.edu"]]);
  for (const [k, uid] of [["admin", null], ["doc", null], ["stu", null], ["other", "S-1"]] as const) {
    u[k] = crypto.randomUUID();
    await db.query("insert into auth.users values($1,$2,$3,now())", [u[k], `${k}@t.edu`, JSON.stringify({ full_name: `${k} name`, phone: "01012345678", ...(uid ? { university_id: uid } : {}) })]);
  }
  await db.query("update profiles set role='super_admin' where id=$1", [u.admin]);
  await db.query("update profiles set role='doctor' where id=$1", [u.doc]);
}, 60_000);
afterAll(async () => db?.close());

describe("admin profile edits", () => {
  it("saves a student's university ID and leaves fields that weren't sent", async () => {
    const r = await as(u.admin, "select admin_update_profile($1,$2)", [u.stu, JSON.stringify({ full_name: "Stu Dent", university_id: "80896170" })]);
    expect(r.ok).toBe(true);
    expect(await profile("stu")).toEqual({ full_name: "Stu Dent", university_id: "80896170", phone: "01012345678" });
    const audit = await db.query("select 1 from audit_logs where action='PROFILE_UPDATED' and resource_id=$1", [u.stu]);
    expect(audit.rows).toHaveLength(1);
  });
  it("refuses a university ID that belongs to someone else", async () => {
    const r = await as(u.admin, "select admin_update_profile($1,$2)", [u.stu, JSON.stringify({ university_id: "S-1" })]);
    expect(r.err).toContain("UNIVERSITY_ID_TAKEN");
    expect((await profile("stu")).university_id).toBe("80896170");
  });
  it("refuses an invalid mobile number instead of pretending to save", async () => {
    const r = await as(u.admin, "select admin_update_profile($1,$2)", [u.doc, JSON.stringify({ phone: "12" })]);
    expect(r.err).toContain("INVALID_INPUT");
  });
  it("is for super admins only", async () => {
    const r = await as(u.doc, "select admin_update_profile($1,$2)", [u.stu, JSON.stringify({ full_name: "Hacked" })]);
    expect(r.err).toContain("FORBIDDEN");
    expect((await profile("stu")).full_name).toBe("Stu Dent");
  });
});
