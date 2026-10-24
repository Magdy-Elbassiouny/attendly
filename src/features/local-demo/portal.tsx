"use client";
import { useEffect, useState, useCallback } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertCircle, ArrowLeft, FlaskConical, LogIn, Plus } from "lucide-react";
import { Dashboard, type Stats } from "@/features/doctors/dashboard";
import { Scanner } from "@/features/attendance/scanner";
import { QrDisplay } from "@/features/attendance/qr-display";
import { CheckIn } from "@/features/attendance/check-in";
import { LectureForm } from "@/features/lectures/lecture-form";
import { LectureControls } from "@/features/lectures/lecture-controls";
import { LectureList } from "@/features/lectures/lecture-list";
import { CourseCard } from "@/features/courses/course-card";
import { AppShell } from "@/components/app-shell";
import { Preferences } from "@/components/preferences";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Alert, Card, PageHeader, StatCardSkeleton } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/controls";
import { DataTable } from "@/components/data-table";
import { Empty } from "@/components/empty";
import { post } from "@/lib/http-client";
import { formatDateTime } from "@/lib/format";
import type { Profile, Lecture, Course } from "@/types/domain";
type Snapshot = {
  profile: Profile;
  stats: Stats;
  courses: Course[];
  lectures: Lecture[];
  records: {
    id: string;
    full_name: string;
    university_id: string;
    title: string;
    recorded_at: string;
    status: string;
  }[];
};
const TZ = "Africa/Cairo";
export function DemoLogin({ next }: { next?: string }) {
  const t = useTranslations(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <main className="center-page">
      <div className="row between" style={{ width: "100%", maxWidth: 520 }}>
        <Brand name={t("brand")} subtitle={t("localDemo")} href="/demo" />
        <Preferences />
      </div>
      <section className="card stack">
        <Alert tone="info" icon={FlaskConical} title={t("localDemo")}>
          {t("localDemoHint")}
        </Alert>
        <header className="stack-xs">
          <h1>{t("login")}</h1>
          <p className="muted">{t("demoLoginHint")}</p>
        </header>
        <form
          className="stack-sm"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError("");
            const form = new FormData(e.currentTarget);
            try {
              const data = await post<{ redirect: string }>("/api/demo", {
                action: "login",
                email: form.get("email"),
                password: form.get("password"),
              });
              window.location.assign(
                next?.startsWith("/demo/student/check-in?") && data.redirect.includes("/student/")
                  ? next
                  : data.redirect,
              );
            } catch (err) {
              setError(err instanceof Error ? err.message : "SERVER_ERROR");
              setBusy(false);
            }
          }}
        >
          {error && (
            <Alert tone="danger" icon={AlertCircle}>
              {t(`errors.${error}`)}
            </Alert>
          )}
          <label className="field">
            {t("email")}
            <input name="email" type="email" required autoComplete="username" dir="ltr" />
          </label>
          <label className="field">
            {t("password")}
            <input name="password" type="password" required autoComplete="current-password" />
          </label>
          <Button type="submit" size="lg" loading={busy}>
            <LogIn size={16} aria-hidden />
            {t("login")}
          </Button>
        </form>
      </section>
    </main>
  );
}
export function DemoPortal({
  role,
  section,
  id,
  qr,
  token,
}: {
  role: string;
  section: string;
  id?: string;
  qr: boolean;
  token: string;
}) {
  const t = useTranslations(),
    locale = useLocale(),
    router = useRouter(),
    [data, setData] = useState<Snapshot | null>(null),
    [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      const r = await fetch("/api/demo", { cache: "no-store", signal: AbortSignal.timeout(15000) });
      const result = await r.json();
      if (!r.ok) {
        if (result.error === "UNAUTHENTICATED") {
          router.replace("/demo");
          return;
        }
        throw new Error(result.error);
      }
      setData(result);
      setError("");
    } catch (e) {
      setError(
        e instanceof Error && ["FORBIDDEN", "SERVER_ERROR"].includes(e.message)
          ? e.message
          : "NETWORK_ERROR",
      );
    }
  }, [router]);
  useEffect(() => {
    // Fetching the local database is external synchronization; state changes follow I/O.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    const timer = setInterval(() => void refresh(), 5000);
    return () => clearInterval(timer);
  }, [refresh]);
  /** Runs a demo mutation and refreshes; throws so callers can show errors. */
  async function act(action: string, lectureId?: string, extra: Record<string, unknown> = {}) {
    const result = await post<{ id?: string }>("/api/demo", { action, id: lectureId, ...extra });
    await refresh();
    return result;
  }
  const date = (value: string) => formatDateTime(value, locale, TZ);
  const lecture = data?.lectures.find((l) => l.id === id);
  const courses = (data?.courses || []).map((c) => ({ id: c.id, code: c.code, name: c.name }));
  const back = (href: string, label: string) => (
    <Link className="back-link" href={href}>
      <ArrowLeft size={15} className="flip-rtl" aria-hidden />
      {t(label)}
    </Link>
  );
  let content: React.ReactNode;
  if (section === "scan")
    content = (
      <>
        <PageHeader title={t("scan")} description={t("scanPageDescription")} />
        <Scanner checkInPath="/demo/student/check-in" />
      </>
    );
  else if (section === "check-in")
    content = (
      <CheckIn
        token={token}
        endpoint="/api/demo"
        scanHref="/demo/student/scan"
        homeHref="/demo/student/dashboard"
      />
    );
  else if (!data)
    content = (
      <div className="kpi-grid cols-4" aria-busy="true">
        {Array.from({ length: 4 }, (_, i) => (
          <StatCardSkeleton key={i} />
        ))}
      </div>
    );
  else if (section === "dashboard")
    content = (
      <Dashboard
        stats={data.stats}
        lectures={data.lectures.slice(0, 6)}
        upcoming={data.lectures.filter((l) => l.state === "active" || l.state === "scheduled")}
        courses={courses}
        recent={
          role === "student"
            ? data.records.map((r) => ({ id: r.id, title: r.title, recorded_at: r.recorded_at, status: r.status }))
            : undefined
        }
        profile={{ ...data.profile, locale }}
        timezone={TZ}
        basePath="/demo"
      />
    );
  else if (section === "settings")
    content = (
      <>
        <PageHeader title={t("settings")} description={t("settingsPersonalHint")} />
        <Card flush>
          <div className="settings-section">
            <div>
              <h2>{t("settingsPersonalTitle")}</h2>
              <p>{t("appearanceHint")}</p>
            </div>
            <div>
              <Preferences />
            </div>
          </div>
        </Card>
      </>
    );
  else if (section === "courses")
    content = (
      <>
        <PageHeader eyebrow={t(role === "doctor" ? "navTeaching" : "navLearning")} title={t("courses")} description={t("coursesDescription")} />
        {data.courses.length ? (
          <div className="course-grid">
            {data.courses.map((c) => {
              const own = data.lectures.filter((l) => l.course_id === c.id);
              const cmp = data.stats.comparison.find((x) => x.name === c.name);
              const total = cmp ? cmp.attended + cmp.absent : 0;
              return (
                <CourseCard
                  key={c.id}
                  role={role}
                  timezone={TZ}
                  basePath="/demo"
                  course={{
                    id: c.id,
                    code: c.code,
                    name: c.name,
                    students: role === "student" ? null : data.stats.students,
                    rate: total ? Math.round((cmp!.attended * 100) / total) : null,
                    lastLecture: own[0] ? { title: own[0].title, scheduled_at: own[0].scheduled_at } : null,
                    lectureCount: own.length,
                  }}
                />
              );
            })}
          </div>
        ) : (
          <Card>
            <Empty />
          </Card>
        )}
      </>
    );
  else if (section === "lectures" && role === "doctor") {
    if (id === "new")
      content = (
        <>
          <PageHeader back={back("/demo/doctor/lectures", "backToLectures")} title={t("newLecture")} description={t("newLectureDescription")} />
          <LectureForm
            courses={courses}
            role="doctor"
            cancelHref="/demo/doctor/lectures"
            onCreate={async (values) => (await act("create_week", undefined, values))?.id ?? null}
          />
        </>
      );
    else if (lecture && qr)
      content = (
        <QrDisplay
          id={lecture.id}
          title={lecture.title}
          endpoint="/api/demo"
          course={courses.find((c) => c.id === lecture.course_id) ?? null}
          closesAt={lecture.closes_at}
          backHref={`/demo/doctor/lectures/${lecture.id}`}
        />
      );
    else if (lecture)
      content = (
        <>
          <PageHeader
            back={back("/demo/doctor/lectures", "backToLectures")}
            eyebrow={courses.find((c) => c.id === lecture.course_id)?.code}
            title={lecture.title}
            description={date(lecture.scheduled_at)}
            actions={
              lecture.state === "active" && lecture.paused ? (
                <StatusBadge status="paused" label={t("pausedState")} />
              ) : (
                <StatusBadge status={lecture.state} live={lecture.state === "active"} />
              )
            }
          />
          <div className="stack">
            <Card>
              <div className="row between">
                <div className="stack-xs">
                  <strong>{t(`lectureState_${lecture.state}`)}</strong>
                  <span className="text-sm muted">{t(`lectureStateHint_${lecture.state}`)}</span>
                </div>
                <LectureControls
                  lecture={lecture}
                  role="doctor"
                  basePath="/demo"
                  showReport={false}
                  act={(action) => act(action, lecture.id)}
                />
              </div>
            </Card>
            <Card flush title={t("attendanceRecords")}>
              <DataTable
                rows={data.records
                  .filter((r) => r.title === lecture.title)
                  .map((r) => ({
                    name: r.full_name,
                    university_id: r.university_id,
                    time: date(r.recorded_at),
                    status: r.status,
                  }))}
                columns={[
                  { key: "name", label: "name" },
                  { key: "university_id", label: "university_id" },
                  { key: "time", label: "recorded_at" },
                  { key: "status", label: "status" },
                ]}
              />
            </Card>
          </div>
        </>
      );
    else
      content = (
        <>
          <PageHeader
            eyebrow={t("navTeaching")}
            title={t("lectures")}
            description={t("lecturesDescription")}
            actions={
              <Link className="btn btn-primary" href="/demo/doctor/lectures/new">
                <Plus size={16} aria-hidden />
                {t("newLecture")}
              </Link>
            }
          />
          <Card flush>
            <LectureList lectures={data.lectures} courses={courses} role="doctor" timezone={TZ} basePath="/demo" />
          </Card>
        </>
      );
  } else if (section === "attendance" || section === "reports")
    content = (
      <>
        <PageHeader
          eyebrow={t(role === "doctor" ? "navInsights" : "navLearning")}
          title={t(role === "student" ? "attendanceHistory" : "attendance")}
          description={t(role === "student" ? "attendanceHistoryDescription" : "attendanceDescription")}
        />
        <Card flush>
          <DataTable
            rows={data.records.map((r) => ({
              name: r.full_name,
              university_id: r.university_id,
              title: r.title,
              time: date(r.recorded_at),
              status: r.status,
            }))}
            columns={[
              { key: "name", label: "name" },
              { key: "university_id", label: "university_id" },
              { key: "title", label: "title" },
              { key: "time", label: "recorded_at" },
              { key: "status", label: "status" },
            ]}
          />
        </Card>
      </>
    );
  else content = <Empty />;
  const profile = data?.profile ?? { full_name: "…", email: "", role: role as Profile["role"] };
  return (
    <AppShell
      profile={profile}
      role={role as Profile["role"]}
      basePath={`/demo/${role}`}
      settingsPath="settings"
      only={role === "doctor" ? ["dashboard", "courses", "lectures", "attendance", "settings"] : ["dashboard", "scan", "courses", "attendance", "settings"]}
      onLogout={async () => {
        await post("/api/demo", { action: "logout" });
        router.replace("/demo");
        router.refresh();
      }}
      banner={
        <div className="stack-sm" style={{ marginBottom: 24 }}>
          <Alert tone="info" icon={FlaskConical} title={t("localDemo")}>
            {t("localDemoHint")}
          </Alert>
          {error && (
            <Alert
              tone="danger"
              icon={AlertCircle}
              action={
                <Button variant="outline" size="sm" onClick={() => void refresh()}>
                  {t("retry")}
                </Button>
              }
            >
              {t(`errors.${error}`)}
            </Alert>
          )}
        </div>
      }
    >
      {content}
    </AppShell>
  );
}
