import "server-only";
import { z } from "zod";
import { sql, tx } from "./db";
import { UserError } from "./action";
import { addDays, isISODate, startOfWeek, todayISO } from "@/lib/domain/dates";
import { parseDecimalBR } from "@/lib/resources/schema";

export interface WeeklyRow {
  id: string;
  weekly_period_id: string;
  theme_id: string;
  theme_number: number;
  theme_name: string;
  front_code: string;
  front_id: string;
  measure_type: "quantitativo" | "qualitativo";
  auto_source: string | null;
  theme_expected_info: string | null;
  expected_info: string | null;
  planned: number | null;
  planned_text: string | null;
  actual: number | null;
  actual_text: string | null;
  manual_percent: number | null;
  status: "no_prazo" | "atencao" | "atrasado" | "concluido" | null;
  highlights: string | null;
  deviations: string | null;
  pending_notes: string | null;
  updated_at: string;
  created_at: string;
  evidence_count: number;
  action_count: number;
  open_action_count: number;
}

export async function getWeek(weekStart: string) {
  const [p] = await sql()`select * from weekly_periods where week_start = ${weekStart}`;
  return p ?? null;
}

export async function listWeeks() {
  return sql()`
    select p.id, p.week_start, p.week_end,
           count(w.id) filter (where w.status is not null or w.actual is not null or w.actual_text is not null) as filled
      from weekly_periods p left join weekly_tracking w on w.weekly_period_id = p.id
     group by p.id order by p.week_start desc`;
}

/** Cria a semana e carrega os temas ativos (idempotente). Não copia resultados. */
export async function createWeek(weekStart: string) {
  if (!isISODate(weekStart) || startOfWeek(weekStart) !== weekStart) throw new UserError("A semana deve começar na segunda-feira.");
  return tx(async (t) => {
    const [p] = await t`insert into weekly_periods (week_start) values (${weekStart})
                        on conflict (week_start) do update set week_start = excluded.week_start returning id`;
    await t`insert into weekly_tracking (weekly_period_id, theme_id, expected_info)
            select ${p.id}, th.id, th.expected_info from themes th where th.active
            on conflict (weekly_period_id, theme_id) do nothing`;
    return { id: p.id as string };
  });
}

export async function ensureCurrentWeek() {
  const ws = startOfWeek(todayISO());
  if (!(await getWeek(ws))) await createWeek(ws);
  return ws;
}

export async function weekRows(weekStart: string): Promise<WeeklyRow[]> {
  return (await sql()`
    select w.*, th.number as theme_number, th.name as theme_name, th.measure_type, th.auto_source,
           th.expected_info as theme_expected_info, f.code as front_code, f.id as front_id,
           (select count(*) from record_evidence re join evidence_files e on e.id = re.evidence_id
             where re.weekly_tracking_id = w.id and e.deleted_at is null) as evidence_count,
           (select count(*) from action_plans a where a.origin_weekly_tracking_id = w.id and a.deleted_at is null) as action_count,
           (select count(*) from action_plans a where a.origin_weekly_tracking_id = w.id and a.deleted_at is null and a.status <> 'concluida') as open_action_count
      from weekly_tracking w
      join weekly_periods p on p.id = w.weekly_period_id
      join themes th on th.id = w.theme_id
      join fronts f on f.id = th.front_id
     where p.week_start = ${weekStart}
     order by th.number`) as unknown as WeeklyRow[];
}

/** Apuração automática a partir dos módulos para o intervalo da semana. */
export async function autoMeasures(weekStart: string): Promise<Record<number, { value: number | null; text: string }>> {
  const from = weekStart;
  const to = addDays(weekStart, 6);
  const s = sql();
  const [c] = await s`
    select
      (select count(*) from safety_incidents where deleted_at is null and occurred_on between ${from} and ${to}) as incidents,
      (select count(*) from safety_trainings where deleted_at is null and category = 'danone_ecla' and training_date between ${from} and ${to}) as tr_danone,
      (select count(*) from safety_trainings where deleted_at is null and category = 'motoristas' and training_date between ${from} and ${to}) as tr_motoristas,
      (select count(*) from safety_trainings where deleted_at is null and category = 'road_safety' and training_date between ${from} and ${to}) as tr_road,
      (select count(*) from safety_observations where deleted_at is null and observed_on between ${from} and ${to}) as sphera,
      (select count(*) from masterplan_items where deleted_at is null and completed_on between ${from} and ${to}) as masterplan_done,
      (select count(*) from safety_inspections where deleted_at is null and inspection_date between ${from} and ${to}) as insp_seg,
      (select count(*) from quality_defects where deleted_at is null and occurred_on between ${from} and ${to}) as defects,
      (select count(*) from quality_inspections where deleted_at is null and inspection_date between ${from} and ${to}) as insp_qual,
      (select count(*) from quality_documents where deleted_at is null and valid_until < ${to}) as docs_expired,
      (select count(*) from quality_trainings where deleted_at is null and training_date between ${from} and ${to}) as tr_qual,
      (select count(*) from quality_nonconformities where deleted_at is null and occurred_on between ${from} and ${to}) as ncs,
      (select count(*) from carrier_pending_items where deleted_at is null and opened_on between ${from} and ${to}) as pend_opened,
      (select count(*) from carrier_pending_items where deleted_at is null and is_critical and status <> 'encerrada' and opened_on <= ${to}) as pend_critical,
      (select count(*) from carrier_contacts c join carrier_pending_items p on p.id = c.pending_item_id
        where p.deleted_at is null and (c.contact_at at time zone 'America/Sao_Paulo')::date between ${from} and ${to}) as contacts,
      (select count(*) from creco_records where deleted_at is null and reference_date between ${from} and ${to}) as creco`;
  const acts = await s`
    select kind, count(*) as n from activity_records
     where deleted_at is null and activity_date between ${from} and ${to} group by kind`;
  const a = Object.fromEntries(acts.map((r) => [r.kind as string, Number(r.n)]));
  const n = (v: unknown) => Number(v ?? 0);
  const q = (v: number, unit: string) => ({ value: v, text: `${v} ${unit}` });
  return {
    1: q(n(c.incidents), "ocorrência(s) registrada(s)"),
    2: q(n(c.tr_danone), "treinamento(s) Danone/ECLA"),
    3: q(n(c.sphera), "observação(ões) no Sphera"),
    4: q(n(c.masterplan_done), "entrega(s) concluída(s)"),
    5: q(n(c.tr_motoristas), "treinamento(s) de motoristas"),
    6: q(a.dds ?? 0, "DDS registrado(s)"),
    7: q(n(c.insp_seg), "inspeção(ões) realizada(s)"),
    8: q((a.road_safety ?? 0) + n(c.tr_road), "registro(s) de Road Safety"),
    9: q(a.campanha_seguranca ?? 0, "campanha(s)"),
    10: q(a.reuniao_seguranca ?? 0, "reunião(ões)"),
    11: q(n(c.defects), "defeito(s) registrado(s)"),
    12: q(n(c.insp_qual), "inspeção(ões) realizada(s)"),
    13: { value: null, text: `${n(c.docs_expired)} documento(s) vencido(s) ao fim da semana` },
    14: q(n(c.tr_qual), "treinamento(s)"),
    15: q(a.ativacao_qualidade ?? 0, "ativação(ões)"),
    16: q(n(c.ncs), "não conformidade(s)"),
    17: q(a.reuniao_qualidade ?? 0, "reunião(ões)"),
    18: q(n(c.pend_opened), "pendência(s) aberta(s) na semana"),
    19: q(n(c.contacts), "contato(s) registrado(s)"),
    21: q(a.reuniao_transportadora ?? 0, "reunião(ões)"),
    22: q(n(c.pend_critical), "pendência(s) crítica(s) em aberto"),
    23: { value: n(c.creco), text: `${n(c.creco)} registro(s) CRECO` },
  };
}

const empty = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);
const num = z.preprocess((v) => {
  const e = empty(v);
  if (e == null) return null;
  return parseDecimalBR(e);
}, z.number({ message: "Número inválido." }).min(0, "Não pode ser negativo.").nullable());
const text = (max = 4000) => z.preprocess(empty, z.string().trim().max(max).nullable());

export const trackingSchema = z.object({
  expected_info: text(1000),
  planned: num,
  planned_text: text(1000),
  actual: num,
  actual_text: text(1000),
  manual_percent: z.preprocess((v) => { const e = empty(v); return e == null ? null : parseDecimalBR(e); }, z.number().min(0).max(1000).nullable()),
  status: z.preprocess(empty, z.enum(["no_prazo", "atencao", "atrasado", "concluido"]).nullable()),
  highlights: text(),
  deviations: text(),
  pending_notes: text(),
});

export async function updateTracking(id: string, input: unknown) {
  const v = trackingSchema.parse(input);
  return tx(async (t) => {
    const r = await t`update weekly_tracking set ${t(v)} where id = ${id} returning id`;
    if (!r.length) throw new UserError("Registro semanal não encontrado.");
  });
}

/** Copia o planejamento (informação esperada e previsto) sem copiar resultados. */
export async function copyPlanning(fromWeek: string, toWeek: string, overwrite = false) {
  if (fromWeek === toWeek) throw new UserError("Escolha semanas diferentes.");
  const src = await getWeek(fromWeek);
  if (!src) throw new UserError("Semana de origem não encontrada.");
  await createWeek(toWeek);
  return tx(async (t) => {
    const r = await t`
      update weekly_tracking dst
         set expected_info = case when ${overwrite} or dst.expected_info is null then src.expected_info else dst.expected_info end,
             planned       = case when ${overwrite} or dst.planned is null then src.planned else dst.planned end,
             planned_text  = case when ${overwrite} or dst.planned_text is null then src.planned_text else dst.planned_text end
        from weekly_tracking src, weekly_periods ps, weekly_periods pd
       where ps.week_start = ${fromWeek} and src.weekly_period_id = ps.id
         and pd.week_start = ${toWeek} and dst.weekly_period_id = pd.id
         and dst.theme_id = src.theme_id
         and (src.expected_info is not null or src.planned is not null or src.planned_text is not null)
      returning dst.id`;
    return { updated: r.length };
  });
}

export async function weekTrackingHistory(trackingId: string) {
  return sql()`select id, at, actor, change_kind, changed_fields, old_data, new_data from audit_logs
                where table_name = 'weekly_tracking' and record_id = ${trackingId} order by at desc limit 60`;
}
