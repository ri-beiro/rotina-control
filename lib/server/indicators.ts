import "server-only";
import { sql } from "./db";
import { loadLookups } from "./lookups";
import { actionDeadline, agingBucket, daysOpen, daysToFirstResponse, daysWithoutReturn, documentValidity, executionPercent, type ContactLike } from "@/lib/domain/rules";
import { addDays, addMonths, startOfMonth, startOfWeek, todayISO, diffDays } from "@/lib/domain/dates";
import type { FrontCode } from "@/lib/domain/labels";

export interface Period { from?: string; to?: string }

function inPeriod(col: string, p: Period) {
  const s = sql();
  const parts = [s`true`];
  if (p.from) parts.push(s`${s(col)} >= ${p.from}`);
  if (p.to) parts.push(s`${s(col)} <= ${p.to}`);
  return parts.reduce((a, b) => s`${a} and ${b}`);
}

// ------------------------------------------------------------------ ações
export interface ActionLite {
  id: string; code: string; title: string; status: "aberta" | "em_andamento" | "concluida"; priority: string;
  due_date: string | null; opened_on: string; completed_on: string | null; owner_name: string | null; front_code: string; theme_label: string | null;
}

export async function loadActions(front?: FrontCode): Promise<ActionLite[]> {
  const s = sql();
  return (await s`
    select a.id, a.code, a.title, a.status, a.priority, a.due_date, a.opened_on, a.completed_on, a.owner_name, f.code as front_code,
           (select th.number || '. ' || th.name from themes th where th.id = a.theme_id) as theme_label
      from action_plans a join fronts f on f.id = a.front_id
     where a.deleted_at is null ${front ? s`and f.code = ${front}` : s``}
     order by a.due_date nulls last`) as unknown as ActionLite[];
}

export function summarizeActions(actions: ActionLite[], today: string, dueSoonDays: number, p: Period = {}) {
  const withD = actions.map((a) => ({ ...a, d: actionDeadline(a, today, dueSoonDays) }));
  const inP = (d: string | null) => !!d && (!p.from || d >= p.from) && (!p.to || d <= p.to);
  const open = withD.filter((a) => a.status !== "concluida");
  return {
    open: open.length,
    overdue: open.filter((a) => a.d.isOverdue).length,
    dueSoon: open.filter((a) => a.d.dueSoon).length,
    done: withD.filter((a) => a.status === "concluida" && (p.from || p.to ? inP(a.completed_on) : true)).length,
    byStatus: {
      aberta: withD.filter((a) => a.d.effectiveStatus === "aberta").length,
      em_andamento: withD.filter((a) => a.d.effectiveStatus === "em_andamento").length,
      atrasada: withD.filter((a) => a.d.effectiveStatus === "atrasada").length,
      concluida: withD.filter((a) => a.d.effectiveStatus === "concluida").length,
    },
    all: withD,
  };
}

// ------------------------------------------------------------- canhotos
export interface PendingRow {
  id: string; carrier_id: string; carrier_name: string; document_number: string; reason: string | null; amount: number | null;
  opened_on: string; status: string; is_critical: boolean; closed_on: string | null; notes: string | null;
  contacts: ContactLike[];
}

export async function loadPending(): Promise<PendingRow[]> {
  const s = sql();
  const rows = await s`
    select p.id, p.carrier_id, c.name as carrier_name, p.document_number, p.reason, p.amount, p.opened_on, p.status,
           p.is_critical, p.closed_on, p.notes,
           coalesce((select json_agg(json_build_object('contact_at', x.contact_at, 'response_received', x.response_received, 'response_at', x.response_at))
                       from carrier_contacts x where x.pending_item_id = p.id), '[]') as contacts
      from carrier_pending_items p join carriers c on c.id = p.carrier_id
     where p.deleted_at is null
     order by p.opened_on`;
  return rows as unknown as PendingRow[];
}

export function enrichPending(rows: PendingRow[], today: string) {
  return rows.map((r) => {
    const open = daysOpen(r, today);
    const lastContact = r.contacts.length ? r.contacts.map((c) => c.contact_at).sort().at(-1)! : null;
    return {
      ...r,
      days_open: open,
      aging: agingBucket(open),
      days_without_return: daysWithoutReturn(r, r.contacts, today),
      days_to_response: daysToFirstResponse(r, r.contacts),
      last_contact_at: lastContact,
    };
  });
}
export type PendingEnriched = ReturnType<typeof enrichPending>[number];

export function summarizePending(items: PendingEnriched[], noReturnDays: number) {
  const open = items.filter((i) => i.status !== "encerrada");
  const closed = items.filter((i) => i.status === "encerrada");
  const responded = items.filter((i) => i.days_to_response != null);
  const sum = (xs: PendingEnriched[]) => xs.reduce((acc, x) => acc + (x.amount ?? 0), 0);
  const withoutAmount = open.filter((i) => i.amount == null).length;
  return {
    total: items.length,
    open: open.length,
    openAmount: sum(open),
    openWithoutAmount: withoutAmount,
    critical: open.filter((i) => i.is_critical).length,
    over60: open.filter((i) => i.aging === "60+").length,
    noReturn: open.filter((i) => i.days_without_return != null && i.days_without_return > noReturnDays).length,
    neverContacted: open.filter((i) => i.contacts.length === 0).length,
    carriersNoReturn: new Set(open.filter((i) => i.days_without_return != null && i.days_without_return > noReturnDays).map((i) => i.carrier_id)).size,
    avgResponseDays: responded.length ? Math.round((responded.reduce((a, b) => a + (b.days_to_response ?? 0), 0) / responded.length) * 10) / 10 : null,
    closed: closed.length,
    resolutionRate: items.length ? Math.round((closed.length / items.length) * 1000) / 10 : null,
    aging: (["0-30", "31-60", "60+"] as const).map((b) => ({
      bucket: b,
      count: open.filter((i) => i.aging === b).length,
      amount: sum(open.filter((i) => i.aging === b)),
    })),
  };
}

// --------------------------------------------------------- por frente
export async function safetyIndicators(p: Period) {
  const s = sql();
  const [r] = await s`
    select
      (select count(*) from safety_incidents where deleted_at is null and ${inPeriod("occurred_on", p)}) as incidents,
      (select count(*) from safety_incidents where deleted_at is null and status <> 'concluida') as incidents_open,
      (select count(*) from safety_trainings where deleted_at is null and ${inPeriod("training_date", p)}) as trainings,
      (select count(*) from safety_trainings where deleted_at is null and ${inPeriod("training_date", p)}
          and (pending_notes is not null or (planned_count is not null and participants_count is not null and participants_count < planned_count))) as trainings_pending,
      (select count(*) from safety_inspections where deleted_at is null and ${inPeriod("inspection_date", p)}) as inspections,
      (select coalesce(sum(deviations_count), 0) from safety_inspections where deleted_at is null and ${inPeriod("inspection_date", p)}) as deviations,
      (select count(*) from action_plans a join fronts f on f.id = a.front_id where a.deleted_at is null and f.code = 'seguranca' and a.status <> 'concluida') as actions_open,
      (select count(*) from activity_records where deleted_at is null and kind = 'campanha_seguranca' and ${inPeriod("activity_date", p)}) as campaigns,
      (select count(*) from activity_records where deleted_at is null and kind = 'dds' and ${inPeriod("activity_date", p)}) as dds,
      (select count(*) from safety_observations where deleted_at is null and ${inPeriod("observed_on", p)}) as sphera,
      (select count(*) from masterplan_items where deleted_at is null and needs_leadership_support and status not in ('concluido', 'cancelado')) as masterplan_support`;
  return r as unknown as Record<string, number>;
}

export async function qualityIndicators(p: Period, today: string, docAlertDays: number) {
  const s = sql();
  const [r] = await s`
    select
      (select count(*) from quality_defects where deleted_at is null and ${inPeriod("occurred_on", p)}) as defects,
      (select count(*) from quality_defects where deleted_at is null and closed_on is null) as defects_open,
      (select count(*) from quality_nonconformities where deleted_at is null and ${inPeriod("occurred_on", p)}) as ncs,
      (select count(*) from quality_nonconformities where deleted_at is null and status in ('aberto', 'em_andamento')) as ncs_open,
      (select count(*) from quality_inspections where deleted_at is null and ${inPeriod("inspection_date", p)}) as inspections,
      (select count(*) from quality_trainings where deleted_at is null and ${inPeriod("training_date", p)}) as trainings,
      (select count(*) from action_plans a join fronts f on f.id = a.front_id where a.deleted_at is null and f.code = 'qualidade' and a.status <> 'concluida') as actions_open,
      (select count(*) from activity_records where deleted_at is null and kind = 'ativacao_qualidade' and ${inPeriod("activity_date", p)}) as activations`;
  const docs = await s`select valid_until from quality_documents where deleted_at is null`;
  const v = docs.map((d) => documentValidity(d.valid_until as string | null, today, docAlertDays));
  const out: Record<string, number> = { ...(r as unknown as Record<string, number>), docs_total: docs.length, docs_expired: v.filter((x) => x === "vencido").length, docs_expiring: v.filter((x) => x === "a_vencer").length };
  return out;
}

// ------------------------------------------------------------ gráficos
export async function weeklyEvolution(weeks = 12, front?: FrontCode) {
  const s = sql();
  const end = startOfWeek(todayISO());
  const start = addDays(end, -7 * (weeks - 1));
  const rows = await s`
    select (event_date - (extract(isodow from event_date)::int - 1)) as week, front, count(*) as n
      from v_operational_records
     where event_date between ${start} and ${addDays(end, 6)} ${front ? s`and front = ${front}` : s``}
     group by 1, 2`;
  const out = [];
  for (let i = 0; i < weeks; i++) {
    const w = addDays(start, i * 7);
    const pick = (f: string) => Number(rows.find((r) => r.week === w && r.front === f)?.n ?? 0);
    out.push({ week: w, seguranca: pick("seguranca"), qualidade: pick("qualidade"), canhotos: pick("canhotos") });
  }
  return out;
}

export async function monthlyEvolution(months = 6, front?: FrontCode) {
  const s = sql();
  const end = startOfMonth(todayISO());
  const start = addMonths(end, -(months - 1));
  const rows = await s`
    select (event_date - (extract(day from event_date)::int - 1)) as month, front, count(*) as n
      from v_operational_records
     where event_date >= ${start} ${front ? s`and front = ${front}` : s``}
     group by 1, 2`;
  return Array.from({ length: months }, (_, i) => {
    const m = addMonths(start, i);
    const pick = (f: string) => Number(rows.find((r) => r.month === m && r.front === f)?.n ?? 0);
    return { month: m, seguranca: pick("seguranca"), qualidade: pick("qualidade"), canhotos: pick("canhotos") };
  });
}

export function actionsCompletedTrend(actions: ActionLite[], weeks = 12) {
  const end = startOfWeek(todayISO());
  const start = addDays(end, -7 * (weeks - 1));
  return Array.from({ length: weeks }, (_, i) => {
    const w = addDays(start, i * 7);
    const we = addDays(w, 6);
    return {
      week: w,
      concluidas: actions.filter((a) => a.completed_on && a.completed_on >= w && a.completed_on <= we).length,
      abertas: actions.filter((a) => a.opened_on >= w && a.opened_on <= we).length,
    };
  });
}

export function pendingTrend(items: PendingEnriched[], weeks = 12) {
  const end = startOfWeek(todayISO());
  const start = addDays(end, -7 * (weeks - 1));
  return Array.from({ length: weeks }, (_, i) => {
    const w = addDays(start, i * 7);
    const we = addDays(w, 6);
    return {
      week: w,
      abertas: items.filter((x) => x.opened_on >= w && x.opened_on <= we).length,
      encerradas: items.filter((x) => x.closed_on && x.closed_on >= w && x.closed_on <= we).length,
      emAberto: items.filter((x) => x.opened_on <= we && (!x.closed_on || x.closed_on > we)).length,
    };
  });
}

// ------------------------------------------------------------- dashboard
export async function dashboardData(front: FrontCode | undefined, p: Period) {
  const lookups = await loadLookups();
  const today = todayISO();
  const s = sql();
  const week = startOfWeek(today);
  const [actions, pendingRaw, routine, weekly, evid, safety, quality, weeklyEvo, monthlyEvo] = await Promise.all([
    loadActions(front),
    !front || front === "canhotos" ? loadPending() : Promise.resolve([] as PendingRow[]),
    s`select e.status, f.code as front_code from daily_routine_entries e left join fronts f on f.id = e.front_id where e.entry_date = ${today}`,
    s`select w.status, w.actual, w.actual_text, w.manual_percent, w.updated_at, w.created_at, f.code as front_code
        from weekly_tracking w join weekly_periods p on p.id = w.weekly_period_id
        join themes th on th.id = w.theme_id join fronts f on f.id = th.front_id
       where p.week_start = ${week}`,
    s`select count(*) as n from evidence_files e left join fronts f on f.id = e.front_id
       where e.deleted_at is null and ${inPeriod("taken_on", p)} ${front ? s`and f.code = ${front}` : s``}`,
    !front || front === "seguranca" ? safetyIndicators(p) : Promise.resolve(null),
    !front || front === "qualidade" ? qualityIndicators(p, today, lookups.alerts.document_expiry_days) : Promise.resolve(null),
    weeklyEvolution(12, front),
    monthlyEvolution(6, front),
  ]);
  const actionSummary = summarizeActions(actions, today, lookups.alerts.action_due_soon_days, p);
  const pending = enrichPending(pendingRaw, today);
  const routineF = front ? routine.filter((r) => r.front_code === front || r.front_code == null) : routine;
  const weeklyF = front ? weekly.filter((w) => w.front_code === front) : weekly;
  const tracked = weeklyF.filter((w) => w.status != null || w.actual != null || w.actual_text != null || w.manual_percent != null);
  const staleLimit = addDays(today, -lookups.alerts.theme_stale_days);
  return {
    today,
    week,
    hasWeek: weekly.length > 0,
    actions: actionSummary,
    routine: {
      total: routineF.length,
      done: routineF.filter((r) => r.status === "realizada").length,
      pending: routineF.filter((r) => r.status === "pendente").length,
      execution: executionPercent(routineF as { status: string }[]),
    },
    weekly: {
      total: weeklyF.length,
      tracked: tracked.length,
      notUpdated: weeklyF.filter((w) => !(w.status != null || w.actual != null || w.actual_text != null || w.manual_percent != null) || String(w.updated_at).slice(0, 10) < staleLimit && diffDays(String(w.created_at).slice(0, 10), today) > lookups.alerts.theme_stale_days).length,
    },
    evidence: Number(evid[0]?.n ?? 0),
    safety,
    quality,
    carriers: !front || front === "canhotos" ? summarizePending(pending, lookups.alerts.carrier_no_return_days) : null,
    charts: {
      weekly: weeklyEvo,
      monthly: monthlyEvo,
      actionsByStatus: actionSummary.byStatus,
      actionsTrend: actionsCompletedTrend(actions),
      pendingTrend: pendingTrend(pending),
      aging: pending.length ? summarizePending(pending, lookups.alerts.carrier_no_return_days).aging : [],
      comparison: (["seguranca", "qualidade", "canhotos"] as const).map((f) => {
        const a = actionSummary.all.filter((x) => x.front_code === f);
        return {
          front: f,
          abertas: a.filter((x) => x.status !== "concluida").length,
          atrasadas: a.filter((x) => x.d.isOverdue).length,
          concluidas: a.filter((x) => x.status === "concluida").length,
          registros: monthlyEvo.reduce((acc, m) => acc + m[f], 0),
        };
      }).filter((c) => !front || c.front === front),
    },
  };
}
export type DashboardData = Awaited<ReturnType<typeof dashboardData>>;
