import { notFound, redirect } from "next/navigation";
import { localizeRows, requestLocale } from "@/lib/localized";
import { AuthForm } from "@/features/auth/auth-form";
import { configured, supabase } from "@/lib/supabase/server";
import { identity } from "@/lib/auth/session";
import { demoQuickAccounts } from "@/features/local-demo/quick-accounts";
export default async function AuthPage({
  mode,
  searchParams,
}: {
  mode: string;
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  if (!["login", "register", "forgot-password", "reset-password"].includes(mode)) notFound();
  if (mode === "reset-password") {
    try {
      await identity();
    } catch {
      redirect("/login");
    }
  }
  const db = configured() ? await supabase() : null;
  const [departments, levels] =
    db && mode === "register"
      ? await Promise.all([
          db.from("departments").select("id,name,name_en").order("name"),
          db.from("academic_levels").select("id,name,name_en").order("name"),
        ])
      : [{ data: [] }, { data: [] }];
  const query = await searchParams;
  const quickAccounts = mode === "login" ? await demoQuickAccounts() : [];
  return (
    <AuthForm
      mode={mode}
      departments={localizeRows(departments.data || [], await requestLocale())}
      levels={localizeRows(levels.data || [], await requestLocale())}
      next={query.next}
      initialError={
        mode !== "login"
          ? ""
          : query.error === "UNAUTHENTICATED" || query.error === "LINK_EXPIRED"
            ? "LINK_EXPIRED"
            : query.error === "LINK_INVALID"
              ? "LINK_INVALID"
              : ""
      }
      quickAccounts={quickAccounts}
    />
  );
}
