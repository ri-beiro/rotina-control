import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { sql, tx, type Tx } from "../db";
import { UserError } from "../action";
import { logEvent } from "../log";
import { createUploadTarget, getObject, removeObjects } from "../storage";
import { readWorkbook, norm, type Cell, type SheetData } from "./parse";
import { TARGETS, coerce, detectTarget, displayCell, suggestMapping, targetDef, type TargetKey } from "./targets";
import { addDays, formatDateBR, isISODate, startOfWeek, todayISO } from "@/lib/domain/dates";
import { ACTION_PRIORITY, ACTION_STATUS, CARRIER_STATUS, FRONTS, SCHEDULE_STATUS, SCHEDULE_TYPE, WEEKLY_STATUS, type FrontCode } from "@/lib/domain/labels";
import type { Recurrence } from "@/lib/domain/rules";

const MAX_BYTES = 25 * 1024 * 1024;
const MAX_ROWS = 20000;
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface SheetPlan {
  name: string; index: number; state: string; headerRow: number | null; headers: { col: number; text: string }[];
  stats: SheetData["stats"]; validations: SheetData["validations"]; preamble: string[];
  target: TargetKey; mapping: Record<string, string>; params: { week_ref?: string | null };
  optionMap?: Record<string, string>;
  counts?: Record<string, number>;
  unmatchedHeaders?: string[];
}
export interface Analysis { sheets: SheetPlan[]; fileName: string; previousImport?: { id: string; at: string } | null }

export const OPTION_KEYS: Record<string, { label: string; synonyms: string[] }> = {
  incident_types: { label: "Tipos de ocorrência", synonyms: ["tipo de ocorrencia", "tipos de ocorrencia", "ocorrencias", "tipo ocorrencia"] },
  inspection_areas: { label: "Áreas de inspeção", synonyms: ["area", "areas", "area inspecionada", "areas de inspecao", "local"] },
  contact_channels: { label: "Canais de contato", synonyms: ["canal", "canais", "meio de contato", "canal de contato"] },
  document_types: { label: "Tipos de documento", synonyms: ["tipo de documento", "tipos de documento", "documentos"] },
  frequencies: { label: "Frequências", synonyms: ["frequencia", "frequencias", "periodicidade", "recorrencia"] },
  defect_opening_status: { label: "Status de abertura (defeitos)", synonyms: ["status de abertura", "status abertura"] },
  defect_closing_status: { label: "Status de fechamento (defeitos)", synonyms: ["status de fechamento", "status fechamento", "status baixa"] },
  carrier_reasons: { label: "Motivos de pendência (canhotos)", synonyms: ["motivo", "motivos", "motivo pendencia"] },
};
const SYSTEM_LISTS: Record<string, { label: string; values: string[] }> = {
  "sistema:frentes": { label: "Frentes", values: FRONTS.map((f) => f.label) },
  "sistema:status_semanal": { label: "Status dos temas", values: WEEKLY_STATUS.map((o) => o.label) },
  "sistema:status_acao": { label: "Status das ações", values: [...ACTION_STATUS.map((o) => o.label), "Atrasada"] },
  "sistema:prioridade": { label: "Prioridades", values: ACTION_PRIORITY.map((o) => o.label) },
  "sistema:status_transportadora": { label: "Status das pendências", values: CARRIER_STATUS.map((o) => o.label) },
  "sistema:tipo_cronograma": { label: "Tipos do cronograma", values: SCHEDULE_TYPE.map((o) => o.label) },
  "sistema:status_cronograma": { label: "Status do cronograma", values: SCHEDULE_STATUS.map((o) => o.label) },
};
export const OPTION_TARGETS = { ...Object.fromEntries(Object.entries(OPTION_KEYS).map(([k, v]) => [k, v.label])), ...Object.fromEntries(Object.entries(SYSTEM_LISTS).map(([k, v]) => [k, `Lista fixa do sistema: ${v.label}`])) };

// --------------------------------------------------------- normalizações
function frontOf(s: unknown): FrontCode | null {
  const n = norm(String(s ?? ""));
  if (!n) return null;
  if (/^(seg|sst|seguranca)/.test(n)) return "seguranca";
  if (/^(qual|qualidade)/.test(n)) return "qualidade";
  if (/^(canh|transp)/.test(n)) return "canhotos";
  return null;
}
function mapEnum(s: unknown, table: [RegExp, string][]): string | null {
  const n = norm(String(s ?? ""));
  if (!n) return null;
  for (const [re, v] of table) if (re.test(n)) return v;
  return "?";
}
const WEEKLY_MAP: [RegExp, string][] = [[/^(no prazo|ok|verde|em dia|dentro)/, "no_prazo"], [/^(atencao|amarelo|alerta)/, "atencao"], [/^(atrasad|vermelho|critic|fora)/, "atrasado"], [/^(conclu|finaliz|feito|entregue)/, "concluido"]];
const ACTION_MAP: [RegExp, string][] = [[/^(aberta|nao iniciad|pendente|a fazer|novo|nova)/, "aberta"], [/^(em andamento|andamento|iniciad|em execucao)/, "em_andamento"], [/^(conclu|finaliz|feito|fechad)/, "concluida"], [/^atrasad/, "aberta"]];
const PRIORITY_MAP: [RegExp, string][] = [[/^baixa/, "baixa"], [/^media/, "media"], [/^alta/, "alta"], [/^(critica|urgente)/, "critica"]];
const CARRIER_MAP: [RegExp, string][] = [[/^aguardando/, "aguardando_transportadora"], [/^(em tratativa|tratativa)/, "em_tratativa"], [/^acordo/, "acordo_realizado"], [/^escalon/, "escalonada"], [/^(encerrad|fechad|conclu)/, "encerrada"]];
const SCHED_STATUS_MAP: [RegExp, string][] = [[/^previst/, "previsto"], [/^realizad/, "realizado"], [/^reprogramad/, "reprogramado"], [/^cancelad/, "cancelado"]];
const SCHED_TYPE_MAP: [RegExp, string][] = [[/^inspec/, "inspecao"], [/^treinamen/, "treinamento"], [/^(campanha|ativacao)/, "campanha"], [/^reuniao/, "reuniao_recorrente"], [/^(outr|.*)/, "outra"]];

const WEEKDAYS: [RegExp, number][] = [[/segunda/, 1], [/terca/, 2], [/quarta/, 3], [/quinta/, 4], [/sexta/, 5], [/sabado/, 6], [/domingo/, 7]];
export function parseRecurrence(freq: string | null, time: string | null): { rec: Recurrence; note?: string } {
  const t = norm(`${freq ?? ""} ${time ?? ""}`);
  const days = WEEKDAYS.filter(([re]) => re.test(t)).map(([, d]) => d);
  if (days.length) return { rec: { type: "weekly", weekdays: days } };
  if (/ultimo dia/.test(t)) return { rec: { type: "monthly", rule: "last_business_day" } };
  if (/(ate o dia|primeiro dia|inicio do mes)/.test(t)) return { rec: { type: "monthly", rule: "first_business_day" } };
  if (/(diari|todo dia|todos os dias|diariamente|dia util|dias uteis)/.test(t)) return { rec: { type: "business_days" } };
  return { rec: { type: "business_days" }, note: "Frequência não reconhecida: considerada todo dia útil (ajuste em Configurações › Rotina diária)." };
}
const today = () => todayISO();

// --------------------------------------------------------------- análise
function checkFile(name: string, size: number) {
  if (!size) throw new UserError("Arquivo vazio.");
  if (size > MAX_BYTES) throw new UserError("Arquivo acima de 25 MB.");
  if (!/\.xlsx$/i.test(name)) throw new UserError("Envie um arquivo .xlsx (Excel).");
}

const storedPath = (runId: string) => `runs/${runId}/original.xlsx`;

/** Etapa 1a: cria o destino de upload direto (link assinado) para o arquivo da execução. */
export async function prepareImportUpload(name: string, size: number) {
  checkFile(name, size);
  const runId = randomUUID();
  return { runId, target: await createUploadTarget("importacoes", storedPath(runId)) };
}

/** Etapa 1b: analisa o arquivo já enviado ao armazenamento. */
export async function analyzeStoredUpload(runId: string, fileName: string) {
  let buf: Buffer;
  try {
    buf = await getObject("importacoes", storedPath(runId));
  } catch {
    throw new UserError("Arquivo não encontrado. Envie a planilha novamente.");
  }
  try {
    return await analyzeBuffer(runId, fileName, buf);
  } catch (e) {
    await removeObjects("importacoes", [storedPath(runId)]).catch(() => {});
    throw e;
  }
}

async function analyzeBuffer(runId: string, fileName: string, buf: Buffer) {
  const file = { name: fileName };
  checkFile(fileName, buf.length);
  const [dup] = await sql()`select 1 from import_runs where id = ${runId}`;
  if (dup) throw new UserError("Esta execução já foi analisada.");
  if (buf.length < 4 || buf.readUInt32BE(0) !== 0x504b0304) throw new UserError("O arquivo não é um XLSX válido.");
  let sheets: SheetData[];
  try {
    sheets = await readWorkbook(buf);
  } catch {
    throw new UserError("Não foi possível ler a planilha. Verifique se o arquivo não está protegido ou corrompido.");
  }
  if (!sheets.length) throw new UserError("A planilha não tem abas.");
  if (sheets.reduce((a, s) => a + s.rows.length, 0) > MAX_ROWS) throw new UserError(`A planilha excede ${MAX_ROWS} linhas preenchidas.`);
  const sha = createHash("sha256").update(buf).digest("hex");
  const [prev] = await sql()`select id, confirmed_at from import_runs where file_sha256 = ${sha} and status = 'confirmado' order by confirmed_at desc limit 1`;

  const plans: SheetPlan[] = sheets.map((s) => {
    const target = detectTarget(s);
    const plan: SheetPlan = {
      name: s.name, index: s.index, state: s.state, headerRow: s.headerRow, headers: s.headers, stats: s.stats, validations: s.validations,
      preamble: s.preamble.flatMap((p) => [...p.texts, ...p.dates.map((d) => formatDateBR(d))]).slice(0, 12),
      target, mapping: target === "opcoes" ? {} : suggestMapping(s, target), params: {},
    };
    if (target === "semanal") plan.params.week_ref = s.preamble.flatMap((p) => p.dates)[0] ?? firstDateInColumn(s, ["semana", "data", "data de referencia"]);
    return plan;
  });
  await tx(async (t) => {
    await t`insert into import_runs (id, file_name, file_sha256, file_size, status, analysis)
            values (${runId}, ${file.name.slice(0, 200)}, ${sha}, ${buf.length}, 'analisado', ${t.json({ sheets: [], fileName: file.name } as never)})`;
    for (const s of sheets) {
      const rows = s.rows.filter((r) => Object.keys(r.cells).length);
      for (let i = 0; i < rows.length; i += 500) {
        const chunk = rows.slice(i, i + 500).map((r) => ({ import_run_id: runId, sheet: s.name, row_number: r.n, raw: r.cells, outcome: "ignorado" }));
        await t`insert into import_rows ${t(chunk.map((c) => ({ ...c, raw: t.json(c.raw as never) })) as never)}`;
      }
    }
  });
  for (const p of plans) await planSheet(runId, p);
  await sql()`update import_runs set analysis = ${sql().json({ sheets: plans, fileName: file.name, previousImport: prev ? { id: prev.id, at: prev.confirmed_at } : null } as never)}, updated_at = now() where id = ${runId}`;
  await logEvent("info", "import", "Planilha analisada", { runId, file: file.name, sheets: plans.map((p) => `${p.name}→${p.target}`) });
  return { id: runId };
}

function firstDateInColumn(s: SheetData, names: string[]): string | null {
  const h = s.headers.find((x) => names.includes(norm(x.text)));
  if (!h) return null;
  for (const r of s.rows) { const c = r.cells[h.col]; if (c?.d) return c.d; }
  return null;
}

// ------------------------------------------------------- planejamento
interface Ctx {
  fronts: Record<string, string>;
  themes: { id: string; number: number; name: string; front: string; expected_info: string | null }[];
  routineNames: Set<string>;
  carriers: Map<string, string>;
  pendingKeys: Set<string>;
  actionKeys: Set<string>;
  scheduleKeys: Set<string>;
  options: Record<string, unknown>;
  tracking: Map<string, Record<string, unknown>>; // theme_id → valores atuais da semana
  seen: Set<string>;
}

async function loadCtx(weekRef: string | null): Promise<Ctx> {
  const s = sql();
  const [fronts, themes, routine, carriers, pending, actions, sched, opts] = await Promise.all([
    s`select id, code from fronts`,
    s`select t.id, t.number, t.name, f.code as front, t.expected_info from themes t join fronts f on f.id = t.front_id`,
    s`select name from daily_routine_templates where valid_to is null or valid_to >= ${today()}`,
    s`select id, name from carriers where deleted_at is null`,
    s`select c.name, p.document_number from carrier_pending_items p join carriers c on c.id = p.carrier_id where p.deleted_at is null`,
    s`select a.title, f.code, a.opened_on from action_plans a join fronts f on f.id = a.front_id where a.deleted_at is null`,
    s`select m.title, m.planned_date from monthly_schedule m where m.deleted_at is null`,
    s`select value from app_settings where key = 'options'`,
  ]);
  const tracking = new Map<string, Record<string, unknown>>();
  if (weekRef) {
    const rows = await s`select w.* from weekly_tracking w join weekly_periods p on p.id = w.weekly_period_id where p.week_start = ${startOfWeek(weekRef)}`;
    for (const r of rows) tracking.set(r.theme_id as string, r as Record<string, unknown>);
  }
  return {
    fronts: Object.fromEntries(fronts.map((f) => [f.code, f.id])),
    themes: themes as never,
    routineNames: new Set(routine.map((r) => norm(r.name as string))),
    carriers: new Map(carriers.map((c) => [norm(c.name as string), c.id as string])),
    pendingKeys: new Set(pending.map((p) => `${norm(p.name as string)}|${norm(p.document_number as string)}`)),
    actionKeys: new Set(actions.map((a) => `${norm(a.title as string)}|${a.code}|${String(a.opened_on).slice(0, 10)}`)),
    scheduleKeys: new Set(sched.map((m) => `${norm(m.title as string)}|${String(m.planned_date instanceof Date ? m.planned_date.toISOString() : m.planned_date).slice(0, 10)}`)),
    options: (opts[0]?.value ?? {}) as Record<string, unknown>,
    tracking,
    seen: new Set(),
  };
}

type Planned = { outcome: "valido" | "ignorado" | "erro" | "duplicado"; message: string | null; mapped: Record<string, unknown> | null; target: string };

/** Aplica o mapeamento a uma linha: converte valores, valida e verifica duplicidade. */
function planRow(plan: SheetPlan, cells: Record<number, Cell>, ctx: Ctx): Planned {
  const def = targetDef(plan.target);
  const target = plan.target;
  if (target === "nenhum") return { outcome: "ignorado", message: "Aba marcada para não importar.", mapped: null, target };
  const v: Record<string, unknown> = {};
  const errors: string[] = [];
  const notes: string[] = [];
  let literal = 0;
  let computedSkipped = 0;
  for (const [col, key] of Object.entries(plan.mapping)) {
    const fd = def.fields.find((x) => x.key === key);
    if (!fd) continue;
    const cell = cells[Number(col)];
    if (fd.computed) { if (cell?.f || cell?.e) computedSkipped++; continue; }
    // números como texto livre em previsto/realizado do semanal
    const type = target === "semanal" && (key === "previsto" || key === "realizado") ? "text" : fd.type;
    const c = coerce(cell, type);
    if (!c.ok) { errors.push(`${fd.label}: ${c.error}`); continue; }
    if (cell?.f && !cell.e) notes.push(`${fd.label}: fórmula não importada`);
    if (c.value != null && c.value !== "") { v[key] = c.value; literal++; }
  }
  if (computedSkipped) notes.push(`${computedSkipped} coluna(s) calculada(s) ignorada(s): o sistema recalcula`);
  // linhas sem nenhum valor literal (vazias, só fórmulas, espaços reservados)
  if (!literal && !errors.length) return { outcome: "ignorado", message: notes.length ? "Linha só com fórmulas ou espaço reservado." : "Linha sem dados nas colunas mapeadas.", mapped: null, target };
  for (const fd of def.fields.filter((x) => x.required)) if (v[fd.key] == null && !(target === "semanal" && fd.key === "tema" && v.numero != null)) errors.push(`${fd.label} não informado(a)`);
  const fail = (): Planned => ({ outcome: "erro", message: errors.join("; "), mapped: v, target });

  switch (target) {
    case "semanal": {
      const num = v.numero != null ? Number(v.numero) : null;
      const th = (num != null ? ctx.themes.find((t) => t.number === num) : null) ?? ctx.themes.find((t) => norm(t.name) === norm(String(v.tema ?? "")));
      if (!th) errors.push(`Tema ${num ?? `"${v.tema}"`} não encontrado entre os temas cadastrados`);
      if (!plan.params.week_ref) errors.push("Semana de referência não definida (informe na revisão)");
      let status: string | null = null;
      if (v.status != null) { status = mapEnum(v.status, WEEKLY_MAP); if (status === "?") errors.push(`Status "${v.status}" não reconhecido`); }
      if (errors.length) return fail();
      if (th && v.tema && norm(String(v.tema)) !== norm(th.name)) notes.push("nome do tema difere do cadastro: mantido o nome atual");
      const key = `semanal|${th!.id}`;
      if (ctx.seen.has(key)) return { outcome: "duplicado", message: "Tema repetido na planilha.", mapped: v, target };
      ctx.seen.add(key);
      const num2 = (x: unknown) => { const c = coerce({ v: x as string }, "number"); return c.ok && typeof c.value === "number" ? c.value : null; };
      const payload = {
        theme_id: th!.id, theme_label: `${th!.number}. ${th!.name}`,
        expected_info: v.informacao_esperada ?? null,
        planned: v.previsto != null ? num2(v.previsto) : null, planned_text: v.previsto != null && num2(v.previsto) == null ? String(v.previsto) : null,
        actual: v.realizado != null ? num2(v.realizado) : null, actual_text: v.realizado != null && num2(v.realizado) == null ? String(v.realizado) : null,
        status, highlights: v.destaques ?? null, deviations: v.desvios ?? null, pending_notes: v.pendencias ?? null,
      };
      const cur = ctx.tracking.get(th!.id) ?? {};
      const fields = ["planned", "planned_text", "actual", "actual_text", "status", "highlights", "deviations", "pending_notes"] as const;
      const fill = fields.filter((k) => payload[k] != null && (cur[k] == null || cur[k] === ""));
      const conflict = fields.filter((k) => payload[k] != null && cur[k] != null && cur[k] !== "" && String(Number(cur[k]) || cur[k]) !== String(payload[k]));
      const themeFill = payload.expected_info != null && !th!.expected_info;
      if (conflict.length) notes.push(`valores já registrados no sistema foram mantidos (${conflict.length} campo(s))`);
      if (!fill.length && !themeFill) return { outcome: "duplicado", message: ["Tema já cadastrado; nada novo a importar", ...notes].join(". "), mapped: payload, target };
      return { outcome: "valido", message: notes.join("; ") || null, mapped: { ...payload, fill, themeFill }, target };
    }
    case "rotina": {
      const front = v.frente != null ? frontOf(v.frente) : null;
      if (v.frente != null && !front) errors.push(`Frente "${v.frente}" não reconhecida`);
      if (errors.length) return fail();
      const key = norm(String(v.atividade));
      if (ctx.routineNames.has(key)) return { outcome: "duplicado", message: "Atividade já cadastrada na rotina.", mapped: v, target };
      if (ctx.seen.has(`rotina|${key}`)) return { outcome: "duplicado", message: "Atividade repetida na planilha.", mapped: v, target };
      ctx.seen.add(`rotina|${key}`);
      const { rec, note } = parseRecurrence((v.frequencia as string) ?? null, (v.horario as string) ?? null);
      if (note) notes.push(note);
      return { outcome: "valido", message: notes.join("; ") || null, mapped: { ...v, front, recurrence: rec }, target };
    }
    case "acoes": {
      const front = frontOf(v.frente);
      if (v.frente != null && !front) errors.push(`Frente "${v.frente}" não reconhecida`);
      let status = "aberta";
      if (v.status != null) { const s = mapEnum(v.status, ACTION_MAP); if (s === "?") errors.push(`Status "${v.status}" não reconhecido`); else status = s!; if (norm(String(v.status)).startsWith("atrasad")) notes.push("“Atrasada” é calculado pelo prazo; importada como Aberta"); }
      let priority = "media";
      if (v.prioridade != null) { const p = mapEnum(v.prioridade, PRIORITY_MAP); if (p === "?") errors.push(`Prioridade "${v.prioridade}" não reconhecida`); else priority = p!; }
      if (status === "concluida" && !v.conclusao) errors.push("Ação concluída sem data de conclusão");
      if (v.prazo && v.abertura && String(v.prazo) < String(v.abertura)) errors.push("Prazo anterior à abertura");
      const th = v.tema != null ? ctx.themes.find((t) => t.number === Number(String(v.tema).match(/^\d+/)?.[0]) || norm(t.name) === norm(String(v.tema))) : null;
      if (v.tema != null && !th) notes.push(`tema "${v.tema}" não encontrado: ação sem tema`);
      if (errors.length) return fail();
      const opened = (v.abertura as string) ?? today();
      if (!v.abertura) notes.push("abertura não informada: usada a data da importação");
      const key = `${norm(String(v.titulo))}|${front}|${opened}`;
      if (ctx.actionKeys.has(key)) return { outcome: "duplicado", message: "Ação já cadastrada (mesmo título, frente e abertura).", mapped: v, target };
      if (ctx.seen.has(key)) return { outcome: "duplicado", message: "Ação repetida na planilha.", mapped: v, target };
      ctx.seen.add(key);
      return { outcome: "valido", message: notes.join("; ") || null, mapped: { ...v, front, status, priority, opened_on: opened, theme_id: th?.id ?? null }, target };
    }
    case "transportadoras": {
      let status = "aguardando_transportadora";
      if (v.status != null) { const s = mapEnum(v.status, CARRIER_MAP); if (s === "?") errors.push(`Status "${v.status}" não reconhecido`); else status = s!; }
      let critical = false;
      if (v.critica != null) { const c = coerce({ v: String(v.critica) }, "bool"); if (c.ok) critical = !!c.value; else notes.push("crítica: valor não reconhecido, considerada Não"); }
      if (status === "encerrada" && !v.encerramento) errors.push("Pendência encerrada sem data de encerramento");
      if (v.encerramento && v.abertura && String(v.encerramento) < String(v.abertura)) errors.push("Encerramento anterior à abertura");
      if (v.ultimo_contato && v.abertura && String(v.ultimo_contato) < String(v.abertura)) errors.push("Último contato anterior à abertura");
      if (v.ultimo_contato && String(v.ultimo_contato) > today()) errors.push("Último contato no futuro");
      if (errors.length) return fail();
      const key = `${norm(String(v.transportadora))}|${norm(String(v.documento))}`;
      if (ctx.pendingKeys.has(key)) return { outcome: "duplicado", message: "Pendência já cadastrada (mesma transportadora e documento).", mapped: v, target };
      if (ctx.seen.has(key)) return { outcome: "duplicado", message: "Pendência repetida na planilha.", mapped: v, target };
      ctx.seen.add(key);
      if (!ctx.carriers.has(norm(String(v.transportadora)))) notes.push("transportadora nova será cadastrada");
      return { outcome: "valido", message: notes.join("; ") || null, mapped: { ...v, status, critical }, target };
    }
    case "cronograma": {
      const front = frontOf(v.frente);
      if (v.frente != null && !front) errors.push(`Frente "${v.frente}" não reconhecida`);
      const type = v.tipo != null ? mapEnum(v.tipo, SCHED_TYPE_MAP)! : "outra";
      let status = "previsto";
      if (v.status != null) { const s = mapEnum(v.status, SCHED_STATUS_MAP); if (s === "?") errors.push(`Status "${v.status}" não reconhecido`); else status = s!; }
      if (status === "realizado") errors.push("Status Realizado exige a data de realização: importe como Previsto e registre a realização no sistema");
      if (errors.length) return fail();
      const key = `${norm(String(v.atividade))}|${v.data}`;
      if (ctx.scheduleKeys.has(key) || ctx.seen.has(key)) return { outcome: "duplicado", message: "Atividade já existe no cronograma nesta data.", mapped: v, target };
      ctx.seen.add(key);
      return { outcome: "valido", message: notes.join("; ") || null, mapped: { ...v, front, type, status }, target };
    }
  }
  return { outcome: "ignorado", message: null, mapped: null, target };
}

/** Listas suspensas: cada coluna da aba vira uma linha de importação (row_number = coluna). */
function planOptions(plan: SheetPlan, rows: { row_number: number; raw: Record<number, Cell> }[], ctx: Ctx) {
  const out: { row_number: number; raw: unknown; planned: Planned }[] = [];
  plan.optionMap ??= {};
  for (const h of plan.headers) {
    const values = [...new Set(rows.map((r) => r.raw[h.col]).filter((c) => c && !c.f && !c.e && c.v != null).map((c) => String(c!.v).trim()).filter(Boolean))];
    if (!(String(h.col) in plan.optionMap)) plan.optionMap[String(h.col)] = suggestOptionKey(h.text, values);
    const key = plan.optionMap[String(h.col)];
    let planned: Planned;
    if (!values.length) planned = { outcome: "ignorado", message: "Lista vazia.", mapped: null, target: "opcoes" };
    else if (!key || key === "ignorar") planned = { outcome: "ignorado", message: "Sem correspondência: escolha uma lista na revisão.", mapped: { name: h.text, values }, target: "opcoes" };
    else if (key.startsWith("sistema:")) {
      const sys = SYSTEM_LISTS[key];
      const missing = values.filter((x) => !sys.values.some((y) => norm(y) === norm(x)));
      planned = { outcome: "ignorado", message: `Equivalente à lista fixa do sistema (${sys.label}).${missing.length ? ` Valores sem correspondência: ${missing.join(", ")}.` : " Todos os valores conferem."}`, mapped: { name: h.text, values, key }, target: "opcoes" };
    } else {
      const cur = (ctx.options[key] as unknown[] | undefined) ?? [];
      const curLabels = cur.map((x) => norm(typeof x === "string" ? x : String((x as { label?: string }).label ?? "")));
      const add = values.filter((x) => !curLabels.includes(norm(x)));
      planned = add.length
        ? { outcome: "valido", message: `${add.length} valor(es) novo(s) para "${OPTION_KEYS[key]?.label ?? key}".`, mapped: { name: h.text, values, key, add }, target: "opcoes" }
        : { outcome: "duplicado", message: "Todos os valores já existem na lista.", mapped: { name: h.text, values, key }, target: "opcoes" };
    }
    out.push({ row_number: h.col, raw: { header: h.text, values }, planned });
  }
  return out;
}

function suggestOptionKey(header: string, values: string[]): string {
  const h = norm(header);
  for (const [k, sys] of Object.entries(SYSTEM_LISTS)) {
    const hit = values.filter((x) => sys.values.some((y) => norm(y) === norm(x))).length;
    if (values.length && hit / values.length >= 0.6) return k;
  }
  for (const [k, o] of Object.entries(OPTION_KEYS)) if (o.synonyms.some((s) => h === s || h.startsWith(s))) return k;
  return "ignorar";
}

async function planSheet(runId: string, plan: SheetPlan) {
  const ctx = await loadCtx(plan.params.week_ref ?? null);
  const rows = await sql()`select id, row_number, raw from import_rows where import_run_id = ${runId} and sheet = ${plan.name} order by row_number`;
  const counts: Record<string, number> = { valido: 0, ignorado: 0, erro: 0, duplicado: 0 };
  if (plan.target === "opcoes") {
    const res = planOptions(plan, rows.filter((r) => r.row_number > 0 && r.raw && !("header" in (r.raw as object))) as never, ctx);
    await tx(async (t) => {
      await t`delete from import_rows where import_run_id = ${runId} and sheet = ${`${plan.name} › listas`}`;
      for (const r of res) {
        counts[r.planned.outcome]++;
        await t`insert into import_rows (import_run_id, sheet, row_number, target, raw, mapped, outcome, message)
                values (${runId}, ${`${plan.name} › listas`}, ${r.row_number}, 'opcoes', ${t.json(r.raw as never)}, ${r.planned.mapped ? t.json(r.planned.mapped as never) : null}, ${r.planned.outcome}, ${r.planned.message})`;
      }
      // as linhas originais da aba ficam como "ignorado" (consolidadas por coluna)
      await t`update import_rows set target = 'opcoes', outcome = 'ignorado', mapped = null, message = 'Consolidado por coluna (listas).' where import_run_id = ${runId} and sheet = ${plan.name}`;
    });
  } else {
    await tx(async (t) => {
      await t`delete from import_rows where import_run_id = ${runId} and sheet = ${`${plan.name} › listas`}`;
      const updates = rows.map((r) => ({ id: r.id as string, p: planRow(plan, r.raw as Record<number, Cell>, ctx) }));
      for (const u of updates) counts[u.p.outcome]++;
      for (let i = 0; i < updates.length; i += 300) {
        const chunk = updates.slice(i, i + 300);
        await t`update import_rows r set target = x.target, outcome = x.outcome, message = x.message, mapped = x.mapped::jsonb
                  from (select * from jsonb_to_recordset(${t.json(chunk.map((u) => ({ id: u.id, target: u.p.target, outcome: u.p.outcome, message: u.p.message, mapped: u.p.mapped == null ? null : JSON.stringify(u.p.mapped) })) as never)})
                       as y(id uuid, target text, outcome text, message text, mapped text)) x
                 where r.id = x.id`;
      }
    });
  }
  plan.counts = counts;
  const def = targetDef(plan.target);
  plan.unmatchedHeaders = def.fields.length ? plan.headers.filter((h) => !plan.mapping[String(h.col)]).map((h) => h.text) : [];
}

// ------------------------------------------------------------ revisão
const reviewSchema = z.object({
  sheet: z.string().min(1),
  target: z.enum(TARGETS.map((t) => t.key) as [TargetKey, ...TargetKey[]]),
  mapping: z.record(z.string(), z.string()).default({}),
  optionMap: z.record(z.string(), z.string()).optional(),
  weekRef: z.string().nullable().optional(),
});

export async function updateSheetPlan(runId: string, input: unknown) {
  const v = reviewSchema.parse(input);
  const [run] = await sql()`select status, analysis from import_runs where id = ${runId}`;
  if (!run) throw new UserError("Importação não encontrada.");
  if (run.status !== "analisado") throw new UserError("Esta importação não pode mais ser alterada.");
  const analysis = run.analysis as Analysis;
  const plan = analysis.sheets.find((s) => s.name === v.sheet);
  if (!plan) throw new UserError("Aba não encontrada.");
  const def = targetDef(v.target);
  // cada campo só pode ser usado por uma coluna
  const used = new Set<string>();
  const mapping: Record<string, string> = {};
  for (const [col, key] of Object.entries(v.mapping)) {
    if (!key) continue;
    if (!def.fields.some((f) => f.key === key)) continue;
    if (used.has(key)) throw new UserError(`O campo "${def.fields.find((f) => f.key === key)!.label}" foi associado a mais de uma coluna.`);
    used.add(key);
    mapping[col] = key;
  }
  if (v.weekRef !== undefined && v.weekRef !== null && !isISODate(v.weekRef)) throw new UserError("Data de referência inválida.");
  plan.target = v.target;
  plan.mapping = mapping;
  if (v.optionMap) plan.optionMap = v.optionMap;
  if (v.weekRef !== undefined) plan.params.week_ref = v.weekRef;
  if (v.target === "semanal" && plan.params.week_ref === undefined) plan.params.week_ref = null;
  await planSheet(runId, plan);
  await sql()`update import_runs set analysis = ${sql().json(analysis as never)}, updated_at = now() where id = ${runId}`;
}

/** Sugere o mapeamento automático para um destino escolhido na revisão. */
export async function suggestFor(runId: string, sheet: string, target: TargetKey) {
  const [run] = await sql()`select analysis from import_runs where id = ${runId}`;
  const plan = (run?.analysis as Analysis)?.sheets.find((s) => s.name === sheet);
  if (!plan) throw new UserError("Aba não encontrada.");
  return suggestMapping({ headers: plan.headers } as SheetData, target);
}

export async function getRun(id: string) {
  const [run] = await sql()`select * from import_runs where id = ${id}`;
  if (!run) return null;
  const counts = await sql()`select sheet, outcome, count(*)::int as n from import_rows where import_run_id = ${id} group by sheet, outcome`;
  return { run, counts };
}

export async function runRows(id: string, f: { sheet?: string; outcome?: string; page?: number }) {
  const s = sql();
  const page = Math.max(1, f.page ?? 1);
  const rows = await s`
    select id, sheet, row_number, target, raw, mapped, outcome, message, created_record_id, count(*) over() as total
      from import_rows where import_run_id = ${id}
       ${f.sheet ? s`and sheet = ${f.sheet}` : s``}
       ${f.outcome ? s`and outcome = ${f.outcome}` : s``}
     order by sheet, row_number limit 100 offset ${(page - 1) * 100}`;
  return { rows: rows.map((r) => ({ ...r, display: displayRaw(r.raw) })), total: rows.length ? Number(rows[0].total) : 0, page };
}
function displayRaw(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object") return {};
  if ("header" in (raw as object)) return { lista: String((raw as Any).header), valores: ((raw as Any).values as string[]).join(", ") };
  return Object.fromEntries(Object.entries(raw as Record<string, Cell>).map(([k, c]) => [k, displayCell(c)]));
}

export async function listRuns() {
  return sql()`select id, file_name, file_size, status, summary, created_at, confirmed_at, cancelled_at, undone_at from import_runs order by created_at desc limit 50`;
}

export async function cancelRun(id: string) {
  await tx(async (t) => {
    const [r] = await t`select status from import_runs where id = ${id} for update`;
    if (!r) throw new UserError("Importação não encontrada.");
    if (r.status !== "analisado") throw new UserError("Somente importações ainda não confirmadas podem ser canceladas.");
    await t`update import_runs set status = 'cancelado', cancelled_at = now(), updated_at = now() where id = ${id}`;
  });
}

// ----------------------------------------------------------- confirmação
interface Created { table: string; id: string }
interface Updated { table: string; id: string; fields: Record<string, { old: unknown; new: unknown }> }

export async function confirmRun(id: string) {
  const started = Date.now();
  const result = await tx(async (t) => {
    const [run] = await t`select status, analysis from import_runs where id = ${id} for update`;
    if (!run) throw new UserError("Importação não encontrada.");
    if (run.status !== "analisado") throw new UserError("Esta importação já foi confirmada, cancelada ou desfeita.");
    const analysis = run.analysis as Analysis;
    const rows = await t`select id, sheet, row_number, target, mapped from import_rows where import_run_id = ${id} and outcome = 'valido' order by sheet, row_number`;
    const fronts = Object.fromEntries((await t`select id, code from fronts`).map((f) => [f.code, f.id]));
    const summary: Record<string, number> = { importados: 0, atualizados: 0 };
    const order = ["opcoes", "semanal", "rotina", "transportadoras", "acoes", "cronograma"];
    rows.sort((a, b) => order.indexOf(a.target) - order.indexOf(b.target));
    const weekIds = new Map<string, string>();
    let sortBase = Number((await t`select coalesce(max(sort_order), 0) as m from daily_routine_templates`)[0].m);
    for (const r of rows) {
      const m = r.mapped as Any;
      const created: Created[] = [];
      const updated: Updated[] = [];
      let outcome: "importado" | "atualizado" = "importado";
      let recordId: string | null = null;
      switch (r.target) {
        case "opcoes": {
          const [cur] = await t`select value from app_settings where key = 'options' for update`;
          const opts = { ...((cur?.value as Any) ?? {}) };
          const list: unknown[] = [...((opts[m.key] as unknown[]) ?? [])];
          const isObj = list.some((x) => typeof x === "object");
          const added = (m.add as string[]).map((x) => (isObj ? { value: norm(x).replace(/ /g, "_"), label: x } : x));
          opts[m.key] = [...list, ...added];
          await t`update app_settings set value = ${t.json(opts as never)} where key = 'options'`;
          updated.push({ table: "app_settings", id: "options", fields: { [m.key]: { old: null, new: added } } });
          outcome = "atualizado";
          break;
        }
        case "semanal": {
          const plan = analysis.sheets.find((s) => s.name === r.sheet)!;
          const ref = plan.params.week_ref!;
          const ws = startOfWeek(ref);
          let weekId = weekIds.get(ws);
          if (!weekId) {
            const [ex] = await t`select id from weekly_periods where week_start = ${ws}`;
            if (ex) weekId = ex.id as string;
            else {
              const note = ref === ws ? `Semana importada da planilha (${formatDateBR(ref)}).` : `Semana importada da planilha; data de referência original: ${formatDateBR(ref)}.`;
              const [p] = await t`insert into weekly_periods (week_start, notes, import_run_id) values (${ws}, ${note}, ${id}) returning id`;
              weekId = p.id as string;
              created.push({ table: "weekly_periods", id: weekId });
            }
            await t`insert into weekly_tracking (weekly_period_id, theme_id, expected_info, import_run_id)
                    select ${weekId}, th.id, th.expected_info, ${id} from themes th where th.active
                    on conflict (weekly_period_id, theme_id) do nothing`;
            weekIds.set(ws, weekId);
          }
          if (m.themeFill) {
            const [th] = await t`select expected_info from themes where id = ${m.theme_id} for update`;
            if (!th.expected_info) {
              await t`update themes set expected_info = ${m.expected_info} where id = ${m.theme_id}`;
              updated.push({ table: "themes", id: m.theme_id, fields: { expected_info: { old: null, new: m.expected_info } } });
            }
          }
          const [tr] = await t`select * from weekly_tracking where weekly_period_id = ${weekId} and theme_id = ${m.theme_id} for update`;
          const fields: Record<string, { old: unknown; new: unknown }> = {};
          for (const k of m.fill as string[]) if (tr[k] == null || tr[k] === "") fields[k] = { old: tr[k] ?? null, new: m[k] };
          if (Object.keys(fields).length) {
            const set = Object.fromEntries(Object.entries(fields).map(([k, x]) => [k, x.new]));
            await t`update weekly_tracking set ${t(set as never)}, import_run_id = coalesce(import_run_id, ${id}), updated_at = now() where id = ${tr.id}`;
            updated.push({ table: "weekly_tracking", id: tr.id as string, fields });
          }
          recordId = tr.id as string;
          outcome = "atualizado";
          break;
        }
        case "rotina": {
          const [x] = await t`insert into daily_routine_templates ${t({
            name: m.atividade, description: m.descricao ?? null, time_label: m.horario ?? m.frequencia ?? "Sem horário definido",
            front_id: m.front ? fronts[m.front] : null, record_location: m.local_registro ?? null, expected_delivery: m.entrega ?? null,
            recurrence: t.json(m.recurrence), sort_order: ++sortBase, valid_from: today(), import_run_id: id,
          } as never)} returning id`;
          recordId = x.id as string;
          created.push({ table: "daily_routine_templates", id: recordId });
          break;
        }
        case "transportadoras": {
          const name = String(m.transportadora).trim();
          let [c] = await t`select id from carriers where deleted_at is null and f_unaccent(lower(name)) = f_unaccent(lower(${name}))`;
          if (!c) {
            [c] = await t`insert into carriers (name, notes) values (${name}, ${"Cadastrada pela importação da planilha."}) returning id`;
            created.push({ table: "carriers", id: c.id as string });
          }
          const [p] = await t`insert into carrier_pending_items ${t({
            carrier_id: c.id, document_number: String(m.documento).trim(), reason: m.motivo ?? null, amount: m.valor ?? null,
            opened_on: m.abertura, status: m.status, is_critical: m.critical, closed_on: m.status === "encerrada" ? m.encerramento : null,
            notes: m.observacao ?? null, import_run_id: id,
          } as never)} returning id`;
          recordId = p.id as string;
          created.push({ table: "carrier_pending_items", id: recordId });
          if (m.ultimo_contato) {
            const [ct] = await t`insert into carrier_contacts (pending_item_id, contact_at, channel, description)
                                 values (${recordId}, ${`${m.ultimo_contato}T12:00:00-03:00`}, 'Outro', 'Último contato registrado na planilha original (importação).') returning id`;
            created.push({ table: "carrier_contacts", id: ct.id as string });
          }
          break;
        }
        case "acoes": {
          const notes = [m.observacoes, m.codigo ? `Código na planilha original: ${m.codigo}` : null].filter(Boolean).join("\n") || null;
          const [a] = await t`insert into action_plans ${t({
            title: m.titulo, description: m.detalhe ?? null, front_id: fronts[m.front], theme_id: m.theme_id, origin: "manual",
            owner_name: m.responsavel ?? null, opened_on: m.opened_on, due_date: m.prazo ?? null, priority: m.priority, status: m.status,
            completed_on: m.status === "concluida" ? m.conclusao : null, cause: m.causa ?? null, notes,
          } as never)} returning id`;
          recordId = a.id as string;
          created.push({ table: "action_plans", id: recordId });
          break;
        }
        case "cronograma": {
          const [s] = await t`insert into monthly_schedule ${t({
            type: m.type, title: m.atividade, front_id: fronts[m.front], location: m.local ?? null, planned_date: m.data,
            owner_name: m.responsavel ?? null, status: m.status, notes: m.observacao ?? null, import_run_id: id,
          } as never)} returning id`;
          recordId = s.id as string;
          created.push({ table: "monthly_schedule", id: recordId });
          break;
        }
      }
      if (outcome === "atualizado" && !updated.length && !created.length) continue; // nada mudou (corrida): mantém "valido"
      summary[outcome === "importado" ? "importados" : "atualizados"]++;
      await t`update import_rows set outcome = ${outcome}, created_record_id = ${recordId},
                mapped = mapped || ${t.json({ __created: created, __updated: updated } as never)} where id = ${r.id}`;
    }
    const [c] = await t`select count(*) filter (where outcome = 'erro')::int as erros, count(*) filter (where outcome = 'duplicado')::int as duplicados,
                               count(*) filter (where outcome = 'ignorado')::int as ignorados from import_rows where import_run_id = ${id}`;
    const final: Record<string, unknown> & { importados: number; atualizados: number } = { importados: summary.importados, atualizados: summary.atualizados, ...c, sheets: analysis.sheets.map((s) => ({ name: s.name, target: s.target, counts: s.counts })) };
    await t`update import_runs set status = 'confirmado', confirmed_at = now(), summary = ${t.json(final as never)}, updated_at = now() where id = ${id}`;
    return final;
  });
  await logEvent("info", "import", "Importação confirmada", { id, ...result, ms: Date.now() - started });
  return result;
}

// ------------------------------------------------------------ desfazer
const SOFT = new Set(["carrier_pending_items", "action_plans", "monthly_schedule", "carriers"]);
const UNDO_TABLES = new Set(["carrier_contacts", "carrier_pending_items", "action_plans", "monthly_schedule", "daily_routine_templates", "carriers", "weekly_periods", "weekly_tracking", "themes"]);

/** Desfaz uma importação confirmada sem destruir dados alterados depois dela. */
export async function undoRun(id: string) {
  const res = await tx(async (t) => {
    const [run] = await t`select status, confirmed_at, summary from import_runs where id = ${id} for update`;
    if (!run) throw new UserError("Importação não encontrada.");
    if (run.status !== "confirmado") throw new UserError("Somente importações confirmadas podem ser desfeitas.");
    const since = new Date(new Date(run.confirmed_at as string).getTime() + 5000).toISOString();
    const rows = await t`select id, sheet, row_number, mapped from import_rows where import_run_id = ${id} and outcome in ('importado', 'atualizado') order by row_number desc`;
    const kept: string[] = [];
    let reverted = 0;
    const createdAll: (Created & { row: string })[] = [];
    for (const r of rows) {
      const m = r.mapped as Any;
      for (const u of (m.__updated ?? []) as Updated[]) {
        if (u.table === "app_settings") {
          const [cur] = await t`select value from app_settings where key = 'options' for update`;
          const opts = { ...((cur?.value as Any) ?? {}) };
          for (const [k, x] of Object.entries(u.fields)) {
            const added = (x.new as unknown[]).map((v) => JSON.stringify(v));
            opts[k] = ((opts[k] as unknown[]) ?? []).filter((v) => !added.includes(JSON.stringify(v)));
          }
          await t`update app_settings set value = ${t.json(opts as never)} where key = 'options'`;
          reverted++;
          continue;
        }
        if (!UNDO_TABLES.has(u.table)) continue;
        const [cur] = await t`select * from ${t(u.table)} where id = ${u.id} for update`;
        if (!cur) continue;
        const back: Record<string, unknown> = {};
        for (const [k, x] of Object.entries(u.fields)) {
          if (String(cur[k] ?? "") === String(x.new ?? "") || Number(cur[k]) === Number(x.new)) back[k] = x.old;
          else kept.push(`${r.sheet} linha ${r.row_number}: campo alterado após a importação foi mantido`);
        }
        if (Object.keys(back).length) { await t`update ${t(u.table)} set ${t(back as never)} where id = ${u.id}`; reverted++; }
      }
      for (const c of (m.__created ?? []) as Created[]) createdAll.push({ ...c, row: `${r.sheet} linha ${r.row_number}` });
    }
    // registros criados: remove apenas os que não foram alterados nem usados depois da importação
    const prio = ["carrier_contacts", "carrier_pending_items", "action_plans", "monthly_schedule", "daily_routine_templates", "carriers", "weekly_periods"];
    createdAll.sort((a, b) => prio.indexOf(a.table) - prio.indexOf(b.table));
    for (const c of createdAll) {
      if (!UNDO_TABLES.has(c.table)) continue;
      const [cur] = await t`select * from ${t(c.table)} where id = ${c.id} for update`;
      if (!cur || cur.deleted_at) continue;
      const changed = cur.updated_at && new Date(cur.updated_at as string).toISOString() > since;
      let used = false;
      if (c.table === "carriers") used = (await t`select 1 from carrier_pending_items where carrier_id = ${c.id} and deleted_at is null limit 1`).length > 0;
      if (c.table === "carrier_pending_items") used = (await t`select 1 from carrier_contacts where pending_item_id = ${c.id} and created_at > ${since} limit 1`).length > 0
        || (await t`select 1 from record_evidence where carrier_pending_item_id = ${c.id} limit 1`).length > 0;
      if (c.table === "action_plans") used = (await t`select 1 from action_subtasks where action_id = ${c.id} union all select 1 from action_comments where action_id = ${c.id} union all select 1 from record_evidence where action_id = ${c.id} limit 1`).length > 0;
      if (c.table === "daily_routine_templates") used = (await t`select 1 from daily_routine_entries where template_id = ${c.id} limit 1`).length > 0;
      if (c.table === "weekly_periods") used = (await t`select 1 from weekly_tracking w where w.weekly_period_id = ${c.id} and ((w.updated_at > ${since} and w.updated_at < now()) or exists (select 1 from record_evidence re where re.weekly_tracking_id = w.id) or exists (select 1 from action_plans a where a.origin_weekly_tracking_id = w.id))`).length > 0;
      if (changed || used) {
        if (c.table === "daily_routine_templates" && !changed) {
          // já gerou atividades no histórico: encerra a vigência em vez de apagar
          await t`update daily_routine_templates set valid_to = ${addDays(today(), -1) < String(cur.valid_from).slice(0, 10) ? String(cur.valid_from).slice(0, 10) : addDays(today(), -1)} where id = ${c.id}`;
          kept.push(`${c.row}: atividade da rotina já utilizada; vigência encerrada em vez de excluída`);
        } else kept.push(`${c.row}: registro alterado ou utilizado após a importação foi mantido (${c.table})`);
        continue;
      }
      if (SOFT.has(c.table)) await t`update ${t(c.table)} set deleted_at = now() where id = ${c.id}`;
      else await t`delete from ${t(c.table)} where id = ${c.id}`;
      reverted++;
    }
    const undo = { revertidos: reverted, mantidos: kept };
    await t`update import_runs set status = 'desfeito', undone_at = now(), summary = coalesce(summary, '{}'::jsonb) || ${t.json({ undo } as never)}, updated_at = now() where id = ${id}`;
    return undo;
  });
  await logEvent("warn", "import", "Importação desfeita", { id, ...res, mantidos: res.mantidos.length });
  return res;
}

export async function errorReportCsv(id: string) {
  const rows = await sql()`select sheet, row_number, outcome, message, raw from import_rows where import_run_id = ${id} and outcome in ('erro', 'duplicado') order by sheet, row_number`;
  const esc = (s: unknown) => `"${String(s ?? "").replace(/"/g, '""')}"`;
  const lines = ["Aba;Linha;Resultado;Mensagem;Conteúdo da linha"];
  for (const r of rows) lines.push([r.sheet, r.row_number, r.outcome, r.message, Object.values(displayRaw(r.raw)).join(" | ")].map(esc).join(";"));
  return "﻿" + lines.join("\r\n");
}

export type { Tx };
