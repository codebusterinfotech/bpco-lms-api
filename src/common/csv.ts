// src/common/csv.ts

/**
 * One CSV cell, the same for every export.
 *
 * SEC48: Excel and Google Sheets run a cell that starts with = + - @ (or a tab or carriage
 * return) as a formula, so a learner's name like =HYPERLINK(...) could act on the admin who
 * opens the file. Such text gets an apostrophe in front and shows as plain text. A plain
 * number like -5 is not text that can run, so it stays a number.
 */
export function csvCell(v: unknown): string {
  if (v == null) return '';
  let s: string;
  if (v instanceof Date) s = v.toISOString();
  else if (typeof v === 'boolean') s = v ? 'Yes' : 'No';
  else if (typeof v === 'object') s = JSON.stringify(v);
  else s = String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}
