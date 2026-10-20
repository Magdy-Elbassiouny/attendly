import { mkdir, readFile, writeFile } from "node:fs/promises";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
let input = "";
for await (const chunk of process.stdin) input += chunk;
const accounts = JSON.parse(input);
if (
  !Array.isArray(accounts) ||
  accounts.length !== 2 ||
  !accounts.some((a) => a.role === "doctor") ||
  !accounts.some((a) => a.role === "student")
)
  throw new Error("Doctor and student accounts are required.");
await mkdir(".demo", { recursive: true });
let old;
try {
  old = JSON.parse(await readFile(".demo/config.json", "utf8"));
} catch (e) {
  if (e.code !== "ENOENT") throw e;
}
if (old) throw new Error("Local demo already exists; existing passwords were not changed.");
const users = accounts.map((a) => {
  if (
    typeof a.email !== "string" ||
    !a.email.includes("@") ||
    typeof a.password !== "string" ||
    a.password.length < 8
  )
    throw new Error("Invalid demo credentials");
  const salt = randomBytes(16).toString("hex");
  return {
    id: randomUUID(),
    email: a.email.toLowerCase(),
    role: a.role,
    name: a.role === "doctor" ? "د. جالا — حساب تجريبي" : "طالب — حساب تجريبي",
    salt,
    hash: scryptSync(a.password, salt, 64).toString("hex"),
  };
});
await writeFile(
  ".demo/config.json",
  JSON.stringify({ secret: randomBytes(48).toString("hex"), users }, null, 2),
  { flag: "wx" },
);
let env = "";
try {
  env = await readFile(".env.local", "utf8");
} catch (e) {
  if (e.code !== "ENOENT") throw e;
}
if (/^ENABLE_LOCAL_DEMO=/m.test(env))
  env = env.replace(/^ENABLE_LOCAL_DEMO=.*$/m, "ENABLE_LOCAL_DEMO=true");
else env += "\nENABLE_LOCAL_DEMO=true\n";
await writeFile(".env.local", env);
console.log("Local demo configured. Passwords stored as salted scrypt hashes only.");
console.log(users.map((u) => `${u.role}: ${u.email}`).join("\n"));
