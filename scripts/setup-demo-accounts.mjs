import { mkdir, writeFile, rm } from "node:fs/promises";
import { randomBytes, scryptSync } from "node:crypto";

const accounts = [
  {
    id: "d0c00000-0000-4000-8000-000000000001",
    email: "doctor@attendly.edu",
    password: "Password123!",
    role: "doctor",
    name: "د. أحمد — حساب دكتور تجريبي",
  },
  {
    id: "5e000000-0000-4000-8000-000000000001",
    email: "student@attendly.edu",
    password: "Password123!",
    role: "student",
    name: "علي مصطفى — طالب تجريبي",
  },
  {
    id: "a1000000-0000-4000-8000-000000000001",
    email: "admin@attendly.edu",
    password: "Password123!",
    role: "doctor", // doctors can manage lectures & attendance in demo portal
    name: "المدير العام — إدارة النظام",
  },
  {
    id: "0437f31a-2029-4aa4-b6df-a3e0c24cb24b",
    email: "magdyelbassiouny@std.mans.edu.eg",
    password: "Password123!",
    role: "student",
    name: "مجدي البسيوني",
  },
];

await mkdir(".demo", { recursive: true });

const users = accounts.map((a) => {
  const salt = randomBytes(16).toString("hex");
  return {
    id: a.id,
    email: a.email.toLowerCase(),
    role: a.role,
    name: a.name,
    salt,
    hash: scryptSync(a.password, salt, 64).toString("hex"),
  };
});

await writeFile(
  ".demo/config.json",
  JSON.stringify({ secret: randomBytes(48).toString("hex"), users }, null, 2),
);

// Remove stale PGlite database folder so it re-migrates with all migrations 1-7 on next request
try {
  await rm(".demo/database", { recursive: true, force: true });
} catch {}

console.log("SUCCESS: Demo accounts generated and database reset for fresh migration!");
for (const a of accounts) {
  console.log(`- Role: ${a.role.padEnd(8)} | Email: ${a.email.padEnd(35)} | Password: ${a.password}`);
}
