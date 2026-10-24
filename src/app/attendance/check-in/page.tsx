import { identity, redirectForAuthError } from "@/lib/auth/session";
import { CheckIn } from "@/features/attendance/check-in";
import { Brand } from "@/components/brand";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token = "" } = await searchParams;
  try {
    await identity(["student"]);
  } catch (e) {
    redirectForAuthError(e, `/login?next=${encodeURIComponent(`/attendance/check-in?token=${token}`)}`);
  }
  return (
    <main className="center-page">
      <Brand href="/student/dashboard" />
      <CheckIn token={token} />
    </main>
  );
}
