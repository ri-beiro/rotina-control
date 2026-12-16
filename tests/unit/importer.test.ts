import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { readWorkbook } from "@/lib/server/importer/parse";
import { coerce, detectTarget, suggestMapping } from "@/lib/server/importer/targets";
import { parseRecurrence } from "@/lib/server/importer/run";

const fixture = (n: string) => readFile(join(process.cwd(), "tests", "fixtures", n));

describe("importador: leitura da planilha de estrutura", () => {
  it("lê as 7 abas e detecta os destinos", async () => {
    const sheets = await readWorkbook(await fixture("planilha-estrutura.xlsx"));
    expect(sheets.map((s) => s.name)).toEqual(["Plano", "Rotina diária", "Semanal", "Ações", "Transportadoras", "Cronograma mensal", "Opções da lista suspensa"]);
    const t = Object.fromEntries(sheets.map((s) => [s.name, detectTarget(s)]));
    expect(t).toMatchObject({ Plano: "nenhum", "Rotina diária": "rotina", Semanal: "semanal", "Ações": "acoes", Transportadoras: "transportadoras", "Cronograma mensal": "cronograma", "Opções da lista suspensa": "opcoes" });
  });
  it("23 temas, semana 21/12/2026 e fórmulas sem valor", async () => {
    const sem = (await readWorkbook(await fixture("planilha-estrutura.xlsx"))).find((s) => s.name === "Semanal")!;
    expect(sem.stats.filled).toBe(23);
    expect(sem.preamble.flatMap((p) => p.dates)[0]).toBe("2026-12-21");
    expect(sem.stats.formulas).toBe(23);
    expect(sem.validations.length).toBeGreaterThan(0);
    const map = suggestMapping(sem, "semanal");
    expect(Object.values(map)).toEqual(expect.arrayContaining(["numero", "tema", "frente", "previsto", "realizado", "percentual", "status"]));
  });
  it("transportadoras: só fórmulas e um erro de fórmula, nenhuma linha preenchida", async () => {
    const tr = (await readWorkbook(await fixture("planilha-estrutura.xlsx"))).find((s) => s.name === "Transportadoras")!;
    expect(tr.stats.filled).toBe(0);
    expect(tr.stats.placeholder).toBe(40);
    expect(tr.stats.formulaErrors).toBe(1);
  });
});

describe("importador: conversão de valores", () => {
  it("não transforma vazio em zero nem fórmula em valor", () => {
    expect(coerce(undefined, "number")).toEqual({ ok: true, value: null });
    expect(coerce({ v: "  " }, "number")).toEqual({ ok: true, value: null });
    expect(coerce({ v: null, f: "A1*2" }, "number")).toEqual({ ok: true, value: null });
  });
  it("não converte erro de fórmula em número", () => {
    expect(coerce({ v: null, e: "#DIV/0!" }, "number").ok).toBe(false);
  });
  it("datas e valores brasileiros", () => {
    expect(coerce({ v: "21/12/2026" }, "date")).toEqual({ ok: true, value: "2026-12-21" });
    expect(coerce({ v: "31/02/2027" }, "date").ok).toBe(false);
    expect(coerce({ v: null, d: "2026-12-21" }, "date")).toEqual({ ok: true, value: "2026-12-21" });
    expect(coerce({ v: "1.234,56" }, "money")).toEqual({ ok: true, value: 1234.56 });
    expect(coerce({ v: "R$ 10,00" }, "money")).toEqual({ ok: true, value: 10 });
    expect(coerce({ v: "Atenção à NF" }, "text")).toEqual({ ok: true, value: "Atenção à NF" });
  });
  it("recorrência da rotina", () => {
    expect(parseRecurrence("Segunda-feira", null).rec).toEqual({ type: "weekly", weekdays: [1] });
    expect(parseRecurrence("Diária", "08:00").rec).toEqual({ type: "business_days" });
    expect(parseRecurrence(null, "Último dia útil").rec).toEqual({ type: "monthly", rule: "last_business_day" });
    expect(parseRecurrence("Quinzenal", null).note).toBeTruthy();
  });
});
