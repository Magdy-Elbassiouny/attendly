"use client";
import { useTranslations } from "next-intl";
import { Button } from "./ui/button";
export function PrintButton() {
  const t = useTranslations();
  return (
    <Button className="no-print" onClick={() => window.print()}>
      {t("exportPdf")}
    </Button>
  );
}
