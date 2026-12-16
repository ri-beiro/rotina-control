import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Kpi } from "@/components/app/page-header";
import { GlobalFilters } from "@/components/app/filters";
import { ResourceSection } from "@/components/app/resource-section";
import { FrontTabs, NewRecordButtons } from "./front-client";
import { listRecords } from "@/lib/server/resources";
import { listParams, periodParams, str, type SP } from "@/lib/server/params";
import { enrichPending, loadPending, qualityIndicators, safetyIndicators, summarizePending } from "@/lib/server/indicators";
import { ensureCurrentWeek, weekRows } from "@/lib/server/weekly";
import { loadLookups } from "@/lib/server/lookups";
import { getResource, resourcesForFront } from "@/lib/resources/registry";

import { formatBRL, formatPercent, labelOf, toneOf, WEEKLY_STATUS, type FrontCode } from "@/lib/domain/labels";
import { AGING_LABELS, weeklyPercent } from "@/lib/domain/rules";
import { formatDateBR, formatWeekRange, startOfWeek, todayISO } from "@/lib/domain/dates";

/** Página de uma frente: visão geral com indicadores + uma aba por cadastro. */
export async function FrontModule({ front, sp, exclude = [] }: { front: FrontCode; sp: SP; exclude?: string[] }) {
  const resources = resourcesForFront(front).filter((r) => !exclude.includes(r.key));
  const tab = str(sp, "aba");
  const active = resources.find((r) => r.key === tab)?.key ?? "visao";
  const tabs = [{ key: "visao", label: "Visão geral" }, ...resources.map((r) => ({ key: r.key, label: r.title }))];

  if (active !== "visao") {
    const data = await listRecords(active, listParams(sp));
    const r = getResource(active);
    return (
      <div className="space-y-4">
        <FrontTabs tabs={tabs} active={active} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <GlobalFilters showFront={false} />
          {r.themeNumbers?.length ? <p className="text-xs text-ink-muted">Alimenta o(s) tema(s) semanal(is) {r.themeNumbers.join(", ")}</p> : null}
        </div>
        <Card><ResourceSection resourceKey={active} data={JSON.parse(JSON.stringify(data))} /></Card>
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <FrontTabs tabs={tabs} active={active} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <GlobalFilters showFront={false} />
        <NewRecordButtons keys={resources.map((r) => r.key)} />
      </div>
      <Overview front={front} sp={sp} />
    </div>
  );
}

async function Overview({ front, sp }: { front: FrontCode; sp: SP }) {
  const p = periodParams(sp);
  const today = todayISO();
  const lookups = await loadLookups();
  await ensureCurrentWeek();
  const week = startOfWeek(today);
  const rows = (await weekRows(week)).filter((w) => w.front_code === front);
  const periodHint = p.from || p.to ? `${formatDateBR(p.from) || "início"} a ${formatDateBR(p.to) || "hoje"}` : "Todo o período";
  const href = (aba: string, extra = "") => `?aba=${aba}${extra}`;
  let kpis: React.ReactNode = null;
  let extra: React.ReactNode = null;

  if (front === "seguranca") {
    const s = await safetyIndicators(p);
    const n = (k: string) => Number(s[k] ?? 0);
    kpis = (
      <>
        <Kpi label="Ocorrências" value={n("incidents")} hint={periodHint} href={href("incidents")} />
        <Kpi label="Investigações em aberto" value={n("incidents_open")} tone={n("incidents_open") ? "warning" : "default"} href={href("incidents")} />
        <Kpi label="Treinamentos" value={n("trainings")} hint={`${n("trainings_pending")} com pendência`} href={href("safety_trainings")} />
        <Kpi label="Inspeções" value={n("inspections")} hint={`${n("deviations")} desvio(s) identificados`} href={href("safety_inspections")} />
        <Kpi label="DDS" value={n("dds")} hint={periodHint} href={href("dds")} />
        <Kpi label="Observações Sphera" value={n("sphera")} hint={periodHint} href={href("sphera")} />
        <Kpi label="Campanhas" value={n("campaigns")} hint={periodHint} href={href("campanha_seguranca")} />
        <Kpi label="Masterplan com apoio da liderança" value={n("masterplan_support")} tone={n("masterplan_support") ? "warning" : "default"} href={href("masterplan")} />
        <Kpi label="Ações de segurança em aberto" value={n("actions_open")} href="/acoes?frente=seguranca&status=abertas" />
      </>
    );
  } else if (front === "qualidade") {
    const q = await qualityIndicators(p, today, lookups.alerts.document_expiry_days);
    const n = (k: string) => Number(q[k] ?? 0);
    kpis = (
      <>
        <Kpi label="Defeitos técnicos" value={n("defects")} hint={`${n("defects_open")} sem encerramento`} href={href("defects")} />
        <Kpi label="Não conformidades" value={n("ncs")} hint={`${n("ncs_open")} em aberto`} href={href("nonconformities")} />
        <Kpi label="Inspeções" value={n("inspections")} hint={periodHint} href={href("quality_inspections")} />
        <Kpi label="Documentos vencidos" value={n("docs_expired")} tone={n("docs_expired") ? "danger" : "default"} hint={`${n("docs_total")} documento(s) cadastrados`} href={href("documents")} />
        <Kpi label={`A vencer em ${lookups.alerts.document_expiry_days} dias`} value={n("docs_expiring")} tone={n("docs_expiring") ? "warning" : "default"} href={href("documents")} />
        <Kpi label="Treinamentos" value={n("trainings")} hint={periodHint} href={href("quality_trainings")} />
        <Kpi label="Ativações" value={n("activations")} hint={periodHint} href={href("ativacao_qualidade")} />
        <Kpi label="Ações de qualidade em aberto" value={n("actions_open")} href="/acoes?frente=qualidade&status=abertas" />
      </>
    );
  } else {
    const items = enrichPending(await loadPending(), today);
    const c = summarizePending(items, lookups.alerts.carrier_no_return_days);
    kpis = (
      <>
        <Kpi label="Pendências em aberto" value={c.open} hint={`${c.total} cadastrada(s) no total`} href="/transportadoras" />
        <Kpi label="Valor em aberto" value={c.open ? formatBRL(c.openAmount) : "—"} empty={!c.open} hint={c.openWithoutAmount ? `${c.openWithoutAmount} pendência(s) sem valor informado` : undefined} href="/transportadoras" />
        <Kpi label="Pendências críticas" value={c.critical} tone={c.critical ? "danger" : "default"} href="/transportadoras?criticas=1" />
        <Kpi label="Acima de 60 dias" value={c.over60} tone={c.over60 ? "warning" : "default"} href="/transportadoras?aging=60%2B" />
        <Kpi label={`Sem retorno há +${lookups.alerts.carrier_no_return_days} dias`} value={c.noReturn} tone={c.noReturn ? "warning" : "default"} hint={`${c.carriersNoReturn} transportadora(s)`} href="/transportadoras?sem_retorno=1" />
        <Kpi label="Nunca contatadas" value={c.neverContacted} href="/transportadoras?sem_contato=1" />
        <Kpi label="Tempo médio de resposta" value={c.avgResponseDays == null ? "—" : `${c.avgResponseDays} d`} empty={c.avgResponseDays == null} hint="Do primeiro contato à primeira resposta" />
        <Kpi label="Taxa de resolução" value={c.resolutionRate == null ? "—" : formatPercent(c.resolutionRate)} empty={c.resolutionRate == null} hint={`${c.closed} encerrada(s)`} />
      </>
    );
    extra = (
      <Card>
        <CardHeader title="Aging das pendências em aberto" description="Dias desde a abertura, calculados a cada consulta" />
        <div className="grid grid-cols-3 gap-3 px-5 pb-5">
          {c.aging.map((a) => (
            <Link key={a.bucket} href={`/transportadoras?aging=${encodeURIComponent(a.bucket)}`} className="rounded-lg border border-line p-3 hover:border-brand-200">
              <p className="text-xs text-ink-muted">{AGING_LABELS[a.bucket]}</p>
              <p className="mt-1 text-xl font-semibold tabular">{a.count}</p>
              <p className="text-xs text-ink-muted">{a.count ? formatBRL(a.amount) : "—"}</p>
            </Link>
          ))}
        </div>
      </Card>
    );
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">{kpis}</div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Temas da semana" description={formatWeekRange(week)} action={<Link href="/semanal" className="inline-flex items-center gap-1 text-[13px] font-medium text-brand hover:underline">Acompanhamento semanal<ArrowUpRight className="size-3.5" /></Link>} />
          {rows.length === 0 ? <p className="px-5 pb-5 text-sm text-ink-muted">A semana atual ainda não tem temas.</p> : (
            <ul className="divide-y divide-line border-t border-line">
              {rows.map((w) => {
                const pct = weeklyPercent({ measure_type: w.measure_type, planned: w.planned, actual: w.actual, manual_percent: w.manual_percent });
                return (
                  <li key={w.id}>
                    <Link href={`/semanal?tema=${w.id}`} className="flex items-center gap-3 px-5 py-2.5 text-sm hover:bg-muted">
                      <span className="w-5 text-xs font-semibold text-ink-subtle tabular">{w.theme_number}</span>
                      <span className="flex-1 truncate">{w.theme_name}</span>
                      <span className="w-14 text-right text-xs font-medium tabular">{pct.value == null ? "—" : formatPercent(pct.value)}</span>
                      {w.status ? <Badge tone={toneOf(WEEKLY_STATUS, w.status)} dot>{labelOf(WEEKLY_STATUS, w.status)}</Badge> : <span className="text-xs text-ink-subtle">Sem status</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <div className="space-y-5">
          {extra}
          <RecentRecords front={front} />
        </div>
      </div>
    </>
  );
}

async function RecentRecords({ front }: { front: FrontCode }) {
  const { sql } = await import("@/lib/server/db");
  const s = sql();
  const rows = await s`select resource_key, id, title, event_date from v_operational_records where front = ${front} order by event_date desc limit 8`;
  return (
    <Card>
      <CardHeader title="Registros recentes" />
      {rows.length === 0 ? <p className="px-5 pb-5 text-sm text-ink-muted">Nenhum registro ainda. Use os botões &ldquo;Registrar&rdquo; acima.</p> : (
        <ul className="divide-y divide-line border-t border-line">
          {rows.map((r) => {
            let label = String(r.resource_key);
            if (r.resource_key === "carrier_contacts") label = "Contato";
            else try { label = getResource(String(r.resource_key)).singular; } catch { /* chave fora do registro */ }
            return (
              <li key={String(r.id)}>
                <Link href={r.resource_key === "pending" ? `/transportadoras?registro=${r.id}` : r.resource_key === "carrier_contacts" ? "/transportadoras" : `?aba=${r.resource_key}&registro=${r.id}`} className="flex items-center gap-3 px-5 py-2.5 text-sm hover:bg-muted">
                  <span className="w-20 text-xs text-ink-muted tabular">{formatDateBR(String(r.event_date))}</span>
                  <span className="flex-1 truncate">{String(r.title ?? "")}</span>
                  <span className="text-xs text-ink-muted">{label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
