"use server";
import { runAction } from "@/lib/server/action";
import { enrichPending, loadActions, loadPending } from "@/lib/server/indicators";
import { listRecords } from "@/lib/server/resources";
import { entriesForDate } from "@/lib/server/routine";
import { weekRows } from "@/lib/server/weekly";
import { loadLookups } from "@/lib/server/lookups";
import { sql } from "@/lib/server/db";
import { actionDeadline, AGING_LABELS } from "@/lib/domain/rules";
import { addDays, formatDateBR, isISODate, startOfWeek, todayISO } from "@/lib/domain/dates";
import { ACTION_EFFECTIVE_STATUS, CARRIER_STATUS, ROUTINE_STATUS, WEEKLY_STATUS, formatBRL, labelOf, type FrontCode } from "@/lib/domain/labels";
import { getResource } from "@/lib/resources/registry";

export interface DrillRow {
  id: string;
  title: string;
  subtitle?: string | null;
  meta?: string | null;
  href?: string | null;
  resourceKey?: string | null;
}

/** Registros que compõem cada indicador do dashboard. */
export async function drilldownAction(key: string, front: FrontCode | null, from: string | null, to: string | null) {
  return runAction("drilldown", async (): Promise<{ title: string; rows: DrillRow[] }> => {
    const today = todayISO();
    const p = { from: from && isISODate(from) ? from : undefined, to: to && isISODate(to) ? to : undefined };
    const lookups = await loadLookups();

    if (key.startsWith("actions_")) {
      const all = (await loadActions(front ?? undefined)).map((a) => ({ ...a, d: actionDeadline(a, today, lookups.alerts.action_due_soon_days) }));
      const inP = (d: string | null) => !!d && (!p.from || d >= p.from) && (!p.to || d <= p.to);
      const filter: Record<string, (a: (typeof all)[number]) => boolean> = {
        actions_open: (a) => a.status !== "concluida",
        actions_done: (a) => a.status === "concluida" && (p.from || p.to ? inP(a.completed_on) : true),
        actions_overdue: (a) => a.d.isOverdue,
        actions_due_soon: (a) => a.status !== "concluida" && a.d.dueSoon,
      };
      const titles: Record<string, string> = { actions_open: "Ações abertas", actions_done: "Ações concluídas", actions_overdue: "Ações atrasadas", actions_due_soon: "Ações próximas do vencimento" };
      const f = filter[key] ?? filter.actions_open;
      return {
        title: titles[key] ?? "Ações",
        rows: all.filter(f).map((a) => ({
          id: a.id, title: `${a.code} · ${a.title}`, subtitle: `${a.owner_name ?? "Sem responsável"} · prazo ${formatDateBR(a.due_date)}`,
          meta: a.d.isOverdue ? `${a.d.daysOverdue} dia(s) de atraso` : labelOf(ACTION_EFFECTIVE_STATUS, a.d.effectiveStatus), href: `/acoes/${a.id}`,
        })),
      };
    }

    if (key.startsWith("routine_")) {
      const rows = (await entriesForDate(today)).filter((e) => !front || e.front_code === front || e.front_code == null);
      const want = key === "routine_done" ? "realizada" : "pendente";
      return {
        title: key === "routine_done" ? "Atividades realizadas hoje" : "Atividades pendentes hoje",
        rows: rows.filter((e) => e.status === want).map((e) => ({ id: e.id, title: e.name, subtitle: e.time_label, meta: labelOf(ROUTINE_STATUS, e.status), href: "/rotina" })),
      };
    }

    if (key.startsWith("weekly_")) {
      const rows = (await weekRows(startOfWeek(today))).filter((w) => !front || w.front_code === front);
      const tracked = (w: (typeof rows)[number]) => w.status != null || w.actual != null || w.actual_text != null || w.manual_percent != null;
      const stale = addDays(today, -lookups.alerts.theme_stale_days);
      const sel = key === "weekly_tracked" ? rows.filter(tracked) : rows.filter((w) => !tracked(w) || String(w.updated_at).slice(0, 10) < stale);
      return {
        title: key === "weekly_tracked" ? "Temas acompanhados na semana" : "Temas sem atualização",
        rows: sel.map((w) => ({ id: w.id, title: `${w.theme_number}. ${w.theme_name}`, subtitle: w.status ? labelOf(WEEKLY_STATUS, w.status) : "Sem status", href: `/semanal?tema=${w.id}` })),
      };
    }

    if (key === "evidence") {
      const s = sql();
      const rows = await s`select e.id, e.title, e.taken_on, e.evidence_type from evidence_files e left join fronts f on f.id = e.front_id
        where e.deleted_at is null ${p.from ? s`and e.taken_on >= ${p.from}` : s``} ${p.to ? s`and e.taken_on <= ${p.to}` : s``}
        ${front ? s`and f.code = ${front}` : s``} order by e.taken_on desc limit 200`;
      return { title: "Evidências registradas", rows: rows.map((r) => ({ id: r.id, title: r.title, subtitle: formatDateBR(r.taken_on), href: `/evidencias?evidencia=${r.id}` })) };
    }

    if (key.startsWith("carriers_")) {
      const items = enrichPending(await loadPending(), today);
      const nr = lookups.alerts.carrier_no_return_days;
      const f: Record<string, (i: (typeof items)[number]) => boolean> = {
        carriers_open: (i) => i.status !== "encerrada",
        carriers_critical: (i) => i.status !== "encerrada" && i.is_critical,
        carriers_over60: (i) => i.status !== "encerrada" && i.aging === "60+",
        carriers_noreturn: (i) => i.status !== "encerrada" && i.days_without_return != null && i.days_without_return > nr,
        carriers_closed: (i) => i.status === "encerrada",
      };
      const titles: Record<string, string> = { carriers_open: "Pendências em aberto", carriers_critical: "Pendências críticas", carriers_over60: "Pendências acima de 60 dias", carriers_noreturn: `Sem retorno há mais de ${nr} dias`, carriers_closed: "Pendências encerradas" };
      return {
        title: titles[key] ?? "Pendências",
        rows: items.filter(f[key] ?? f.carriers_open).map((i) => ({
          id: i.id, title: `NF ${i.document_number} · ${i.carrier_name}`, resourceKey: "pending",
          subtitle: `${formatBRL(i.amount)} · ${AGING_LABELS[i.aging]} · ${i.days_open} dia(s) em aberto`, meta: labelOf(CARRIER_STATUS, i.status),
        })),
      };
    }

    // indicadores baseados em cadastros
    const map: Record<string, { res: string; title: string; filters?: Record<string, string | boolean | null>; status?: string; noPeriod?: boolean }> = {
      safety_incidents: { res: "incidents", title: "Investigações de acidentes" },
      safety_trainings: { res: "safety_trainings", title: "Treinamentos de segurança realizados" },
      safety_inspections: { res: "safety_inspections", title: "Inspeções de segurança" },
      safety_campaigns: { res: "campanha_seguranca", title: "Campanhas de segurança" },
      safety_dds: { res: "dds", title: "DDS" },
      quality_defects: { res: "defects", title: "Defeitos técnicos" },
      quality_ncs: { res: "nonconformities", title: "Não conformidades" },
      quality_inspections: { res: "quality_inspections", title: "Inspeções de qualidade" },
      quality_trainings: { res: "quality_trainings", title: "Treinamentos de qualidade" },
      quality_activations: { res: "ativacao_qualidade", title: "Ativações de qualidade" },
      quality_docs: { res: "documents", title: "Documentações", noPeriod: true },
    };
    const m = map[key];
    if (!m) throw new Error("Indicador desconhecido.");
    const r = getResource(m.res);
    const list = await listRecords(m.res, { ...(m.noPeriod ? {} : p), pageSize: 200, filters: m.filters });
    let rows = list.rows;
    if (key === "quality_docs") rows = rows.filter((x) => x.valid_until && String(x.valid_until) < today);
    return {
      title: key === "quality_docs" ? "Documentações vencidas" : m.title,
      rows: rows.map((x) => ({
        id: String(x.id), resourceKey: m.res,
        title: String(x[r.titleField] ?? r.singular).slice(0, 140),
        subtitle: x[r.dateField] ? formatDateBR(String(x[r.dateField])) : null,
        meta: key === "safety_inspections" || key === "quality_inspections" ? `${x.deviations_count ?? 0} desvio(s)` : null,
      })),
    };
  }, { rateLimit: false });
}
