import { notFound, redirect } from "next/navigation";
import { demoEnabled } from "@/features/local-demo/database";
import { demoIdentity } from "@/features/local-demo/security";
import { DemoPortal } from "@/features/local-demo/portal";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ path: string[] }>;
  searchParams: Promise<{ token?: string }>;
}) {
  if (!demoEnabled()) notFound();
  const { path } = await params,
    { token = "" } = await searchParams;
  if (
    !["doctor", "student"].includes(path[0]) ||
    ![
      "dashboard",
      "courses",
      "lectures",
      "attendance",
      "reports",
      "scan",
      "check-in",
      "settings",
    ].includes(path[1])
  )
    notFound();
  let user;
  try {
    user = await demoIdentity();
  } catch {
    redirect(
      `/demo?next=${encodeURIComponent(`/demo/${path.join("/")}${token ? `?token=${token}` : ""}`)}`,
    );
  }
  if (user.role !== path[0]) redirect(`/demo/${user.role}/dashboard`);
  return (
    <DemoPortal
      role={user.role}
      section={path[1]}
      id={path[2]}
      qr={path[3] === "qr"}
      token={token}
    />
  );
}
