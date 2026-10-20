"use client";
import { useSyncExternalStore } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { Languages, Monitor, Moon, Sun } from "lucide-react";
import { Menu } from "./ui/menu";

const noop = () => () => {};
function useMounted() {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}

export function setLocaleCookie(locale: "en" | "ar") {
  document.cookie = `locale=${locale}; path=/; max-age=31536000; SameSite=Lax`;
  window.location.reload();
}

export function ThemeSwitcher() {
  const t = useTranslations(),
    { theme, resolvedTheme, setTheme } = useTheme(),
    mounted = useMounted();
  const Icon = !mounted ? Monitor : resolvedTheme === "dark" ? Moon : Sun;
  const options = [
    { value: "system", icon: Monitor },
    { value: "light", icon: Sun },
    { value: "dark", icon: Moon },
  ];
  return (
    <Menu
      label={t("theme")}
      triggerClassName="btn btn-ghost btn-icon"
      trigger={<Icon size={17} aria-hidden />}
    >
      {(close) => (
        <>
          <div className="menu-label">{t("theme")}</div>
          {options.map(({ value, icon: OptionIcon }) => (
            <button
              key={value}
              type="button"
              role="menuitemradio"
              aria-checked={mounted && theme === value}
              className="menu-item"
              onClick={() => {
                setTheme(value);
                close();
              }}
            >
              <OptionIcon size={15} aria-hidden />
              {t(value)}
            </button>
          ))}
        </>
      )}
    </Menu>
  );
}

export function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const locale = useLocale(),
    t = useTranslations();
  const next = locale === "en" ? "ar" : "en";
  return (
    <button
      type="button"
      className={compact ? "btn btn-ghost btn-icon" : "btn btn-ghost"}
      aria-label={`${t("language")}: ${next === "ar" ? "العربية" : "English"}`}
      lang={next}
      onClick={() => setLocaleCookie(next)}
    >
      <Languages size={17} aria-hidden />
      {!compact && <span>{next === "ar" ? "العربية" : "English"}</span>}
    </button>
  );
}

/** Theme + language controls, used on public pages and settings. */
export function Preferences() {
  return (
    <div className="row" style={{ gap: 4 }}>
      <LanguageSwitcher />
      <ThemeSwitcher />
    </div>
  );
}
