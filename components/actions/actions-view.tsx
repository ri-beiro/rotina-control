"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Search, Download, List, KanbanSquare, CalendarDays, Users, ChevronLeft, ChevronRight, X, CheckSquare, Paperclip, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, FrontBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty";
import { Kpi } from "@/components/app/page-header";
import { usePanels } from "@/components/app/panels";
import { useLookups } from "@/components/app/lookups-context";
import { useUrlState } from "@/components/app/url-state";
import { ConcludeDialog } from "./action-dialogs";
import { setActionStatusAction } from "@/app/actions/action-plan";
import type { ActionRow } from "@/lib/server/action-plan";
import { actionDeadline } from "@/lib/domain/rules";
import { ACTION_EFFECTIVE_STATUS, ACTION_ORIGIN, ACTION_PRIORITY, FRONTS, labelOf, toneOf } from "@/lib/domain/labels";
import { addDays, addMonths, endOfMonth, formatDateBR, formatMonthBR, isoWeekday, startOfMonth, startOfWeek } from "@/lib/domain/dates";
import { cn } from "@/lib/utils";

type Row = ActionRow & { d: ReturnType<typeof actionDeadline> };
const PRIORITY_RANK: Record<string, number> = { critica: 0, alta: 1, media: 2, baixa: 3 };

export function ActionsView({ rows: raw, today }: { rows: ActionRow[]; today: string }) {
  const lookups = useLookups();
  const panels = usePanels();
  const router = useRouter();
  const { get, set } = useUrlState();
  const dueSoonDays = lookups.alerts.action_due_soon_days;
  const view = get("visao") ?? "lista";
  const [q, setQ] = React.useState(get("q") ?? "");
  React.useEffect(() => {
    const h = setTimeout(() => { if ((get("q") ?? "") !== q) set({ q }); }, 300);
    return () => clearTimeout(h);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const all: Row[] = React.useMemo(() => raw.map((a) => ({ ...a, d: actionDeadline(a, today, dueSoonDays) })), [raw, today, dueSoonDays]);
  const owners = React.useMemo(() => [...new Set(all.map((a) => a.owner_name).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, "pt-BR")), [all]);

  const f = {
    q: (get("q") ?? "").trim().toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, ""),
    front: get("frente"), status: get("status"), priority: get("prioridade"), owner: get("responsavel"),
    theme: get("tema"), origin: get("origem"), from: get("de"), to: get("ate"), vence: get("vence"),
  };
  const filtered = all.filter((a) => {
    if (f.front && a.front_code !== f.front) return false;
    if (f.status === "abertas" ? a.status === "concluida" : f.status && a.d.effectiveStatus !== f.status) return false;
    if (f.priority && a.priority !== f.priority) return false;
    if (f.owner && a.owner_name !== f.owner) return false;
    if (f.theme && a.theme_id !== f.theme) return false;
    if (f.origin && a.origin !== f.origin) return false;
    if (f.from && (!a.due_date || a.due_date < f.from)) return false;
    if (f.to && (!a.due_date || a.due_date > f.to)) return false;
    if (f.vence === "breve" && !a.d.dueSoon) return false;
    if (f.q) {
      const hay = `${a.code} ${a.title} ${a.description ?? ""} ${a.owner_name ?? ""} ${a.theme_label ?? ""}`.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
      if (!hay.includes(f.q)) return false;
    }
    return true;
  });
  const anyFilter = Object.values(f).some(Boolean);

  const open = all.filter((a) => a.status !== "concluida");
  const monthStart = startOfMonth(today);
  const kpis = {
    open: open.length,
    overdue: open.filter((a) => a.d.isOverdue).length,
    soon: open.filter((a) => a.d.dueSoon).length,
    doneMonth: all.filter((a) => a.completed_on && a.completed_on >= monthStart).length,
  };

  const exportCsv = () => {
    const header = ["Código", "Título", "Frente", "Tema", "Origem", "Responsável", "Abertura", "Prazo", "Prazo original", "Prioridade", "Status", "Concluída em", "Subtarefas"];
    const lines = filtered.map((a) => [
      a.code, a.title, labelOf(FRONTS, a.front_code), a.theme_label ?? "", labelOf(ACTION_ORIGIN, a.origin), a.owner_name ?? "", formatDateBR(a.opened_on),
      formatDateBR(a.due_date), formatDateBR(a.original_due_date), labelOf(ACTION_PRIORITY, a.priority), labelOf(ACTION_EFFECTIVE_STATUS, a.d.effectiveStatus),
      formatDateBR(a.completed_on), `${a.subtasks_done}/${a.subtasks_total}`,
    ].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(";"));
    const blob = new Blob(["﻿" + [header.join(";"), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const el = document.createElement("a");
    el.href = URL.createObjectURL(blob);
    el.download = `plano-de-acao-${today}.csv`;
    el.click();
    URL.revokeObjectURL(el.href);
  };

  const newAction = () => panels.openForm({ key: "actions", preset: { opened_on: today }, onSaved: (id) => router.push(`/acoes/${id}`) });

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Ações abertas" value={kpis.open} onClick={() => set({ status: "abertas", vence: null })} hint="Abertas + em andamento + atrasadas" />
        <Kpi label="Atrasadas" value={kpis.overdue} tone={kpis.overdue ? "danger" : "default"} onClick={() => set({ status: "atrasada", vence: null })} hint="Prazo vencido e não concluídas" />
        <Kpi label={`Vencem em até ${dueSoonDays} dias`} value={kpis.soon} tone={kpis.soon ? "warning" : "default"} onClick={() => set({ vence: "breve", status: null })} />
        <Kpi label="Concluídas no mês" value={kpis.doneMonth} tone={kpis.doneMonth ? "success" : "default"} onClick={() => set({ status: "concluida", vence: null })} hint={formatMonthBR(today)} />
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <div className="relative min-w-52 flex-1 sm:max-w-xs">
            <Search className="absolute left-2.5 top-2.5 size-4 text-ink-subtle" aria-hidden />
            <Input className="pl-8" placeholder="Buscar código, título, responsável…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar ações" />
          </div>
          <Select aria-label="Frente" className="w-auto" value={f.front ?? ""} onChange={(e) => set({ frente: e.target.value })}>
            <option value="">Todas as frentes</option>
            {FRONTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
          <Select aria-label="Status" className="w-auto" value={f.status ?? ""} onChange={(e) => set({ status: e.target.value })}>
            <option value="">Todos os status</option>
            <option value="abertas">Não concluídas</option>
            {ACTION_EFFECTIVE_STATUS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
          <Select aria-label="Prioridade" className="w-auto" value={f.priority ?? ""} onChange={(e) => set({ prioridade: e.target.value })}>
            <option value="">Todas as prioridades</option>
            {ACTION_PRIORITY.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
          <Select aria-label="Responsável" className="w-auto max-w-48" value={f.owner ?? ""} onChange={(e) => set({ responsavel: e.target.value })}>
            <option value="">Todos os responsáveis</option>
            {owners.map((o) => <option key={o} value={o}>{o}</option>)}
          </Select>
          <Select aria-label="Tema" className="w-auto max-w-56" value={f.theme ?? ""} onChange={(e) => set({ tema: e.target.value })}>
            <option value="">Todos os temas</option>
            {lookups.themes.map((t) => <option key={t.id} value={t.id}>{t.number}. {t.name}</option>)}
          </Select>
          <Select aria-label="Origem" className="w-auto" value={f.origin ?? ""} onChange={(e) => set({ origem: e.target.value })}>
            <option value="">Todas as origens</option>
            {ACTION_ORIGIN.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
          <div className="flex items-center gap-1.5">
            <Input type="date" aria-label="Prazo de" className="w-auto" value={f.from ?? ""} onChange={(e) => set({ de: e.target.value })} />
            <span className="text-xs text-ink-muted">a</span>
            <Input type="date" aria-label="Prazo até" className="w-auto" value={f.to ?? ""} onChange={(e) => set({ ate: e.target.value })} />
          </div>
          {anyFilter && <Button variant="ghost" size="sm" onClick={() => { setQ(""); set({ q: null, frente: null, status: null, prioridade: null, responsavel: null, tema: null, origem: null, de: null, ate: null, vence: null }); }}><X />Limpar</Button>}
        </div>
        <div className="flex flex-wrap items-center gap-2 px-4 py-2.5">
          <div role="tablist" aria-label="Visualização" className="inline-flex rounded-lg bg-muted p-0.5">
            {([["lista", "Lista", List], ["kanban", "Kanban", KanbanSquare], ["calendario", "Calendário", CalendarDays], ["responsavel", "Por responsável", Users]] as const).map(([k, label, Icon]) => (
              <button key={k} role="tab" aria-selected={view === k} onClick={() => set({ visao: k === "lista" ? null : k }, { resetPage: false })}
                className={cn("inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-medium text-ink-muted transition", view === k && "bg-white text-ink shadow-sm")}>
                <Icon className="size-4" />{label}
              </button>
            ))}
          </div>
          <span className="text-xs text-ink-muted">{filtered.length} de {all.length} ações</span>
          <div className="ml-auto flex gap-2">
            <Button variant="ghost" size="sm" onClick={exportCsv} disabled={!filtered.length}><Download />CSV</Button>
            <Button size="sm" onClick={newAction}><Plus />Nova ação</Button>
          </div>
        </div>
      </Card>

      {all.length === 0 ? (
        <Card><EmptyState title="Nenhuma ação cadastrada" description="Crie ações manualmente ou a partir de temas semanais, inspeções, não conformidades, pendências e da rotina diária." action={<Button onClick={newAction}><Plus />Nova ação</Button>} /></Card>
      ) : filtered.length === 0 ? (
        <Card><EmptyState title="Nenhuma ação com estes filtros" description="Ajuste ou limpe os filtros." /></Card>
      ) : view === "kanban" ? <Kanban rows={filtered} />
        : view === "calendario" ? <CalendarView rows={filtered} today={today} />
        : view === "responsavel" ? <ByOwner rows={filtered} />
        : <ListView rows={filtered} />}
    </div>
  );
}

function DeadlineText({ a }: { a: Row }) {
  if (!a.due_date) return <span className="text-ink-subtle">Sem prazo</span>;
  return (
    <span className="whitespace-nowrap">
      <span className="tabular">{formatDateBR(a.due_date)}</span>
      {a.d.isOverdue && <span className="ml-1.5 text-xs font-medium text-danger">{a.d.daysOverdue}d de atraso</span>}
      {!a.d.isOverdue && a.status !== "concluida" && a.d.daysRemaining != null && (
        <span className={cn("ml-1.5 text-xs", a.d.dueSoon ? "font-medium text-warning" : "text-ink-muted")}>{a.d.daysRemaining === 0 ? "vence hoje" : `em ${a.d.daysRemaining}d`}</span>
      )}
      {a.original_due_date && a.original_due_date !== a.due_date && <span className="ml-1.5 text-[11px] text-ink-muted" title={`Prazo original: ${formatDateBR(a.original_due_date)}`}>(reprogramada)</span>}
    </span>
  );
}

function ListView({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [sort, setSort] = React.useState<{ k: string; asc: boolean }>({ k: "due_date", asc: true });
  const sorted = [...rows].sort((a, b) => {
    const val = (r: Row): string | number => sort.k === "priority" ? PRIORITY_RANK[r.priority] : sort.k === "status" ? ACTION_EFFECTIVE_STATUS.findIndex((s) => s.value === r.d.effectiveStatus) : String((r as never)[sort.k] ?? "￿");
    const x = val(a), y = val(b);
    return (x < y ? -1 : x > y ? 1 : 0) * (sort.asc ? 1 : -1);
  });
  const th = (k: string, label: string) => (
    <th scope="col" className="whitespace-nowrap px-4 py-2.5 font-medium" aria-sort={sort.k === k ? (sort.asc ? "ascending" : "descending") : undefined}>
      <button type="button" className="cursor-pointer hover:text-ink" onClick={() => setSort((s) => ({ k, asc: s.k === k ? !s.asc : true }))}>{label}{sort.k === k ? (sort.asc ? " ↑" : " ↓") : ""}</button>
    </th>
  );
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] text-left text-sm">
          <thead className="bg-muted/70 text-xs text-ink-muted">
            <tr>{th("code", "Código")}{th("title", "Ação")}{th("front_code", "Frente")}{th("owner_name", "Responsável")}{th("due_date", "Prazo")}{th("priority", "Prioridade")}{th("status", "Status")}<th className="px-4 py-2.5 font-medium">Andamento</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {sorted.map((a) => (
              <tr key={a.id} tabIndex={0} className="cursor-pointer align-top hover:bg-brand-50/50 focus:bg-brand-50/60 focus:outline-none"
                onClick={() => router.push(`/acoes/${a.id}`)} onKeyDown={(e) => e.key === "Enter" && router.push(`/acoes/${a.id}`)}>
                <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-ink-muted">{a.code}</td>
                <td className="max-w-md px-4 py-2.5">
                  <Link href={`/acoes/${a.id}`} className="font-medium hover:text-brand" onClick={(e) => e.stopPropagation()}>{a.title}</Link>
                  <p className="mt-0.5 text-xs text-ink-muted">{a.theme_label ?? labelOf(ACTION_ORIGIN, a.origin)}</p>
                </td>
                <td className="whitespace-nowrap px-4 py-2.5"><FrontBadge code={a.front_code} /></td>
                <td className="px-4 py-2.5">{a.owner_name ?? <span className="text-ink-subtle">—</span>}</td>
                <td className="px-4 py-2.5"><DeadlineText a={a} /></td>
                <td className="px-4 py-2.5"><Badge tone={toneOf(ACTION_PRIORITY, a.priority)}>{labelOf(ACTION_PRIORITY, a.priority)}</Badge></td>
                <td className="px-4 py-2.5"><Badge tone={toneOf(ACTION_EFFECTIVE_STATUS, a.d.effectiveStatus)} dot>{labelOf(ACTION_EFFECTIVE_STATUS, a.d.effectiveStatus)}</Badge></td>
                <td className="px-4 py-2.5"><Progress a={a} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Progress({ a }: { a: Row }) {
  return (
    <span className="flex items-center gap-2.5 text-xs text-ink-muted">
      {a.subtasks_total > 0 && <span className="flex items-center gap-1" title="Subtarefas concluídas"><CheckSquare className="size-3.5" />{a.subtasks_done}/{a.subtasks_total}</span>}
      {a.evidence_count > 0 && <span className="flex items-center gap-1" title="Evidências"><Paperclip className="size-3.5" />{a.evidence_count}</span>}
      {a.comment_count > 0 && <span className="flex items-center gap-1" title="Comentários e atualizações"><MessageSquare className="size-3.5" />{a.comment_count}</span>}
      {!a.subtasks_total && !a.evidence_count && !a.comment_count && "—"}
    </span>
  );
}

function ActionCard({ a, draggable, onDragStart }: { a: Row; draggable?: boolean; onDragStart?: (e: React.DragEvent) => void }) {
  return (
    <Link href={`/acoes/${a.id}`} draggable={draggable} onDragStart={onDragStart}
      className={cn("block rounded-lg border border-line bg-white p-3 text-sm shadow-[0_1px_2px_rgba(15,27,45,0.05)] transition hover:border-brand-200", a.d.isOverdue && "border-l-[3px] border-l-danger")}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] text-ink-muted">{a.code}</span>
        <Badge tone={toneOf(ACTION_PRIORITY, a.priority)}>{labelOf(ACTION_PRIORITY, a.priority)}</Badge>
      </div>
      <p className="mt-1.5 line-clamp-2 font-medium leading-snug">{a.title}</p>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
        <FrontBadge code={a.front_code} />
        <span>{a.owner_name ?? "Sem responsável"}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs"><DeadlineText a={a} /><Progress a={a} /></div>
    </Link>
  );
}

function Kanban({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [dragging, setDragging] = React.useState<string | null>(null);
  const [over, setOver] = React.useState<string | null>(null);
  const [concluding, setConcluding] = React.useState<Row | null>(null);
  const cols = ACTION_EFFECTIVE_STATUS;
  const move = async (id: string, to: string) => {
    const a = rows.find((r) => r.id === id);
    if (!a) return;
    if (to === "atrasada") return toast.info("\"Atrasada\" é calculada pelo prazo. Reprograme o prazo na página da ação, se necessário.");
    if (to === a.status && !a.d.isOverdue) return;
    if (to === "concluida") return setConcluding(a);
    if (to === a.status) return toast.info("A ação continua atrasada até que o prazo seja reprogramado ou ela seja concluída.");
    const r = await setActionStatusAction(id, to);
    if (!r.ok) return toast.error(r.error);
    toast.success(`${a.code} movida para ${labelOf(ACTION_EFFECTIVE_STATUS, to)}.`);
    router.refresh();
  };
  return (
    <>
      <p className="text-xs text-ink-muted">Arraste os cartões para alterar o status. A coluna &ldquo;Atrasada&rdquo; é calculada automaticamente pelo prazo.</p>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {cols.map((c) => {
          const items = rows.filter((r) => r.d.effectiveStatus === c.value);
          return (
            <section key={c.value} aria-label={c.label}
              onDragOver={(e) => { e.preventDefault(); setOver(c.value); }} onDragLeave={() => setOver(null)}
              onDrop={(e) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData("text/action-id"); if (id) move(id, c.value); setDragging(null); }}
              className={cn("flex min-h-40 flex-col rounded-card border border-line bg-muted/60 transition", over === c.value && dragging && "border-brand bg-brand-50/60")}>
              <header className="flex items-center justify-between px-3 py-2.5">
                <Badge tone={c.tone} dot>{c.label}</Badge>
                <span className="text-xs font-medium text-ink-muted tabular">{items.length}</span>
              </header>
              <div className="flex max-h-[70vh] flex-col gap-2 overflow-y-auto px-2.5 pb-3">
                {items.length === 0 && <p className="px-1 py-4 text-center text-xs text-ink-subtle">Nenhuma ação</p>}
                {items.map((a) => (
                  <ActionCard key={a.id} a={a} draggable onDragStart={(e) => { e.dataTransfer.setData("text/action-id", a.id); setDragging(a.id); }} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
      {concluding && <ConcludeDialog action={concluding} open onClose={() => setConcluding(null)} />}
    </>
  );
}

function CalendarView({ rows, today }: { rows: Row[]; today: string }) {
  const { get, set } = useUrlState();
  const month = /^\d{4}-\d{2}$/.test(get("mes") ?? "") ? `${get("mes")}-01` : startOfMonth(today);
  const first = startOfWeek(month);
  const last = addDays(startOfWeek(endOfMonth(month)), 6);
  const days: string[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) days.push(d);
  const byDay = new Map<string, Row[]>();
  for (const r of rows) if (r.due_date) byDay.set(r.due_date, [...(byDay.get(r.due_date) ?? []), r]);
  const noDue = rows.filter((r) => !r.due_date).length;
  const go = (m: string) => set({ mes: m.slice(0, 7) }, { resetPage: false });
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <Button variant="secondary" size="icon-sm" onClick={() => go(addMonths(month, -1))} aria-label="Mês anterior"><ChevronLeft /></Button>
        <h3 className="min-w-40 text-center font-semibold capitalize">{formatMonthBR(month)}</h3>
        <Button variant="secondary" size="icon-sm" onClick={() => go(addMonths(month, 1))} aria-label="Próximo mês"><ChevronRight /></Button>
        <Button variant="ghost" size="sm" onClick={() => go(today)}>Hoje</Button>
        <span className="ml-auto text-xs text-ink-muted">Prazos das ações{noDue ? ` · ${noDue} sem prazo` : ""}</span>
      </div>
      <div className="grid grid-cols-7 border-b border-line bg-muted/70 text-center text-xs font-medium text-ink-muted">
        {["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"].map((d) => <div key={d} className="py-2">{d}</div>)}
      </div>
      <div className="grid grid-cols-7">
        {days.map((d) => {
          const items = byDay.get(d) ?? [];
          const inMonth = d.slice(0, 7) === month.slice(0, 7);
          return (
            <div key={d} className={cn("min-h-28 border-b border-r border-line p-1.5", !inMonth && "bg-muted/40", isoWeekday(d) === 7 && "border-r-0")}>
              <span className={cn("inline-flex size-6 items-center justify-center rounded-full text-xs tabular", d === today ? "bg-brand font-semibold text-white" : inMonth ? "text-ink" : "text-ink-subtle")}>{Number(d.slice(8))}</span>
              <ul className="mt-1 space-y-1">
                {items.slice(0, 4).map((a) => (
                  <li key={a.id}>
                    <Link href={`/acoes/${a.id}`} title={`${a.code} · ${a.title}`}
                      className={cn("block truncate rounded px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset",
                        a.d.effectiveStatus === "atrasada" ? "bg-danger-bg text-danger ring-rose-200" : a.status === "concluida" ? "bg-success-bg text-success ring-emerald-200" : "bg-brand-50 text-brand-700 ring-brand-100")}>
                      {a.code} {a.title}
                    </Link>
                  </li>
                ))}
                {items.length > 4 && <li className="px-1.5 text-[11px] text-ink-muted">+{items.length - 4} ação(ões)</li>}
              </ul>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function ByOwner({ rows }: { rows: Row[] }) {
  const groups = new Map<string, Row[]>();
  for (const r of rows) groups.set(r.owner_name ?? "Sem responsável", [...(groups.get(r.owner_name ?? "Sem responsável") ?? []), r]);
  const list = [...groups.entries()].sort((a, b) => b[1].filter((x) => x.d.isOverdue).length - a[1].filter((x) => x.d.isOverdue).length || a[0].localeCompare(b[0], "pt-BR"));
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {list.map(([owner, items]) => {
        const openN = items.filter((i) => i.status !== "concluida").length;
        const late = items.filter((i) => i.d.isOverdue).length;
        return (
          <Card key={owner} className="overflow-hidden">
            <header className="flex items-center gap-3 border-b border-line px-4 py-3">
              <span className="flex size-8 items-center justify-center rounded-full bg-brand-50 text-xs font-semibold text-brand">{owner.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase()}</span>
              <div className="flex-1">
                <p className="font-semibold">{owner}</p>
                <p className="text-xs text-ink-muted">{openN} em aberto · {items.length - openN} concluída(s)</p>
              </div>
              {late > 0 && <Badge tone="danger" dot>{late} atrasada(s)</Badge>}
            </header>
            <ul className="divide-y divide-line">
              {items.sort((a, b) => (a.due_date ?? "9").localeCompare(b.due_date ?? "9")).map((a) => (
                <li key={a.id}>
                  <Link href={`/acoes/${a.id}`} className="flex items-center gap-3 px-4 py-2 text-sm hover:bg-muted">
                    <span className="font-mono text-xs text-ink-muted">{a.code}</span>
                    <span className="flex-1 truncate">{a.title}</span>
                    <span className="text-xs"><DeadlineText a={a} /></span>
                    <Badge tone={toneOf(ACTION_EFFECTIVE_STATUS, a.d.effectiveStatus)} dot>{labelOf(ACTION_EFFECTIVE_STATUS, a.d.effectiveStatus)}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        );
      })}
    </div>
  );
}
