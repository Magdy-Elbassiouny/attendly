import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { reportData } from "@/features/reports/data";
import { apiError } from "@/lib/security/http";
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const format = params.get("format");
    const result = await reportData(params, format === "csv" || format === "xlsx");
    if (format !== "csv" && format !== "xlsx")
      return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
    // Explicit bounded exports; never silently truncate an export.
    if (result.count > 1000)
      return NextResponse.json({ error: "EXPORT_TOO_LARGE" }, { status: 400 });
    const ar = params.get("locale") === "ar";
    const headers = ar
      ? ["الاسم", "الرقم الجامعي", "المقرر", "المحاضرة", "التاريخ", "الحالة"]
      : ["Name", "Student ID", "Course", "Lecture", "Date", "Status"];
    const labels: Record<string, string> = {
      present: "حاضر",
      late: "متأخر",
      absent: "غائب",
      excused: "بعذر",
    };
    const rows = result.rows.map((r) => [
      r.profiles?.full_name,
      r.profiles?.university_id,
      r.lecture_sessions?.courses?.name,
      r.lecture_sessions?.title,
      r.recorded_at,
      ar ? labels[r.status] : r.status,
    ]);
    if (format === "csv") {
      const cell = (v: unknown) =>
        `"${String(v ?? "")
          .replace(/^[=+\-@\t\r]/, "'$&")
          .replaceAll('"', '""')}"`;
      return new Response(
        "\ufeff" + [headers, ...rows].map((row) => row.map(cell).join(",")).join("\r\n"),
        {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": 'attachment; filename="attendance.csv"',
            "Cache-Control": "no-store",
          },
        },
      );
    }
    const book = new ExcelJS.Workbook();
    const summary = book.addWorksheet(ar ? "ملخص" : "Summary");
    const summaryLabels: Record<string, string> = ar
      ? {
          students: "الطلاب",
          lectures: "المحاضرات",
          present: "حاضر",
          late: "متأخر",
          absent: "غائب",
          excused: "بعذر",
          percentage: "نسبة الحضور",
        }
      : {
          students: "Students",
          lectures: "Lectures",
          present: "Present",
          late: "Late",
          absent: "Absent",
          excused: "Excused",
          percentage: "Attendance %",
        };
    Object.entries(result.summary).forEach(([key, value]) =>
      summary.addRow([summaryLabels[key], value]),
    );
    summary.columns.forEach((c) => {
      c.width = 25;
    });
    const sheet = book.addWorksheet(ar ? "الحضور" : "Attendance", { views: [{ rightToLeft: ar }] });
    sheet.addRow(headers);
    rows.forEach((row) => sheet.addRow(row));
    sheet.columns.forEach((c) => {
      c.width = 25;
    });
    sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF163B70" } };
    sheet.autoFilter = { from: "A1", to: "F1" };
    const buffer = await book.xlsx.writeBuffer();
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="attendance.xlsx"',
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return apiError(e);
  }
}
