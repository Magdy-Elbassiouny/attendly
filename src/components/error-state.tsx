"use client";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { EmptyState } from "./ui/primitives";
import { Button } from "./ui/button";
/** Recoverable error with retry and a way home — never a dead end. */
export function ErrorState({ reset, homeHref = "/" }: { reset?: () => void; homeHref?: string }) {
  const t = useTranslations();
  return (
    <div className="card">
      <EmptyState
        tone="danger"
        icon={AlertTriangle}
        title={t("errorTitle")}
        description={t("errorDescription")}
        action={
          <>
            {reset && (
              <Button onClick={reset}>
                <RotateCcw size={15} aria-hidden />
                {t("retry")}
              </Button>
            )}
            <Link className="btn btn-outline" href={homeHref}>
              {t("goHome")}
            </Link>
          </>
        }
      />
    </div>
  );
}
