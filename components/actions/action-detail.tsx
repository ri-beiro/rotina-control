"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeft, Pencil, CheckCircle2, CalendarClock, Play, RotateCcw, Trash2, Plus, X, MessageSquare, History, ArrowUpRight, Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, FrontBadge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { Checkbox, Input, Textarea, Select } from "@/components/ui/input";
import { usePanels } from "@/components/app/panels";
import { useConfirm } from "@/components/app/confirm";
import { EvidencePanel, type EvidenceItem } from "@/components/app/evidence";
import { ConcludeDialog, RescheduleDialog } from "./action-dialogs";
import { addCommentAction, addSubtaskAction, deleteSubtaskAction, setActionStatusAction, updateSubtaskAction } from "@/app/actions/action-plan";
import { deleteRecordAction } from "@/app/actions/resources";
import { actionDeadline } from "@/lib/domain/rules";
import { ACTION_EFFECTIVE_STATUS, ACTION_ORIGIN, ACTION_PRIORITY, ACTION_STATUS, labelOf, toneOf } from "@/lib/domain/labels";
import { formatDateBR, formatDateTimeBR } from "@/lib/domain/dates";
import { cn } from "@/lib/utils";

interface Full {
  action: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  origin: { label: string; title: string; href: string } | null;
  subtasks: { id: string; title: string; done: boolean; due_date: string | null }[];
  comments: { id: string; kind: string; body: string; actor: string; created_at: string }[];
  history: { id: string; event: string; old_value: string | null; new_value: string | null; details: string | null; actor: string; at: string }[];
  evidence: EvidenceItem[];
}

const EVENT_LABELS: Record<string, string> = {
  criada: "Ação criada", status_alterado: "Status alterado", concluida: "Ação concluída", prazo_alterado: "Prazo alterado",
  responsavel_alterado: "Responsável alterado", prioridade_alterada: "Prioridade alterada", excluida: "Ação excluída", restaurada: "Ação restaurada",
  editada: "Dados editados", comentario_adicionado: "Comentário adicionado", atualizacao_registrada: "Atualização registrada",
  subtarefa_criada: "Subtarefa criada", subtarefa_concluida: "Subtarefa concluída", subtarefa_reaberta: "Subtarefa reaberta", subtarefa_removida: "Subtarefa removida",
  evidencia_anexada: "Evidência anexada", evidencia_removida: "Evidência removida",
};
const FIELD_NAMES: Record<string, string> = {
  title: "título", description: "descrição", front_id: "frente", theme_id: "tema", origin: "origem", opened_on: "abertura", cause: "causa",
  correction_plan: "plano de correção", expected_result: "resultado esperado", notes: "observações", completion_notes: "registro de conclusão",
};

function showValue(event: string, v: string | null) {
  if (v == null || v === "") return "vazio";
  if (event === "status_alterado" || event === "concluida" || event === "criada") return labelOf(ACTION_STATUS, v);
  if (event === "prioridade_alterada") return labelOf(ACTION_PRIORITY, v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return formatDateBR(v);
  return v;
}

export function ActionDetailView({ data, today }: { data: Full; today: string }) {
  const a = data.action;
  const router = useRouter();
  const panels = usePanels();
  const confirm = useConfirm();
  const [concluding, setConcluding] = React.useState(false);
  const [rescheduling, setRescheduling] = React.useState(false);
  const d = actionDeadline({ status: a.status, due_date: a.due_date }, today);
  const deleted = !!a.deleted_at;
  const refresh = () => router.refresh();
  const done = data.subtasks.filter((s) => s.done).length;

  const setStatus = async (status: string) => {
    const r = await setActionStatusAction(a.id, status);
    if (!r.ok) return toast.error(r.error);
    toast.success(`Status alterado para ${labelOf(ACTION_STATUS, status)}.`);
    refresh();
  };
  const remove = async () => {
    const ok = await confirm({ title: `Excluir ${a.code}?`, description: "A ação sai das listas e indicadores, mas o histórico é preservado e ela pode ser restaurada.", confirmLabel: "Excluir" });
    if (!ok) return;
    const r = await deleteRecordAction("actions", a.id, true);
    if (!r.ok) return toast.error(r.error);
    toast.success("Ação excluída.");
    refresh();
  };
  const restore = async () => {
    const r = await deleteRecordAction("actions", a.id, false);
    if (!r.ok) return toast.error(r.error);
    toast.success("Ação restaurada.");
    refresh();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start gap-4">
        <Button variant="ghost" size="sm" asChild><Link href="/acoes"><ArrowLeft />Plano de ação</Link></Button>
      </div>
      {deleted && (
        <div className="flex flex-wrap items-center gap-3 rounded-card border border-rose-200 bg-danger-bg px-4 py-3 text-sm text-danger">
          Esta ação foi excluída em {formatDateTimeBR(a.deleted_at)} e não aparece nas listas nem nos indicadores.
          <Button size="sm" variant="secondary" className="ml-auto" onClick={restore}><Undo2 />Restaurar</Button>
        </div>
      )}
      <Card className="p-5">
        <div className="flex flex-wrap items-start gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm text-ink-muted">{a.code}</span>
              <Badge tone={toneOf(ACTION_EFFECTIVE_STATUS, d.effectiveStatus)} dot>{labelOf(ACTION_EFFECTIVE_STATUS, d.effectiveStatus)}</Badge>
              <Badge tone={toneOf(ACTION_PRIORITY, a.priority)}>Prioridade {labelOf(ACTION_PRIORITY, a.priority).toLowerCase()}</Badge>
              <FrontBadge code={a.front_code} />
            </div>
            <h2 className="mt-2 text-xl font-semibold tracking-tight">{a.title}</h2>
            <p className="mt-1 text-sm text-ink-muted">
              {d.isOverdue ? <span className="font-medium text-danger">{d.daysOverdue} dia(s) de atraso · </span> : null}
              {a.status !== "concluida" && !d.isOverdue && d.daysRemaining != null ? <span className={cn(d.dueSoon && "font-medium text-warning")}>{d.daysRemaining === 0 ? "Vence hoje · " : `Vence em ${d.daysRemaining} dia(s) · `}</span> : null}
              Responsável: <span className="font-medium text-ink">{a.owner_name ?? "não definido"}</span>
            </p>
          </div>
          {!deleted && (
            <div className="flex flex-wrap gap-2">
              {a.status === "aberta" && <Button variant="secondary" onClick={() => setStatus("em_andamento")}><Play />Iniciar</Button>}
              {a.status !== "concluida" && <Button variant="secondary" onClick={() => setRescheduling(true)}><CalendarClock />Reprogramar</Button>}
              {a.status !== "concluida" ? <Button onClick={() => setConcluding(true)}><CheckCircle2 />Concluir</Button>
                : <Button variant="secondary" onClick={() => setStatus("em_andamento")}><RotateCcw />Reabrir</Button>}
              <Button variant="secondary" onClick={() => panels.openForm({ key: "actions", id: a.id, initial: a, onSaved: refresh })}><Pencil />Editar</Button>
              <Button variant="danger-ghost" onClick={remove} aria-label="Excluir ação"><Trash2 /></Button>
            </div>
          )}
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-5">
          <Card>
            <CardHeader title="Detalhamento" />
            <dl className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
              {([["description", "Descrição"], ["cause", "Causa identificada"], ["correction_plan", "Plano de correção"], ["expected_result", "Resultado esperado"], ["notes", "Observações"], ["completion_notes", "Registro de conclusão"]] as const).map(([k, label]) => (
                <div key={k} className={cn(k === "description" && "sm:col-span-2")}>
                  <dt className="text-xs font-medium text-ink-muted">{label}</dt>
                  <dd className="mt-0.5 whitespace-pre-wrap text-sm">{a[k] || <span className="text-ink-subtle">Não informado</span>}</dd>
                </div>
              ))}
            </dl>
          </Card>

          <Subtasks actionId={a.id} items={data.subtasks} disabled={deleted} done={done} onChange={refresh} />

          <Card className="p-5">
            <EvidencePanel fk="action_id" recordId={a.id} items={data.evidence} onChanged={refresh}
              onAdd={() => panels.openEvidenceUpload({ links: [{ fk: "action_id", id: a.id }], presetFrontId: a.front_id, presetThemeId: a.theme_id, onDone: refresh })} />
          </Card>

          <Comments actionId={a.id} items={data.comments} disabled={deleted} onChange={refresh} />
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeader title="Informações" />
            <dl className="space-y-3 px-5 pb-5 text-sm">
              <Meta label="Data de abertura">{formatDateBR(a.opened_on)}</Meta>
              <Meta label="Prazo">{formatDateBR(a.due_date)}</Meta>
              {a.original_due_date && a.original_due_date !== a.due_date && <Meta label="Prazo original">{formatDateBR(a.original_due_date)}</Meta>}
              {a.completed_on && <Meta label="Concluída em">{formatDateBR(a.completed_on)}</Meta>}
              <Meta label="Tema">{a.theme_label ?? "—"}</Meta>
              <Meta label="Origem">{labelOf(ACTION_ORIGIN, a.origin)}</Meta>
              {data.origin && (
                <Meta label="Registro de origem">
                  <Link href={data.origin.href} className="inline-flex items-center gap-1 text-brand hover:underline">{data.origin.label}: {data.origin.title}<ArrowUpRight className="size-3.5" /></Link>
                </Meta>
              )}
              <Meta label="Última atualização">{formatDateTimeBR(a.updated_at)}</Meta>
            </dl>
          </Card>
          <Card>
            <CardHeader title={<span className="flex items-center gap-2"><History className="size-4 text-brand" />Histórico</span>} />
            <ol className="relative mx-5 mb-5 space-y-3.5 border-l border-line pl-5">
              {data.history.map((h) => (
                <li key={h.id} className="relative">
                  <span className={cn("absolute -left-[25px] top-1.5 size-2.5 rounded-full ring-4 ring-white", h.event === "concluida" ? "bg-success" : h.event === "excluida" ? "bg-danger" : h.event === "criada" ? "bg-brand" : "bg-cyan")} aria-hidden />
                  <p className="text-[13px] font-medium">{EVENT_LABELS[h.event] ?? h.event}</p>
                  {(h.old_value || h.new_value) && h.event !== "criada" && (
                    <p className="text-xs text-ink-muted"><span className="line-through decoration-ink-subtle/60">{showValue(h.event, h.old_value)}</span> → {showValue(h.event, h.new_value)}</p>
                  )}
                  {h.details && <p className="line-clamp-2 text-xs text-ink-muted">{h.event === "editada" ? h.details.split(", ").map((f) => FIELD_NAMES[f] ?? f.replace(/_/g, " ")).join(", ") : h.details}</p>}
                  <p className="text-[11px] text-ink-subtle">{formatDateTimeBR(h.at)} · {h.actor}</p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
      {concluding && <ConcludeDialog action={{ ...(a as object), evidence_count: data.evidence.length } as never} open onClose={() => setConcluding(false)} />}
      {rescheduling && <RescheduleDialog action={a as never} open onClose={() => setRescheduling(false)} />}
    </div>
  );
}

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium text-ink-muted">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}

function Subtasks({ actionId, items, disabled, done, onChange }: { actionId: string; items: Full["subtasks"]; disabled: boolean; done: number; onChange: () => void }) {
  const [title, setTitle] = React.useState("");
  const [due, setDue] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    const r = await addSubtaskAction(actionId, { title, due_date: due || null });
    setBusy(false);
    if (!r.ok) return toast.error(r.error);
    setTitle(""); setDue("");
    onChange();
  };
  const [optimistic, setOptimistic] = React.useState<Record<string, boolean>>({});
  React.useEffect(() => setOptimistic({}), [items]);
  const toggle = async (id: string, v: boolean) => {
    setOptimistic((o) => ({ ...o, [id]: v }));
    const r = await updateSubtaskAction(id, { done: v });
    if (!r.ok) { setOptimistic((o) => { const n = { ...o }; delete n[id]; return n; }); return toast.error(r.error); }
    onChange();
  };
  const del = async (id: string) => {
    const r = await deleteSubtaskAction(id);
    if (!r.ok) return toast.error(r.error);
    onChange();
  };
  const pct = items.length ? Math.round((done / items.length) * 100) : 0;
  return (
    <Card>
      <CardHeader title="Subtarefas" description={items.length ? `${done} de ${items.length} concluída(s)` : "Divida a ação em etapas verificáveis"}
        action={items.length ? <div className="h-1.5 w-28 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progresso das subtarefas"><div className="h-full rounded-full bg-success" style={{ width: `${pct}%` }} /></div> : undefined} />
      <ul className="divide-y divide-line border-y border-line">
        {items.map((s) => (
          <li key={s.id} className="group flex items-center gap-3 px-5 py-2">
            <Checkbox checked={optimistic[s.id] ?? s.done} disabled={disabled} onChange={(e) => toggle(s.id, e.target.checked)} aria-label={`Concluir subtarefa ${s.title}`} />
            <span className={cn("flex-1 text-sm", (optimistic[s.id] ?? s.done) && "text-ink-muted line-through")}>{s.title}</span>
            {s.due_date && <span className="text-xs text-ink-muted tabular">{formatDateBR(s.due_date)}</span>}
            {!disabled && <Button size="icon-sm" variant="ghost" className="opacity-60 group-hover:opacity-100" onClick={() => del(s.id)} aria-label={`Remover subtarefa ${s.title}`}><X /></Button>}
          </li>
        ))}
      </ul>
      {!disabled && (
        <form onSubmit={add} className="flex flex-wrap gap-2 px-5 py-3">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Nova subtarefa" aria-label="Nova subtarefa" className="min-w-48 flex-1" />
          <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Prazo da subtarefa" className="w-auto" />
          <Button type="submit" variant="soft" loading={busy} disabled={!title.trim()}><Plus />Adicionar</Button>
        </form>
      )}
    </Card>
  );
}

function Comments({ actionId, items, disabled, onChange }: { actionId: string; items: Full["comments"]; disabled: boolean; onChange: () => void }) {
  const [body, setBody] = React.useState("");
  const [kind, setKind] = React.useState<"comentario" | "atualizacao">("atualizacao");
  const [busy, setBusy] = React.useState(false);
  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2"><MessageSquare className="size-4 text-brand" />Atualizações e comentários</span>} />
      {!disabled && (
        <form className="space-y-2 px-5 pb-4" onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const r = await addCommentAction(actionId, body, kind);
          setBusy(false);
          if (!r.ok) return toast.error(r.error);
          setBody("");
          onChange();
        }}>
          <Textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Registre o andamento, um bloqueio ou uma decisão…" aria-label="Texto da atualização" />
          <div className="flex items-center gap-2">
            <Select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className="w-auto" aria-label="Tipo de registro">
              <option value="atualizacao">Atualização de andamento</option>
              <option value="comentario">Comentário</option>
            </Select>
            <Button type="submit" size="sm" className="ml-auto" loading={busy} disabled={!body.trim()}>Registrar</Button>
          </div>
          <p className="text-[11px] text-ink-muted">Registros não podem ser editados nem apagados depois de gravados.</p>
        </form>
      )}
      {items.length === 0 ? <p className="px-5 pb-5 text-[13px] text-ink-muted">Nenhum registro ainda.</p> : (
        <ul className="divide-y divide-line border-t border-line">
          {items.map((c) => (
            <li key={c.id} className="px-5 py-3">
              <p className="flex items-center gap-2 text-xs text-ink-muted">
                <Badge tone={c.kind === "atualizacao" ? "brand" : "neutral"}>{c.kind === "atualizacao" ? "Atualização" : "Comentário"}</Badge>
                {formatDateTimeBR(c.created_at)} · {c.actor}
              </p>
              <p className="mt-1.5 whitespace-pre-wrap text-sm">{c.body}</p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
