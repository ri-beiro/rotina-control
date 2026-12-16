import "server-only";
import { z } from "zod";
import { sql, tx } from "./db";
import { UserError } from "./action";
import { evidenceForRecord } from "./evidence";
import { isISODate } from "@/lib/domain/dates";
import { ACTION_ORIGIN_FKS, EVIDENCE_FK_TABLE } from "@/lib/resources/registry";

export interface ActionRow {
  id: string; code: string; title: string; description: string | null; status: "aberta" | "em_andamento" | "concluida";
  priority: string; origin: string; due_date: string | null; original_due_date: string | null; opened_on: string; completed_on: string | null;
  owner_name: string | null; front_id: string; front_code: string; theme_id: string | null; theme_label: string | null;
  subtasks_total: number; subtasks_done: number; evidence_count: number; comment_count: number; updated_at: string;
}

/** Todas as ações ativas (filtragem e visões no cliente; volume de uma operação). */
export async function listActionRows(includeDone = true): Promise<ActionRow[]> {
  const s = sql();
  const rows = await s`
    select a.id, a.code, a.title, a.description, a.status, a.priority, a.origin, a.due_date, a.original_due_date, a.opened_on,
           a.completed_on, a.owner_name, a.front_id, f.code as front_code, a.theme_id, a.updated_at,
           (select th.number || '. ' || th.name from themes th where th.id = a.theme_id) as theme_label,
           (select count(*) from action_subtasks x where x.action_id = a.id) as subtasks_total,
           (select count(*) from action_subtasks x where x.action_id = a.id and x.done) as subtasks_done,
           (select count(*) from record_evidence re where re.action_id = a.id) as evidence_count,
           (select count(*) from action_comments c where c.action_id = a.id) as comment_count
      from action_plans a join fronts f on f.id = a.front_id
     where a.deleted_at is null ${includeDone ? s`` : s`and a.status <> 'concluida'`}
     order by a.due_date nulls last, a.code
     limit 5000`;
  return rows as unknown as ActionRow[];
}

const ORIGIN_SOURCES: Record<(typeof ACTION_ORIGIN_FKS)[number], { table: string; label: string; titleSql: string; href: (id: string, row: Record<string, unknown>) => string }> = {
  origin_weekly_tracking_id: { table: "weekly_tracking", label: "Tema semanal", titleSql: "(select number || '. ' || name from themes t where t.id = theme_id) || ' · semana ' || to_char((select week_start from weekly_periods w where w.id = weekly_period_id), 'DD/MM/YYYY')", href: (id, r) => `/semanal?semana=${r.week_start}&tema=${id}` },
  origin_routine_entry_id: { table: "daily_routine_entries", label: "Rotina diária", titleSql: EVIDENCE_FK_TABLE.routine_entry_id.titleSql, href: (_id, r) => `/rotina?data=${r.entry_date}` },
  origin_safety_inspection_id: { table: "safety_inspections", label: "Inspeção de segurança", titleSql: EVIDENCE_FK_TABLE.safety_inspection_id.titleSql, href: (id) => `/seguranca?aba=safety_inspections&registro=${id}` },
  origin_quality_inspection_id: { table: "quality_inspections", label: "Inspeção de qualidade", titleSql: EVIDENCE_FK_TABLE.quality_inspection_id.titleSql, href: (id) => `/qualidade?aba=quality_inspections&registro=${id}` },
  origin_nonconformity_id: { table: "quality_nonconformities", label: "Não conformidade", titleSql: EVIDENCE_FK_TABLE.quality_nonconformity_id.titleSql, href: (id) => `/qualidade?aba=nonconformities&registro=${id}` },
  origin_pending_item_id: { table: "carrier_pending_items", label: "Pendência de transportadora", titleSql: EVIDENCE_FK_TABLE.carrier_pending_item_id.titleSql, href: (id) => `/transportadoras?registro=${id}` },
  origin_incident_id: { table: "safety_incidents", label: "Ocorrência", titleSql: EVIDENCE_FK_TABLE.safety_incident_id.titleSql, href: (id) => `/seguranca?aba=incidents&registro=${id}` },
  origin_schedule_id: { table: "monthly_schedule", label: "Cronograma", titleSql: EVIDENCE_FK_TABLE.schedule_id.titleSql, href: (id) => `/cronograma?registro=${id}` },
  origin_observation_id: { table: "safety_observations", label: "Observação Sphera", titleSql: EVIDENCE_FK_TABLE.safety_observation_id.titleSql, href: (id) => `/seguranca?aba=sphera&registro=${id}` },
  origin_defect_id: { table: "quality_defects", label: "Defeito técnico", titleSql: EVIDENCE_FK_TABLE.quality_defect_id.titleSql, href: (id) => `/qualidade?aba=defects&registro=${id}` },
  origin_activity_id: { table: "activity_records", label: "Atividade", titleSql: EVIDENCE_FK_TABLE.activity_record_id.titleSql, href: (id, r) => `/${r.front_code === "seguranca" ? "seguranca" : r.front_code === "qualidade" ? "qualidade" : "canhotos"}?aba=${r.kind}&registro=${id}` },
};

export async function getActionFull(id: string) {
  const s = sql();
  const [action] = await s`
    select a.*, f.code as front_code, (select th.number || '. ' || th.name from themes th where th.id = a.theme_id) as theme_label
      from action_plans a join fronts f on f.id = a.front_id where a.id = ${id}`;
  if (!action) return null;
  let origin: { label: string; title: string; href: string } | null = null;
  for (const fk of ACTION_ORIGIN_FKS) {
    const oid = action[fk] as string | null;
    if (!oid) continue;
    const src = ORIGIN_SOURCES[fk];
    const extra = src.table === "weekly_tracking"
      ? s`, (select week_start from weekly_periods w where w.id = t.weekly_period_id) as week_start`
      : src.table === "daily_routine_entries" ? s`, t.entry_date`
      : src.table === "activity_records" ? s`, t.kind, (select code from fronts f where f.id = t.front_id) as front_code` : s``;
    const [row] = await s.unsafe(`select (${src.titleSql}) as title from ${src.table} where id = $1`, [oid]);
    const [meta] = await s`select t.id ${extra} from ${s(src.table)} t where t.id = ${oid}`;
    origin = { label: src.label, title: String(row?.title ?? "registro"), href: src.href(oid, meta ?? {}) };
  }
  const [subtasks, comments, history, evidence] = await Promise.all([
    s`select id, title, done, due_date, sort_order from action_subtasks where action_id = ${id} order by sort_order, created_at`,
    s`select id, kind, body, actor, created_at from action_comments where action_id = ${id} order by created_at desc`,
    s`select id, event, old_value, new_value, details, actor, at from action_history where action_id = ${id} order by at desc limit 200`,
    evidenceForRecord("action_id", id),
  ]);
  return { action, origin, subtasks, comments, history, evidence };
}

const subtaskSchema = z.object({
  title: z.string().trim().min(1, "Informe a subtarefa.").max(300),
  due_date: z.string().refine(isISODate, "Data inválida.").nullable().optional(),
});

export async function addSubtask(actionId: string, input: unknown) {
  const v = subtaskSchema.parse(input);
  return tx(async (t) => {
    await assertActive(t, actionId);
    const [row] = await t`
      insert into action_subtasks (action_id, title, due_date, sort_order)
      values (${actionId}, ${v.title}, ${v.due_date ?? null},
              coalesce((select max(sort_order) + 1 from action_subtasks where action_id = ${actionId}), 0))
      returning id`;
    return { id: row.id as string };
  });
}

export async function updateSubtask(id: string, patch: { done?: boolean; title?: string; due_date?: string | null }) {
  const v = z.object({ done: z.boolean().optional(), title: z.string().trim().min(1).max(300).optional(), due_date: z.string().refine(isISODate).nullable().optional() }).parse(patch);
  return tx(async (t) => {
    const [st] = await t`select action_id from action_subtasks where id = ${id}`;
    if (!st) throw new UserError("Subtarefa não encontrada.");
    await assertActive(t, st.action_id as string);
    const cols = Object.keys(v) as (keyof typeof v)[];
    if (!cols.length) return;
    await t`update action_subtasks set ${t(v, cols)} where id = ${id}`;
  });
}

export async function deleteSubtask(id: string) {
  return tx(async (t) => {
    const [st] = await t`select action_id from action_subtasks where id = ${id}`;
    if (!st) throw new UserError("Subtarefa não encontrada.");
    await assertActive(t, st.action_id as string);
    await t`delete from action_subtasks where id = ${id}`;
  });
}

export async function addComment(actionId: string, body: unknown, kind: unknown = "comentario") {
  const b = z.string().trim().min(1, "Escreva o comentário.").max(5000).parse(body);
  const k = z.enum(["comentario", "atualizacao"]).parse(kind);
  return tx(async (t) => {
    await assertActive(t, actionId);
    await t`insert into action_comments (action_id, kind, body) values (${actionId}, ${k}, ${b})`;
  });
}

export async function setActionStatus(id: string, status: unknown, completionNotes?: unknown) {
  const st = z.enum(["aberta", "em_andamento", "concluida"]).parse(status);
  const notes = z.string().trim().max(5000).nullable().optional().parse(completionNotes ?? null);
  return tx(async (t) => {
    const before = await assertActive(t, id);
    if (before.status === st) return;
    if (st === "concluida") {
      await t`update action_plans set status = 'concluida', completion_notes = coalesce(${notes || null}, completion_notes) where id = ${id}`;
    } else {
      await t`update action_plans set status = ${st} where id = ${id}`;
    }
  });
}

export async function rescheduleAction(id: string, newDate: unknown, reason: unknown) {
  const d = z.string().refine(isISODate, "Data inválida.").parse(newDate);
  const r = z.string().trim().min(3, "Informe o motivo da reprogramação.").max(2000).parse(reason);
  return tx(async (t) => {
    const before = await assertActive(t, id);
    if (before.status === "concluida") throw new UserError("Ação concluída não pode ser reprogramada. Reabra-a antes.");
    if (d < String(before.opened_on)) throw new UserError("O novo prazo não pode ser anterior à data de abertura.");
    if (d === before.due_date) throw new UserError("O novo prazo é igual ao atual.");
    await t`update action_plans set due_date = ${d} where id = ${id}`;
    await t`insert into action_comments (action_id, kind, body) values (${id}, 'atualizacao', ${`Prazo reprogramado para ${d.split("-").reverse().join("/")}. Motivo: ${r}`})`;
  });
}

async function assertActive(t: Parameters<Parameters<typeof tx>[0]>[0], id: string) {
  const [a] = await t`select id, status, due_date, opened_on, deleted_at from action_plans where id = ${id} for update`;
  if (!a) throw new UserError("Ação não encontrada.");
  if (a.deleted_at) throw new UserError("Ação excluída. Restaure-a em Histórico antes de alterá-la.");
  return a as { status: string; due_date: string | null; opened_on: string };
}
