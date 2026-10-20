import { notFound } from "next/navigation";
import { demoEnabled } from "@/features/local-demo/database";
import { DemoLogin } from "@/features/local-demo/portal";
export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (!demoEnabled()) notFound();
  return <DemoLogin next={(await searchParams).next} />;
}
