import { loadEnvFile } from "node:process";
import { existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

if (existsSync(".env.local")) loadEnvFile(".env.local");

const required = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
];

const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  console.error(`Error: Missing required environment variables in .env.local: ${missing.join(", ")}`);
  process.exit(1);
}

const email = process.argv[2];
const password = process.argv[3] || `SuperAdmin-${randomBytes(12).toString("base64url")}!`;
const fullName = process.argv[4] || "System Super Administrator";

if (!email || !email.includes("@")) {
  console.log(`
Usage:
  node scripts/create-super-admin.mjs <email> [password] [fullName]

Example:
  node scripts/create-super-admin.mjs admin@univ.edu.eg "StrongPass123!" "Dr. Super Admin"
`);
  process.exit(1);
}

const service = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  {
    auth: { persistSession: false, autoRefreshToken: false },
  },
);

async function main() {
  console.log(`\n==> Provisioning Super Admin: ${email}`);

  // 1. Check if user already exists
  const { data: usersData, error: listError } = await service.auth.admin.listUsers();
  if (listError) {
    console.error("Failed to list users:", listError.message);
    process.exit(1);
  }

  let user = usersData.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());

  if (!user) {
    console.log("Creating new user in Supabase Auth...");
    const { data: created, error: createError } = await service.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        university_id: `SA-${randomBytes(4).toString("hex").toUpperCase()}`,
      },
    });

    if (createError) {
      console.error("Failed to create user:", createError.message);
      process.exit(1);
    }
    user = created.user;
    console.log(`Created user with ID: ${user.id}`);
    console.log(`Generated Password: ${password}`);
  } else {
    console.log(`User already exists with ID: ${user.id}`);
    // Confirm email if not confirmed
    if (!user.email_confirmed_at) {
      console.log("Confirming email address...");
      await service.auth.admin.updateUserById(user.id, { email_confirm: true });
    }
  }

  // 2. Assign super_admin role in public.profiles
  const { error: profileError } = await service
    .from("profiles")
    .update({
      role: "super_admin",
      is_active: true,
      full_name: fullName,
    })
    .eq("id", user.id);

  if (profileError) {
    console.error("Failed to update profile to super_admin:", profileError.message);
    process.exit(1);
  }

  // 3. Remove from student_profiles if present
  await service.from("student_profiles").delete().eq("id", user.id);

  // 4. Record audit log
  await service.from("audit_logs").insert({
    actor_id: user.id,
    action: "role_changed",
    resource: "profiles",
    resource_id: user.id,
    details: {
      new_role: "super_admin",
      provisioned_by: "cli_bootstrap_script",
      timestamp: new Date().toISOString(),
    },
  });

  console.log(`
============================================================
SUCCESS: Super Admin Account Configured
============================================================
User ID:   ${user.id}
Email:     ${email}
Role:      super_admin
Status:    Active
Dashboard: /super-admin/dashboard
============================================================
`);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
