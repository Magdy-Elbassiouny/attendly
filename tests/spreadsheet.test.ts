import { it, expect } from "vitest";
import ExcelJS from "exceljs";
it("round-trips Arabic names and RTL sheets with the patched ExcelJS dependency", async () => {
  const book = new ExcelJS.Workbook(),
    sheet = book.addWorksheet("الحضور", { views: [{ rightToLeft: true }] });
  sheet.addRow(["اسم الطالب", "الحالة"]);
  sheet.addRow(["أحمد محمد", "حاضر"]);
  const bytes = await book.xlsx.writeBuffer(),
    loaded = new ExcelJS.Workbook();
  await loaded.xlsx.load(bytes);
  expect(loaded.worksheets[0].getCell("A2").value).toBe("أحمد محمد");
  expect(loaded.worksheets[0].views[0].rightToLeft).toBe(true);
});
