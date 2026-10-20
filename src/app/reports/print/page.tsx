import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { identity } from "@/lib/auth/session";
import { reportData } from "@/features/reports/data";
import { en, ar } from "@/i18n/messages";
import { PrintButton } from "@/components/print-button";
import type { Status } from "@/types/domain";
export const dynamic = "force-dynamic";
export default async function PrintPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  try {
    await identity();
  } catch {
    redirect("/login");
  }
  const locale = (await cookies()).get("locale")?.value === "ar" ? "ar" : "en",
    t = locale === "ar" ? ar : en;
  const query = new URLSearchParams(
    Object.entries(await searchParams).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
  query.delete("page");
  const result = await reportData(query, true);
  if (result.count > 1000)
    return (
      <main className="center-page">
        <p className="card">{t.errors.EXPORT_TOO_LARGE}</p>
      </main>
    );
  return (
    <main className="app-content stack-sm">
      <div className="row between">
        <h1>{t.reportTitle}</h1>
        <PrintButton />
      </div>
      <p>
        {new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(new Date())}{" "}
        · UTC
      </p>
      <p>
        {t.totalStudents}: {new Set(result.rows.map((r) => r.student_id)).size} · {t.totalLectures}:{" "}
        {new Set(result.rows.map((r) => r.session_id)).size} · {t.percentage}:{" "}
        {result.summary.percentage ?? "—"}%
      </p>
      <p>
        {(["present", "late", "absent", "excused"] as const)
          .map((s) => `${t[s]}: ${result.summary[s]}`)
          .join(" · ")}
      </p>
      <div className="card card-flush table-wrap">
        <table>
          <thead>
            <tr>
              {[t.name, t.university_id, t.course_id, t.title, t.recorded_at, t.status].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.rows.map((r) => (
              <tr key={r.id}>
                <td>{r.profiles?.full_name}</td>
                <td>{r.profiles?.university_id}</td>
                <td>{r.lecture_sessions?.courses?.name}</td>
                <td>{r.lecture_sessions?.title}</td>
                <td>{r.recorded_at}</td>
                <td>{t[r.status as Status]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note">{t.policy}</p>
    </main>
  );
}
