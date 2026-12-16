import "server-only";
import ExcelJS from "exceljs";

/** Valor de célula já normalizado para análise. Fórmulas e erros são preservados como tal, nunca convertidos. */
export interface Cell {
  /** valor literal digitado (null para vazio ou fórmula) */
  v: string | number | boolean | null;
  /** data (ISO yyyy-mm-dd) quando a célula é data */
  d?: string;
  /** fórmula, quando houver (o resultado calculado não é importado) */
  f?: string;
  /** erro de fórmula (#REF!, #DIV/0!…) */
  e?: string;
}
export interface SheetRow { n: number; cells: Record<number, Cell> }
export interface SheetData {
  name: string;
  index: number;
  state: string;
  dims: string;
  headerRow: number | null;
  headers: { col: number; text: string }[];
  rows: SheetRow[]; // somente linhas abaixo do cabeçalho
  preamble: { n: number; texts: string[]; dates: string[] }[]; // linhas acima do cabeçalho (títulos, datas de referência)
  stats: { filled: number; empty: number; formulas: number; formulaErrors: number; dates: number; placeholder: number };
  validations: { range: string; type: string; source: string }[];
}

const ERR = /^#(REF!|DIV\/0!|VALUE!|NAME\?|N\/A|NUM!|NULL!|SPILL!|CALC!)/;

export function isoFromDate(d: Date): string {
  // ExcelJS entrega datas como UTC à meia-noite: usar componentes UTC preserva o dia digitado
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

function cellOf(c: ExcelJS.Cell): Cell | null {
  const val = c.value as unknown;
  if (val == null) return null;
  if (val instanceof Date) return { v: null, d: isoFromDate(val) };
  if (typeof val === "object") {
    const o = val as Record<string, unknown>;
    if ("formula" in o || "sharedFormula" in o) {
      const res = o.result as unknown;
      const err = res && typeof res === "object" && "error" in (res as object) ? String((res as { error: string }).error) : undefined;
      return { v: null, f: String(o.formula ?? o.sharedFormula), ...(err ? { e: err } : {}) };
    }
    if ("error" in o) return { v: null, e: String(o.error) };
    if ("richText" in o) {
      const t = (o.richText as { text: string }[]).map((r) => r.text).join("");
      return t.trim() ? { v: t } : null;
    }
    if ("text" in o) {
      const t = String(o.text ?? "");
      return t.trim() ? { v: t } : null;
    }
    return null;
  }
  if (typeof val === "string") {
    if (!val.trim()) return null;
    if (ERR.test(val.trim())) return { v: null, e: val.trim() };
    return { v: val };
  }
  if (typeof val === "number") {
    // número com formato de data
    const fmt = c.numFmt ?? "";
    if (/[dmy]/i.test(fmt) && !/^\[?h/i.test(fmt) && val > 20000 && val < 80000) return { v: null, d: isoFromDate(new Date(Date.UTC(1899, 11, 30) + val * 86400000)) };
    return { v: val };
  }
  if (typeof val === "boolean") return { v: val };
  return null;
}

export const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();

export async function readWorkbook(buf: Buffer): Promise<SheetData[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const out: SheetData[] = [];
  wb.eachSheet((ws, index) => {
    const grid: SheetRow[] = [];
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      const cells: Record<number, Cell> = {};
      row.eachCell({ includeEmpty: false }, (c, col) => {
        // células mescladas: só a principal carrega valor
        if (c.isMerged && c.master !== c) return;
        const x = cellOf(c);
        if (x) cells[col] = x;
      });
      grid.push({ n, cells });
    });
    // cabeçalho: entre as 20 primeiras linhas, a com mais textos curtos (>= 2)
    let headerRow: number | null = null;
    let best = 1;
    for (const r of grid.filter((g) => g.n <= 20)) {
      const texts = Object.values(r.cells).filter((c) => typeof c.v === "string" && String(c.v).length <= 60).length;
      if (texts > best) { best = texts; headerRow = r.n; }
    }
    const header = grid.find((g) => g.n === headerRow);
    const headers = header ? Object.entries(header.cells).filter(([, c]) => typeof c.v === "string").map(([col, c]) => ({ col: Number(col), text: String(c.v).trim() })) : [];
    const below = grid.filter((g) => headerRow != null && g.n > headerRow);
    let filled = 0, empty = 0, formulas = 0, formulaErrors = 0, dates = 0, placeholder = 0;
    for (const r of below) {
      const cs = Object.values(r.cells);
      formulas += cs.filter((c) => c.f).length;
      formulaErrors += cs.filter((c) => c.e).length;
      dates += cs.filter((c) => c.d).length;
      const literal = cs.filter((c) => !c.f && !c.e && (c.v != null || c.d));
      if (!cs.length) empty++;
      else if (!literal.length) placeholder++;
      else filled++;
    }
    const lastRow = ws.rowCount;
    empty += Math.max(0, lastRow - (headerRow ?? 0) - below.length);
    const dv = ((ws as unknown as { dataValidations?: { model?: Record<string, { type?: string; formulae?: string[] }> } }).dataValidations?.model ?? {});
    out.push({
      name: ws.name,
      index,
      state: ws.state ?? "visible",
      dims: ws.dimensions?.toString?.() ?? "",
      headerRow,
      headers,
      rows: below,
      preamble: grid.filter((g) => headerRow == null || g.n < headerRow).map((g) => ({
        n: g.n,
        texts: Object.values(g.cells).filter((c) => typeof c.v === "string").map((c) => String(c.v)),
        dates: Object.values(g.cells).filter((c) => c.d).map((c) => c.d!),
      })),
      stats: { filled, empty, formulas, formulaErrors, dates, placeholder },
      validations: Object.entries(dv).slice(0, 50).map(([range, m]) => ({ range, type: m.type ?? "", source: (m.formulae ?? []).join(", ") })),
    });
  });
  return out;
}
