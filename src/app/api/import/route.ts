import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { z } from "zod";
import { identity } from "@/lib/auth/session";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const { db, user } = await identity(["admin"]);
    await rateLimit(`import:${user.id}`, 5);
    const form = await request.formData(),
      file = form.get("file");
    if (!(file instanceof File) || file.size > 1024 * 1024 || !file.name.endsWith(".xlsx"))
      throw new Error("INVALID_INPUT");
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await file.arrayBuffer());
    const sheet = book.worksheets[0];
    if (
      !sheet ||
      sheet.rowCount > 501 ||
      sheet.getCell("A1").value !== "student_id" ||
      sheet.getCell("B1").value !== "course_id"
    )
      throw new Error("INVALID_INPUT");
    const rows: { student_id: string; course_id: string }[] = [];
    sheet.eachRow((row, index) => {
      if (index > 1)
        rows.push(
          z
            .object({ student_id: z.uuid(), course_id: z.uuid() })
            .parse({ student_id: row.getCell(1).value, course_id: row.getCell(2).value }),
        );
    });
    const { data, error } = await db.rpc("import_enrollments", { p_rows: rows });
    if (error) throw new Error("INVALID_INPUT");
    return NextResponse.json({ imported: data });
  } catch (e) {
    return apiError(e instanceof z.ZodError ? new Error("INVALID_INPUT") : e);
  }
}
