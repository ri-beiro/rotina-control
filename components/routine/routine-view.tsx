"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { motion } from "framer-motion";
import {
  ChevronLeft, ChevronRight, CalendarClock, Check, MoreHorizontal, Paperclip, ListChecks, CalendarRange, StickyNote, Ban, Undo2, MapPin, PackageCheck, Plus, Link2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, FrontBadge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { Input, Textarea, Select, Label } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Menu, MenuContent, MenuItem, MenuTrigger, MenuSeparator } from "@/components/ui/menu";
import { EmptyState } from "@/components/ui/empty";
import { usePanels } from "@/components/app/panels";
import { EvidencePanel, type EvidenceItem } from "@/components/app/evidence";
import { evidenceForRecordAction } from "@/app/actions/evidence";
import { rescheduleRoutineEntryAction, updateRoutineEntryAction } from "@/app/actions/routine";
import { addDays, formatDateBR, formatDateTimeBR, weekdayName } from "@/lib/domain/dates";
import { executionPercent } from "@/lib/domain/rules";
import { ROUTINE_STATUS, labelOf, toneOf, formatPercent } from "@/lib/domain/labels";
import { cn } from "@/lib/utils";

interface Entry {
  id: string; name: string; time_label: string; front_code: string | null; front_id: string | null; status: string; completed_at: string | null;
  rescheduled_to: string | null; notes: string | null; description: string | null; record_location: string | null; expected_delivery: string | null;
  action_id: string | null; action_code: string | null; action_title: string | null; weekly_tracking_id: string | null; weekly_label: string | null;
  evidence_count: number; entry_date: string;
}

export function RoutineView({ date, today, entries, history, weekThemes, openActions }: {
  date: string; today: string; entries: Entry[];
  history: { entry_date: string; planned: number; done: number; pending: number; rescheduled: number }[];
  weekThemes: { id: string; label: string }[];
  openActions: { id: string; code: string; title: string }[];
}) {
  const router = useRouter();
  const go = (d: string) => router.push(d === today ? "/rotina" : `/rotina?data=${d}`);
  const pct = executionPercent(entries);
  const done = entries.filter((e) => e.status === "realizada").length;
  const pending = entries.filter((e) => e.status === "pendente").length;
  const evid = entries.reduce((a, e) => a + Number(e.evidence_count), 0);
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
      <div className="space-y-5">
        <Card className="p-5">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-1">
              <Button variant="secondary" size="icon" onClick={() => go(addDays(date, -1))} aria-label="Dia anterior"><ChevronLeft /></Button>
              <Input type="date" className="w-40" value={date} onChange={(e) => e.target.value && go(e.target.value)} aria-label="Data selecionada" />
              <Button variant="secondary" size="icon" onClick={() => go(addDays(date, 1))} aria-label="Próximo dia"><ChevronRight /></Button>
              {date !== today && <Button variant="ghost" size="sm" onClick={() => go(today)}>Hoje</Button>}
            </div>
            <div>
              <p className="text-lg font-semibold">{cap(weekdayName(date))}, {formatDateBR(date)}</p>
              <p className="text-xs text-ink-muted">{date === today ? "Hoje" : date < today ? "Dia anterior — registros preservados" : "Planejamento futuro"}</p>
            </div>
            <div className="ml-auto flex items-center gap-5">
              <Stat label="Previstas" value={entries.filter((e) => e.status !== "nao_aplicavel").length} />
              <Stat label="Realizadas" value={done} tone="text-success" />
              <Stat label="Pendentes" value={pending} tone={pending ? "text-warning" : undefined} />
              <Stat label="Evidências" value={evid} />
              <ProgressRing value={pct} />
            </div>
          </div>
        </Card>

        {entries.length === 0 ? (
          <Card><EmptyState icon={CalendarClock} title="Nenhuma atividade prevista para esta data"
            description="Fins de semana e feriados não têm atividades. As atividades e recorrências são configuradas em Configurações › Rotina diária."
            action={<Button variant="secondary" size="sm" asChild><Link href="/configuracoes?aba=rotina">Configurar rotina</Link></Button>} /></Card>
        ) : (
          <ol className="space-y-2.5" aria-label="Atividades do dia">
            {entries.map((e, i) => (
              <motion.li key={e.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i * 0.02, 0.3) }}>
                <EntryCard entry={e} weekThemes={weekThemes} openActions={openActions} />
              </motion.li>
            ))}
          </ol>
        )}
      </div>

      <aside className="space-y-4">
        <Card>
          <CardHeader title="Dias anteriores" description="Execução dos últimos dias" />
          {history.length === 0 ? <p className="px-5 py-4 text-sm text-ink-muted">Sem histórico ainda.</p> : (
            <ul className="divide-y divide-line">
              {history.map((h) => {
                const p = Number(h.planned) ? Math.round((Number(h.done) / Number(h.planned)) * 100) : null;
                return (
                  <li key={h.entry_date}>
                    <button type="button" onClick={() => go(h.entry_date)} className={cn("flex w-full cursor-pointer items-center gap-3 px-5 py-2.5 text-left hover:bg-muted", h.entry_date === date && "bg-brand-50")}>
                      <span className="w-24 text-[13px]">{formatDateBR(h.entry_date).slice(0, 5)} <span className="text-ink-muted">{weekdayName(h.entry_date).slice(0, 3)}</span></span>
                      <span className="h-1.5 flex-1 rounded-full bg-muted"><span className="block h-1.5 rounded-full bg-brand" style={{ width: `${p ?? 0}%` }} /></span>
                      <span className="w-16 text-right text-xs tabular text-ink-muted">{h.done}/{h.planned}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </aside>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="text-center">
      <p className={cn("text-xl font-semibold tabular", tone)}>{value}</p>
      <p className="text-[11px] text-ink-muted">{label}</p>
    </div>
  );
}

function ProgressRing({ value }: { value: number | null }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  const v = value ?? 0;
  return (
    <div className="relative grid size-16 place-items-center" role="img" aria-label={`Progresso do dia: ${value == null ? "sem atividades" : formatPercent(value)}`}>
      <svg viewBox="0 0 56 56" className="absolute inset-0 -rotate-90">
        <circle cx="28" cy="28" r={r} fill="none" stroke="#e3eef9" strokeWidth="6" />
        <circle cx="28" cy="28" r={r} fill="none" stroke="#005EB8" strokeWidth="6" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c - (c * Math.min(v, 100)) / 100} style={{ transition: "stroke-dashoffset .5s" }} />
      </svg>
      <span className="text-[13px] font-semibold tabular">{value == null ? "—" : `${Math.round(v)}%`}</span>
    </div>
  );
}

function EntryCard({ entry: e, weekThemes, openActions }: { entry: Entry; weekThemes: { id: string; label: string }[]; openActions: { id: string; code: string; title: string }[] }) {
  const router = useRouter();
  const panels = usePanels();
  const [busy, setBusy] = React.useState(false);
  const [expanded, setExpanded] = React.useState(false);
  const [notes, setNotes] = React.useState(e.notes ?? "");
  const [dialog, setDialog] = React.useState<"reschedule" | "link" | null>(null);
  const [evidence, setEvidence] = React.useState<EvidenceItem[] | null>(null);
  const done = e.status === "realizada";
  const inactive = e.status === "reprogramada" || e.status === "nao_aplicavel";

  const patch = async (p: Parameters<typeof updateRoutineEntryAction>[1], msg?: string) => {
    setBusy(true);
    const r = await updateRoutineEntryAction(e.id, p);
    setBusy(false);
    if (!r.ok) return toast.error(r.error);
    if (msg) toast.success(msg);
    router.refresh();
  };
  const loadEvidence = React.useCallback(async () => {
    const r = await evidenceForRecordAction("routine_entry_id", e.id);
    if (r.ok) setEvidence(r.data);
  }, [e.id]);
  React.useEffect(() => { if (expanded) loadEvidence(); }, [expanded, loadEvidence, e.evidence_count]);

  const createAction = () => panels.openForm({
    key: "actions", title: "Nova ação · origem: rotina diária",
    preset: { origin: "rotina_diaria", front_id: e.front_id ?? undefined, title: e.name, opened_on: e.entry_date },
    origin: { fk: "origin_routine_entry_id", id: e.id },
    onSaved: async (actionId) => { await updateRoutineEntryAction(e.id, { action_id: actionId }); router.refresh(); },
  });

  return (
    <Card className={cn("overflow-hidden transition-colors", done && "border-emerald-200 bg-success-bg/30", inactive && "opacity-70")}>
      <div className="flex items-start gap-3 p-4">
        <button type="button" disabled={busy || inactive} onClick={() => patch({ status: done ? "pendente" : "realizada" }, done ? "Atividade desmarcada." : "Atividade concluída.")}
          className={cn("mt-0.5 grid size-6 shrink-0 cursor-pointer place-items-center rounded-md border-2 transition-colors disabled:cursor-not-allowed",
            done ? "border-success bg-success text-white" : "border-line-strong hover:border-brand")}
          aria-label={done ? `Desmarcar ${e.name}` : `Marcar ${e.name} como realizada`} aria-pressed={done}>
          {done && <Check className="size-4" strokeWidth={3} />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="rounded bg-brand-50 px-1.5 py-0.5 text-[11px] font-semibold text-brand tabular">{e.time_label}</span>
            <h3 className={cn("text-[14.5px] font-medium", done && "text-ink-muted line-through decoration-ink-subtle/50")}>{e.name}</h3>
            <FrontBadge code={e.front_code} />
            {e.status !== "pendente" && <Badge tone={toneOf(ROUTINE_STATUS, e.status)} dot>{labelOf(ROUTINE_STATUS, e.status)}{e.rescheduled_to ? ` para ${formatDateBR(e.rescheduled_to)}` : ""}</Badge>}
          </div>
          {e.description && e.description !== `${e.name}.` && <p className="mt-1 text-[13px] text-ink-muted">{e.description}</p>}
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
            {e.record_location && <span className="flex items-center gap-1"><MapPin className="size-3.5" />{e.record_location}</span>}
            {e.expected_delivery && <span className="flex items-center gap-1"><PackageCheck className="size-3.5" />{e.expected_delivery}</span>}
            {e.completed_at && <span className="flex items-center gap-1 text-success"><Check className="size-3.5" />Concluída em {formatDateTimeBR(e.completed_at)}</span>}
            {e.action_code && <Link href={`/acoes/${e.action_id}`} className="flex items-center gap-1 text-brand hover:underline"><ListChecks className="size-3.5" />{e.action_code}</Link>}
            {e.weekly_label && <Link href={`/semanal?tema=${e.weekly_tracking_id}`} className="flex items-center gap-1 text-brand hover:underline"><CalendarRange className="size-3.5" />{e.weekly_label}</Link>}
            {Number(e.evidence_count) > 0 && <span className="flex items-center gap-1"><Paperclip className="size-3.5" />{e.evidence_count} evidência(s)</span>}
            {e.notes && !expanded && <span className="flex items-center gap-1"><StickyNote className="size-3.5" />Com observações</span>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button variant="ghost" size="sm" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}>{expanded ? "Fechar" : "Detalhes"}</Button>
          <Menu>
            <MenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label="Mais ações"><MoreHorizontal /></Button></MenuTrigger>
            <MenuContent>
              <MenuItem onSelect={() => setDialog("reschedule")} disabled={e.status === "reprogramada"}><CalendarClock />Reprogramar</MenuItem>
              {e.status === "nao_aplicavel" || e.status === "reprogramada"
                ? <MenuItem onSelect={() => patch({ status: "pendente" }, "Atividade reaberta.")}><Undo2 />Reabrir</MenuItem>
                : <MenuItem onSelect={() => patch({ status: "nao_aplicavel" }, "Marcada como não aplicável.")}><Ban />Não aplicável hoje</MenuItem>}
              <MenuSeparator />
              <MenuItem onSelect={() => panels.openEvidenceUpload({ links: [{ fk: "routine_entry_id", id: e.id }], presetFrontId: e.front_id, presetDate: e.entry_date, onDone: loadEvidence })}><Paperclip />Anexar evidência</MenuItem>
              <MenuItem onSelect={createAction}><Plus />Criar ação</MenuItem>
              <MenuItem onSelect={() => setDialog("link")}><Link2 />Vincular ação / tema semanal</MenuItem>
            </MenuContent>
          </Menu>
        </div>
      </div>
      {expanded && (
        <div className="space-y-5 border-t border-line bg-white px-4 py-4 sm:pl-13">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`notes-${e.id}`}>Observações</Label>
            <Textarea id={`notes-${e.id}`} value={notes} onChange={(x) => setNotes(x.target.value)} rows={2} />
            <div><Button size="sm" variant="secondary" disabled={busy || notes === (e.notes ?? "")} onClick={() => patch({ notes }, "Observações salvas.")}>Salvar observações</Button></div>
          </div>
          {evidence && <EvidencePanel fk="routine_entry_id" recordId={e.id} items={evidence} onChanged={loadEvidence}
            onAdd={() => panels.openEvidenceUpload({ links: [{ fk: "routine_entry_id", id: e.id }], presetFrontId: e.front_id, presetDate: e.entry_date, onDone: loadEvidence })} />}
        </div>
      )}
      <RescheduleDialog open={dialog === "reschedule"} onClose={() => setDialog(null)} entry={e} />
      <LinkDialog open={dialog === "link"} onClose={() => setDialog(null)} entry={e} weekThemes={weekThemes} openActions={openActions} />
    </Card>
  );
}

function RescheduleDialog({ open, onClose, entry }: { open: boolean; onClose: () => void; entry: Entry }) {
  const router = useRouter();
  const [to, setTo] = React.useState(addDays(entry.entry_date, 1));
  const [notes, setNotes] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm" title="Reprogramar atividade" description={entry.name}>
        <form onSubmit={async (ev) => {
          ev.preventDefault();
          setBusy(true);
          const r = await rescheduleRoutineEntryAction(entry.id, to, notes || null);
          setBusy(false);
          if (!r.ok) return toast.error(r.error);
          toast.success(r.data.created ? `Reprogramada para ${formatDateBR(to)}.` : `Já existe esta atividade em ${formatDateBR(to)}; a execução original foi marcada como reprogramada.`);
          onClose();
          router.refresh();
        }}>
          <div className="space-y-4 px-6 py-5">
            <div className="flex flex-col gap-1.5"><Label htmlFor="rs-date">Nova data</Label><Input id="rs-date" type="date" value={to} onChange={(x) => setTo(x.target.value)} required /></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="rs-notes">Motivo (opcional)</Label><Textarea id="rs-notes" value={notes} onChange={(x) => setNotes(x.target.value)} rows={2} /></div>
            <p className="text-xs text-ink-muted">O registro desta data é preservado como “reprogramada” e uma nova execução é criada na data escolhida.</p>
          </div>
          <DialogFooter><Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" loading={busy}>Reprogramar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function LinkDialog({ open, onClose, entry, weekThemes, openActions }: { open: boolean; onClose: () => void; entry: Entry; weekThemes: { id: string; label: string }[]; openActions: { id: string; code: string; title: string }[] }) {
  const router = useRouter();
  const [actionId, setActionId] = React.useState(entry.action_id ?? "");
  const [themeId, setThemeId] = React.useState(entry.weekly_tracking_id ?? "");
  const [busy, setBusy] = React.useState(false);
  const actions = entry.action_id && !openActions.some((a) => a.id === entry.action_id)
    ? [{ id: entry.action_id, code: entry.action_code ?? "", title: entry.action_title ?? "" }, ...openActions] : openActions;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm" title="Vincular atividade" description={entry.name}>
        <form onSubmit={async (ev) => {
          ev.preventDefault();
          setBusy(true);
          const r = await updateRoutineEntryAction(entry.id, { action_id: actionId || null, weekly_tracking_id: themeId || null });
          setBusy(false);
          if (!r.ok) return toast.error(r.error);
          toast.success("Vínculos atualizados.");
          onClose();
          router.refresh();
        }}>
          <div className="space-y-4 px-6 py-5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ln-action">Ação</Label>
              <Select id="ln-action" value={actionId} onChange={(x) => setActionId(x.target.value)}>
                <option value="">Nenhuma</option>
                {actions.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.title}</option>)}
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ln-theme">Tema semanal (semana da atividade)</Label>
              <Select id="ln-theme" value={themeId} onChange={(x) => setThemeId(x.target.value)}>
                <option value="">Nenhum</option>
                {weekThemes.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </Select>
              {!weekThemes.length && <p className="text-xs text-ink-muted">A semana desta data ainda não foi criada no Acompanhamento semanal.</p>}
            </div>
          </div>
          <DialogFooter><Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" loading={busy}>Salvar vínculos</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
