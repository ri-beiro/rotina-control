import "server-only";
import { norm, type Cell, type SheetData } from "./parse";

export type FieldType = "text" | "date" | "number" | "money" | "int" | "bool";
export interface FieldDef { key: string; label: string; type: FieldType; required?: boolean; synonyms: string[]; computed?: boolean }
export interface TargetDef { key: TargetKey; label: string; sheetNames: string[]; fields: FieldDef[]; description: string }
export type TargetKey = "semanal" | "rotina" | "acoes" | "transportadoras" | "cronograma" | "opcoes" | "nenhum";

const f = (key: string, label: string, type: FieldType, synonyms: string[], extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, type, synonyms, ...extra });

export const TARGETS: TargetDef[] = [
  {
    key: "semanal", label: "Acompanhamento semanal (temas)", sheetNames: ["semanal", "acompanhamento semanal", "temas"],
    description: "Confere os 23 temas e importa os resultados da semana de referência. Nomes dos temas não são alterados.",
    fields: [
      f("numero", "Nº do tema", "int", ["n", "no", "nº", "numero", "num", "item", "#", "n tema", "tema n"]),
      f("tema", "Tema", "text", ["tema", "temas", "assunto", "indicador"], { required: true }),
      f("frente", "Frente", "text", ["frente", "pilar", "area", "frentes"]),
      f("informacao_esperada", "Informação esperada", "text", ["informacao esperada", "informacao", "o que reportar", "meta descricao", "descricao"]),
      f("previsto", "Previsto", "number", ["previsto", "planejado", "meta", "plano", "programado"]),
      f("realizado", "Realizado", "number", ["realizado", "executado", "resultado", "real"]),
      f("percentual", "% (calculado)", "number", ["%", "percentual", "% atingimento", "atingimento", "% realizado"], { computed: true }),
      f("status", "Status", "text", ["status", "situacao", "farol"]),
      f("destaques", "Destaques", "text", ["destaques", "observacoes", "observacao", "comentarios", "obs"]),
      f("desvios", "Desvios", "text", ["desvios", "desvio", "problemas"]),
      f("pendencias", "Pendências", "text", ["pendencias", "pendencia", "proximos passos"]),
    ],
  },
  {
    key: "rotina", label: "Rotina diária (modelos de atividade)", sheetNames: ["rotina diaria", "rotina", "rotina do dia"],
    description: "Cria modelos de atividades recorrentes que ainda não existem. Atividades já cadastradas são mantidas.",
    fields: [
      f("atividade", "Atividade", "text", ["atividade", "atividades", "tarefa", "o que fazer", "acao"], { required: true }),
      f("horario", "Horário", "text", ["horario", "hora", "periodo", "quando", "janela"]),
      f("frequencia", "Frequência", "text", ["frequencia", "recorrencia", "periodicidade", "dia", "dias"]),
      f("frente", "Frente", "text", ["frente", "pilar", "area"]),
      f("local_registro", "Onde registrar", "text", ["onde registrar", "local de registro", "registro", "ferramenta", "sistema"]),
      f("entrega", "Entrega esperada", "text", ["entrega esperada", "entrega", "entregavel", "saida", "resultado esperado"]),
      f("descricao", "Descrição", "text", ["descricao", "detalhamento", "como fazer"]),
    ],
  },
  {
    key: "acoes", label: "Plano de ação", sheetNames: ["acoes", "plano de acao", "acao"],
    description: "Cria ações preenchidas. Linhas vazias, com fórmulas ou espaços reservados são ignoradas.",
    fields: [
      f("codigo", "Código (planilha)", "text", ["codigo", "cod", "id", "n", "no", "n acao", "nº acao"]),
      f("titulo", "Ação", "text", ["acao", "o que", "o que fazer", "titulo", "descricao da acao", "atividade"], { required: true }),
      f("detalhe", "Detalhamento", "text", ["detalhamento", "descricao", "como", "como fazer"]),
      f("frente", "Frente", "text", ["frente", "pilar", "area"], { required: true }),
      f("tema", "Tema", "text", ["tema", "tema relacionado"]),
      f("responsavel", "Responsável", "text", ["responsavel", "quem", "dono", "owner"]),
      f("abertura", "Data de abertura", "date", ["abertura", "data de abertura", "data abertura", "inicio", "data"]),
      f("prazo", "Prazo", "date", ["prazo", "quando", "data limite", "vencimento", "data prazo"]),
      f("prioridade", "Prioridade", "text", ["prioridade", "criticidade"]),
      f("status", "Status", "text", ["status", "situacao"]),
      f("conclusao", "Data de conclusão", "date", ["conclusao", "data de conclusao", "concluido em", "data conclusao"]),
      f("causa", "Causa", "text", ["causa", "porque", "por que", "causa raiz"]),
      f("observacoes", "Observações", "text", ["observacoes", "observacao", "obs", "comentarios"]),
    ],
  },
  {
    key: "transportadoras", label: "Pendências de canhotos (transportadoras)", sheetNames: ["transportadoras", "transportadora", "canhotos", "pendencias"],
    description: "Cria pendências preenchidas e as transportadoras que ainda não existem. Colunas calculadas (dias, faixa, criticidade calculada) não são importadas: o sistema recalcula.",
    fields: [
      f("transportadora", "Transportadora", "text", ["transportadora", "transportador", "empresa"], { required: true }),
      f("documento", "Documento / NF", "text", ["documento nf", "documento", "nf", "nota fiscal", "documento / nf", "doc"], { required: true }),
      f("motivo", "Motivo", "text", ["motivo", "ocorrencia", "descricao"]),
      f("valor", "Valor (R$)", "money", ["valor r$", "valor", "valor (r$)", "montante"]),
      f("abertura", "Abertura", "date", ["abertura", "data de abertura", "data abertura", "data"], { required: true }),
      f("ultimo_contato", "Último contato", "date", ["ultimo contato", "data ultimo contato", "contato"]),
      f("status", "Status", "text", ["status", "situacao"]),
      f("critica", "Crítica (informada)", "text", ["critica", "critico", "e critica"]),
      f("encerramento", "Data de encerramento", "date", ["encerramento", "data de encerramento", "fechamento", "data fechamento"]),
      f("observacao", "Observação", "text", ["observacao", "observacoes", "obs"]),
      f("dias_aberto", "Dias em aberto (calculado)", "number", ["dias em aberto", "dias aberto"], { computed: true }),
      f("faixa", "Faixa / aging (calculado)", "text", ["faixa", "faixa aging", "aging", "faixa (aging)"], { computed: true }),
      f("dias_sem_retorno", "Dias sem retorno (calculado)", "number", ["dias sem retorno"], { computed: true }),
      f("dias_resposta", "Dias para resposta (calculado)", "number", ["dias para resposta", "dias resposta"], { computed: true }),
    ],
  },
  {
    key: "cronograma", label: "Cronograma mensal", sheetNames: ["cronograma mensal", "cronograma", "calendario"],
    description: "Cria atividades planejadas preenchidas (data e atividade).",
    fields: [
      f("data", "Data prevista", "date", ["data", "data prevista", "dia", "quando"], { required: true }),
      f("atividade", "Atividade", "text", ["atividade", "evento", "descricao", "o que", "titulo"], { required: true }),
      f("tipo", "Tipo", "text", ["tipo", "categoria"]),
      f("frente", "Frente", "text", ["frente", "pilar", "area"], { required: true }),
      f("local", "Área / local", "text", ["local", "area", "setor", "area local"]),
      f("responsavel", "Responsável", "text", ["responsavel", "quem", "dono"]),
      f("status", "Status", "text", ["status", "situacao"]),
      f("observacao", "Observações", "text", ["observacao", "observacoes", "obs"]),
    ],
  },
  {
    key: "opcoes", label: "Listas de opções", sheetNames: ["opcoes da lista suspensa", "opcoes", "listas", "lista suspensa", "listas suspensas"],
    description: "Cada coluna é uma lista. Listas equivalentes às do sistema são conferidas; as demais podem ser associadas a uma lista de opções editável.",
    fields: [],
  },
  { key: "nenhum", label: "Não importar", sheetNames: [], description: "A aba é analisada, mas nada é importado.", fields: [] },
];

export const targetDef = (k: string) => TARGETS.find((t) => t.key === k) ?? TARGETS.at(-1)!;

/** Pontuação de semelhança entre cabeçalho e sinônimo (0 a 1). */
function score(header: string, syn: string): number {
  const h = norm(header), s = norm(syn);
  if (!h || !s) return 0;
  if (h === s) return 1;
  if (h.replace(/ /g, "") === s.replace(/ /g, "")) return 0.95;
  const hw = h.split(" "), sw = s.split(" ");
  if (sw.every((w) => hw.includes(w))) return 0.8 - Math.min(0.3, (hw.length - sw.length) * 0.08);
  return 0;
}

export function suggestMapping(sheet: SheetData, target: TargetKey): Record<string, string> {
  const def = targetDef(target);
  const map: Record<string, string> = {};
  const used = new Set<string>();
  const cands: { col: number; key: string; s: number }[] = [];
  for (const h of sheet.headers) for (const fd of def.fields) {
    const s = Math.max(...fd.synonyms.map((x) => score(h.text, x)), score(h.text, fd.label));
    if (s >= 0.6) cands.push({ col: h.col, key: fd.key, s });
  }
  cands.sort((a, b) => b.s - a.s);
  for (const c of cands) {
    if (map[c.col] || used.has(c.key)) continue;
    map[c.col] = c.key;
    used.add(c.key);
  }
  return map;
}

export function detectTarget(sheet: SheetData): TargetKey {
  const n = norm(sheet.name);
  for (const t of TARGETS) if (t.sheetNames.some((s) => n === s)) return t.key;
  for (const t of TARGETS) if (t.sheetNames.some((s) => n.includes(s) && s.length > 4)) return t.key;
  // pelo cabeçalho
  let best: TargetKey = "nenhum", bestN = 1;
  for (const t of TARGETS.filter((x) => x.fields.length)) {
    const m = Object.keys(suggestMapping(sheet, t.key)).length;
    if (m > bestN + 1) { best = t.key; bestN = m; }
  }
  return best;
}

// ---------------------------------------------------------------- valores
export type Coerced = { ok: true; value: string | number | boolean | null } | { ok: false; error: string };

export function coerce(cell: Cell | undefined, type: FieldType): Coerced {
  if (!cell) return { ok: true, value: null };
  if (cell.e) return { ok: false, error: `erro de fórmula ${cell.e}` };
  if (cell.f) return { ok: true, value: null }; // fórmula: não é importada como valor
  if (type === "date") {
    if (cell.d) return { ok: true, value: cell.d };
    if (typeof cell.v === "string") {
      const m = cell.v.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
      if (m) {
        const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
        const iso = `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
        const dt = new Date(`${iso}T00:00:00Z`);
        if (!Number.isNaN(dt.getTime()) && dt.getUTCDate() === Number(m[1])) return { ok: true, value: iso };
      }
      const iso = cell.v.trim().match(/^\d{4}-\d{2}-\d{2}/)?.[0];
      if (iso) return { ok: true, value: iso };
      return { ok: false, error: `data inválida "${cell.v}"` };
    }
    if (typeof cell.v === "number" && cell.v > 20000 && cell.v < 80000) {
      const dt = new Date(Date.UTC(1899, 11, 30) + cell.v * 86400000);
      return { ok: true, value: dt.toISOString().slice(0, 10) };
    }
    return { ok: false, error: "data inválida" };
  }
  if (type === "number" || type === "money" || type === "int") {
    let n: number | null = null;
    if (typeof cell.v === "number") n = cell.v;
    else if (typeof cell.v === "string") {
      const s = cell.v.replace(/R\$\s?/i, "").replace(/\s/g, "").trim();
      if (!s || s === "-" || s === "—") return { ok: true, value: null };
      const br = /,\d{1,2}$/.test(s) || /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s);
      const parsed = Number(br ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, ""));
      if (!Number.isFinite(parsed)) return { ok: false, error: `número inválido "${cell.v}"` };
      n = parsed;
    } else if (cell.d) return { ok: false, error: "data em campo numérico" };
    if (n == null) return { ok: true, value: null };
    if (n < 0) return { ok: false, error: "valor negativo" };
    if (type === "int" && !Number.isInteger(n)) return { ok: false, error: "esperado número inteiro" };
    return { ok: true, value: type === "money" ? Math.round(n * 100) / 100 : n };
  }
  if (type === "bool") {
    if (typeof cell.v === "boolean") return { ok: true, value: cell.v };
    const s = norm(String(cell.v ?? ""));
    if (["sim", "s", "x", "true", "verdadeiro", "1"].includes(s)) return { ok: true, value: true };
    if (["nao", "n", "false", "falso", "0", ""].includes(s)) return { ok: true, value: false };
    return { ok: false, error: `esperado Sim/Não, recebido "${cell.v}"` };
  }
  if (cell.d) {
    const [y, m, d] = cell.d.split("-");
    return { ok: true, value: `${d}/${m}/${y}` };
  }
  const s = String(cell.v ?? "").trim();
  return { ok: true, value: s ? s : null };
}

export function displayCell(c: Cell | undefined): string {
  if (!c) return "";
  if (c.e) return c.e;
  if (c.f) return `=${c.f}`;
  if (c.d) { const [y, m, d] = c.d.split("-"); return `${d}/${m}/${y}`; }
  return String(c.v ?? "");
}
