import { requireSuperAdmin } from "@/lib/auth/session";
import { AcademicStructure, type AcademicItem } from "@/features/super-admin/academics/academic-structure";

export const dynamic = "force-dynamic";

export default async function SuperAdminAcademicsPage() {
  const { db } = await requireSuperAdmin();

  const [departments, levels, terms, courses, profiles] = await Promise.all([
    db.from("departments").select("id, name, name_en").order("name"),
    db.from("academic_levels").select("id, name, name_en").order("name"),
    db.from("academic_terms").select("id, name, name_en, academic_year").order("name"),
    db.from("courses").select("department_id, academic_level_id, term_id").limit(5000),
    db.from("profiles").select("department_id, academic_level_id").limit(5000),
  ]);
  if (departments.error || levels.error || terms.error) throw new Error("SERVER_ERROR");

  // How many courses/people reference each item: items in use cannot be deleted.
  const usage = (key: "department_id" | "academic_level_id" | "term_id", id: string) =>
    (courses.data || []).filter((c) => c[key] === id).length +
    (key === "term_id" ? 0 : (profiles.data || []).filter((p) => p[key] === id).length);

  const withUsage = (
    rows: { id: string; name: string; name_en?: string | null; academic_year?: string }[],
    key: "department_id" | "academic_level_id" | "term_id",
  ): AcademicItem[] => rows.map((r) => ({ ...r, usage: usage(key, r.id) }));

  return (
    <AcademicStructure
      departments={withUsage(departments.data || [], "department_id")}
      levels={withUsage(levels.data || [], "academic_level_id")}
      terms={withUsage(terms.data || [], "term_id")}
    />
  );
}
