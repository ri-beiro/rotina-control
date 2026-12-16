"use client";
import * as React from "react";
import Link from "next/link";
import { ShieldCheck, BadgeCheck, FileStack, ChevronRight, AlertTriangle } from "lucide-react";
import type { DashboardData } from "@/lib/server/indicators";
import { GlobalFilters } from "@/components/app/filters";
import { Kpi } from "@/components/app/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty";
import { usePanels } from "@/components/app/panels";
import { BarSeries, ChartCard, LineSeries, SERIES_COLORS, STATUS_COLORS, shortDate, shortMonth } from "@/components/charts/charts";
import { drilldownAction, type DrillRow } from "@/app/actions/dashboard";
import { formatBRL, formatNumber, formatPercent, type FrontCode } from "@/lib/domain/labels";
import { formatDateBR, formatWeekRange, weekdayName } from "@/lib/domain/dates";
import { AGING_LABELS } from "@/lib/domain/rules";

const FRONT_SERIES = [
  { key: "seguranca", label: "Segurança", color: SERIES_COLORS.seguranca },
  { key: "qualidade", label: "Qualidade", color: SERIES_COLORS.qualidade },
  { key: "canhotos", label: "Canhotos", color: SERIES_COLORS.canhotos },
];

export function DashboardView({ data, front, period }: { data: DashboardData; front: FrontCode | null; period: { from?: string; to?: string } }) {
  const [drill, setDrill] = React.useState<string | null>(null);
  const series = front ? FRONT_SERIES.filter((s) => s.key === front) : FRONT_SERIES;
  const n = (v: unknown) => Number(v ?? 0);
  const periodLabel = period.from || period.to ? `${formatDateBR(period.from)} a ${formatDateBR(period.to)}` : "todo o período";
  const a = data.actions;
  const hasAnyAction = a.all.length > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-ink-muted">{cap(weekdayName(data.today))}, {formatDateBR(data.today)} · semana de {formatWeekRange(data.week)}</p>
          <p className="text-xs text-ink-subtle">Contagens de registros referentes a {periodLabel}; pendências e ações em aberto são posição atual.</p>
        </div>
        <GlobalFilters />
      </div>

      <section aria-label="Indicadores principais" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Kpi label="Ações abertas" value={a.open} empty={!hasAnyAction} onClick={() => setDrill("actions_open")} hint={hasAnyAction ? `${a.byStatus.em_andamento} em andamento` : "Nenhuma ação cadastrada"} />
        <Kpi label="Ações atrasadas" value={a.overdue} tone={a.overdue ? "danger" : "default"} empty={!hasAnyAction} onClick={() => setDrill("actions_overdue")} hint="Prazo vencido e não concluída" />
        <Kpi label="Próximas do vencimento" value={a.dueSoon} tone={a.dueSoon ? "warning" : "default"} empty={!hasAnyAction} onClick={() => setDrill("actions_due_soon")} hint="Dentro da antecedência de alerta" />
        <Kpi label="Ações concluídas" value={a.done} tone="success" empty={!hasAnyAction} onClick={() => setDrill("actions_done")} hint={period.from || period.to ? "Concluídas no período" : "Total"} />
        <Kpi label="Execução da rotina hoje" value={data.routine.execution == null ? "—" : formatPercent(data.routine.execution)} empty={data.routine.execution == null}
          href="/rotina" hint={data.routine.total ? `${data.routine.done} de ${data.routine.total} atividades` : "Sem atividades previstas hoje"} />
        <Kpi label="Atividades realizadas hoje" value={data.routine.done} empty={!data.routine.total} onClick={() => setDrill("routine_done")} />
        <Kpi label="Atividades pendentes hoje" value={data.routine.pending} tone={data.routine.pending ? "warning" : "default"} empty={!data.routine.total} onClick={() => setDrill("routine_pending")} />
        <Kpi label="Temas acompanhados na semana" value={data.hasWeek ? `${data.weekly.tracked}/${data.weekly.total}` : "—"} empty={!data.hasWeek} onClick={() => setDrill("weekly_tracked")} hint={data.hasWeek ? "Com status ou resultado" : "Semana ainda não criada"} />
        <Kpi label="Temas sem atualização" value={data.hasWeek ? data.weekly.notUpdated : "—"} tone={data.weekly.notUpdated ? "warning" : "default"} empty={!data.hasWeek} onClick={() => setDrill("weekly_stale")} />
        <Kpi label="Evidências registradas" value={data.evidence} onClick={() => setDrill("evidence")} hint={periodLabel} />
      </section>

      <section className="grid gap-4 xl:grid-cols-3" aria-label="Indicadores por frente">
        {data.safety && (!front || front === "seguranca") && (
          <FrontPanel icon={ShieldCheck} title="Segurança" color={SERIES_COLORS.seguranca} href="/seguranca" items={[
            ["Investigações de acidentes", n(data.safety.incidents), "safety_incidents", `${n(data.safety.incidents_open)} em aberto`],
            ["Treinamentos realizados", n(data.safety.trainings), "safety_trainings"],
            ["Treinamentos com pendência", n(data.safety.trainings_pending), "safety_trainings"],
            ["Inspeções realizadas", n(data.safety.inspections), "safety_inspections"],
            ["Desvios identificados", n(data.safety.deviations), "safety_inspections"],
            ["Ações corretivas abertas", n(data.safety.actions_open), null],
            ["Campanhas realizadas", n(data.safety.campaigns), "safety_campaigns"],
          ]} onDrill={setDrill} />
        )}
        {data.quality && (!front || front === "qualidade") && (
          <FrontPanel icon={BadgeCheck} title="Qualidade" color={SERIES_COLORS.qualidade} href="/qualidade" items={[
            ["Defeitos técnicos", n(data.quality.defects), "quality_defects", `${n(data.quality.defects_open)} sem baixa`],
            ["Não conformidades", n(data.quality.ncs), "quality_ncs", `${n(data.quality.ncs_open)} em aberto`],
            ["Inspeções realizadas", n(data.quality.inspections), "quality_inspections"],
            ["Documentações vencidas", n(data.quality.docs_expired), "quality_docs", `${n(data.quality.docs_expiring)} a vencer`],
            ["Treinamentos realizados", n(data.quality.trainings), "quality_trainings"],
            ["Ações pendentes", n(data.quality.actions_open), null],
            ["Ativações realizadas", n(data.quality.activations), "quality_activations"],
          ]} onDrill={setDrill} />
        )}
        {data.carriers && (!front || front === "canhotos") && (
          <FrontPanel icon={FileStack} title="Canhotos" color={SERIES_COLORS.canhotos} href="/transportadoras" noData={data.carriers.total === 0 ? "Nenhuma pendência cadastrada" : undefined} items={[
            ["Pendências em aberto", data.carriers.open, "carriers_open"],
            ["Valor financeiro em aberto", formatBRL(data.carriers.openAmount), "carriers_open", data.carriers.openWithoutAmount ? `${data.carriers.openWithoutAmount} sem valor informado` : undefined],
            ["Pendências críticas", data.carriers.critical, "carriers_critical"],
            ["Acima de 60 dias", data.carriers.over60, "carriers_over60"],
            ["Transportadoras sem retorno", data.carriers.carriersNoReturn, "carriers_noreturn", `${data.carriers.noReturn} pendência(s)`],
            ["Tempo médio de resposta", data.carriers.avgResponseDays == null ? "—" : `${formatNumber(data.carriers.avgResponseDays, 1)} dias`, null],
            ["Pendências encerradas", data.carriers.closed, "carriers_closed", data.carriers.resolutionRate == null ? undefined : `${formatPercent(data.carriers.resolutionRate)} de resolução`],
          ]} onDrill={setDrill} />
        )}
      </section>

      <section className="grid gap-4 lg:grid-cols-2" aria-label="Gráficos">
        <ChartCard title="Evolução semanal das atividades" description="Registros operacionais por semana (últimas 12)" series={series} data={data.charts.weekly} xKey="week" xFormat={shortDate}
          isEmpty={data.charts.weekly.every((w) => !w.seguranca && !w.qualidade && !w.canhotos)}>
          <BarSeries data={data.charts.weekly} xKey="week" series={series} xFormat={shortDate} stacked />
        </ChartCard>
        <ChartCard title="Evolução mensal por frente" description="Registros operacionais por mês (últimos 6)" series={series} data={data.charts.monthly} xKey="month" xFormat={shortMonth}
          isEmpty={data.charts.monthly.every((w) => !w.seguranca && !w.qualidade && !w.canhotos)}>
          <BarSeries data={data.charts.monthly} xKey="month" series={series} xFormat={shortMonth} />
        </ChartCard>
        <ChartCard title="Distribuição das ações por status" description="Posição atual" series={[{ key: "n", label: "Ações", color: STATUS_COLORS.brand }]}
          data={statusRows(a.byStatus)} xKey="label" isEmpty={!hasAnyAction} emptyText="Nenhuma ação cadastrada.">
          <StatusBars rows={statusRows(a.byStatus)} />
        </ChartCard>
        <ChartCard title="Comparativo entre frentes" description="Ações por situação" xKey="label"
          series={[{ key: "abertas", label: "Abertas", color: SERIES_COLORS.seguranca }, { key: "atrasadas", label: "Atrasadas", color: STATUS_COLORS.danger }, { key: "concluidas", label: "Concluídas", color: STATUS_COLORS.success }]}
          data={data.charts.comparison.map((c) => ({ ...c, label: FRONT_SERIES.find((f) => f.key === c.front)!.label }))} isEmpty={!hasAnyAction} emptyText="Nenhuma ação cadastrada.">
          <BarSeries data={data.charts.comparison.map((c) => ({ ...c, label: FRONT_SERIES.find((f) => f.key === c.front)!.label }))} xKey="label" showValues
            series={[{ key: "abertas", label: "Abertas", color: SERIES_COLORS.seguranca }, { key: "atrasadas", label: "Atrasadas", color: STATUS_COLORS.danger }, { key: "concluidas", label: "Concluídas", color: STATUS_COLORS.success }]} />
        </ChartCard>
        {(!front || front === "canhotos") && (
          <ChartCard title="Aging das pendências de transportadoras" description="Pendências em aberto por faixa" xKey="label"
            series={[{ key: "count", label: "Pendências", color: SERIES_COLORS.canhotos }]}
            data={data.charts.aging.map((x) => ({ ...x, label: AGING_LABELS[x.bucket] }))} isEmpty={!data.charts.aging.some((x) => x.count)} emptyText="Nenhuma pendência em aberto.">
            <BarSeries data={data.charts.aging.map((x) => ({ ...x, label: AGING_LABELS[x.bucket] }))} xKey="label" series={[{ key: "count", label: "Pendências", color: SERIES_COLORS.canhotos }]} showValues />
          </ChartCard>
        )}
        <ChartCard title="Evolução das ações concluídas" description="Abertas × concluídas por semana" xKey="week" xFormat={shortDate}
          series={[{ key: "abertas", label: "Abertas", color: SERIES_COLORS.seguranca }, { key: "concluidas", label: "Concluídas", color: STATUS_COLORS.success }]}
          data={data.charts.actionsTrend} isEmpty={data.charts.actionsTrend.every((w) => !w.abertas && !w.concluidas)}>
          <LineSeries data={data.charts.actionsTrend} xKey="week" xFormat={shortDate}
            series={[{ key: "abertas", label: "Abertas", color: SERIES_COLORS.seguranca }, { key: "concluidas", label: "Concluídas", color: STATUS_COLORS.success }]} />
        </ChartCard>
        {(!front || front === "canhotos") && (
          <ChartCard title="Tendência de pendências abertas e encerradas" description="Pendências de transportadoras por semana" xKey="week" xFormat={shortDate}
            series={[{ key: "abertas", label: "Abertas", color: SERIES_COLORS.canhotos }, { key: "encerradas", label: "Encerradas", color: STATUS_COLORS.success }]}
            data={data.charts.pendingTrend} isEmpty={data.charts.pendingTrend.every((w) => !w.abertas && !w.encerradas)}>
            <LineSeries data={data.charts.pendingTrend} xKey="week" xFormat={shortDate}
              series={[{ key: "abertas", label: "Abertas", color: SERIES_COLORS.canhotos }, { key: "encerradas", label: "Encerradas", color: STATUS_COLORS.success }]} />
          </ChartCard>
        )}
      </section>

      <DrillDialog drill={drill} onClose={() => setDrill(null)} front={front} period={period} />
    </div>
  );
}

function statusRows(s: DashboardData["actions"]["byStatus"]) {
  return [
    { label: "Aberta", n: s.aberta, color: STATUS_COLORS.info },
    { label: "Em andamento", n: s.em_andamento, color: STATUS_COLORS.brand },
    { label: "Atrasada", n: s.atrasada, color: STATUS_COLORS.danger },
    { label: "Concluída", n: s.concluida, color: STATUS_COLORS.success },
  ];
}

function StatusBars({ rows }: { rows: { label: string; n: number; color: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  const total = rows.reduce((a, b) => a + b.n, 0);
  return (
    <ul className="flex h-full flex-col justify-center gap-4">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[110px_1fr_70px] items-center gap-3 text-sm">
          <span className="text-ink-muted">{r.label}</span>
          <span className="h-3 rounded-r-[4px] bg-muted"><span className="block h-3 rounded-r-[4px]" style={{ width: `${(r.n / max) * 100}%`, background: r.color, minWidth: r.n ? 4 : 0 }} /></span>
          <span className="text-right font-medium tabular">{r.n} <span className="text-xs font-normal text-ink-subtle">({total ? Math.round((r.n / total) * 100) : 0}%)</span></span>
        </li>
      ))}
    </ul>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function FrontPanel({ icon: Icon, title, color, href, items, onDrill, noData }: {
  icon: React.ComponentType<{ className?: string }>; title: string; color: string; href: string; noData?: string;
  items: [string, React.ReactNode, string | null, string?][]; onDrill: (k: string) => void;
}) {
  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2"><span className="grid size-7 place-items-center rounded-md text-white" style={{ background: color }}><Icon className="size-4" /></span>{title}</span>}
        action={<Link href={href} className="inline-flex items-center gap-0.5 text-xs font-medium text-brand hover:underline">Abrir módulo<ChevronRight className="size-3.5" /></Link>} />
      {noData ? <EmptyState compact title={noData} description="Os indicadores desta frente aparecem quando houver registros." action={<Link href={href} className="text-sm font-medium text-brand hover:underline">Registrar no módulo</Link>} /> : <ul className="divide-y divide-line">
        {items.map(([label, value, key, hint]) => {
          const content = (
            <>
              <span className="flex-1">
                <span className="block text-[13px] text-ink">{label}</span>
                {hint && <span className="block text-[11px] text-ink-muted">{hint}</span>}
              </span>
              <span className="text-lg font-semibold tabular text-ink">{value}</span>
              {key && <ChevronRight className="size-4 text-ink-subtle" aria-hidden />}
            </>
          );
          return (
            <li key={label}>
              {key ? (
                <button type="button" onClick={() => onDrill(key)} className="flex w-full cursor-pointer items-center gap-3 px-5 py-2.5 text-left hover:bg-brand-50/50">{content}</button>
              ) : (
                <Link href="/acoes" className="flex items-center gap-3 px-5 py-2.5 hover:bg-brand-50/50">{content}<ChevronRight className="size-4 text-ink-subtle" aria-hidden /></Link>
              )}
            </li>
          );
        })}
      </ul>}
    </Card>
  );
}

function DrillDialog({ drill, onClose, front, period }: { drill: string | null; onClose: () => void; front: FrontCode | null; period: { from?: string; to?: string } }) {
  const [state, setState] = React.useState<{ title: string; rows: DrillRow[] } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const panels = usePanels();
  React.useEffect(() => {
    if (!drill) return;
    setState(null);
    setError(null);
    drilldownAction(drill, front, period.from ?? null, period.to ?? null).then((r) => (r.ok ? setState(r.data) : setError(r.error)));
  }, [drill, front, period.from, period.to]);
  return (
    <Dialog open={!!drill} onOpenChange={(o) => !o && onClose()}>
      {drill && (
        <DialogContent side="right" title={state?.title ?? "Carregando…"} description={state ? `${state.rows.length} registro(s) que compõem o indicador` : undefined}>
          {error && <p className="flex items-center gap-2 p-6 text-sm text-danger"><AlertTriangle className="size-4" />{error}</p>}
          {!state && !error && <div className="space-y-2 p-6">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-12" />)}</div>}
          {state && state.rows.length === 0 && <EmptyState title="Nenhum registro compõe este indicador" description="O valor exibido é zero porque não há registros que atendam ao critério." />}
          {state && state.rows.length > 0 && (
            <ul className="divide-y divide-line">
              {state.rows.map((r) => {
                const body = (
                  <>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{r.title}</span>
                      {r.subtitle && <span className="block truncate text-xs text-ink-muted">{r.subtitle}</span>}
                    </span>
                    {r.meta && <Badge>{r.meta}</Badge>}
                    <ChevronRight className="size-4 text-ink-subtle" aria-hidden />
                  </>
                );
                return (
                  <li key={r.id}>
                    {r.resourceKey ? (
                      <button type="button" className="flex w-full cursor-pointer items-center gap-3 px-6 py-3 text-left hover:bg-muted" onClick={() => panels.openRecord(r.resourceKey!, r.id)}>{body}</button>
                    ) : (
                      <Link href={r.href ?? "#"} onClick={onClose} className="flex items-center gap-3 px-6 py-3 hover:bg-muted">{body}</Link>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}
