"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil, Trash2, Plus, ListChecks, ArrowUpRight } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ResourceForm } from "./resource-form";
import { EvidencePanel, EvidenceUploadForm, type EvidenceItem, type EvidenceUploadProps } from "./evidence";
import { FieldValue } from "./cells";
import { HistoryTimeline, type HistoryEntry } from "./history-timeline";
import { useConfirm } from "./confirm";
import { useLookups } from "./lookups-context";
import { getResource, type EvidenceFk } from "@/lib/resources/registry";
import { deleteRecordAction, getRecordDetailAction } from "@/app/actions/resources";
import { ACTION_EFFECTIVE_STATUS, labelOf, toneOf } from "@/lib/domain/labels";
import { actionDeadline } from "@/lib/domain/rules";
import { formatDateBR, todayISO } from "@/lib/domain/dates";

interface FormPanel {
  kind: "form";
  key: string;
  id?: string | null;
  initial?: Record<string, unknown> | null;
  preset?: Record<string, unknown>;
  origin?: { fk: string; id: string };
  title?: string;
  onSaved?: (id: string) => void;
}
interface RecordPanel { kind: "record"; key: string; id: string }
interface EvidencePanelState extends EvidenceUploadProps { kind: "evidence" }
type Panel = FormPanel | RecordPanel | EvidencePanelState;

interface PanelsApi {
  openForm: (p: Omit<FormPanel, "kind">) => void;
  openRecord: (key: string, id: string) => void;
  openEvidenceUpload: (p?: EvidenceUploadProps) => void;
  /** abre o formulário de nova ação já vinculado à origem */
  createActionFrom: (originKey: string, record: Record<string, unknown>) => void;
}

const Ctx = React.createContext<PanelsApi | null>(null);
export function usePanels() {
  const v = React.useContext(Ctx);
  if (!v) throw new Error("PanelsProvider ausente");
  return v;
}

export function PanelsProvider({ children }: { children: React.ReactNode }) {
  const [stack, setStack] = React.useState<Panel[]>([]);
  const [recordVersion, setRecordVersion] = React.useState(0);
  const lookups = useLookups();
  const push = (p: Panel) => setStack((s) => [...s, p]);
  const pop = () => setStack((s) => s.slice(0, -1));

  const api = React.useMemo<PanelsApi>(() => ({
    openForm: (p) => push({ kind: "form", ...p }),
    openRecord: (key, id) => push({ kind: "record", key, id }),
    openEvidenceUpload: (p = {}) => push({ kind: "evidence", ...p }),
    createActionFrom: (originKey, record) => {
      const r = getResource(originKey);
      if (!r.actionOrigin) return;
      const frontId = (record.front_id as string) ?? (r.front !== "field" ? lookups.fronts.find((f) => f.code === r.front)?.id : undefined);
      const theme = r.themeNumbers?.length ? lookups.themes.find((t) => t.number === r.themeNumbers![0]) : undefined;
      const title = String(record[r.titleField] ?? "").slice(0, 120);
      push({
        kind: "form", key: "actions",
        title: `Nova ação · origem: ${r.singular}`,
        preset: {
          origin: r.actionOrigin.origin, front_id: frontId, theme_id: theme?.id,
          title: title ? `Tratar: ${title}` : "", description: (record.deviations as string) ?? (record.description as string) ?? "",
          owner_name: record.owner_name ?? "", due_date: record.due_date ?? "",
        },
        origin: { fk: r.actionOrigin.fk, id: String(record.id) },
      });
    },
  }), [lookups]);

  return (
    <Ctx.Provider value={api}>
      {children}
      {stack.map((p, i) => (
        <Dialog key={i} open onOpenChange={(o) => !o && pop()}>
          {p.kind === "form" && (
            <DialogContent size="lg" title={p.title ?? (p.id ? `Editar ${getResource(p.key).singular.toLowerCase()}` : `Novo(a) ${getResource(p.key).singular.toLowerCase()}`)}>
              <ResourceForm resourceKey={p.key} recordId={p.id} initial={p.initial} preset={p.preset} origin={p.origin}
                onCancel={pop} onSaved={(id) => { pop(); setRecordVersion((v) => v + 1); p.onSaved?.(id); }} />
            </DialogContent>
          )}
          {p.kind === "record" && (
            <DialogContent side="right" title={getResource(p.key).singular} description={getResource(p.key).title}>
              <RecordDetail resourceKey={p.key} id={p.id} version={recordVersion} onClose={pop} bump={() => setRecordVersion((v) => v + 1)} />
            </DialogContent>
          )}
          {p.kind === "evidence" && (
            <DialogContent size="md" title="Nova evidência" description="Fotos, documentos ou links externos">
              <EvidenceUploadForm {...p} onCancel={pop} onDone={() => { pop(); setRecordVersion((v) => v + 1); p.onDone?.(); }} />
            </DialogContent>
          )}
        </Dialog>
      ))}
    </Ctx.Provider>
  );
}

interface Detail {
  record: Record<string, unknown>;
  evidence: EvidenceItem[];
  actions: { id: string; code: string; title: string; status: "aberta" | "em_andamento" | "concluida"; due_date: string | null; owner_name: string | null }[];
  history: HistoryEntry[];
}

function RecordDetail({ resourceKey, id, version, onClose, bump }: { resourceKey: string; id: string; version: number; onClose: () => void; bump: () => void }) {
  const r = getResource(resourceKey);
  const panels = usePanels();
  const confirm = useConfirm();
  const router = useRouter();
  const [data, setData] = React.useState<Detail | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const lookups = useLookups();

  React.useEffect(() => {
    let alive = true;
    getRecordDetailAction(resourceKey, id).then((res) => {
      if (!alive) return;
      if (res.ok) setData(res.data as Detail);
      else setError(res.error);
    });
    return () => { alive = false; };
  }, [resourceKey, id, version]);

  if (error) return <p className="p-6 text-sm text-danger">{error}</p>;
  if (!data) return <div className="space-y-3 p-6">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>;

  const rec = data.record;
  const remove = async () => {
    const ok = await confirm({
      title: `Excluir ${r.singular.toLowerCase()}?`,
      description: "O registro sai das listas e indicadores, mas permanece no histórico de auditoria e pode ser restaurado em Histórico.",
      confirmLabel: "Excluir",
    });
    if (!ok) return;
    const res = await deleteRecordAction(resourceKey, id);
    if (!res.ok) return toast.error(res.error);
    toast.success("Registro excluído.");
    router.refresh();
    onClose();
  };
  const frontId = (rec.front_id as string) ?? lookups.fronts.find((f) => f.code === r.front)?.id ?? null;
  const themeId = (rec.theme_id as string) ?? (r.themeNumbers?.length ? lookups.themes.find((t) => t.number === r.themeNumbers![0])?.id : null) ?? null;
  const dateField = r.fields.find((f) => f.type === "date" && f.required)?.name;

  return (
    <div className="divide-y divide-line">
      <div className="flex flex-wrap items-center gap-2 px-6 py-4">
        {resourceKey === "actions" ? (
          <Button size="sm" variant="secondary" asChild><Link href={`/acoes/${id}`} onClick={onClose}><ArrowUpRight />Abrir ação completa</Link></Button>
        ) : null}
        <Button size="sm" onClick={() => panels.openForm({ key: resourceKey, id, initial: rec })}><Pencil />Editar</Button>
        {r.actionOrigin && <Button size="sm" variant="soft" onClick={() => panels.createActionFrom(resourceKey, rec)}><Plus />Criar ação</Button>}
        {r.softDelete && <Button size="sm" variant="danger-ghost" className="ml-auto" onClick={remove}><Trash2 />Excluir</Button>}
      </div>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 px-6 py-5 sm:grid-cols-2">
        {resourceKey === "actions" && <DetailItem label="Código"><span className="font-mono text-[13px]">{String(rec.code)}</span></DetailItem>}
        {r.fields.map((f) => (
          <DetailItem key={f.name} label={f.label} wide={f.wide || f.type === "textarea" || f.type === "checklist"}>
            {f.type === "checklist" ? <ChecklistView items={(rec[f.name] as ChecklistItemView[]) ?? []} /> : <FieldValue field={f} name={f.name} value={rec[f.name]} row={rec} statusField={r.statusField === f.name} />}
          </DetailItem>
        ))}
        {"deviations_count" in rec && <DetailItem label="Desvios (calculado)"><FieldValue name="deviations_count" value={rec.deviations_count} row={rec} /></DetailItem>}
      </dl>
      {r.evidenceFk && (
        <div className="px-6 py-5">
          <EvidencePanel fk={r.evidenceFk as EvidenceFk} recordId={id} items={data.evidence} onChanged={bump}
            onAdd={() => panels.openEvidenceUpload({ links: [{ fk: r.evidenceFk as EvidenceFk, id }], presetFrontId: frontId, presetThemeId: themeId, presetDate: dateField ? (rec[dateField] as string) : undefined })} />
        </div>
      )}
      {r.actionOrigin && (
        <div className="px-6 py-5">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold"><ListChecks className="size-4 text-brand" />Ações vinculadas <span className="font-normal text-ink-muted">({data.actions.length})</span></h3>
          {data.actions.length === 0 ? <p className="text-[13px] text-ink-muted">Nenhuma ação aberta a partir deste registro.</p> : (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {data.actions.map((a) => {
                const d = actionDeadline(a, todayISO());
                return (
                  <li key={a.id}>
                    <Link href={`/acoes/${a.id}`} onClick={onClose} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-muted">
                      <span className="font-mono text-xs text-ink-muted">{a.code}</span>
                      <span className="flex-1 truncate">{a.title}</span>
                      <span className="text-xs text-ink-muted">{formatDateBR(a.due_date)}</span>
                      <Badge tone={toneOf(ACTION_EFFECTIVE_STATUS, d.effectiveStatus)} dot>{labelOf(ACTION_EFFECTIVE_STATUS, d.effectiveStatus)}</Badge>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      <div className="px-6 py-5">
        <h3 className="mb-3 text-sm font-semibold">Histórico de alterações</h3>
        <HistoryTimeline entries={data.history} resource={r} />
      </div>
    </div>
  );
}

function DetailItem({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <dt className="text-xs font-medium text-ink-muted">{label}</dt>
      <dd className="mt-0.5 text-sm text-ink">{children}</dd>
    </div>
  );
}

interface ChecklistItemView { item: string; conforme: boolean | null; observacao?: string | null }
function ChecklistView({ items }: { items: ChecklistItemView[] }) {
  if (!items.length) return <span className="text-ink-subtle">Nenhum item registrado</span>;
  return (
    <ul className="divide-y divide-line rounded-lg border border-line">
      {items.map((i, k) => (
        <li key={k} className="flex items-center gap-3 px-3 py-1.5 text-[13px]">
          <span className="flex-1">{i.item}{i.observacao ? <span className="text-ink-muted"> — {i.observacao}</span> : null}</span>
          {i.conforme === true && <Badge tone="success">Conforme</Badge>}
          {i.conforme === false && <Badge tone="danger">Não conforme</Badge>}
          {i.conforme === null && <Badge>Não avaliado</Badge>}
        </li>
      ))}
    </ul>
  );
}
