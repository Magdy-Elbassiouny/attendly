"use client";
import { ErrorState } from "@/components/error-state";
export default function SuperAdminError({ reset }: { reset: () => void }) {
  return <ErrorState reset={reset} homeHref="/super-admin/dashboard" />;
}
