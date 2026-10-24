import { staffPage } from "@/features/super-admin/doctors/staff-page";

export const dynamic = "force-dynamic";

export default async function SuperAdminAssistantsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; search?: string; department?: string }>;
}) {
  return staffPage("assistant", searchParams);
}
