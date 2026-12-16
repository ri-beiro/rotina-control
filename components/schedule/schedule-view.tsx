"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Plus, FileDown, CalendarDays, CalendarRange, List, Check, X as XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, FrontBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { usePanels } from "@/components/app/panels";
import { useUrlState } from "@/components/app/url-state";
import { useFrontCode, useLookups } from "@/components/app/lookups-context";
import { ResourceSection, type ResourceListData } from "@/components/app/resource-section";
import { saveRecordAction } from "@/app/actions/resources";
import { getResource } from "@/lib/resources/registry";
import { FRONTS, SCHEDULE_STATUS, SCHEDULE_TYPE, labelOf, toneOf } from "@/lib/domain/labels";
import { addDays, addMonths, endOfMonth, formatDateBR, formatMonthBR, formatWeekRange, isoWeekday, startOfWeek, weekdayName } from "@/lib/domain/dates";
import { cn } from "@/lib/utils";

type Item = Record<string, unknown> & { id: string; title: string; type: string; status: string; planned_date: string; done_date: string | null; front_id: string; front_code: string; location: string | null; owner_name: string | null; rescheduled_from: string | null };

const STATUS_CHIP: Record<string, string> = {
  previsto: "bg-brand-50 text-brand-700 ring-brand-100",
  realizado: "bg-success-bg text-success ring-emerald-200",
  reprogramado: "bg-warning-bg text-warning ring-amber-200",
  cancelado: "bg-slate-100 text-slate-500 ring-slate-200 line-through",
};

export function ScheduleView({ view, month, week, today, items, list }: { view: string; month: string; week: string; today: string; items: Item[]; list: ResourceListData | null }) {
  const { set, get } = useUrlState();
  const panels = usePanels();
  const lookups = useLookups();
  const router = useRouter();
  const front = get("frente");
  const newAt = (date?: string) => panels.openForm({ key: "schedule", preset: { planned_date: date ?? today, front_id: front ? lookups.fronts.find((f) => f.code === front)?.id : undefined }, onSaved: () => router.refresh() });

  const exportPdf = async () => {
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const W = doc.internal.pageSize.getWidth();
    const H = doc.internal.pageSize.getHeight();
    try {
      const blob = await (await fetch("/brand/danone-logo.png")).blob();
      const data = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(blob); });
      doc.addImage(data, "PNG", 12, 8, 14, 14.2);
    } catch { /* logo indisponível: segue sem */ }
    const title = view === "semana" ? `Cronograma · semana de ${formatWeekRange(week)}` : `Cronograma mensal · ${formatMonthBR(month)}`;
    doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.setTextColor(0, 94, 184);
    doc.text(title, 30, 15);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(90);
    doc.text(`Gestão Integrada · Segurança, Qualidade e Canhotos${front ? ` · Frente: ${labelOf(FRONTS, front)}` : ""}`, 30, 20.5);
    const rows = items.filter((i) => view === "semana" || i.planned_date.slice(0, 7) === month.slice(0, 7));
    const cols = [{ h: "Data", w: 22 }, { h: "Atividade", w: 84 }, { h: "Tipo", w: 30 }, { h: "Frente", w: 24 }, { h: "Área / local", w: 40 }, { h: "Responsável", w: 40 }, { h: "Status", w: 33 }];
    let y = 30;
    const header = () => {
      doc.setFillColor(238, 244, 251); doc.rect(12, y - 5, W - 24, 7.5, "F");
      doc.setFont("helvetica", "bold"); doc.setFontSize(8.5); doc.setTextColor(40);
      let x = 14; for (const c of cols) { doc.text(c.h, x, y); x += c.w; }
      y += 6; doc.setFont("helvetica", "normal");
    };
    header();
    if (!rows.length) { doc.setTextColor(120); doc.text("Nenhuma atividade programada neste período.", 14, y + 2); }
    for (const r of rows) {
      const cells = [formatDateBR(r.planned_date), r.title, labelOf(SCHEDULE_TYPE, r.type), labelOf(FRONTS, r.front_code), r.location ?? "", r.owner_name ?? "", labelOf(SCHEDULE_STATUS, r.status) + (r.done_date ? ` (${formatDateBR(r.done_date)})` : "")];
      const wrapped = cells.map((c, i) => doc.splitTextToSize(String(c), cols[i].w - 3) as string[]);
      const h = Math.max(...wrapped.map((w) => w.length)) * 4 + 2.5;
      if (y + h > H - 14) { doc.addPage(); y = 18; header(); }
      doc.setFontSize(8.5); doc.setTextColor(30);
      let x = 14; wrapped.forEach((w, i) => { doc.text(w, x, y); x += cols[i].w; });
      y += h; doc.setDrawColor(225); doc.line(12, y - 3.5, W - 12, y - 3.5);
    }
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i); doc.setFontSize(7.5); doc.setTextColor(130);
      doc.text(`Gerado em ${new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} · operador: sistema-local`, 12, H - 7);
      doc.text(`${i}/${pages}`, W - 12, H - 7, { align: "right" });
    }
    doc.save(view === "semana" ? `cronograma-semana-${week}.pdf` : `cronograma-${month.slice(0, 7)}.pdf`);
  };

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center gap-3 p-3">
        <div role="tablist" aria-label="Visualização" className="inline-flex rounded-lg bg-muted p-0.5">
          {([["mes", "Mês", CalendarDays], ["semana", "Semana", CalendarRange], ["lista", "Lista", List]] as const).map(([k, label, Icon]) => (
            <button key={k} role="tab" aria-selected={view === k} onClick={() => set({ visao: k === "mes" ? null : k })}
              className={cn("inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-medium text-ink-muted", view === k && "bg-white text-ink shadow-sm")}><Icon className="size-4" />{label}</button>
          ))}
        </div>
        {view === "mes" && (
          <div className="flex items-center gap-1">
            <Button variant="secondary" size="icon-sm" onClick={() => set({ mes: addMonths(month, -1).slice(0, 7) })} aria-label="Mês anterior"><ChevronLeft /></Button>
            <span className="min-w-36 text-center font-semibold">{formatMonthBR(month)}</span>
            <Button variant="secondary" size="icon-sm" onClick={() => set({ mes: addMonths(month, 1).slice(0, 7) })} aria-label="Próximo mês"><ChevronRight /></Button>
            <Button variant="ghost" size="sm" onClick={() => set({ mes: null })}>Hoje</Button>
          </div>
        )}
        {view === "semana" && (
          <div className="flex items-center gap-1">
            <Button variant="secondary" size="icon-sm" onClick={() => set({ semana: addDays(week, -7) })} aria-label="Semana anterior"><ChevronLeft /></Button>
            <span className="min-w-52 text-center font-semibold">{formatWeekRange(week)}</span>
            <Button variant="secondary" size="icon-sm" onClick={() => set({ semana: addDays(week, 7) })} aria-label="Próxima semana"><ChevronRight /></Button>
            <Button variant="ghost" size="sm" onClick={() => set({ semana: null })}>Hoje</Button>
          </div>
        )}
        <Select aria-label="Frente" className="w-auto" value={front ?? ""} onChange={(e) => set({ frente: e.target.value })}>
          <option value="">Todas as frentes</option>
          {FRONTS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
        </Select>
        <div className="ml-auto flex gap-2">
          {view !== "lista" && <Button variant="secondary" size="sm" onClick={exportPdf}><FileDown />Exportar PDF</Button>}
          <Button size="sm" onClick={() => newAt()}><Plus />Nova atividade</Button>
        </div>
      </Card>
      <div className="flex flex-wrap gap-3 text-xs text-ink-muted">
        {SCHEDULE_STATUS.map((s) => <span key={s.value} className="flex items-center gap-1.5"><span className={cn("inline-block h-3 w-5 rounded ring-1 ring-inset", STATUS_CHIP[s.value])} />{s.label}</span>)}
      </div>
      {view === "lista" && list ? <Card><ResourceSection resourceKey="schedule" data={list} emptyHint="Programe inspeções, treinamentos, campanhas e reuniões recorrentes do mês." /></Card>
        : view === "semana" ? <WeekAgenda week={week} today={today} items={items} onNew={newAt} />
        : <MonthGrid month={month} today={today} items={items} onNew={newAt} />}
    </div>
  );
}

function Chip({ item }: { item: Item }) {
  const panels = usePanels();
  return (
    <button type="button" onClick={() => panels.openRecord("schedule", item.id)} title={`${item.title} · ${labelOf(SCHEDULE_TYPE, item.type)} · ${labelOf(SCHEDULE_STATUS, item.status)}`}
      className={cn("flex w-full cursor-pointer items-center gap-1 truncate rounded px-1.5 py-0.5 text-left text-[11px] font-medium ring-1 ring-inset", STATUS_CHIP[item.status])}>
      <span className="size-1.5 shrink-0 rounded-full" style={{ background: `var(--front-${item.front_code})` }} aria-hidden />
      <span className="truncate">{item.title}</span>
    </button>
  );
}

function MonthGrid({ month, today, items, onNew }: { month: string; today: string; items: Item[]; onNew: (d: string) => void }) {
  const first = startOfWeek(month);
  const last = addDays(startOfWeek(endOfMonth(month)), 6);
  const days: string[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) days.push(d);
  const byDay = new Map<string, Item[]>();
  for (const i of items) byDay.set(i.planned_date, [...(byDay.get(i.planned_date) ?? []), i]);
  const monthItems = items.filter((i) => i.planned_date.slice(0, 7) === month.slice(0, 7));
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap gap-x-5 gap-y-1 border-b border-line px-4 py-2.5 text-xs text-ink-muted">
        <span><strong className="text-ink">{monthItems.length}</strong> atividade(s) no mês</span>
        {SCHEDULE_STATUS.map((s) => <span key={s.value}>{s.label}: <strong className="text-ink">{monthItems.filter((i) => i.status === s.value).length}</strong></span>)}
      </div>
      <div className="grid grid-cols-7 border-b border-line bg-muted/70 text-center text-xs font-medium text-ink-muted">
        {["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"].map((d) => <div key={d} className="py-2">{d}</div>)}
      </div>
      <div className="grid grid-cols-7">
        {days.map((d) => {
          const list = byDay.get(d) ?? [];
          const inMonth = d.slice(0, 7) === month.slice(0, 7);
          return (
            <div key={d} className={cn("group min-h-28 border-b border-r border-line p-1.5", !inMonth && "bg-muted/40", isoWeekday(d) === 7 && "border-r-0")}>
              <div className="flex items-center justify-between">
                <span className={cn("inline-flex size-6 items-center justify-center rounded-full text-xs tabular", d === today ? "bg-brand font-semibold text-white" : inMonth ? "text-ink" : "text-ink-subtle")}>{Number(d.slice(8))}</span>
                <button type="button" onClick={() => onNew(d)} aria-label={`Nova atividade em ${formatDateBR(d)}`} className="cursor-pointer rounded p-0.5 text-ink-subtle opacity-0 hover:bg-brand-50 hover:text-brand focus:opacity-100 group-hover:opacity-100"><Plus className="size-3.5" /></button>
              </div>
              <div className="mt-1 space-y-1">{list.map((i) => <Chip key={i.id} item={i} />)}</div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function WeekAgenda({ week, today, items, onNew }: { week: string; today: string; items: Item[]; onNew: (d: string) => void }) {
  const panels = usePanels();
  const router = useRouter();
  const frontCode = useFrontCode();
  const setStatus = async (i: Item, status: string) => {
    const r = getResource("schedule");
    const values = Object.fromEntries(r.fields.map((f) => [f.name, i[f.name] ?? null]));
    const res = await saveRecordAction("schedule", i.id, { ...values, status, done_date: status === "realizado" ? (i.done_date ?? today) : null });
    if (!res.ok) return toast.error(res.error);
    toast.success(`Atividade marcada como ${labelOf(SCHEDULE_STATUS, status).toLowerCase()}.`);
    router.refresh();
  };
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-7">
      {Array.from({ length: 7 }, (_, k) => addDays(week, k)).map((d) => {
        const list = items.filter((i) => i.planned_date === d);
        return (
          <Card key={d} className={cn("flex flex-col", d === today && "ring-2 ring-brand")}>
            <div className="flex items-center justify-between border-b border-line px-3 py-2">
              <div>
                <p className="text-xs font-medium capitalize text-ink-muted">{weekdayName(d)}</p>
                <p className="font-semibold tabular">{formatDateBR(d)}</p>
              </div>
              <Button size="icon-sm" variant="ghost" onClick={() => onNew(d)} aria-label={`Nova atividade em ${formatDateBR(d)}`}><Plus /></Button>
            </div>
            <ul className="flex-1 space-y-2 p-2">
              {list.length === 0 && <li className="py-3 text-center text-xs text-ink-subtle">Sem atividades</li>}
              {list.map((i) => (
                <li key={i.id} className="rounded-lg border border-line p-2 text-[13px]">
                  <button type="button" className="w-full cursor-pointer text-left font-medium hover:text-brand" onClick={() => panels.openRecord("schedule", i.id)}>{i.title}</button>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
                    <FrontBadge code={frontCode(i.front_id)} /> <span>{labelOf(SCHEDULE_TYPE, i.type)}</span>
                    {i.location && <span>· {i.location}</span>}
                  </div>
                  {i.owner_name && <p className="mt-0.5 text-xs text-ink-muted">{i.owner_name}</p>}
                  <div className="mt-2 flex items-center gap-1">
                    <Badge tone={toneOf(SCHEDULE_STATUS, i.status)}>{labelOf(SCHEDULE_STATUS, i.status)}</Badge>
                    {i.rescheduled_from && <span className="text-[11px] text-ink-muted" title="Data anterior">de {formatDateBR(i.rescheduled_from)}</span>}
                    {(i.status === "previsto" || i.status === "reprogramado") && (
                      <span className="ml-auto flex gap-0.5">
                        <Button size="icon-sm" variant="ghost" onClick={() => setStatus(i, "realizado")} aria-label="Marcar como realizado" title="Marcar como realizado"><Check /></Button>
                        <Button size="icon-sm" variant="ghost" onClick={() => setStatus(i, "cancelado")} aria-label="Cancelar atividade" title="Cancelar"><XIcon /></Button>
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        );
      })}
    </div>
  );
}
