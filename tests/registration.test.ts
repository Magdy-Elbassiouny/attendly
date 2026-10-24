import { beforeAll, afterAll, describe, it, expect } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDatabase } from "./helpers/pglite";

// Closing student registration must not block the staff accounts a super admin creates.
let db: PGlite;
const meta = JSON.stringify({ full_name: "Staff Member", phone: "01012345678" });
const addUser = (email: string, app: Record<string, unknown> | null) =>
  db.query("insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at,raw_app_meta_data) values($1,$2,$3,now(),$4)", [
    crypto.randomUUID(),
    email,
    meta,
    app ? JSON.stringify(app) : null,
  ]);

beforeAll(async () => {
  db = await migratedDatabase();
  await db.query("update system_settings set allowed_email_domains=$1, registration_enabled=false", [["uni.edu"]]);
}, 60_000);
afterAll(async () => db?.close());

describe("registration switch", () => {
  it("blocks self sign-up while closed", async () => {
    await expect(addUser("student@uni.edu", null)).rejects.toThrow("REGISTRATION_DISABLED");
    await expect(addUser("student2@uni.edu", { admin_created: false })).rejects.toThrow("REGISTRATION_DISABLED");
  });
  it("lets admin-created staff accounts through", async () => {
    await addUser("dr_hanan.amer@uni.edu", { admin_created: true });
    const r = await db.query<{ n: number }>("select count(*)::int n from profiles where email='dr_hanan.amer@uni.edu'");
    expect(r.rows[0].n).toBe(1);
  });
  it("still enforces the university email domain", async () => {
    await expect(addUser("someone@gmail.com", { admin_created: true })).rejects.toThrow("INVALID_INPUT");
  });
});
