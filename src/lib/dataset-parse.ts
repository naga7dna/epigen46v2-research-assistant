/**
 * Client-side CSV / XLSX parsing for the Research Agent.
 *
 * Files are read in the browser (no upload round-trip) and normalized into
 * the dataset shape the analysis engine already understands:
 *   { name, rows: Record<column, value>[], columns: { name, type }[] }
 * plus a compact profile the planner and reports can consume as text.
 */

import * as XLSX from "xlsx";

export type ParsedDataset = {
  name: string;
  sheetName?: string;
  rowCount: number;
  columnCount: number;
  columns: { name: string; type: "numeric" | "categorical" | "text" | "date" }[];
  rows: Record<string, number | string | null>[];
  /* first rows for previews (agent chat + document tables) */
  previewRows: Record<string, number | string | null>[];
  profileText: string;
};

function detectType(values: (number | string | null)[]): ParsedDataset["columns"][number]["type"] {
  const nonNull = values.filter((v) => v !== null && v !== undefined && String(v).trim() !== "");
  if (nonNull.length === 0) return "text";
  const numeric = nonNull.filter((v) => typeof v === "number" || (String(v).trim() !== "" && !isNaN(Number(String(v).replace(/[, %]/g, "")))));
  if (numeric.length >= nonNull.length * 0.85) return "numeric";
  const unique = new Set(nonNull.map((v) => String(v)));
  if (unique.size <= Math.max(2, nonNull.length * 0.2)) return "categorical";
  const dateish = nonNull.filter((v) => !isNaN(Date.parse(String(v))));
  if (dateish.length >= nonNull.length * 0.8) return "date";
  return "text";
}

function coerceValue(raw: unknown): number | string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return raw;
  if (typeof raw === "boolean") return raw ? 1 : 0;
  const s = String(raw).trim();
  if (s === "") return null;
  const n = Number(s.replace(/,/g, ""));
  if (!isNaN(n) && /^-?\d[\d.,]*$/.test(s)) return n;
  return s;
}

/** Build the dataset object from an array-of-arrays sheet (header row first). */
function buildDataset(name: string, aoa: unknown[][], sheetName?: string): ParsedDataset {
  /* trim fully-empty rows/cols */
  const grid = aoa.filter((r) => Array.isArray(r) && r.some((c) => c !== null && c !== undefined && String(c).trim() !== ""));
  if (grid.length < 2) throw new Error("The file needs a header row and at least one data row");

  const header = grid[0].map((h, i) => {
    const label = String(h ?? "").trim();
    return label || `Column ${i + 1}`;
  });
  /* de-duplicate header names (col, col_2, …) */
  const seen = new Map<string, number>();
  const columns = header.map((h) => {
    const n = (seen.get(h) ?? 0) + 1;
    seen.set(h, n);
    return n === 1 ? h : `${h}_${n}`;
  });

  const rawRows = grid.slice(1).map((r) => {
    const obj: Record<string, number | string | null> = {};
    columns.forEach((c, i) => (obj[c] = coerceValue(r[i])));
    return obj;
  });

  const colTypes = columns.map((c) => detectType(rawRows.map((r) => r[c])));
  const typedCols = columns.map((c, i) => ({ name: c, type: colTypes[i] }));

  /* compact profile for prompts: names, types, numeric summaries */
  const profileLines = typedCols.map((c) => {
    const vals = rawRows.map((r) => r[c.name]);
    if (c.type === "numeric") {
      const nums = vals.filter((v): v is number => typeof v === "number");
      if (nums.length) {
        const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
        const min = Math.min(...nums);
        const max = Math.max(...nums);
        return `  - ${c.name} (numeric): mean ${mean.toFixed(2)}, range ${min}–${max}, ${nums.length} values`;
      }
    }
    if (c.type === "categorical") {
      const levels = [...new Set(vals.filter((v) => v != null).map((v) => String(v)))];
      return `  - ${c.name} (categorical): ${levels.length} levels — ${levels.slice(0, 6).join(", ")}${levels.length > 6 ? ", …" : ""}`;
    }
    const sample = vals.find((v) => v != null);
    return `  - ${c.name} (${c.type})${sample !== undefined ? `: e.g. "${String(sample).slice(0, 40)}"` : ""}`;
  });

  const profileText =
    `Dataset "${name}"${sheetName ? ` (sheet: ${sheetName})` : ""}: ${rawRows.length} rows × ${columns.length} columns\nColumns:\n${profileLines.join("\n")}`;

  return {
    name,
    sheetName,
    rowCount: rawRows.length,
    columnCount: columns.length,
    columns: typedCols,
    rows: rawRows,
    previewRows: rawRows.slice(0, 6),
    profileText,
  };
}

/** Parse a .csv / .xlsx / .xls file picked by the user. */
export async function parseFileToDataset(file: File): Promise<ParsedDataset> {
  const baseName = file.name.replace(/\.(csv|xlsx|xls|tsv)$/i, "");
  const buf = await file.arrayBuffer();

  if (/\.csv$/i.test(file.name)) {
    const text = new TextDecoder("utf-8").decode(buf);
    const wb = XLSX.read(text, { type: "string", raw: false });
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
    return buildDataset(baseName, aoa, wb.SheetNames[0]);
  }

  const wb = XLSX.read(buf, { type: "array" });
  const sheetName = wb.SheetNames[0];
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], { header: 1, raw: true, defval: null });
  return buildDataset(baseName, aoa, sheetName);
}
