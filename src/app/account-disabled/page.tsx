import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ShieldOff } from "lucide-react";
import { en, ar } from "@/i18n/messages";
import { configured, supabase } from "@/lib/supabase/server";
import { Brand } from "@/components/brand";
import { SignOutButton } from "@/components/sign-out-button";

export const dynamic = "force-dynamic";

/** Shown instead of the portal while an account is deactivated; the user stays signed in. */
export default async function AccountDisabledPage() {
  if (!configured()) redirect("/");
  const t = (await cookies()).get("locale")?.value === "ar" ? ar : en;
  const db = await supabase();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await db
    .from("profiles")
    .select("full_name, email, is_active")
    .eq("id", user.id)
    .single();
  // Reactivated (or no profile to show): continue to the normal entry point.
  if (!profile || profile.is_active !== false) redirect("/");

  return (
    <main className="center-page">
      <Brand name={t.brand} />
      <section className="card result tone-danger" role="alert" style={{ maxWidth: 520 }}>
        <span className="result-icon" aria-hidden>
          <ShieldOff size={34} />
        </span>
        <div className="stack-xs">
          <h1>{t.accountDeactivatedTitle}</h1>
          <p>{t.accountDeactivatedBody}</p>
        </div>
        <div className="subject-box" style={{ width: "100%", textAlign: "start" }}>
          <strong>{profile.full_name}</strong>
          <span className="muted" dir="ltr">
            {profile.email}
          </span>
        </div>
        <div className="row" style={{ gap: 8, justifyContent: "center" }}>
          <Link className="btn btn-primary" href="/">
            {t.checkAgain}
          </Link>
          <SignOutButton label={t.signOut} />
        </div>
      </section>
    </main>
  );
}
