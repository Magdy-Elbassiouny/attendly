"use client";
import { useTranslations } from "next-intl";
import { Database, ArrowRight, Info } from "lucide-react";
import Link from "next/link";
import { Brand } from "./brand";
import { Preferences } from "./preferences";
import { Alert } from "./ui/primitives";
export function Setup() {
  const t = useTranslations();
  return (
    <main className="center-page">
      <div className="row between" style={{ width: "100%", maxWidth: 520 }}>
        <Brand name={t("brand")} />
        <Preferences />
      </div>
      <section className="card stack">
        <span className="empty-icon" aria-hidden>
          <Database size={20} />
        </span>
        <header className="stack-xs">
          <h1>{t("setupTitle")}</h1>
          <p className="muted">{t("setupDescription")}</p>
        </header>
        <Alert tone="info" icon={Info}>
          {t("setupNote")}
        </Alert>
        <Link className="btn btn-outline" href="/login" style={{ alignSelf: "flex-start" }}>
          {t("login")}
          <ArrowRight size={16} className="flip-rtl" aria-hidden />
        </Link>
      </section>
    </main>
  );
}
