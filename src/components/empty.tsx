"use client";
import { Inbox, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { EmptyState } from "./ui/primitives";
/** Translated default empty state. */
export function Empty({
  icon = Inbox,
  title,
  description,
  action,
  compact,
}: {
  icon?: LucideIcon;
  title?: string;
  description?: string;
  action?: React.ReactNode;
  compact?: boolean;
}) {
  const t = useTranslations();
  return (
    <EmptyState
      icon={icon}
      title={title ?? t("empty")}
      description={description ?? t("emptyDescription")}
      action={action}
      compact={compact}
    />
  );
}
