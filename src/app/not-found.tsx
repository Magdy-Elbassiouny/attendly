import Link from "next/link";
import { cookies } from "next/headers";
import { Compass } from "lucide-react";
import { en, ar } from "@/i18n/messages";
import { Brand } from "@/components/brand";
import { EmptyState } from "@/components/ui/primitives";
export default async function NotFound() {
  const t = (await cookies()).get("locale")?.value === "ar" ? ar : en;
  return (
    <main className="center-page">
      <Brand name={t.brand} />
      <div className="card">
        <EmptyState
          icon={Compass}
          title={t.notFoundTitle}
          description={t.notFoundDescription}
          action={
            <Link className="btn btn-primary" href="/">
              {t.goHome}
            </Link>
          }
        />
      </div>
    </main>
  );
}
