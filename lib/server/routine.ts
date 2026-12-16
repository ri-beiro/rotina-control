import "server-only";
import { z } from "zod";
import { sql, tx } from "./db";
import { UserError } from "./action";
import { occursOn, type Recurrence } from "@/lib/domain/rules";
import { addDays, isISODate, todayISO } from "@/lib/domain/dates";

async function holidays(): Promise<string[]> {
  const [row] = await sql()`select value from app_settings where key = 'holidays'`;
  return Array.isArray(row?.value) ? (row.value as string[]) : [];
}

export interface TemplateRow {
  id: string;
  lineage_id: string;
  version: number;
  name: string;
  description: string | null;
  time_label: string;
  start_time: string | null;
  end_time: string | null;
  front_id: string | null;
  record_location: string | null;
  expected_delivery: string | null;
  recurrence: Recurrence;
  sort_order: number;
  valid_from: string;
  valid_to: string | null;
}

export async function activeTemplates(date: string): Promise<TemplateRow[]> {
  return (await sql()`
    select * from daily_routine_templates
     where valid_from <= ${date} and (valid_to is null or valid_to >= ${date})
     order by sort_order, start_time nulls last`) as unknown as TemplateRow[];
}

/** Gera (de forma idempotente) as atividades previstas para a data. */
export async function ensureEntries(date: string) {
  if (!isISODate(date)) throw new UserError("Data inválida.");
  if (date > addDays(todayISO(), 60)) return;
  const hol = await holidays();
  const templates = (await activeTemplates(date)).filter((t) => occursOn(t.recurrence, date, hol));
  if (!templates.length) return;
  const existing = await sql()`select template_id from daily_routine_entries where entry_date = ${date}`;
  const have = new Set(existing.map((r) => r.template_id as string));
  const missing = templates.filter((t) => !have.has(t.id));
  if (!missing.length) return;
  await tx(async (t) => {
    for (const tpl of missing) {
      await t`insert into daily_routine_entries (template_id, entry_date, name, time_label, front_id)
              values (${tpl.id}, ${date}, ${tpl.name}, ${tpl.time_label}, ${tpl.front_id})
              on conflict (template_id, entry_date) do nothing`;
    }
  });
}

export async function entriesForDate(date: string) {
  const s = sql();
  return s`
    select e.*, f.code as front_code,
           tpl.description, tpl.record_location, tpl.expected_delivery, tpl.start_time, tpl.sort_order, tpl.recurrence,
           a.code as action_code, a.title as action_title,
           (select th.number || '. ' || th.name from weekly_tracking w join themes th on th.id = w.theme_id where w.id = e.weekly_tracking_id) as weekly_label,
           (select count(*) from record_evidence re join evidence_files ef on ef.id = re.evidence_id
             where re.routine_entry_id = e.id and ef.deleted_at is null) as evidence_count
      from daily_routine_entries e
      join daily_routine_templates tpl on tpl.id = e.template_id
      left join fronts f on f.id = e.front_id
      left join action_plans a on a.id = e.action_id
     where e.entry_date = ${date}
     order by tpl.sort_order, tpl.start_time nulls last`;
}

export async function routineHistory(from: string, to: string) {
  return sql()`
    select entry_date,
           count(*) filter (where status <> 'nao_aplicavel') as planned,
           count(*) filter (where status = 'realizada') as done,
           count(*) filter (where status = 'pendente') as pending,
           count(*) filter (where status = 'reprogramada') as rescheduled
      from daily_routine_entries where entry_date between ${from} and ${to}
     group by entry_date order by entry_date desc`;
}

const updateSchema = z.object({
  status: z.enum(["pendente", "realizada", "nao_aplicavel"]).optional(),
  notes: z.string().trim().max(4000).nullable().optional(),
  action_id: z.string().uuid().nullable().optional(),
  weekly_tracking_id: z.string().uuid().nullable().optional(),
});

export async function updateEntry(id: string, patch: z.infer<typeof updateSchema>) {
  const p = updateSchema.parse(patch);
  return tx(async (t) => {
    const values: Record<string, unknown> = {};
    if (p.status) {
      values.status = p.status;
      values.completed_at = p.status === "realizada" ? new Date() : null;
      values.rescheduled_to = null;
    }
    if (p.notes !== undefined) values.notes = p.notes || null;
    if (p.action_id !== undefined) values.action_id = p.action_id;
    if (p.weekly_tracking_id !== undefined) values.weekly_tracking_id = p.weekly_tracking_id;
    if (!Object.keys(values).length) return;
    const r = await t`update daily_routine_entries set ${t(values)} where id = ${id} returning id`;
    if (!r.length) throw new UserError("Atividade não encontrada.");
  });
}

/** Reprograma: marca a execução original e cria a atividade na nova data, preservando o histórico. */
export async function rescheduleEntry(id: string, toDate: string, notes?: string | null) {
  if (!isISODate(toDate)) throw new UserError("Data inválida.");
  return tx(async (t) => {
    const [e] = await t`select * from daily_routine_entries where id = ${id} for update`;
    if (!e) throw new UserError("Atividade não encontrada.");
    if (toDate === e.entry_date) throw new UserError("Escolha uma data diferente da atual.");
    await t`update daily_routine_entries set status = 'reprogramada', rescheduled_to = ${toDate}, completed_at = null,
            notes = coalesce(${notes ?? null}, notes) where id = ${id}`;
    const created = await t`
      insert into daily_routine_entries (template_id, entry_date, name, time_label, front_id, notes)
      values (${e.template_id}, ${toDate}, ${e.name}, ${e.time_label}, ${e.front_id}, ${`Reprogramada de ${String(e.entry_date).split("-").reverse().join("/")}`})
      on conflict (template_id, entry_date) do nothing returning id`;
    return { created: created.length > 0 };
  });
}

// ---------------------------------------------------------------- modelos
export const templateSchema = z.object({
  name: z.string().trim().min(1, "Informe o nome.").max(200),
  description: z.string().trim().max(2000).nullable().optional(),
  time_label: z.string().trim().min(1, "Informe o horário ou momento.").max(60),
  start_time: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  end_time: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  front_id: z.string().uuid().nullable().optional(),
  record_location: z.string().trim().max(300).nullable().optional(),
  expected_delivery: z.string().trim().max(300).nullable().optional(),
  recurrence: z.discriminatedUnion("type", [
    z.object({ type: z.literal("business_days") }),
    z.object({ type: z.literal("daily") }),
    z.object({ type: z.literal("weekly"), weekdays: z.array(z.number().int().min(1).max(7)).min(1, "Escolha ao menos um dia.") }),
    z.object({ type: z.literal("monthly"), rule: z.enum(["last_business_day", "first_business_day"]) }),
  ]),
  sort_order: z.number().int().default(0),
});

const nullify = <T extends Record<string, unknown>>(o: T) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === "" || v === undefined ? null : v])) as T;

/** Editar um modelo cria uma nova versão; execuções passadas mantêm a versão antiga. */
export async function saveTemplate(id: string | null, input: unknown) {
  const v = nullify(templateSchema.parse(input));
  const today = todayISO();
  return tx(async (t) => {
    const values = { ...v, recurrence: t.json(v.recurrence as never) };
    if (!id) {
      const [r] = await t`insert into daily_routine_templates ${t({ ...values, valid_from: today })} returning id`;
      return { id: r.id as string };
    }
    const [old] = await t`select * from daily_routine_templates where id = ${id} for update`;
    if (!old) throw new UserError("Atividade não encontrada.");
    if (old.valid_to) throw new UserError("Esta versão já foi substituída.");
    const used = await t`select 1 from daily_routine_entries where template_id = ${id} limit 1`;
    if (!used.length) {
      await t`update daily_routine_templates set ${t(values)} where id = ${id}`;
      return { id };
    }
    // fecha a versão atual ontem (ou hoje, se começou hoje) e cria a nova a partir de hoje
    const closeOn = old.valid_from >= today ? today : addDays(today, -1);
    await t`update daily_routine_templates set valid_to = ${closeOn} where id = ${id}`;
    const startOn = old.valid_from >= today ? addDays(today, 1) : today;
    const [r] = await t`insert into daily_routine_templates ${t({ ...values, lineage_id: old.lineage_id, version: old.version + 1, valid_from: startOn })} returning id`;
    return { id: r.id as string };
  });
}

export async function deactivateTemplate(id: string) {
  const today = todayISO();
  return tx(async (t) => {
    const [old] = await t`select valid_from from daily_routine_templates where id = ${id} and valid_to is null for update`;
    if (!old) throw new UserError("Atividade não encontrada ou já desativada.");
    const used = await t`select 1 from daily_routine_entries where template_id = ${id} limit 1`;
    if (!used.length) {
      await t`delete from daily_routine_templates where id = ${id}`;
      return;
    }
    await t`update daily_routine_templates set valid_to = ${old.valid_from > addDays(today, -1) ? old.valid_from : addDays(today, -1)} where id = ${id}`;
    // remove apenas execuções futuras ainda não tocadas
    await t`delete from daily_routine_entries where template_id = ${id} and entry_date >= ${today} and status = 'pendente' and notes is null
             and not exists (select 1 from record_evidence re where re.routine_entry_id = daily_routine_entries.id)`;
  });
}
