import { it, expect } from "vitest";
import { csvCell, csvDocument } from "@/lib/export/csv";
it("neutralises spreadsheet formulas and quotes cells", () => {
  expect(csvCell("=HYPERLINK(\"x\")")).toBe(`"'=HYPERLINK(""x"")"`);
  expect(csvCell("+1")).toBe(`"'+1"`);
  expect(csvCell("@SUM(A1)")).toBe(`"'@SUM(A1)"`);
  expect(csvCell("أحمد")).toBe(`"أحمد"`);
  expect(csvCell(null)).toBe(`""`);
});
it("writes a BOM and CRLF rows", () => {
  expect(csvDocument([["a", "b"], [1, "c"]])).toBe('﻿"a","b"\r\n"1","c"');
});
