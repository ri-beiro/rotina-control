import "server-only";
import { z } from "zod";
import { sql, tx } from "./db";
import { UserError } from "./action";
import { loadLookups } from "./lookups";
import { enrichPending, loadActions, loadPending, qualityIndicators, safetyIndicators, summarizeActions, summarizePending } from "./indicators";
import { signedReadUrl } from "./storage";
import { addDays, diffDays, endOfMonth, formatDateBR, formatDateTimeBR, formatMonthBR, formatWeekRange, isISODate, startOfMonth, startOfWeek, todayISO } from "@/lib/domain/dates";
import { actionDeadline, documentValidity, executionPercent, weeklyPercent } from "@/lib/domain/rules";
import { CARRIER_STATUS, SCHEDULE_TYPE, WEEKLY_STATUS, formatBRL, labelOf, type FrontCode } from "@/lib/domain/labels";
import { BRAND, FRONT_COLORS, FRONT_NAMES, SLIDE_KEYS, slideContentSchema, type Kpi, type SlideContent, type SlideImage, type SlideLayout } from "@/lib/presentations/model";

const ALL_FRONTS: FrontCode[] = ["seguranca", "qualidade", "canhotos"];
const KIND_LABEL = { semanal: "Apresentação semanal", mensal: "Apresentação mensal", personalizada: "Apresentação do período" } as const;

export const createSchema = z
  .object({
    kind: z.enum(["semanal", "mensal", "personalizada"]),
    week: z.string().optional(),
    month: z.string().optional(),
    from: z.string().optional(),
    to: z.string().optional(),
    fronts: z.array(z.enum(["seguranca", "qualidade", "canhotos"])).min(1, "Selecione ao menos uma frente.").max(3),
    title: z.string().trim().max(120).optional(),
    slides: z.array(z.enum(SLIDE_KEYS)).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "semanal" && !(v.week && isISODate(v.week))) ctx.addIssue({ code: "custom", path: ["week"], message: "Selecione a semana." });
    if (v.kind === "mensal" && !(v.month && /^\d{4}-\d{2}$/.test(v.month))) ctx.addIssue({ code: "custom", path: ["month"], message: "Selecione o mês." });
    if (v.kind === "personalizada") {
      if (!(v.from && isISODate(v.from))) ctx.addIssue({ code: "custom", path: ["from"], message: "Informe a data inicial." });
      if (!(v.to && isISODate(v.to))) ctx.addIssue({ code: "custom", path: ["to"], message: "Informe a data final." });
      if (v.from && v.to && isISODate(v.from) && isISODate(v.to)) {
        if (v.to < v.from) ctx.addIssue({ code: "custom", path: ["to"], message: "A data final deve ser igual ou posterior à inicial." });
        else if (diffDays(v.from, v.to) > 366) ctx.addIssue({ code: "custom", path: ["to"], message: "Período máximo de 1 ano." });
      }
    }
  });

export function resolvePeriod(v: z.infer<typeof createSchema>) {
  if (v.kind === "semanal") {
    const ws = startOfWeek(v.week!);
    return { start: ws, end: addDays(ws, 6), label: `Semana de ${formatWeekRange(ws)}` };
  }
  if (v.kind === "mensal") {
    const ms = `${v.month}-01`;
    return { start: ms, end: endOfMonth(ms), label: formatMonthBR(ms) };
  }
  return { start: v.from!, end: v.to!, label: `${formatDateBR(v.from!)} a ${formatDateBR(v.to!)}` };
}

// ------------------------------------------------------------------ snapshot
interface ThemeLine { number: number; name: string; front: string; percent: number | null; status: string | null; actual: string; week: string; highlights: string | null; deviations: string | null }
interface EvidenceItem extends SlideImage { kind: "imagem" | "documento"; evidence_type: string }

async function themeLines(start: string, end: string, fronts: FrontCode[]): Promise<ThemeLine[]> {
  const rows = await sql()`
    select distinct on (th.id) th.number, th.name, f.code as front, th.measure_type, w.planned, w.actual, w.actual_text, w.manual_percent,
           w.status, w.highlights, w.deviations, p.week_start
      from weekly_tracking w join weekly_periods p on p.id = w.weekly_period_id
      join themes th on th.id = w.theme_id join fronts f on f.id = th.front_id
     where p.week_start between ${startOfWeek(start)} and ${end} and f.code = any(${fronts})
       and (w.status is not null or w.actual is not null or w.actual_text is not null or w.manual_percent is not null)
     order by th.id, p.week_start desc`;
  return rows
    .map((r) => ({
      number: r.number as number,
      name: r.name as string,
      front: r.front as string,
      percent: weeklyPercent({ measure_type: r.measure_type, planned: num(r.planned), actual: num(r.actual), manual_percent: num(r.manual_percent) }).value,
      status: r.status as string | null,
      actual: r.actual_text ?? (r.actual != null ? String(Number(r.actual)) : ""),
      week: String(r.week_start).slice(0, 10),
      highlights: r.highlights as string | null,
      deviations: r.deviations as string | null,
    }))
    .sort((a, b) => a.number - b.number);
}
const num = (v: unknown) => (v == null ? null : Number(v));

async function evidencePool(start: string, end: string, front: FrontCode): Promise<EvidenceItem[]> {
  const s = sql();
  const rows = await s`
    select e.id, e.title, e.caption, e.description, e.taken_on, e.storage_path, e.thumbnail_path, e.mime_type, e.width, e.height, e.evidence_type
      from evidence_files e left join fronts f on f.id = e.front_id
     where e.deleted_at is null and e.storage_path is not null
       and (
         (f.code = ${front} and e.taken_on between ${start} and ${end})
         or e.id in (select re.evidence_id from record_evidence re
                       join weekly_tracking w on w.id = re.weekly_tracking_id
                       join weekly_periods p on p.id = w.weekly_period_id
                       join themes th on th.id = w.theme_id join fronts f2 on f2.id = th.front_id
                      where f2.code = ${front} and p.week_start between ${startOfWeek(start)} and ${end})
       )
     order by (e.mime_type like 'image/%') desc, e.taken_on desc, e.created_at desc
     limit 30`;
  return rows.map((r) => ({
    evidenceId: r.id as string,
    title: r.title as string,
    caption: (r.caption as string) ?? "",
    date: String(r.taken_on).slice(0, 10),
    result: ((r.description as string) ?? "").slice(0, 200),
    path: r.storage_path as string,
    thumb: r.thumbnail_path as string | null,
    mime: r.mime_type as string | null,
    width: r.width as number | null,
    height: r.height as number | null,
    kind: String(r.mime_type ?? "").startsWith("image/") ? "imagem" : "documento",
    evidence_type: r.evidence_type as string,
  }));
}

export async function buildSnapshot(kind: string, start: string, end: string, fronts: FrontCode[]) {
  const s = sql();
  const lookups = await loadLookups();
  const today = todayISO();
  const p = { from: start, to: end };
  const has = (f: FrontCode) => fronts.includes(f);
  const allActions = (await loadActions()).filter((a) => fronts.includes(a.front_code as FrontCode));
  const actionSum = summarizeActions(allActions, today, lookups.alerts.action_due_soon_days, p);
  const themes = await themeLines(start, end, fronts);
  const routine = await s`select e.status from daily_routine_entries e left join fronts f on f.id = e.front_id
                           where e.entry_date between ${start} and ${end} and (f.code is null or f.code = any(${fronts}))`;
  const nextFrom = addDays(end, 1) > today ? addDays(end, 1) : today;
  const nextTo = kind === "mensal" ? endOfMonth(addDays(endOfMonth(start), 1)) : addDays(nextFrom, 13);

  const snap: Record<string, unknown> = {
    version: 1,
    generatedAt: new Date().toISOString(),
    today,
    kind,
    period: { start, end },
    fronts,
    appTitle: lookups.branding.app_title,
    routine: { total: routine.length, done: routine.filter((r) => r.status === "realizada").length, execution: executionPercent(routine as never) },
    themes,
    actions: {
      open: actionSum.open,
      overdue: actionSum.overdue,
      dueSoon: actionSum.dueSoon,
      doneInPeriod: actionSum.done,
      byStatus: actionSum.byStatus,
      byFront: fronts.map((f) => {
        const a = actionSum.all.filter((x) => x.front_code === f);
        return { front: f, open: a.filter((x) => x.status !== "concluida").length, overdue: a.filter((x) => x.d.isOverdue).length, done: a.filter((x) => x.status === "concluida" && x.completed_on && x.completed_on >= start && x.completed_on <= end).length };
      }),
      openList: actionSum.all
        .filter((a) => a.status !== "concluida")
        .map((a) => ({ code: a.code, title: a.title, owner: a.owner_name, due: a.due_date, status: a.d.effectiveStatus, front: a.front_code, priority: a.priority, dueSoon: a.d.dueSoon }))
        .slice(0, 60),
      completed: actionSum.all
        .filter((a) => a.status === "concluida" && a.completed_on && a.completed_on >= start && a.completed_on <= end)
        .map((a) => ({ code: a.code, title: a.title, owner: a.owner_name, completed: a.completed_on, front: a.front_code }))
        .slice(0, 30),
    },
    schedule: {
      done: (await s`select m.title, m.type, m.planned_date, m.done_date, f.code as front from monthly_schedule m join fronts f on f.id = m.front_id
                      where m.deleted_at is null and m.status = 'realizado' and m.done_date between ${start} and ${end} and f.code = any(${fronts}) order by m.done_date`).map(plain),
      next: (await s`select m.title, m.type, m.planned_date, m.owner_name, m.location, f.code as front from monthly_schedule m join fronts f on f.id = m.front_id
                      where m.deleted_at is null and m.status in ('previsto', 'reprogramado') and m.planned_date between ${nextFrom} and ${nextTo} and f.code = any(${fronts})
                      order by m.planned_date limit 30`).map(plain),
      nextWindow: { from: nextFrom, to: nextTo },
    },
    evidence: {} as Record<string, EvidenceItem[]>,
  };

  if (has("seguranca")) {
    snap.safety = {
      ind: numify(await safetyIndicators(p)),
      trainings: (await s`select title, training_date, planned_count, participants_count from safety_trainings where deleted_at is null and training_date between ${start} and ${end} order by training_date limit 20`).map(plain),
      inspections: (await s`select inspection_date, area, deviations_count from safety_inspections where deleted_at is null and inspection_date between ${start} and ${end} order by inspection_date limit 20`).map(plain),
      incidents: (await s`select occurred_on, incident_type, description, status from safety_incidents where deleted_at is null and occurred_on between ${start} and ${end} order by occurred_on limit 20`).map(plain),
    };
    (snap.evidence as Record<string, EvidenceItem[]>).seguranca = await evidencePool(start, end, "seguranca");
  }
  if (has("qualidade")) {
    const docs = await s`select name, valid_until from quality_documents where deleted_at is null order by valid_until nulls last`;
    snap.quality = {
      ind: numify(await qualityIndicators(p, today, lookups.alerts.document_expiry_days)),
      defects: (await s`select occurred_on, reference, description, closed_on from quality_defects where deleted_at is null and occurred_on between ${start} and ${end} order by occurred_on limit 20`).map(plain),
      ncs: (await s`select occurred_on, description, severity, status from quality_nonconformities where deleted_at is null and occurred_on between ${start} and ${end} order by occurred_on limit 20`).map(plain),
      inspections: (await s`select inspection_date, area, deviations_count from quality_inspections where deleted_at is null and inspection_date between ${start} and ${end} order by inspection_date limit 20`).map(plain),
      docsAttention: docs
        .map((d) => ({ name: d.name as string, valid_until: d.valid_until ? String(d.valid_until).slice(0, 10) : null, validity: documentValidity(d.valid_until ? String(d.valid_until).slice(0, 10) : null, today, lookups.alerts.document_expiry_days) }))
        .filter((d) => d.validity === "vencido" || d.validity === "a_vencer")
        .slice(0, 20),
    };
    (snap.evidence as Record<string, EvidenceItem[]>).qualidade = await evidencePool(start, end, "qualidade");
  }
  if (has("canhotos")) {
    const pending = enrichPending(await loadPending(), today);
    const sum = summarizePending(pending, lookups.alerts.carrier_no_return_days);
    const open = pending.filter((i) => i.status !== "encerrada");
    const byCarrier = new Map<string, { name: string; open: number; amount: number; critical: number; maxDays: number; noReturn: number }>();
    for (const i of open) {
      const c = byCarrier.get(i.carrier_id) ?? { name: i.carrier_name, open: 0, amount: 0, critical: 0, maxDays: 0, noReturn: 0 };
      c.open++;
      c.amount += i.amount ?? 0;
      if (i.is_critical) c.critical++;
      c.maxDays = Math.max(c.maxDays, i.days_open);
      if (i.days_without_return != null && i.days_without_return > lookups.alerts.carrier_no_return_days) c.noReturn++;
      byCarrier.set(i.carrier_id, c);
    }
    snap.canhotos = {
      summary: sum,
      openedInPeriod: pending.filter((i) => i.opened_on >= start && i.opened_on <= end).length,
      closedInPeriod: pending.filter((i) => i.closed_on && i.closed_on >= start && i.closed_on <= end).length,
      byStatus: CARRIER_STATUS.map((st) => ({ status: st.label, count: pending.filter((i) => i.status === st.value).length })),
      carriers: [...byCarrier.values()].sort((a, b) => b.critical - a.critical || b.amount - a.amount || b.maxDays - a.maxDays).slice(0, 12),
      noReturnDays: lookups.alerts.carrier_no_return_days,
    };
    (snap.evidence as Record<string, EvidenceItem[]>).canhotos = await evidencePool(start, end, "canhotos");
  }
  return snap;
}
type Snapshot = Awaited<ReturnType<typeof buildSnapshot>>;

function plain(r: Record<string, unknown>) {
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) o[k] = v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) ? v.slice(0, 10) : v;
  return o;
}
function numify(r: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v == null ? null : Number(v)])) as Record<string, number>;
}

// -------------------------------------------------------------- slides
const k = (id: string, label: string, value: string | number | null, hint = "", tone: Kpi["tone"] = "neutral"): Kpi => ({
  id, label, value: value == null ? "—" : String(value), hint, tone, enabled: true,
});
const pct = (v: number | null) => (v == null ? "—" : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);
const d = (iso: unknown) => (iso ? formatDateBR(String(iso)) : "—");
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

function base(key: string, title: string, front: FrontCode | null, subtitle = ""): SlideContent {
  return slideContentSchema.parse({ key, title, subtitle, front });
}

function themeItems(themes: ThemeLine[], front: string) {
  return themes
    .filter((t) => t.front === front)
    .slice(0, 6)
    .map((t) => `${t.number}. ${t.name}: ${t.percent != null ? pct(t.percent) : t.actual || "sem percentual"}${t.status ? ` (${labelOf(WEEKLY_STATUS, t.status)})` : ""}`);
}

function evidenceSlide(key: string, title: string, front: FrontCode, snap: Snapshot, periodLabel: string): SlideContent {
  const pool = ((snap.evidence as Record<string, EvidenceItem[]>)[front] ?? []);
  const imgs = pool.filter((e) => e.kind === "imagem").slice(0, 6);
  const docs = pool.filter((e) => e.kind === "documento").slice(0, 6);
  const c = base(key, title, front, periodLabel);
  c.images = imgs.map(({ kind: _k, evidence_type: _t, ...rest }) => rest); // eslint-disable-line @typescript-eslint/no-unused-vars
  if (docs.length) c.blocks = [{ id: "docs", heading: "Documentos e comprovantes", items: docs.map((x) => `${x.title} (${d(x.date)})`) }];
  return c;
}

export function slidesFromSnapshot(snap: Snapshot, keys: readonly string[], title: string, periodLabel: string): { layout: SlideLayout; content: SlideContent }[] {
  const fronts = snap.fronts as FrontCode[];
  const S = snap as Any;
  const out: { layout: SlideLayout; content: SlideContent }[] = [];
  for (const key of keys) {
    switch (key) {
      case "capa": {
        const c = base("capa", title, null, periodLabel);
        c.fronts = fronts;
        out.push({ layout: "capa", content: c });
        break;
      }
      case "resumo": {
        const c = base("resumo", "Resumo executivo", null, periodLabel);
        const avg = (() => {
          const v = (S.themes as ThemeLine[]).map((t) => t.percent).filter((x): x is number => x != null);
          return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null;
        })();
        c.kpis = [
          k("acoes_abertas", "Ações abertas", S.actions.open),
          k("acoes_atrasadas", "Ações atrasadas", S.actions.overdue, "", S.actions.overdue ? "danger" : "neutral"),
          k("acoes_concluidas", "Concluídas no período", S.actions.doneInPeriod, "", "success"),
          k("rotina", "Execução da rotina", pct(S.routine.execution), `${S.routine.done} de ${S.routine.total} atividades`),
          k("temas", "Atingimento médio dos temas", pct(avg), `${(S.themes as ThemeLine[]).length} temas apurados`),
        ];
        if (S.canhotos) c.kpis.push(k("canhotos", "Pendências de canhotos", S.canhotos.summary.open, formatBRL(S.canhotos.summary.openAmount), S.canhotos.summary.critical ? "warning" : "neutral"));
        const achievements: string[] = [
          ...S.actions.completed.slice(0, 4).map((a: Any) => `${a.code} concluída: ${a.title}`),
          ...(S.themes as ThemeLine[]).filter((t) => t.status === "concluido").slice(0, 3).map((t) => `Tema ${t.number}. ${t.name} concluído`),
          ...S.schedule.done.slice(0, 3).map((x: Any) => `${labelOf(SCHEDULE_TYPE, x.type)} realizada: ${x.title} (${d(x.done_date)})`),
        ].slice(0, 6);
        const critical: string[] = [
          ...(S.actions.overdue ? [`${S.actions.overdue} ação(ões) com prazo vencido`] : []),
          ...S.actions.openList.filter((a: Any) => a.status === "atrasada").slice(0, 3).map((a: Any) => `${a.code} ${a.title} (prazo ${d(a.due)})`),
          ...(S.canhotos?.summary.critical ? [`${S.canhotos.summary.critical} pendência(s) crítica(s) de canhotos`] : []),
          ...(S.canhotos?.summary.over60 ? [`${S.canhotos.summary.over60} pendência(s) com mais de 60 dias`] : []),
          ...(S.quality?.ind.docs_expired ? [`${S.quality.ind.docs_expired} documento(s) vencido(s)`] : []),
          ...(S.themes as ThemeLine[]).filter((t) => t.status === "atrasado").slice(0, 3).map((t) => `Tema ${t.number}. ${t.name} atrasado`),
        ].slice(0, 6);
        c.blocks = [
          { id: "realizacoes", heading: "Principais realizações", items: achievements.length ? achievements : ["Nenhuma realização registrada no período."] },
          { id: "criticos", heading: "Pontos críticos", items: critical.length ? critical : ["Nenhum ponto crítico identificado."] },
        ];
        out.push({ layout: "conteudo", content: c });
        break;
      }
      case "seguranca": {
        if (!S.safety) break;
        const i = S.safety.ind;
        const c = base("seguranca", "Segurança", "seguranca", periodLabel);
        c.kpis = [
          k("ocorrencias", "Ocorrências", i.incidents, `${i.incidents_open} em aberto (total)`, i.incidents ? "warning" : "neutral"),
          k("treinamentos", "Treinamentos", i.trainings, i.trainings_pending ? `${i.trainings_pending} com pendência` : ""),
          k("inspecoes", "Inspeções", i.inspections, `${i.deviations} desvio(s)`),
          k("dds", "DDS", i.dds),
          k("acoes", "Ações abertas", i.actions_open),
        ];
        const cats = ["Ocorrências", "Treinamentos", "Inspeções", "Desvios", "DDS", "Campanhas", "Sphera"];
        const vals = [i.incidents, i.trainings, i.inspections, i.deviations, i.dds, i.campaigns, i.sphera];
        c.chart = { id: "registros", title: "Registros no período", kind: "column", categories: cats, series: [{ name: "Registros", values: vals, color: FRONT_COLORS.seguranca }], showValues: true, enabled: vals.some((v: number) => v > 0), unit: "number" };
        c.blocks = [
          { id: "treinamentos", heading: "Treinamentos", items: S.safety.trainings.slice(0, 3).map((t: Any) => `${t.title} (${d(t.training_date)})${t.participants_count != null ? `: ${t.participants_count}${t.planned_count ? `/${t.planned_count}` : ""} participantes` : ""}`) },
          { id: "ocorrencias", heading: "Ocorrências e inspeções", items: [
            ...S.safety.incidents.slice(0, 2).map((x: Any) => `${x.incident_type} em ${d(x.occurred_on)}`),
            ...S.safety.inspections.slice(0, 2).map((x: Any) => `Inspeção ${x.area ?? ""} em ${d(x.inspection_date)}: ${x.deviations_count ?? 0} desvio(s)`),
          ] },
          { id: "temas", heading: "Temas semanais", items: themeItems(S.themes, "seguranca") },
        ].filter((b) => b.items.length);
        if (!c.blocks.length && !c.chart.enabled) c.blocks = [{ id: "vazio", heading: "", items: ["Sem registros de Segurança no período."] }];
        out.push({ layout: "conteudo", content: c });
        break;
      }
      case "qualidade": {
        if (!S.quality) break;
        const i = S.quality.ind;
        const c = base("qualidade", "Qualidade", "qualidade", periodLabel);
        c.kpis = [
          k("defeitos", "Defeitos técnicos", i.defects, `${i.defects_open} em aberto (total)`),
          k("ncs", "Não conformidades", i.ncs, `${i.ncs_open} em aberto (total)`, i.ncs_open ? "warning" : "neutral"),
          k("inspecoes", "Inspeções", i.inspections),
          k("docs", "Documentos vencidos", i.docs_expired, `${i.docs_expiring} a vencer`, i.docs_expired ? "danger" : "neutral"),
          k("acoes", "Ações abertas", i.actions_open),
        ];
        const cats = ["Defeitos", "Não conformidades", "Inspeções", "Treinamentos", "Ativações"];
        const vals = [i.defects, i.ncs, i.inspections, i.trainings, i.activations];
        c.chart = { id: "registros", title: "Registros no período", kind: "column", categories: cats, series: [{ name: "Registros", values: vals, color: FRONT_COLORS.qualidade }], showValues: true, enabled: vals.some((v: number) => v > 0), unit: "number" };
        c.blocks = [
          { id: "defeitos", heading: "Defeitos e não conformidades", items: [
            ...S.quality.defects.slice(0, 2).map((x: Any) => `Defeito ${x.reference ?? ""} em ${d(x.occurred_on)}${x.closed_on ? " (encerrado)" : ""}`),
            ...S.quality.ncs.slice(0, 2).map((x: Any) => `NC ${x.severity ?? ""}: ${String(x.description).slice(0, 80)}`),
          ] },
          { id: "docs", heading: "Documentações", items: S.quality.docsAttention.slice(0, 3).map((x: Any) => `${x.name}: ${x.validity === "vencido" ? "vencido" : "a vencer"} em ${d(x.valid_until)}`) },
          { id: "temas", heading: "Temas semanais", items: themeItems(S.themes, "qualidade") },
        ].filter((b) => b.items.length);
        if (!c.blocks.length && !c.chart.enabled) c.blocks = [{ id: "vazio", heading: "", items: ["Sem registros de Qualidade no período."] }];
        out.push({ layout: "conteudo", content: c });
        break;
      }
      case "canhotos": {
        if (!S.canhotos) break;
        const sm = S.canhotos.summary;
        const c = base("canhotos", "Canhotos e transportadoras", "canhotos", `${periodLabel} · posição em ${d(S.today)}`);
        c.kpis = [
          k("abertas", "Pendências abertas", sm.open, `${S.canhotos.openedInPeriod} abertas no período`),
          k("valor", "Valor em aberto", formatBRL(sm.openAmount), sm.openWithoutAmount ? `${sm.openWithoutAmount} sem valor informado` : ""),
          k("criticas", "Críticas", sm.critical, "", sm.critical ? "danger" : "neutral"),
          k("60", "Acima de 60 dias", sm.over60, "", sm.over60 ? "warning" : "neutral"),
          k("sla", "Tempo médio de resposta", sm.avgResponseDays == null ? "—" : `${String(sm.avgResponseDays).replace(".", ",")} d`, `${sm.noReturn} sem retorno há +${S.canhotos.noReturnDays} d`),
        ];
        const aging = sm.aging as { bucket: string; count: number; amount: number }[];
        c.chart = { id: "aging", title: "Pendências abertas por aging (dias)", kind: "column", categories: aging.map((a) => `${a.bucket} dias`), series: [{ name: "Pendências", values: aging.map((a) => a.count), color: FRONT_COLORS.canhotos }], showValues: true, enabled: aging.some((a) => a.count > 0), unit: "number" };
        c.table = {
          title: "Transportadoras com pendências",
          columns: ["Transportadora", "Abertas", "Críticas", "Valor", "Maior aging", "Sem retorno"],
          rows: S.canhotos.carriers.map((x: Any) => [x.name, String(x.open), String(x.critical), formatBRL(x.amount), `${x.maxDays} d`, String(x.noReturn)]),
          enabled: S.canhotos.carriers.length > 0,
        };
        const tm = themeItems(S.themes, "canhotos");
        if (tm.length) c.blocks = [{ id: "temas", heading: "Temas semanais", items: tm }];
        if (!sm.total) c.blocks = [{ id: "vazio", heading: "", items: ["Nenhuma pendência de canhoto cadastrada."] }];
        out.push({ layout: "conteudo", content: c });
        break;
      }
      case "evidencias_seguranca":
        if (S.safety) out.push({ layout: "evidencias", content: evidenceSlide(key, "Evidências de Segurança", "seguranca", snap, periodLabel) });
        break;
      case "evidencias_qualidade":
        if (S.quality) out.push({ layout: "evidencias", content: evidenceSlide(key, "Evidências de Qualidade", "qualidade", snap, periodLabel) });
        break;
      case "evidencias_canhotos":
        if (S.canhotos) out.push({ layout: "evidencias", content: evidenceSlide(key, "Evidências e tratativas", "canhotos", snap, periodLabel) });
        break;
      case "plano_acao": {
        const c = base("plano_acao", "Plano de ação", fronts.length === 1 ? fronts[0] : null, periodLabel);
        c.kpis = [
          k("abertas", "Abertas", S.actions.open),
          k("atrasadas", "Atrasadas", S.actions.overdue, "", S.actions.overdue ? "danger" : "neutral"),
          k("breve", "Vencem em breve", S.actions.dueSoon, "", S.actions.dueSoon ? "warning" : "neutral"),
          k("concluidas", "Concluídas no período", S.actions.doneInPeriod, "", "success"),
        ];
        if (fronts.length > 1) {
          c.chart = {
            id: "por_frente", title: "Ações por frente", kind: "bar",
            categories: S.actions.byFront.map((x: Any) => FRONT_NAMES[x.front]),
            series: [
              { name: "Abertas", values: S.actions.byFront.map((x: Any) => x.open), color: BRAND.blue },
              { name: "Atrasadas", values: S.actions.byFront.map((x: Any) => x.overdue), color: "E8590C" },
              { name: "Concluídas no período", values: S.actions.byFront.map((x: Any) => x.done), color: "7FC8EE" },
            ],
            showValues: true, enabled: S.actions.byFront.some((x: Any) => x.open + x.done > 0), unit: "number",
          };
        }
        const statusLabel: Record<string, string> = { aberta: "Aberta", em_andamento: "Em andamento", atrasada: "Atrasada", concluida: "Concluída" };
        c.table = {
          title: "Ações em aberto (por prazo)",
          columns: ["Código", "Ação", "Responsável", "Prazo", "Status"],
          rows: S.actions.openList.map((a: Any) => [a.code, a.title, a.owner ?? "—", d(a.due), statusLabel[a.status] ?? a.status]),
          enabled: S.actions.openList.length > 0,
        };
        if (!S.actions.openList.length) c.blocks = [{ id: "vazio", heading: "", items: ["Nenhuma ação em aberto."] }];
        out.push({ layout: "conteudo", content: c });
        break;
      }
      case "proximos_passos": {
        const c = base("proximos_passos", "Próximos passos", fronts.length === 1 ? fronts[0] : null, `Próximo período: ${d(S.schedule.nextWindow.from)} a ${d(S.schedule.nextWindow.to)}`);
        const sched = S.schedule.next.slice(0, 6).map((x: Any) => `${d(x.planned_date)}: ${x.title} (${labelOf(SCHEDULE_TYPE, x.type)}${fronts.length > 1 ? `, ${FRONT_NAMES[x.front]}` : ""})`);
        const attention = [
          ...S.actions.openList.filter((a: Any) => a.status === "atrasada").slice(0, 3).map((a: Any) => `${a.code} atrasada desde ${d(a.due)}: ${a.title}`),
          ...S.actions.openList.filter((a: Any) => a.dueSoon).slice(0, 3).map((a: Any) => `${a.code} vence em ${d(a.due)}: ${a.title}`),
          ...(S.themes as ThemeLine[]).filter((t) => t.status === "atencao").slice(0, 2).map((t) => `Tema ${t.number}. ${t.name} em atenção`),
        ].slice(0, 6);
        const prio = S.actions.openList.filter((a: Any) => a.priority === "critica" || a.priority === "alta").slice(0, 6).map((a: Any) => `${a.code} ${a.title}${a.owner ? ` (${a.owner})` : ""}`);
        c.blocks = [
          { id: "previstas", heading: "Atividades previstas", items: sched.length ? sched : ["Nenhuma atividade prevista no cronograma."] },
          { id: "atencao", heading: "Pontos de atenção", items: attention.length ? attention : ["Nenhum ponto de atenção."] },
          { id: "prioridades", heading: "Prioridades", items: prio.length ? prio : ["Nenhuma ação de prioridade alta ou crítica em aberto."] },
        ];
        out.push({ layout: "conteudo", content: c });
        break;
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- CRUD
export async function createPresentation(input: unknown) {
  const v = createSchema.parse(input);
  const period = resolvePeriod(v);
  const fronts = ALL_FRONTS.filter((f) => v.fronts.includes(f));
  const [tpl] = await sql()`select value from app_settings where key = 'presentation_template'`;
  const keys = v.slides?.length ? SLIDE_KEYS.filter((k) => v.slides!.includes(k)) : (((tpl?.value as { slides?: string[] })?.slides ?? SLIDE_KEYS) as string[]);
  const frontSuffix = fronts.length === 1 ? ` · ${FRONT_NAMES[fronts[0]]}` : "";
  const title = v.title || `${KIND_LABEL[v.kind]}${frontSuffix}`;
  const snap = await buildSnapshot(v.kind, period.start, period.end, fronts);
  const slides = slidesFromSnapshot(snap, keys, title, period.label);
  if (!slides.length) throw new UserError("Nenhum slide selecionado se aplica às frentes escolhidas.");
  return tx(async (t) => {
    const [p] = await t`insert into presentations ${t({
      kind: v.kind, title, period_start: period.start, period_end: period.end, fronts,
      filters: t.json({ kind: v.kind, week: v.week ?? null, month: v.month ?? null, from: v.from ?? null, to: v.to ?? null, fronts, slides: keys, periodLabel: period.label } as never),
    })} returning id`;
    await t`insert into presentation_snapshots (presentation_id, data) values (${p.id}, ${t.json(snap as never)})`;
    for (const [i, s] of slides.entries()) {
      // slide de evidências sem nenhum conteúdo nasce oculto (pode ser exibido no editor)
      const hidden = s.layout === "evidencias" && !s.content.images.length && !s.content.blocks.length;
      await t`insert into presentation_slides (presentation_id, position, layout, hidden, content) values (${p.id}, ${i + 1}, ${s.layout}, ${hidden}, ${t.json(s.content as never)})`;
    }
    return { id: p.id as string };
  });
}

export async function listPresentations() {
  return sql()`
    select p.id, p.kind, p.title, p.period_start, p.period_end, p.fronts, p.filters, p.created_at, p.updated_at,
           (select count(*) from presentation_slides s where s.presentation_id = p.id and not s.hidden) as visible_slides,
           (select count(*) from presentation_exports x where x.presentation_id = p.id) as exports,
           (select max(created_at) from presentation_exports x where x.presentation_id = p.id) as last_export
      from presentations p where p.deleted_at is null order by p.created_at desc`;
}

export async function getPresentation(id: string) {
  const s = sql();
  const [p] = await s`select * from presentations where id = ${id}`;
  if (!p) return null;
  const [snap] = await s`select generated_at, data from presentation_snapshots where presentation_id = ${id}`;
  const slides = await s`select id, position, layout, hidden, content from presentation_slides where presentation_id = ${id} order by position`;
  const exports = await s`select id, format, size_bytes, slide_count, created_at, storage_path from presentation_exports where presentation_id = ${id} order by created_at desc`;
  const data = (snap?.data ?? {}) as Any;
  const pool: EvidenceItem[] = Object.values((data.evidence ?? {}) as Record<string, EvidenceItem[]>).flat();
  return {
    presentation: p,
    generatedAt: snap?.generated_at as string,
    periodLabel: (p.filters as Any)?.periodLabel ?? `${formatDateBR(String(p.period_start))} a ${formatDateBR(String(p.period_end))}`,
    appTitle: (data.appTitle as string) ?? "Gestão Integrada",
    generatedAtLabel: formatDateTimeBR(snap?.generated_at as string),
    slides: slides as unknown as { id: string; position: number; layout: SlideLayout; hidden: boolean; content: SlideContent }[],
    exports,
    evidencePool: pool,
  };
}

async function assertEditable(t: Any, presentationId: string) {
  const [p] = await t`select deleted_at from presentations where id = ${presentationId} for update`;
  if (!p) throw new UserError("Apresentação não encontrada.");
  if (p.deleted_at) throw new UserError("Apresentação excluída.");
}

export async function saveSlide(slideId: string, input: { content: unknown; hidden?: boolean }) {
  const content = slideContentSchema.parse(input.content);
  return tx(async (t) => {
    const [s] = await t`select presentation_id from presentation_slides where id = ${slideId}`;
    if (!s) throw new UserError("Slide não encontrado.");
    await assertEditable(t, s.presentation_id);
    await t`update presentation_slides set content = ${t.json(content as never)}, hidden = coalesce(${input.hidden ?? null}, hidden), updated_at = now() where id = ${slideId}`;
    await t`update presentations set updated_at = now() where id = ${s.presentation_id}`;
  });
}

export async function setSlideHidden(slideId: string, hidden: boolean) {
  return tx(async (t) => {
    const [s] = await t`select presentation_id from presentation_slides where id = ${slideId}`;
    if (!s) throw new UserError("Slide não encontrado.");
    await assertEditable(t, s.presentation_id);
    if (hidden) {
      const [{ n }] = await t`select count(*)::int as n from presentation_slides where presentation_id = ${s.presentation_id} and not hidden and id <> ${slideId}`;
      if (n === 0) throw new UserError("A apresentação precisa ter ao menos um slide visível.");
    }
    await t`update presentation_slides set hidden = ${hidden}, updated_at = now() where id = ${slideId}`;
  });
}

export async function reorderSlides(presentationId: string, ids: string[]) {
  z.array(z.string().uuid()).min(1).parse(ids);
  return tx(async (t) => {
    await assertEditable(t, presentationId);
    const cur = await t`select id from presentation_slides where presentation_id = ${presentationId}`;
    const set = new Set(cur.map((r) => r.id as string));
    if (ids.length !== set.size || !ids.every((i) => set.has(i))) throw new UserError("A lista de slides mudou. Recarregue a página.");
    for (const [i, id] of ids.entries()) await t`update presentation_slides set position = ${i + 1} where id = ${id}`;
    await t`update presentations set updated_at = now() where id = ${presentationId}`;
  });
}

export async function addSlide(presentationId: string, layout: unknown, afterSlideId: string | null) {
  const l = z.enum(["conteudo", "evidencias"]).parse(layout);
  return tx(async (t) => {
    await assertEditable(t, presentationId);
    let pos: number;
    if (afterSlideId) {
      const [a] = await t`select position from presentation_slides where id = ${afterSlideId} and presentation_id = ${presentationId}`;
      if (!a) throw new UserError("Slide de referência não encontrado.");
      pos = (a.position as number) + 1;
    } else {
      const [m] = await t`select coalesce(max(position), 0) + 1 as p from presentation_slides where presentation_id = ${presentationId}`;
      pos = Number(m.p);
    }
    await t`update presentation_slides set position = position + 1 where presentation_id = ${presentationId} and position >= ${pos}`;
    const content = slideContentSchema.parse({
      key: "personalizado",
      title: l === "evidencias" ? "Evidências" : "Novo slide",
      blocks: l === "conteudo" ? [{ id: "texto", heading: "", items: [] }] : [],
    });
    const [s] = await t`insert into presentation_slides (presentation_id, position, layout, content) values (${presentationId}, ${pos}, ${l}, ${t.json(content as never)}) returning id`;
    return { id: s.id as string };
  });
}

export async function deleteSlide(slideId: string) {
  return tx(async (t) => {
    const [s] = await t`select presentation_id, content from presentation_slides where id = ${slideId}`;
    if (!s) throw new UserError("Slide não encontrado.");
    await assertEditable(t, s.presentation_id);
    if ((s.content as SlideContent).key !== "personalizado") throw new UserError("Slides gerados não são excluídos: utilize Ocultar.");
    await t`delete from presentation_slides where id = ${slideId}`;
    const rest = await t`select id from presentation_slides where presentation_id = ${s.presentation_id} order by position`;
    for (const [i, r] of rest.entries()) await t`update presentation_slides set position = ${i + 1} where id = ${r.id}`;
  });
}

/** Restaura o conteúdo original do slide a partir do snapshot (desfaz edições). */
export async function resetSlide(slideId: string) {
  return tx(async (t) => {
    const [s] = await t`select s.presentation_id, s.content, p.title, p.filters from presentation_slides s join presentations p on p.id = s.presentation_id where s.id = ${slideId}`;
    if (!s) throw new UserError("Slide não encontrado.");
    await assertEditable(t, s.presentation_id);
    const key = (s.content as SlideContent).key;
    if (key === "personalizado") throw new UserError("Slides adicionados não têm versão original.");
    const [snap] = await t`select data from presentation_snapshots where presentation_id = ${s.presentation_id}`;
    const [gen] = slidesFromSnapshot(snap.data as Snapshot, [key], s.title as string, (s.filters as Any).periodLabel ?? "");
    if (!gen) throw new UserError("Não foi possível regenerar este slide.");
    await t`update presentation_slides set content = ${t.json(gen.content as never)}, updated_at = now() where id = ${slideId}`;
  });
}

export async function renamePresentation(id: string, title: unknown) {
  const v = z.string().trim().min(3, "Título muito curto.").max(120).parse(title);
  return tx(async (t) => {
    await assertEditable(t, id);
    await t`update presentations set title = ${v}, updated_at = now() where id = ${id}`;
    // mantém a capa coerente com o novo título
    const [cap] = await t`select id, content from presentation_slides where presentation_id = ${id} and content->>'key' = 'capa'`;
    if (cap) await t`update presentation_slides set content = ${t.json({ ...(cap.content as SlideContent), title: v } as never)} where id = ${cap.id}`;
  });
}

export async function deletePresentation(id: string, deleted: boolean) {
  await tx(async (t) => {
    await t`update presentations set deleted_at = ${deleted ? t`now()` : null}, updated_at = now() where id = ${id}`;
  });
}

export async function exportDownloadUrl(exportId: string) {
  const [x] = await sql()`select x.storage_path, x.format, p.title from presentation_exports x join presentations p on p.id = x.presentation_id where x.id = ${exportId}`;
  if (!x) throw new UserError("Arquivo não encontrado.");
  const name = `${String(x.title).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w]+/g, "_")}.${x.format}`;
  return signedReadUrl("apresentacoes", x.storage_path as string, { expiresIn: 300, download: name });
}
