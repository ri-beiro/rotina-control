import "server-only";
import { sql, tx, type Tx } from "./db";
import { UserError } from "./action";
import { ACTION_ORIGIN_FKS, getResource, type ResourceDef } from "@/lib/resources/registry";
import { buildSchema } from "@/lib/resources/schema";
import { todayISO } from "@/lib/domain/dates";
import type { FrontCode } from "@/lib/domain/labels";

type Row = Record<string, unknown>;
type Fragment = ReturnType<ReturnType<typeof sql>>;

export interface ListParams {
  q?: string;
  from?: string;
  to?: string;
  status?: string;
  front?: FrontCode;
  page?: number;
  pageSize?: number;
  sort?: string;
  dir?: "asc" | "desc";
  includeDeleted?: boolean;
  filters?: Record<string, string | boolean | null>;
}

let frontCache: Record<string, string> | null = null;
export async function frontIds(): Promise<Record<FrontCode, string>> {
  if (!frontCache) {
    const rows = await sql()`select id, code from fronts`;
    frontCache = Object.fromEntries(rows.map((r) => [r.code as string, r.id as string]));
  }
  return frontCache as Record<FrontCode, string>;
}

function and(fragments: Fragment[]): Fragment {
  const s = sql();
  if (!fragments.length) return s`true`;
  return fragments.reduce((acc, f) => s`${acc} and ${f}`);
}

function lookupColumns(r: ResourceDef): Fragment {
  const s = sql();
  const parts: Fragment[] = [];
  if (r.fields.some((f) => f.name === "carrier_id")) parts.push(s`, (select c.name from carriers c where c.id = t.carrier_id) as carrier_name`);
  if (r.table === "activity_records" || r.fields.some((f) => f.name === "front_id")) parts.push(s`, (select f.code from fronts f where f.id = t.front_id) as front_code`);
  if (r.fields.some((f) => f.name === "theme_id")) parts.push(s`, (select th.number || '. ' || th.name from themes th where th.id = t.theme_id) as theme_label`);
  if (r.evidenceFk) parts.push(s`, (select count(*) from record_evidence re where re.${s(r.evidenceFk)} = t.id) as evidence_count`);
  return parts.reduce((acc, p) => s`${acc}${p}`, s``);
}

function whereFor(r: ResourceDef, p: ListParams): Fragment {
  const s = sql();
  const conds: Fragment[] = [];
  if (r.softDelete && !p.includeDeleted) conds.push(s`t.deleted_at is null`);
  if (r.fixed) for (const [k, v] of Object.entries(r.fixed)) conds.push(s`t.${s(k)} = ${v}`);
  if (p.q?.trim()) {
    const like = `%${p.q.trim()}%`;
    const ors = r.searchFields.map((f) => s`f_unaccent(coalesce(t.${s(f)}::text, '')) ilike f_unaccent(${like})`);
    conds.push(s`(${ors.reduce((a, b) => s`${a} or ${b}`)})`);
  }
  const dateCol = r.dateField;
  if (p.from) conds.push(s`t.${s(dateCol)} >= ${p.from}`);
  if (p.to) conds.push(s`t.${s(dateCol)} <= ${p.to}`);
  if (p.status && r.statusField) conds.push(s`t.${s(r.statusField)}::text = ${p.status}`);
  if (p.front && r.front === "field") conds.push(s`t.front_id = (select id from fronts where code = ${p.front})`);
  for (const [k, v] of Object.entries(p.filters ?? {})) {
    if (!r.fields.some((f) => f.name === k) && !["deviations_count"].includes(k)) continue;
    if (v === null) conds.push(s`t.${s(k)} is null`);
    else conds.push(s`t.${s(k)} = ${v}`);
  }
  return and(conds);
}

export async function listRecords(key: string, p: ListParams = {}) {
  const r = getResource(key);
  const s = sql();
  const pageSize = Math.min(Math.max(p.pageSize ?? 25, 1), 200);
  const page = Math.max(p.page ?? 1, 1);
  const allowedSort = new Set([...r.fields.map((f) => f.name), "created_at", "updated_at", "code", "deviations_count"]);
  const sortCol = p.sort && allowedSort.has(p.sort) ? p.sort : r.dateField;
  const dir = p.dir === "asc" ? s`asc` : s`desc`;
  const where = whereFor(r, p);
  const rows = await s`
    select t.* ${lookupColumns(r)}, count(*) over() as total_count
      from ${s(r.table)} t
     where ${where}
     order by t.${s(sortCol)} ${dir} nulls last, t.created_at desc
     limit ${pageSize} offset ${(page - 1) * pageSize}`;
  const total = rows.length ? Number(rows[0].total_count) : await countRecords(key, p);
  return { rows: rows.map(stripTotal) as Row[], total, page, pageSize };
}

function stripTotal(row: Row): Row {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { total_count: _t, ...rest } = row;
  return rest;
}

export async function countRecords(key: string, p: ListParams = {}): Promise<number> {
  const r = getResource(key);
  const s = sql();
  const [row] = await s`select count(*) as n from ${s(r.table)} t where ${whereFor(r, p)}`;
  return Number(row.n);
}

export async function getRecord(key: string, id: string): Promise<Row | null> {
  const r = getResource(key);
  const s = sql();
  const [row] = await s`select t.* ${lookupColumns(r)} from ${s(r.table)} t where t.id = ${id}`;
  return (row as Row) ?? null;
}

export interface SaveOptions {
  originFk?: string;
  originId?: string;
}

/** Cria ou atualiza um registro validado pelo esquema do cadastro. */
export async function saveRecord(key: string, id: string | null, input: Record<string, unknown>, opts: SaveOptions = {}) {
  const r = getResource(key);
  const values = buildSchema(r).parse(input) as Row;
  return tx(async (t) => {
    const before = id ? await loadForUpdate(t, r, id) : null;
    if (id && !before) throw new UserError("Registro não encontrado.");
    await applyBusinessRules(t, r, values, before);
    if (r.fixed) Object.assign(values, r.fixed);
    if (r.fixedFrontColumn && r.front !== "field") values.front_id = (await frontIds())[r.front];
    if (!id && opts.originFk) {
      if (key !== "actions" || !(ACTION_ORIGIN_FKS as readonly string[]).includes(opts.originFk)) {
        throw new UserError("Origem inválida.");
      }
      values[opts.originFk] = opts.originId;
    }
    for (const k of Object.keys(values)) if (values[k] !== null && typeof values[k] === "object") values[k] = t.json(values[k] as never);
    const cols = Object.keys(values);
    if (id) {
      const [row] = await t`update ${t(r.table)} set ${t(values, cols)} where id = ${id} returning id`;
      return { id: row.id as string };
    }
    const [row] = await t`insert into ${t(r.table)} ${t(values, cols)} returning id`;
    return { id: row.id as string };
  });
}

async function loadForUpdate(t: Tx, r: ResourceDef, id: string): Promise<Row | null> {
  const [row] = await t`select * from ${t(r.table)} where id = ${id} for update`;
  if (row && r.softDelete && row.deleted_at) throw new UserError("Registro excluído. Restaure-o antes de editar.");
  return (row as Row) ?? null;
}

async function applyBusinessRules(t: Tx, r: ResourceDef, v: Row, before: Row | null) {
  const today = todayISO();
  if (r.table === "safety_inspections" || r.table === "quality_inspections") {
    const items = (v.items as { conforme: boolean | null }[]) ?? [];
    v.deviations_count = items.filter((i) => i.conforme === false).length;
  }
  if (r.table === "monthly_schedule") {
    if (v.status === "realizado" && !v.done_date) v.done_date = today;
    if (v.status !== "realizado") v.done_date = null;
    if (before && before.planned_date !== v.planned_date) {
      v.rescheduled_from = before.planned_date;
      if (v.status === "previsto") v.status = "reprogramado";
    }
  }
  if (r.table === "action_plans") {
    if (v.due_date && v.opened_on && String(v.due_date) < String(v.opened_on)) {
      throw new UserError("O prazo não pode ser anterior à data de abertura.");
    }
  }
  if (r.table === "safety_incidents" || r.table === "quality_nonconformities") {
    const done = v.status === "concluida" || v.status === "concluido";
    if (done && !v.closed_on) v.closed_on = today;
  }
  if (r.table === "masterplan_items") {
    if (v.status === "concluido" && !v.completed_on) v.completed_on = today;
    if (v.status !== "concluido") v.completed_on = null;
  }
  if (r.table === "creco_records") {
    const d = String(v.reference_date);
    v.reference_month = `${d.slice(0, 7)}-01`;
    if (v.status === "concluido" && !v.closed_on) v.closed_on = today;
  }
  if (r.table === "carrier_pending_items" && v.status === "encerrada" && before?.status !== "encerrada") {
    v.closed_on = today;
  }
  void t;
}

export async function setDeleted(key: string, id: string, deleted: boolean) {
  const r = getResource(key);
  if (!r.softDelete) throw new UserError("Este cadastro não permite exclusão.");
  return tx(async (t) => {
    const res = await t`update ${t(r.table)} set deleted_at = ${deleted ? t`now()` : null} where id = ${id} returning id`;
    if (!res.length) throw new UserError("Registro não encontrado.");
  });
}
