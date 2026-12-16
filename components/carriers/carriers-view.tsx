"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Search, Download, X, Phone, AlertTriangle, CheckCircle2, Pencil, Trash2, MessageSquareReply, ListChecks, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { Checkbox, Input, Label, Select, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Kpi } from "@/components/app/page-header";
import { usePanels } from "@/components/app/panels";
import { useConfirm } from "@/components/app/confirm";
import { useLookups, useOptionList } from "@/components/app/lookups-context";
import { useUrlState } from "@/components/app/url-state";
import { ResourceSection, type ResourceListData } from "@/components/app/resource-section";
import { EvidencePanel, type EvidenceItem } from "@/components/app/evidence";
import { HistoryTimeline, type HistoryEntry } from "@/components/app/history-timeline";
import { deleteContactAction, pendingDetailAction, saveContactAction, setPendingStatusAction } from "@/app/actions/carriers";
import { deleteRecordAction } from "@/app/actions/resources";
import type { PendingFull } from "@/lib/server/carriers";
import { AGING_LABELS, actionDeadline } from "@/lib/domain/rules";
import { CARRIER_STATUS, ACTION_EFFECTIVE_STATUS, formatBRL, labelOf, toneOf } from "@/lib/domain/labels";
import { formatDateBR, formatDateTimeBR, todayISO } from "@/lib/domain/dates";
import { getResource } from "@/lib/resources/registry";
import { cn } from "@/lib/utils";

type Summary = { id: string; name: string; contact_name: string | null; contact_info: string | null; total: number; open: number; critical: number; amount: number; over60: number; maxNoReturn: number; lastContact: string | null };

export function CarriersView({ tab, items, summary, registry }: { tab: string; items: PendingFull[]; summary: Summary[]; registry: ResourceListData | null }) {
  const { set, get } = useUrlState();
  const panels = usePanels();
  const deep = get("registro");
  const [open, setOpen] = React.useState<string | null>(deep && /^[0-9a-f-]{36}$/i.test(deep) ? deep : null);
  React.useEffect(() => { if (deep && /^[0-9a-f-]{36}$/i.test(deep)) setOpen(deep); }, [deep]);
  const tabs = [["pendencias", "Pendências"], ["transportadoras", "Por transportadora"], ["cadastro", "Cadastro de transportadoras"]] as const;
  return (
    <div className="space-y-5">
      <nav aria-label="Seções" className="flex gap-1 border-b border-line">
        {tabs.map(([k, label]) => (
          <button key={k} type="button" onClick={() => set({ aba: k === "pendencias" ? null : k, q: null, sort: null, dir: null })} aria-current={tab === k ? "page" : undefined}
            className={cn("-mb-px h-10 cursor-pointer border-b-2 px-3 text-[13px] font-medium", tab === k ? "border-brand text-brand" : "border-transparent text-ink-muted hover:text-ink")}>{label}</button>
        ))}
      </nav>
      {tab === "cadastro" && registry ? <Card><ResourceSection resourceKey="carriers" data={registry} emptyHint="Cadastre as transportadoras para registrar pendências de canhotos." /></Card>
        : tab === "transportadoras" ? <BySummary summary={summary} onNew={() => panels.openForm({ key: "carriers" })} />
        : <PendingList items={items} onOpen={setOpen} />}
      <Dialog open={!!open} onOpenChange={(o) => { if (!o) { setOpen(null); if (deep) set({ registro: null }, { resetPage: false }); } }}>
        {open && (
          <DialogContent side="right" title="Pendência com transportadora" description="Contatos, respostas, evidências e ações">
            <PendingDetail id={open} onClose={() => setOpen(null)} />
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

function PendingList({ items, onOpen }: { items: PendingFull[]; onOpen: (id: string) => void }) {
  const { get, set } = useUrlState();
  const lookups = useLookups();
  const panels = usePanels();
  const noReturnDays = lookups.alerts.carrier_no_return_days;
  const [q, setQ] = React.useState(get("q") ?? "");
  React.useEffect(() => {
    const h = setTimeout(() => { if ((get("q") ?? "") !== q) set({ q }); }, 300);
    return () => clearTimeout(h);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const f = { carrier: get("transportadora"), status: get("status") ?? "abertas", aging: get("aging"), crit: get("criticas"), noRet: get("sem_retorno"), noContact: get("sem_contato"), q: (get("q") ?? "").toLowerCase() };
  const rows = items.filter((i) => {
    if (f.carrier && i.carrier_id !== f.carrier) return false;
    if (f.status === "abertas" ? i.status === "encerrada" : f.status !== "todas" && i.status !== f.status) return false;
    if (f.aging && (i.status === "encerrada" || i.aging !== f.aging)) return false;
    if (f.crit && !i.is_critical) return false;
    if (f.noRet && !(i.days_without_return != null && i.days_without_return > noReturnDays)) return false;
    if (f.noContact && i.contacts_count > 0) return false;
    if (f.q && !`${i.document_number} ${i.carrier_name} ${i.reason ?? ""} ${i.notes ?? ""}`.toLowerCase().includes(f.q)) return false;
    return true;
  }).sort((a, b) => b.days_open - a.days_open);
  const open = items.filter((i) => i.status !== "encerrada");
  const suggested = open.filter((i) => i.suggested_critical && !i.is_critical).length;
  const anyFilter = !!(f.carrier || get("status") || f.aging || f.crit || f.noRet || f.noContact || f.q);

  const exportCsv = () => {
    const header = ["Documento/NF", "Transportadora", "Motivo", "Valor", "Abertura", "Dias em aberto", "Aging", "Último contato", "Dias sem retorno", "Dias até a 1ª resposta", "Status", "Crítica", "Contatos", "Próximo passo", "Encerramento"];
    const lines = rows.map((i) => [i.document_number, i.carrier_name, i.reason ?? "", i.amount ?? "", formatDateBR(i.opened_on), i.days_open, AGING_LABELS[i.aging], formatDateBR(i.last_contact_at?.slice(0, 10)), i.days_without_return ?? "", i.days_to_response ?? "", labelOf(CARRIER_STATUS, i.status), i.is_critical ? "Sim" : "Não", i.contacts_count, i.next_step ?? "", formatDateBR(i.closed_on)]
      .map((v) => `"${String(v).replace(/"/g, '""')}"`).join(";"));
    const blob = new Blob(["﻿" + [header.join(";"), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const el = document.createElement("a");
    el.href = URL.createObjectURL(blob);
    el.download = `pendencias-transportadoras-${todayISO()}.csv`;
    el.click();
    URL.revokeObjectURL(el.href);
  };

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Pendências em aberto" value={open.length} hint={open.length ? formatBRL(open.reduce((a, b) => a + (b.amount ?? 0), 0)) : undefined} onClick={() => set({ status: null, aging: null, criticas: null, sem_retorno: null, sem_contato: null })} />
        <Kpi label="Críticas" value={open.filter((i) => i.is_critical).length} tone={open.some((i) => i.is_critical) ? "danger" : "default"} hint={suggested ? `${suggested} atendem à regra de criticidade e não estão marcadas` : undefined} onClick={() => set({ criticas: "1" })} />
        <Kpi label="Acima de 60 dias" value={open.filter((i) => i.aging === "60+").length} tone={open.some((i) => i.aging === "60+") ? "warning" : "default"} onClick={() => set({ aging: "60+" })} />
        <Kpi label={`Sem retorno há +${noReturnDays} dias`} value={open.filter((i) => i.days_without_return != null && i.days_without_return > noReturnDays).length} onClick={() => set({ sem_retorno: "1" })} hint={`${open.filter((i) => i.contacts_count === 0).length} nunca contatada(s)`} />
      </div>
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <div className="relative min-w-52 flex-1 sm:max-w-xs">
            <Search className="absolute left-2.5 top-2.5 size-4 text-ink-subtle" aria-hidden />
            <Input className="pl-8" placeholder="Buscar NF, transportadora, motivo…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar pendências" />
          </div>
          <Select aria-label="Transportadora" className="w-auto max-w-56" value={f.carrier ?? ""} onChange={(e) => set({ transportadora: e.target.value })}>
            <option value="">Todas as transportadoras</option>
            {lookups.carriers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Select aria-label="Status" className="w-auto" value={f.status} onChange={(e) => set({ status: e.target.value === "abertas" ? null : e.target.value })}>
            <option value="abertas">Não encerradas</option>
            <option value="todas">Todas</option>
            {CARRIER_STATUS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
          <Select aria-label="Aging" className="w-auto" value={f.aging ?? ""} onChange={(e) => set({ aging: e.target.value })}>
            <option value="">Todo o aging</option>
            {(["0-30", "31-60", "60+"] as const).map((b) => <option key={b} value={b}>{AGING_LABELS[b]}</option>)}
          </Select>
          <label className="flex items-center gap-1.5 text-[13px]"><Checkbox checked={!!f.crit} onChange={(e) => set({ criticas: e.target.checked ? "1" : null })} />Críticas</label>
          <label className="flex items-center gap-1.5 text-[13px]"><Checkbox checked={!!f.noRet} onChange={(e) => set({ sem_retorno: e.target.checked ? "1" : null })} />Sem retorno</label>
          <label className="flex items-center gap-1.5 text-[13px]"><Checkbox checked={!!f.noContact} onChange={(e) => set({ sem_contato: e.target.checked ? "1" : null })} />Nunca contatadas</label>
          {anyFilter && <Button variant="ghost" size="sm" onClick={() => { setQ(""); set({ q: null, transportadora: null, status: null, aging: null, criticas: null, sem_retorno: null, sem_contato: null }); }}><X />Limpar</Button>}
          <div className="ml-auto flex gap-2">
            <Button variant="ghost" size="sm" onClick={exportCsv} disabled={!rows.length}><Download />CSV</Button>
            <Button size="sm" onClick={() => panels.openForm({ key: "pending" })} disabled={!lookups.carriers.length} title={lookups.carriers.length ? undefined : "Cadastre uma transportadora primeiro"}><Plus />Nova pendência</Button>
          </div>
        </div>
        {items.length === 0 ? (
          <EmptyState title="Nenhuma pendência cadastrada" description={lookups.carriers.length ? "Registre pendências de canhotos ou importe a planilha em Importação de dados." : "Cadastre as transportadoras na aba \"Cadastro de transportadoras\" e depois registre as pendências."}
            action={lookups.carriers.length ? <Button size="sm" onClick={() => panels.openForm({ key: "pending" })}><Plus />Nova pendência</Button> : <Button size="sm" onClick={() => panels.openForm({ key: "carriers" })}><Plus />Nova transportadora</Button>} />
        ) : rows.length === 0 ? <EmptyState title="Nenhuma pendência com estes filtros" description="Ajuste ou limpe os filtros." /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead className="bg-muted/70 text-xs text-ink-muted">
                <tr>{["Documento / NF", "Transportadora", "Valor", "Abertura", "Em aberto", "Último contato", "Sem retorno", "Status", "Próximo passo"].map((h) => <th key={h} className="whitespace-nowrap px-4 py-2.5 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((i) => (
                  <tr key={i.id} tabIndex={0} onClick={() => onOpen(i.id)} onKeyDown={(e) => e.key === "Enter" && onOpen(i.id)} className="cursor-pointer align-top hover:bg-brand-50/50 focus:bg-brand-50/60 focus:outline-none">
                    <td className="px-4 py-2.5">
                      <span className="whitespace-nowrap font-medium">{i.document_number}</span>
                      {i.is_critical && <Badge tone="danger" className="ml-2"><AlertTriangle className="size-3" />Crítica</Badge>}
                      {!i.is_critical && i.suggested_critical && <p className="text-[11px] text-warning" title="Atende à regra de criticidade configurada">Atende ao critério de crítica</p>}
                      {i.reason && <p className="mt-0.5 line-clamp-1 text-xs text-ink-muted">{i.reason}</p>}
                    </td>
                    <td className="px-4 py-2.5">{i.carrier_name}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 tabular">{i.amount == null ? <span className="text-ink-subtle">—</span> : formatBRL(i.amount)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 tabular">{formatDateBR(i.opened_on)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <span className="tabular">{i.days_open} d</span>
                      {i.status !== "encerrada" && <Badge tone={i.aging === "60+" ? "danger" : i.aging === "31-60" ? "warning" : "neutral"} className="ml-2">{i.aging}</Badge>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-[13px]">{i.last_contact_at ? <>{formatDateBR(i.last_contact_at.slice(0, 10))}<span className="ml-1 text-xs text-ink-muted">{i.last_channel}</span></> : <span className="text-xs text-warning">Nunca contatada</span>}</td>
                    <td className={cn("whitespace-nowrap px-4 py-2.5 tabular", i.days_without_return != null && i.days_without_return > noReturnDays && "font-medium text-danger")}>{i.days_without_return == null ? "—" : `${i.days_without_return} d`}</td>
                    <td className="px-4 py-2.5"><Badge tone={toneOf(CARRIER_STATUS, i.status)} dot>{labelOf(CARRIER_STATUS, i.status)}</Badge></td>
                    <td className="max-w-56 px-4 py-2.5 text-xs text-ink-muted"><span className="line-clamp-2">{i.next_step ?? "—"}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t border-line px-4 py-2.5 text-xs text-ink-muted">{rows.length} pendência(s) · dias calculados em {formatDateBR(todayISO())}</p>
          </div>
        )}
      </Card>
    </>
  );
}

function BySummary({ summary, onNew }: { summary: Summary[]; onNew: () => void }) {
  const { set } = useUrlState();
  const lookups = useLookups();
  if (!summary.length) return <Card><EmptyState title="Nenhuma transportadora cadastrada" action={<Button size="sm" onClick={onNew}><Plus />Nova transportadora</Button>} /></Card>;
  const sorted = [...summary].sort((a, b) => b.critical - a.critical || b.open - a.open || a.name.localeCompare(b.name, "pt-BR"));
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead className="bg-muted/70 text-xs text-ink-muted">
            <tr>{["Transportadora", "Contato", "Em aberto", "Valor em aberto", "Críticas", "+60 dias", "Maior tempo sem retorno", "Último contato"].map((h) => <th key={h} className="whitespace-nowrap px-4 py-2.5 font-medium">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-line">
            {sorted.map((c) => (
              <tr key={c.id} tabIndex={0} className="cursor-pointer hover:bg-brand-50/50 focus:bg-brand-50/60 focus:outline-none" onClick={() => set({ aba: null, transportadora: c.id })} onKeyDown={(e) => e.key === "Enter" && set({ aba: null, transportadora: c.id })}>
                <td className="px-4 py-2.5 font-medium">{c.name}</td>
                <td className="px-4 py-2.5 text-[13px] text-ink-muted">{[c.contact_name, c.contact_info].filter(Boolean).join(" · ") || "—"}</td>
                <td className="px-4 py-2.5 tabular">{c.open}<span className="text-xs text-ink-muted"> / {c.total}</span></td>
                <td className="px-4 py-2.5 tabular">{c.open ? formatBRL(c.amount) : "—"}</td>
                <td className="px-4 py-2.5">{c.critical ? <Badge tone="danger">{c.critical}</Badge> : <span className="text-ink-subtle">0</span>}</td>
                <td className="px-4 py-2.5 tabular">{c.over60 || <span className="text-ink-subtle">0</span>}</td>
                <td className={cn("px-4 py-2.5 tabular", c.maxNoReturn > lookups.alerts.carrier_no_return_days && "font-medium text-danger")}>{c.maxNoReturn < 0 ? "—" : `${c.maxNoReturn} d`}</td>
                <td className="px-4 py-2.5 tabular">{c.lastContact ? formatDateBR(c.lastContact.slice(0, 10)) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

interface Contact { id: string; contact_at: string; channel: string; description: string; response_received: boolean; response_at: string | null; response_summary: string | null; next_step: string | null }
interface Detail {
  item: PendingFull & { carrier_id: string; notes: string | null };
  contacts: Contact[];
  evidence: EvidenceItem[];
  actions: { id: string; code: string; title: string; status: "aberta" | "em_andamento" | "concluida"; due_date: string | null }[];
  history: HistoryEntry[];
}

function PendingDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const [data, setData] = React.useState<Detail | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [contactForm, setContactForm] = React.useState<{ contact: Contact | null; respond?: boolean } | null>(null);
  const panels = usePanels();
  const confirm = useConfirm();
  const router = useRouter();
  const load = React.useCallback(() => pendingDetailAction(id).then((r) => (r.ok ? setData(r.data as Detail) : setError(r.error))), [id]);
  React.useEffect(() => { load(); }, [load]);
  const changed = () => { load(); router.refresh(); };
  if (error) return <p className="p-6 text-sm text-danger">{error}</p>;
  if (!data) return <div className="space-y-3 p-6">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>;
  const i = data.item;
  const setStatus = async (st: string) => {
    const r = await setPendingStatusAction(id, st);
    if (!r.ok) return toast.error(r.error);
    toast.success(st === "encerrada" ? "Pendência encerrada." : "Status atualizado.");
    changed();
  };
  const remove = async () => {
    if (!(await confirm({ title: "Excluir pendência?", description: "Ela sai das listas e indicadores, mas permanece no histórico e pode ser restaurada.", confirmLabel: "Excluir" }))) return;
    const r = await deleteRecordAction("pending", id, true);
    if (!r.ok) return toast.error(r.error);
    toast.success("Pendência excluída.");
    router.refresh();
    onClose();
  };
  const delContact = async (c: Contact) => {
    if (!(await confirm({ title: "Excluir contato?", description: "O registro fica no histórico de auditoria. Os indicadores de retorno serão recalculados.", confirmLabel: "Excluir" }))) return;
    const r = await deleteContactAction(c.id);
    if (!r.ok) return toast.error(r.error);
    changed();
  };
  const fact = (label: string, value: React.ReactNode) => (
    <div><dt className="text-xs font-medium text-ink-muted">{label}</dt><dd className="mt-0.5 text-sm">{value}</dd></div>
  );
  return (
    <div className="divide-y divide-line">
      <div className="px-6 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-lg font-semibold">NF {i.document_number}</h3>
          <Badge tone={toneOf(CARRIER_STATUS, i.status)} dot>{labelOf(CARRIER_STATUS, i.status)}</Badge>
          {i.is_critical && <Badge tone="danger"><AlertTriangle className="size-3" />Crítica</Badge>}
        </div>
        <p className="text-sm text-ink-muted">{i.carrier_name}{i.reason ? ` · ${i.reason}` : ""}</p>
        {!i.is_critical && i.suggested_critical && <p className="mt-2 rounded-lg bg-warning-bg px-3 py-2 text-xs text-warning">Esta pendência atende à regra de criticidade configurada. Marque como crítica em &ldquo;Editar&rdquo;, se for o caso.</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setContactForm({ contact: null })}><Phone />Registrar contato</Button>
          <Button size="sm" variant="secondary" onClick={() => panels.openForm({ key: "pending", id, initial: i as never, onSaved: changed })}><Pencil />Editar</Button>
          <Button size="sm" variant="soft" onClick={() => panels.createActionFrom("pending", { ...i, title: `NF ${i.document_number}` } as never)}><Plus />Criar ação</Button>
          {i.status !== "encerrada" ? <Button size="sm" variant="secondary" onClick={() => setStatus("encerrada")}><CheckCircle2 />Encerrar</Button>
            : <Button size="sm" variant="secondary" onClick={() => setStatus("em_tratativa")}><RotateCcw />Reabrir</Button>}
          <Button size="sm" variant="danger-ghost" className="ml-auto" onClick={remove}><Trash2 />Excluir</Button>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 px-6 py-5 sm:grid-cols-3">
        {fact("Valor", i.amount == null ? "Não informado" : formatBRL(i.amount))}
        {fact("Abertura", formatDateBR(i.opened_on))}
        {fact("Dias em aberto", <span className="tabular">{i.days_open} ({AGING_LABELS[i.aging]})</span>)}
        {fact("Último contato", i.last_contact_at ? formatDateTimeBR(i.last_contact_at) : "Nunca contatada")}
        {fact("Dias sem retorno", i.days_without_return == null ? "—" : `${i.days_without_return} d`)}
        {fact("Dias até a 1ª resposta", i.days_to_response == null ? "Sem resposta" : `${i.days_to_response} d`)}
        {i.closed_on && fact("Encerrada em", formatDateBR(i.closed_on))}
        {i.notes && <div className="col-span-full">{fact("Observação", <span className="whitespace-pre-wrap">{i.notes}</span>)}</div>}
      </dl>
      <div className="px-6 py-5">
        <h3 className="mb-3 text-sm font-semibold">Histórico de contatos ({data.contacts.length})</h3>
        {data.contacts.length === 0 ? <p className="text-[13px] text-ink-muted">Nenhum contato registrado. &ldquo;Dias sem retorno&rdquo; passa a ser calculado a partir do primeiro contato.</p> : (
          <ol className="relative space-y-4 border-l border-line pl-5">
            {data.contacts.map((c) => (
              <li key={c.id} className="relative">
                <span className={cn("absolute -left-[25px] top-1.5 size-2.5 rounded-full ring-4 ring-white", c.response_received ? "bg-success" : "bg-warning")} aria-hidden />
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[13px] font-medium">{formatDateTimeBR(c.contact_at)} · {c.channel}</p>
                  {c.response_received ? <Badge tone="success">Respondido{c.response_at ? ` em ${formatDateTimeBR(c.response_at)}` : ""}</Badge> : <Badge tone="warning">Sem resposta</Badge>}
                  <span className="ml-auto flex gap-1">
                    {!c.response_received && <Button size="sm" variant="ghost" onClick={() => setContactForm({ contact: c, respond: true })}><MessageSquareReply />Registrar resposta</Button>}
                    <Button size="icon-sm" variant="ghost" onClick={() => setContactForm({ contact: c })} aria-label="Editar contato"><Pencil /></Button>
                    <Button size="icon-sm" variant="danger-ghost" onClick={() => delContact(c)} aria-label="Excluir contato"><Trash2 /></Button>
                  </span>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-sm">{c.description}</p>
                {c.response_summary && <p className="mt-1 rounded-md bg-muted px-2.5 py-1.5 text-[13px]"><span className="font-medium">Resposta:</span> {c.response_summary}</p>}
                {c.next_step && <p className="mt-1 text-xs text-ink-muted"><span className="font-medium text-ink">Próximo passo:</span> {c.next_step}</p>}
              </li>
            ))}
          </ol>
        )}
      </div>
      <div className="px-6 py-5">
        <EvidencePanel fk="carrier_pending_item_id" recordId={id} items={data.evidence} onChanged={load}
          onAdd={() => panels.openEvidenceUpload({ links: [{ fk: "carrier_pending_item_id", id }], presetFrontId: null, onDone: load })} />
      </div>
      <div className="px-6 py-5">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold"><ListChecks className="size-4 text-brand" />Ações vinculadas ({data.actions.length})</h3>
        {data.actions.length === 0 ? <p className="text-[13px] text-ink-muted">Nenhuma ação aberta a partir desta pendência.</p> : (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {data.actions.map((a) => {
              const d = actionDeadline(a, todayISO());
              return <li key={a.id}><a href={`/acoes/${a.id}`} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-muted"><span className="font-mono text-xs text-ink-muted">{a.code}</span><span className="flex-1 truncate">{a.title}</span><Badge tone={toneOf(ACTION_EFFECTIVE_STATUS, d.effectiveStatus)} dot>{labelOf(ACTION_EFFECTIVE_STATUS, d.effectiveStatus)}</Badge></a></li>;
            })}
          </ul>
        )}
      </div>
      <div className="px-6 py-5">
        <h3 className="mb-3 text-sm font-semibold">Histórico de alterações</h3>
        <HistoryTimeline entries={data.history} resource={getResource("pending")} />
      </div>
      {contactForm && <ContactDialog pendingId={id} openedOn={i.opened_on} contact={contactForm.contact} respond={contactForm.respond} onClose={() => setContactForm(null)} onSaved={() => { setContactForm(null); changed(); }} />}
    </div>
  );
}

function toLocalInput(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function ContactDialog({ pendingId, openedOn, contact, respond, onClose, onSaved }: { pendingId: string; openedOn: string; contact: Contact | null; respond?: boolean; onClose: () => void; onSaved: () => void }) {
  const channels = useOptionList("contact_channels");
  const [v, setV] = React.useState({
    contact_at: toLocalInput(contact?.contact_at ?? new Date().toISOString()),
    channel: contact?.channel ?? channels[0]?.value ?? "",
    description: contact?.description ?? "",
    response_received: !!respond || !!contact?.response_received,
    response_at: toLocalInput(contact?.response_at ?? (respond ? new Date().toISOString() : null)),
    response_summary: contact?.response_summary ?? "",
    next_step: contact?.next_step ?? "",
  });
  const [errors, setErrors] = React.useState<Record<string, string[]>>({});
  const [busy, setBusy] = React.useState(false);
  const upd = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setV((s) => ({ ...s, [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value }));
  const err = (k: string) => errors[k]?.[0] && <p className="text-xs text-danger" role="alert">{errors[k][0]}</p>;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md" title={respond ? "Registrar resposta" : contact ? "Editar contato" : "Registrar contato"} description="Contato com a transportadora sobre esta pendência">
        <form onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const payload = {
            ...v,
            contact_at: v.contact_at ? new Date(v.contact_at).toISOString() : "",
            response_at: v.response_received && v.response_at ? new Date(v.response_at).toISOString() : null,
          };
          const r = await saveContactAction(pendingId, contact?.id ?? null, payload);
          setBusy(false);
          if (!r.ok) { setErrors(r.fieldErrors ?? {}); return toast.error(r.error); }
          toast.success(respond ? "Resposta registrada." : "Contato registrado.");
          onSaved();
        }}>
          <div className="grid gap-4 px-6 py-5 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5"><Label htmlFor="c-at">Data e hora do contato</Label><Input id="c-at" type="datetime-local" value={v.contact_at} min={`${openedOn}T00:00`} onChange={upd("contact_at")} required />{err("contact_at")}</div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="c-ch">Canal</Label>
              <Select id="c-ch" value={v.channel} onChange={upd("channel")} required>{channels.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select>{err("channel")}</div>
            <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="c-desc">Descrição do contato</Label><Textarea id="c-desc" rows={3} value={v.description} onChange={upd("description")} required />{err("description")}</div>
            <label className="flex items-center gap-2 text-sm sm:col-span-2"><Checkbox checked={v.response_received} onChange={upd("response_received")} />A transportadora respondeu</label>
            {err("response_received")}
            {v.response_received && (
              <>
                <div className="flex flex-col gap-1.5"><Label htmlFor="c-rat">Data e hora da resposta</Label><Input id="c-rat" type="datetime-local" value={v.response_at} onChange={upd("response_at")} />{err("response_at")}</div>
                <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="c-rs">Resumo da resposta</Label><Textarea id="c-rs" rows={2} value={v.response_summary} onChange={upd("response_summary")} /></div>
              </>
            )}
            <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="c-next">Próximo passo</Label><Input id="c-next" value={v.next_step} onChange={upd("next_step")} /></div>
          </div>
          <DialogFooter><Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" loading={busy}>Salvar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
