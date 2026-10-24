import { staffPage } from "@/features/super-admin/doctors/staff-page";

export const dynamic = "force-dynamic";

export default async function SuperAdminDoctorsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; search?: string; department?: string }>;
}) {
  return staffPage("doctor", searchParams);
}

