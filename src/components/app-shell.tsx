"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  BookOpen,
  CalendarClock,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  FileSpreadsheet,
  GraduationCap,
  Languages,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu as MenuIcon,
  PanelLeftClose,
  QrCode,
  ScanLine,
  School,
  Settings,
  ShieldCheck,
  TrendingUp,
  Sparkles,
  UserCog,
  UserRound,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import type { Profile, Role } from "@/types/domain";
import { Brand } from "./brand";
import { LanguageSwitcher, ThemeSwitcher, setLocaleCookie } from "./preferences";
import { Menu } from "./ui/menu";
import { NotificationBell } from "@/features/notifications/notification-bell";
import { Avatar } from "./ui/primitives";
import { SearchInput } from "./ui/controls";

type NavItem = { path: string; label: string; icon: LucideIcon };
type NavSection = { id: string; label: string; items: NavItem[] };

const NAV: Record<Role, NavSection[]> = {
  super_admin: [
    {
      id: "overview",
      label: "navOverview",
      items: [{ path: "dashboard", label: "dashboard", icon: LayoutDashboard }],
    },
    {
      id: "people",
      label: "navPeople",
      items: [
        { path: "doctors", label: "doctors", icon: GraduationCap },
        { path: "assistants", label: "assistants", icon: UserCog },
        { path: "students", label: "students", icon: Users },
      ],
    },
    {
      id: "academics",
      label: "navAcademics",
      items: [
        { path: "academics", label: "departments", icon: School },
        { path: "courses", label: "coursesAll", icon: BookOpen },
        { path: "lectures", label: "lectures", icon: CalendarDays },
        { path: "qr-sessions", label: "qrSessions", icon: QrCode },
      ],
    },
    {
      id: "insights",
      label: "navInsights",
      items: [
        { path: "attendance", label: "attendanceAnalytics", icon: TrendingUp },
        { path: "ai-insights", label: "aiInsights", icon: Sparkles },
        { path: "reports", label: "reportsCenter", icon: FileSpreadsheet },
      ],
    },
    {
      id: "system",
      label: "navSystem",
      items: [
        { path: "audit-logs", label: "auditLogs", icon: ShieldCheck },
        { path: "settings", label: "systemSettings", icon: Settings },
      ],
    },
  ],
  admin: [
    {
      id: "overview",
      label: "navOverview",
      items: [{ path: "dashboard", label: "dashboard", icon: LayoutDashboard }],
    },
    {
      id: "people",
      label: "navPeople",
      items: [
        { path: "doctors", label: "doctors", icon: GraduationCap },
        { path: "students", label: "students", icon: Users },
        { path: "enrollments", label: "enrollments", icon: ListChecks },
      ],
    },
    {
      id: "academics",
      label: "navAcademics",
      items: [
        { path: "courses", label: "coursesAll", icon: BookOpen },
        { path: "departments", label: "departments", icon: School },
      ],
    },
    {
      id: "insights",
      label: "navInsights",
      items: [{ path: "reports", label: "reports", icon: FileSpreadsheet }],
    },
    {
      id: "system",
      label: "navSystem",
      items: [
        { path: "audit-logs", label: "audit-logs", icon: ShieldCheck },
        { path: "settings", label: "settings", icon: Settings },
      ],
    },
  ],
  doctor: [
    {
      id: "overview",
      label: "navOverview",
      items: [{ path: "dashboard", label: "dashboard", icon: LayoutDashboard }],
    },
    {
      id: "teaching",
      label: "navTeaching",
      items: [
        { path: "courses", label: "courses", icon: BookOpen },
        { path: "schedule", label: "schedule", icon: CalendarClock },
        { path: "lectures", label: "lectures", icon: CalendarDays },
      ],
    },
    {
      id: "insights",
      label: "navInsights",
      items: [
        { path: "attendance", label: "attendance", icon: ClipboardCheck },
        { path: "ai-insights", label: "aiInsights", icon: Sparkles },
        { path: "reports", label: "reports", icon: FileSpreadsheet },
      ],
    },
    {
      id: "account",
      label: "navAccount",
      items: [{ path: "settings", label: "settings", icon: Settings }],
    },
  ],
  assistant: [
    {
      id: "overview",
      label: "navOverview",
      items: [{ path: "dashboard", label: "dashboard", icon: LayoutDashboard }],
    },
    {
      id: "teaching",
      label: "navTeaching",
      items: [
        { path: "courses", label: "courses", icon: BookOpen },
        { path: "schedule", label: "schedule", icon: CalendarClock },
        { path: "lectures", label: "sections", icon: CalendarDays },
      ],
    },
    {
      id: "account",
      label: "navAccount",
      items: [{ path: "settings", label: "settings", icon: Settings }],
    },
  ],
  student: [
    {
      id: "overview",
      label: "navOverview",
      items: [
        { path: "dashboard", label: "dashboard", icon: LayoutDashboard },
        { path: "scan", label: "scan", icon: ScanLine },
      ],
    },
    {
      id: "learning",
      label: "navLearning",
      items: [
        { path: "courses", label: "courses", icon: BookOpen },
        { path: "schedule", label: "schedule", icon: CalendarClock },
        { path: "attendance", label: "attendanceHistory", icon: ClipboardCheck },
      ],
    },
    {
      id: "account",
      label: "navAccount",
      items: [
        { path: "profile", label: "profile", icon: UserRound },
        { path: "settings", label: "settings", icon: Settings },
      ],
    },
  ],
};

const STORE_KEY = "attendly.sidebar.collapsed";
const listeners = new Set<() => void>();
const collapsedStore = {
  subscribe(cb: () => void) {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },
  get() {
    try {
      return localStorage.getItem(STORE_KEY) === "1";
    } catch {
      return false;
    }
  },
  set(v: boolean) {
    try {
      localStorage.setItem(STORE_KEY, v ? "1" : "0");
    } catch {}
    listeners.forEach((l) => l());
  },
};

/** Labels for routes that are not sidebar items. */
const SEGMENT_LABELS: Record<string, string> = { "check-in": "checkIn" };

export function navLabelFor(role: Role, segment: string) {
  for (const s of NAV[role]) for (const i of s.items) if (i.path === segment) return i.label;
  return segment;
}

export function AppShell({
  profile,
  role,
  basePath,
  onLogout,
  only,
  banner,
  workspaceLabel,
  searchStudents = false,
  settingsPath: settingsOverride,
  children,
}: {
  profile: Pick<Profile, "full_name" | "email"> & { role: Role; id?: string };
  role: Role;
  basePath: string;
  onLogout: () => Promise<void>;
  only?: string[];
  banner?: React.ReactNode;
  workspaceLabel?: string;
  searchStudents?: boolean;
  settingsPath?: string;
  children: React.ReactNode;
}) {
  const t = useTranslations(),
    locale = useLocale(),
    router = useRouter(),
    pathname = usePathname();
  const collapsed = useSyncExternalStore(collapsedStore.subscribe, collapsedStore.get, () => false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [closedSections, setClosedSections] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [signingOut, setSigningOut] = useState(false);

  const segments = pathname.slice(basePath.length).split("/").filter(Boolean);
  const section = segments[0] || "dashboard";
  const detail = segments[1];
  const sections = NAV[role]
    .map((s) => ({ ...s, items: s.items.filter((i) => !only || only.includes(i.path)) }))
    .filter((s) => s.items.length);
  const sectionKey = navLabelFor(role, section);
  const sectionLabel = t.has(sectionKey) ? t(sectionKey) : t.has(SEGMENT_LABELS[section] ?? "") ? t(SEGMENT_LABELS[section]) : section;
  const detailLabel = detail
    ? segments[2] === "qr"
      ? t("qrPresentation")
      : detail === "new"
        ? t("newLecture")
        : t("detailsCrumb")
    : null;
  const settingsPath = settingsOverride ?? (role === "student" ? "profile" : "settings");

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMobileOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [mobileOpen]);

  async function logout() {
    setSigningOut(true);
    try {
      await onLogout();
    } catch {
      toast.error(t("errors.SERVER_ERROR"));
      setSigningOut(false);
    }
  }

  return (
    <div className="app" data-collapsed={collapsed} data-mobile-open={mobileOpen}>
      <a href="#main" className="skip-link">
        {t("skipToContent")}
      </a>
      <aside className="app-sidebar" aria-label={t("mainNavigation")}>
        <div className="sidebar-head">
          <Brand
            name={t("brand")}
            subtitle={workspaceLabel ?? t(role)}
            href={`${basePath}/dashboard`}
          />
          <button
            type="button"
            className="btn btn-ghost btn-icon btn-sm sidebar-collapse desktop-only"
            onClick={() => collapsedStore.set(!collapsed)}
            aria-label={t(collapsed ? "expandSidebar" : "collapseSidebar")}
            aria-pressed={collapsed}
            title={t(collapsed ? "expandSidebar" : "collapseSidebar")}
          >
            <PanelLeftClose size={16} className="collapse-icon" aria-hidden />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-icon btn-sm mobile-only"
            onClick={() => setMobileOpen(false)}
            aria-label={t("closeMenu")}
          >
            <X size={16} aria-hidden />
          </button>
        </div>
        <nav className="sidebar-nav">
          {sections.map((s) => {
            const closed = closedSections.includes(s.id);
            const multi = sections.length > 1 && s.items.length > 0 && s.id !== "overview";
            return (
              <div className="nav-section" key={s.id} data-collapsed={closed}>
                {multi && (
                  <button
                    type="button"
                    className="nav-section-label"
                    aria-expanded={!closed}
                    onClick={() =>
                      setClosedSections((v) => (closed ? v.filter((x) => x !== s.id) : [...v, s.id]))
                    }
                  >
                    {t(s.label)}
                    <ChevronDown size={12} aria-hidden />
                  </button>
                )}
                <div className="nav-items">
                  {s.items.map((item) => {
                    const Icon = item.icon;
                    const active = section === item.path;
                    return (
                      <Link
                        key={item.path}
                        href={`${basePath}/${item.path}`}
                        className="nav-item"
                        aria-current={active ? "page" : undefined}
                        title={collapsed ? t(item.label) : undefined}
                        onClick={() => setMobileOpen(false)}
                      >
                        <Icon size={17} aria-hidden />
                        <span className="nav-label">{t(item.label)}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>
        <div className="sidebar-foot">
          <Menu
            label={t("accountMenu")}
            placement="up"
            className="sidebar-user-menu"
            triggerClassName="sidebar-user"
            trigger={
              <>
                <Avatar name={profile.full_name} />
                <span className="sidebar-user-text">
                  <strong>{profile.full_name}</strong>
                  <span>{t(profile.role)}</span>
                </span>
              </>
            }
          >
            {(close) => (
              <AccountItems
                profile={profile}
                settingsHref={`${basePath}/${settingsPath}`}
                settingsLabel={t(settingsPath)}
                locale={locale}
                close={close}
                logout={logout}
                signingOut={signingOut}
              />
            )}
          </Menu>
        </div>
      </aside>
      <div className="sidebar-backdrop" onClick={() => setMobileOpen(false)} aria-hidden />
      <div className="app-main">
        <header className="app-header">
          <button
            type="button"
            className="btn btn-ghost btn-icon mobile-only"
            onClick={() => setMobileOpen(true)}
            aria-label={t("openMenu")}
            aria-expanded={mobileOpen}
          >
            <MenuIcon size={19} aria-hidden />
          </button>
          <div className="app-header-title">
            <nav aria-label={t("breadcrumb")}>
              <ol className="breadcrumbs">
                <li>
                  <Link href={`${basePath}/dashboard`}>{workspaceLabel ?? t(role)}</Link>
                  <ChevronRight size={13} className="sep flip-rtl" aria-hidden />
                </li>
                {detailLabel ? (
                  <>
                    <li>
                      <Link href={`${basePath}/${section}`}>{sectionLabel}</Link>
                      <ChevronRight size={13} className="sep flip-rtl" aria-hidden />
                    </li>
                    <li aria-current="page">
                      <span>{detailLabel}</span>
                    </li>
                  </>
                ) : (
                  <li aria-current="page">
                    <span>{sectionLabel}</span>
                  </li>
                )}
              </ol>
            </nav>
          </div>
          <div className="app-header-actions">
            {searchStudents && (
              <form
                className="header-search"
                role="search"
                onSubmit={(e) => {
                  e.preventDefault();
                  const q = search.trim();
                  if (q) router.push(`${basePath}/students?search=${encodeURIComponent(q)}`);
                }}
              >
                <SearchInput
                  value={search}
                  onChange={setSearch}
                  label={t("searchStudents")}
                  placeholder={t("searchStudents")}
                />
              </form>
            )}
            <span className="hide-sm">
              <LanguageSwitcher compact />
            </span>
            <ThemeSwitcher />
            {profile.id && (
              <NotificationBell
                userId={profile.id}
                allHref={role === "doctor" || role === "assistant" || role === "student" ? `${basePath}/notifications` : undefined}
              />
            )}
            <Menu
              label={t("accountMenu")}
              triggerClassName="btn btn-ghost btn-icon"
              trigger={<Avatar name={profile.full_name} size="sm" />}
            >
              {(close) => (
                <AccountItems
                  profile={profile}
                  settingsHref={`${basePath}/${settingsPath}`}
                  settingsLabel={t(settingsPath)}
                  locale={locale}
                  close={close}
                  logout={logout}
                  signingOut={signingOut}
                />
              )}
            </Menu>
          </div>
        </header>
        <main id="main" className="app-content" tabIndex={-1}>
          {banner}
          {children}
        </main>
        <footer className="app-footer">{t("footer")}</footer>
      </div>
    </div>
  );
}

function AccountItems({
  profile,
  settingsHref,
  settingsLabel,
  locale,
  close,
  logout,
  signingOut,
}: {
  profile: Pick<Profile, "full_name" | "email"> & { role: Role };
  settingsHref: string;
  settingsLabel: string;
  locale: string;
  close: () => void;
  logout: () => void;
  signingOut: boolean;
}) {
  const t = useTranslations();
  return (
    <>
      <div className="menu-user">
        <Avatar name={profile.full_name} />
        <div style={{ minWidth: 0 }}>
          <strong className="truncate">{profile.full_name}</strong>
          <span className="muted text-xs truncate" style={{ display: "block" }}>
            {profile.email || t(profile.role)}
          </span>
        </div>
      </div>
      <div className="menu-sep" />
      <Link role="menuitem" className="menu-item" href={settingsHref} onClick={close}>
        <Settings size={15} aria-hidden />
        {settingsLabel}
      </Link>
      <button
        role="menuitem"
        type="button"
        className="menu-item"
        onClick={() => setLocaleCookie(locale === "en" ? "ar" : "en")}
        lang={locale === "en" ? "ar" : "en"}
      >
        <Languages size={15} aria-hidden />
        {locale === "en" ? "العربية" : "English"}
      </button>
      <div className="menu-sep" />
      <button
        role="menuitem"
        type="button"
        className="menu-item danger"
        onClick={logout}
        disabled={signingOut}
      >
        <LogOut size={15} aria-hidden />
        {t(signingOut ? "signingOut" : "logout")}
      </button>
    </>
  );
}
