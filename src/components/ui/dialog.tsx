"use client";
import { useEffect, useId, useRef } from "react";
import { useTranslations } from "next-intl";
import { X, AlertTriangle, type LucideIcon } from "lucide-react";
import { Button } from "./button";
import { cn } from "@/lib/utils";

/**
 * Accessible modal built on the native <dialog> element: focus is trapped,
 * Escape closes it, and focus returns to the trigger when it closes.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  icon: Icon,
  tone,
  size,
  children,
  footer,
  busy = false,
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: LucideIcon;
  tone?: "danger" | "warning";
  size?: "lg";
  children?: React.ReactNode;
  footer?: React.ReactNode;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const t = useTranslations();
  const titleId = useId(),
    descId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={cn("dialog", size === "lg" && "dialog-lg")}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      {open && (
        <>
          <div className="dialog-header">
            <div className="row row-nowrap" style={{ alignItems: "flex-start" }}>
              {Icon && (
                <span className={cn("dialog-icon", tone && `tone-${tone}`)} aria-hidden>
                  <Icon size={18} />
                </span>
              )}
              <div className="grow">
                <h2 id={titleId}>{title}</h2>
                {description && <p id={descId}>{description}</p>}
              </div>
            </div>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onClose}
              disabled={busy}
              aria-label={t("closeDialog")}
            >
              <X size={16} />
            </Button>
          </div>
          {children && <div className="dialog-body">{children}</div>}
          {footer && <div className="dialog-footer">{footer}</div>}
        </>
      )}
    </dialog>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel,
  tone = "danger",
  busy = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  confirmLabel: React.ReactNode;
  tone?: "danger" | "warning" | "primary";
  busy?: boolean;
  children?: React.ReactNode;
}) {
  const t = useTranslations();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      icon={AlertTriangle}
      tone={tone === "primary" ? undefined : tone}
      busy={busy}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {t("cancelAction")}
          </Button>
          <Button
            variant={tone === "danger" ? "destructive" : "default"}
            onClick={onConfirm}
            loading={busy}
            autoFocus
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}
