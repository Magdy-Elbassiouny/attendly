import { QrCode } from "lucide-react";
import Link from "next/link";
export function Brand({
  name = "Attendly",
  subtitle,
  href = "/",
}: {
  name?: string;
  subtitle?: string;
  href?: string;
}) {
  return (
    <Link href={href} className="brand">
      <span className="brand-mark" aria-hidden>
        <QrCode size={17} strokeWidth={2.2} />
      </span>
      <span className="brand-name">
        {name}
        {subtitle && <small>{subtitle}</small>}
      </span>
    </Link>
  );
}
