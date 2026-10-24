/**
 * One CSV cell: quoted, with embedded quotes doubled, and a leading = + - @ tab or CR prefixed
 * with ' so spreadsheet apps don't run it as a formula (CSV injection).
 */
export function csvCell(value: unknown) {
  return `"${String(value ?? "")
    .replace(/^[=+\-@\t\r]/, "'$&")
    .replaceAll('"', '""')}"`;
}

/** A UTF-8 CSV document with BOM (so Excel reads Arabic correctly) and CRLF line endings. */
export function csvDocument(rows: unknown[][]) {
  return "﻿" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}
