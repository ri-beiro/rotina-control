"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, CalendarPlus, Copy, GitCompareArrows, Paperclip, ListChecks, Sparkles, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, FrontBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input, Textarea, Select, Label, Checkbox } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { usePanels } from "@/components/app/panels";
import { EvidencePanel, type EvidenceItem } from "@/components/app/evidence";
import { HistoryTimeline, type HistoryEntry } from "@/components/app/history-timeline";
import { copyPlanningAction, createWeekAction, trackingDetailAction, updateTrackingAction } from "@/app/actions/weekly";
import type { WeeklyRow } from "@/lib/server/weekly";
import { addDays, formatDateBR, formatWeekRange, isoWeek } from "@/lib/domain/dates";
import { weeklyPercent, actionDeadline } from "@/lib/domain/rules";
import { WEEKLY_STATUS, FRONTS, labelOf, toneOf, formatNumber, formatPercent, ACTION_EFFECTIVE_STATUS } from "@/lib/domain/labels";
import { parseDecimalBR } from "@/lib/resources/schema";
import { cn } from "@/lib/utils";

type Auto = Record<number, { value: number | null; text: string }>;

export function WeeklyView({ week, currentWeek, today, exists, rows, auto, weeks, compare, compareRows, openId }: {
  week: string; currentWeek: string; today: string; exists: boolean; rows: WeeklyRow[]; auto: Auto;
  weeks: { id: string; week_start: string; filled: number }[]; compare: string | null; compareRows: WeeklyRow[]; openId: string | null;
}) {
  const router = useRouter();
  const [editing, setEditing] = React.useState<string | null>(openId);
  const [copyOpen, setCopyOpen] = React.useState(false);
  const [front, setFront] = React.useState<string>("");
  const [busy, setBusy] = React.useState(false);
  const go = (w: string, extra = "") => router.push(`/semanal?semana=${w}${extra}`);
  const wk = isoWeek(week);
  const visible = rows.filter((r) => !front || r.front_code === front);
  const editingRow = rows.find((r) => r.id === editing) ?? null;

  const create = async () => {
    setBusy(true);
    const r = await createWeekAction(week);
    setBusy(false);
    if (!r.ok) return toast.error(r.error);
    toast.success("Semana criada com os temas ativos.");
    router.refresh();
  };

  const statusCounts = Object.fromEntries(WEEKLY_STATUS.map((s) => [s.value, visible.filter((r) => r.status === s.value).length]));
  const noStatus = visible.filter((r) => !r.status).length;

  return (
    <div className="space-y-5">
      <Card className="flex flex-wrap items-center gap-4 p-4">
        <div className="flex items-center gap-1">
          <Button variant="secondary" size="icon" onClick={() => go(addDays(week, -7))} aria-label="Semana anterior"><ChevronLeft /></Button>
          <Select aria-label="Semana" className="w-60" value={week} onChange={(e) => go(e.target.value)}>
            {!weeks.some((w) => w.week_start === week) && <option value={week}>{formatWeekRange(week)} (não criada)</option>}
            {weeks.map((w) => <option key={w.id} value={w.week_start}>{formatWeekRange(w.week_start)}</option>)}
          </Select>
          <Button variant="secondary" size="icon" onClick={() => go(addDays(week, 7))} aria-label="Próxima semana"><ChevronRight /></Button>
          {week !== currentWeek && <Button variant="ghost" size="sm" onClick={() => router.push("/semanal")}>Semana atual</Button>}
        </div>
        <div>
          <p className="font-semibold">Semana {wk.week}/{wk.year}</p>
          <p className="text-xs text-ink-muted">Semana de referência: {formatDateBR(week)}</p>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <Select aria-label="Filtrar por frente" className="w-44" value={front} onChange={(e) => setFront(e.target.value)}>
            <option value="">Todas as frentes</option>
            {FRONTS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </Select>
          <Select aria-label="Comparar com" className="w-56" value={compare ?? ""} onChange={(e) => go(week, e.target.value ? `&comparar=${e.target.value}` : "")}>
            <option value="">Comparar com…</option>
            {weeks.filter((w) => w.week_start !== week).map((w) => <option key={w.id} value={w.week_start}>{formatWeekRange(w.week_start)}</option>)}
          </Select>
          {exists && <Button variant="secondary" onClick={() => setCopyOpen(true)}><Copy />Duplicar planejamento</Button>}
        </div>
      </Card>

      {!exists ? (
        <Card>
          <EmptyState icon={CalendarPlus} title={`A semana de ${formatWeekRange(week)} ainda não foi criada`}
            description="Ao criar, os 23 temas são carregados sem resultados. Você pode depois duplicar o planejamento de outra semana."
            action={<Button onClick={create} loading={busy}><CalendarPlus />Criar semana</Button>} />
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 text-xs">
            {WEEKLY_STATUS.map((s) => <Badge key={s.value} tone={s.tone} dot>{s.label}: {statusCounts[s.value]}</Badge>)}
            <Badge>Sem status: {noStatus}</Badge>
          </div>
          {FRONTS.filter((f) => !front || f.value === front).map((f) => (
            <FrontTable key={f.value} front={f.value} label={f.label} rows={visible.filter((r) => r.front_code === f.value)} auto={auto}
              compareRows={compareRows} compare={compare} onOpen={setEditing} />
          ))}
        </>
      )}

      <Dialog open={!!editingRow} onOpenChange={(o) => !o && setEditing(null)}>
        {editingRow && (
          <DialogContent side="right" title={`${editingRow.theme_number}. ${editingRow.theme_name}`} description={`Semana de ${formatWeekRange(week)} · ${labelOf(FRONTS, editingRow.front_code)}`}>
            <TrackingEditor row={editingRow} auto={auto[editingRow.theme_number]} today={today} onSaved={() => router.refresh()} />
          </DialogContent>
        )}
      </Dialog>
      <CopyDialog open={copyOpen} onClose={() => setCopyOpen(false)} week={week} weeks={weeks} />
    </div>
  );
}

function pctOf(r: WeeklyRow) {
  return weeklyPercent({ measure_type: r.measure_type, planned: r.planned, actual: r.actual, manual_percent: r.manual_percent });
}

function FrontTable({ front, label, rows, auto, compareRows, compare, onOpen }: {
  front: string; label: string; rows: WeeklyRow[]; auto: Auto; compareRows: WeeklyRow[]; compare: string | null; onOpen: (id: string) => void;
}) {
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-2 border-b border-line px-5 py-3">
        <FrontBadge code={front} />
        <span className="text-xs text-ink-muted">· {rows.length} temas</span>
        <span className="sr-only">{label}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[960px] text-sm">
          <thead className="bg-muted/70 text-left text-xs text-ink-muted">
            <tr>
              <th className="w-[26%] px-4 py-2 font-medium">Tema</th>
              <th className="px-3 py-2 font-medium">Informação esperada</th>
              <th className="px-3 py-2 text-right font-medium">Previsto</th>
              <th className="px-3 py-2 text-right font-medium">Realizado</th>
              <th className="px-3 py-2 text-right font-medium">% atingido</th>
              {compare && <th className="px-3 py-2 text-right font-medium">% comparada</th>}
              <th className="px-3 py-2 font-medium">Apurado nos módulos</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium"><span className="sr-only">Vínculos</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => {
              const p = pctOf(r);
              const cmp = compareRows.find((c) => c.theme_id === r.theme_id);
              const cp = cmp ? pctOf(cmp) : null;
              const a = auto[r.theme_number];
              return (
                <tr key={r.id} tabIndex={0} onClick={() => onOpen(r.id)} onKeyDown={(e) => e.key === "Enter" && onOpen(r.id)} className="cursor-pointer align-top hover:bg-brand-50/50 focus:bg-brand-50/60 focus:outline-none">
                  <td className="px-4 py-2.5">
                    <span className="mr-1.5 text-xs font-semibold text-ink-subtle tabular">{r.theme_number}</span>
                    <span className="font-medium">{r.theme_name}</span>
                    {r.measure_type === "qualitativo" && <span className="ml-1.5 text-[11px] text-ink-muted">(qualitativo)</span>}
                    {(r.highlights || r.deviations) && <p className="mt-0.5 line-clamp-1 text-xs text-ink-muted">{r.deviations ? `Desvio: ${r.deviations}` : r.highlights}</p>}
                  </td>
                  <td className="max-w-56 px-3 py-2.5 text-[13px] text-ink-muted"><span className="line-clamp-2">{r.expected_info ?? "—"}</span></td>
                  <td className="px-3 py-2.5 text-right tabular">{r.planned != null ? formatNumber(r.planned, 2) : r.planned_text ?? <span className="text-ink-subtle">—</span>}</td>
                  <td className="px-3 py-2.5 text-right tabular">{r.actual != null ? formatNumber(r.actual, 2) : r.actual_text ?? <span className="text-ink-subtle">—</span>}</td>
                  <td className="px-3 py-2.5 text-right">
                    {p.value == null ? <span className="text-ink-subtle" title={p.reason}>—</span> : (
                      <span className={cn("font-semibold tabular", p.value >= 100 ? "text-success" : p.value >= 80 ? "text-ink" : "text-warning")}>
                        {formatPercent(p.value)}{p.source === "manual" && <span className="ml-0.5 text-[10px] font-normal text-ink-muted">man.</span>}
                      </span>
                    )}
                  </td>
                  {compare && <td className="px-3 py-2.5 text-right tabular text-ink-muted">{cp?.value == null ? "—" : formatPercent(cp.value)}</td>}
                  <td className="px-3 py-2.5 text-xs text-ink-muted">{a ? a.text : "Sem apuração automática"}</td>
                  <td className="px-3 py-2.5">{r.status ? <Badge tone={toneOf(WEEKLY_STATUS, r.status)} dot>{labelOf(WEEKLY_STATUS, r.status)}</Badge> : <span className="text-xs text-ink-subtle">Sem status</span>}</td>
                  <td className="px-3 py-2.5 text-xs text-ink-muted">
                    <span className="flex gap-2">
                      {Number(r.evidence_count) > 0 && <span className="flex items-center gap-0.5"><Paperclip className="size-3.5" />{r.evidence_count}</span>}
                      {Number(r.open_action_count) > 0 && <span className="flex items-center gap-0.5 text-brand"><ListChecks className="size-3.5" />{r.open_action_count}</span>}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

interface TrackingDetail {
  evidence: EvidenceItem[];
  actions: { id: string; code: string; title: string; status: "aberta" | "em_andamento" | "concluida"; due_date: string | null; owner_name: string | null }[];
  history: HistoryEntry[];
  previous: { week_start: string; planned: number | null; actual: number | null; manual_percent: number | null; status: string | null; planned_text: string | null; actual_text: string | null }[];
}

const FIELD_LABELS: Record<string, string> = {
  expected_info: "Informação esperada", planned: "Previsto", planned_text: "Previsto (texto)", actual: "Realizado", actual_text: "Realizado (texto)",
  manual_percent: "% manual", status: "Status", highlights: "Destaques", deviations: "Desvios", pending_notes: "Ações e pendências",
};

function TrackingEditor({ row, auto, today, onSaved }: { row: WeeklyRow; auto?: { value: number | null; text: string }; today: string; onSaved: () => void }) {
  const panels = usePanels();
  const toStr = (v: number | null) => (v == null ? "" : String(v).replace(".", ","));
  const [v, setV] = React.useState({
    expected_info: row.expected_info ?? "", planned: toStr(row.planned), planned_text: row.planned_text ?? "", actual: toStr(row.actual),
    actual_text: row.actual_text ?? "", manual_percent: toStr(row.manual_percent), status: row.status ?? "",
    highlights: row.highlights ?? "", deviations: row.deviations ?? "", pending_notes: row.pending_notes ?? "",
  });
  const [errors, setErrors] = React.useState<Record<string, string[]>>({});
  const [busy, setBusy] = React.useState(false);
  const [detail, setDetail] = React.useState<TrackingDetail | null>(null);
  const load = React.useCallback(() => trackingDetailAction(row.id).then((r) => r.ok && setDetail(r.data as TrackingDetail)), [row.id]);
  React.useEffect(() => { load(); }, [load]);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  const n = (s: string) => { const x = parseDecimalBR(s); return x == null || Number.isNaN(x) ? null : x; };
  const preview = weeklyPercent({ measure_type: row.measure_type, planned: n(v.planned), actual: n(v.actual), manual_percent: n(v.manual_percent) });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = await updateTrackingAction(row.id, v);
    setBusy(false);
    if (!r.ok) { setErrors(r.fieldErrors ?? {}); return toast.error(r.error); }
    setErrors({});
    toast.success("Tema atualizado.");
    onSaved();
    load();
  };

  const field = (k: keyof typeof v, label: string, el: React.ReactNode, wide = false) => (
    <div className={cn("flex flex-col gap-1.5", wide && "sm:col-span-2")}>
      <Label htmlFor={`wt-${k}`}>{label}</Label>
      {el}
      {errors[k] && <p className="text-xs text-danger" role="alert">{errors[k][0]}</p>}
    </div>
  );

  return (
    <div className="divide-y divide-line">
      <form onSubmit={save}>
        <div className="grid gap-4 px-6 py-5 sm:grid-cols-2">
          {auto && (
            <div className="flex items-start gap-3 rounded-lg border border-brand-100 bg-brand-50 p-3 sm:col-span-2">
              <Sparkles className="mt-0.5 size-4 shrink-0 text-brand" />
              <div className="flex-1 text-[13px]">
                <p className="font-medium text-ink">Apurado automaticamente nos módulos</p>
                <p className="text-ink-muted">{auto.text}. O realizado só muda se você aplicar.</p>
              </div>
              {auto.value != null && row.measure_type === "quantitativo" && (
                <Button type="button" size="sm" variant="secondary" onClick={() => setV((s) => ({ ...s, actual: String(auto.value) }))}>Usar como realizado</Button>
              )}
            </div>
          )}
          {field("expected_info", "Informação esperada", <Textarea id="wt-expected_info" rows={2} value={v.expected_info} onChange={set("expected_info")} />, true)}
          {row.measure_type === "quantitativo" ? (
            <>
              {field("planned", "Previsto (quantidade)", <Input id="wt-planned" inputMode="decimal" value={v.planned} onChange={set("planned")} />)}
              {field("actual", "Realizado (quantidade)", <Input id="wt-actual" inputMode="decimal" value={v.actual} onChange={set("actual")} />)}
            </>
          ) : (
            <>
              {field("planned_text", "Previsto", <Input id="wt-planned_text" value={v.planned_text} onChange={set("planned_text")} />)}
              {field("actual_text", "Realizado", <Input id="wt-actual_text" value={v.actual_text} onChange={set("actual_text")} />)}
            </>
          )}
          {field("manual_percent", row.measure_type === "qualitativo" ? "Percentual atingido (manual)" : "Percentual manual (opcional, usado se não houver cálculo)",
            <Input id="wt-manual_percent" inputMode="decimal" value={v.manual_percent} onChange={set("manual_percent")} placeholder="0–100" />)}
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">Percentual atingido</span>
            <p className="flex h-9 items-center text-lg font-semibold tabular">{preview.value == null ? "—" : formatPercent(preview.value)}
              <span className="ml-2 text-xs font-normal text-ink-muted">{preview.source === "calculado" ? "realizado ÷ previsto × 100" : preview.source === "manual" ? "informado manualmente" : preview.reason}</span>
            </p>
          </div>
          {field("status", "Status", (
            <Select id="wt-status" value={v.status} onChange={set("status")}>
              <option value="">Sem status</option>
              {WEEKLY_STATUS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </Select>
          ))}
          <div />
          {field("highlights", "Destaques", <Textarea id="wt-highlights" rows={2} value={v.highlights} onChange={set("highlights")} />, true)}
          {field("deviations", "Desvios", <Textarea id="wt-deviations" rows={2} value={v.deviations} onChange={set("deviations")} />, true)}
          {field("pending_notes", "Ações e pendências", <Textarea id="wt-pending_notes" rows={2} value={v.pending_notes} onChange={set("pending_notes")} />, true)}
        </div>
        <DialogFooter><Button type="submit" loading={busy}>Salvar tema</Button></DialogFooter>
      </form>

      {!detail ? <div className="space-y-2 p-6"><Skeleton className="h-24" /><Skeleton className="h-24" /></div> : (
        <>
          <div className="px-6 py-5">
            <EvidencePanel fk="weekly_tracking_id" recordId={row.id} items={detail.evidence} onChanged={load}
              onAdd={() => panels.openEvidenceUpload({ links: [{ fk: "weekly_tracking_id", id: row.id }], presetFrontId: row.front_id, presetThemeId: row.theme_id, onDone: load })} />
            <p className="mt-2 text-xs text-ink-muted">Evidências deste tema entram automaticamente na apresentação da semana.</p>
          </div>
          <div className="px-6 py-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold">Ações vinculadas ao tema ({detail.actions.length})</h3>
              <Button size="sm" variant="soft" onClick={() => panels.openForm({
                key: "actions", title: `Nova ação · tema ${row.theme_number}`,
                preset: { origin: "tema_semanal", front_id: row.front_id, theme_id: row.theme_id, title: "", description: row.deviations ?? "" },
                origin: { fk: "origin_weekly_tracking_id", id: row.id }, onSaved: () => { load(); onSaved(); },
              })}><Plus />Criar ação</Button>
            </div>
            {detail.actions.length === 0 ? <p className="text-[13px] text-ink-muted">Nenhuma ação vinculada.</p> : (
              <ul className="divide-y divide-line rounded-lg border border-line">
                {detail.actions.map((a) => {
                  const d = actionDeadline(a, today);
                  return (
                    <li key={a.id}><Link href={`/acoes/${a.id}`} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-muted">
                      <span className="font-mono text-xs text-ink-muted">{a.code}</span><span className="flex-1 truncate">{a.title}</span>
                      <Badge tone={toneOf(ACTION_EFFECTIVE_STATUS, d.effectiveStatus)} dot>{labelOf(ACTION_EFFECTIVE_STATUS, d.effectiveStatus)}</Badge>
                    </Link></li>
                  );
                })}
              </ul>
            )}
          </div>
          {detail.previous.length > 0 && (
            <div className="px-6 py-5">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold"><GitCompareArrows className="size-4 text-brand" />Semanas anteriores</h3>
              <table className="w-full text-[13px]">
                <thead className="text-xs text-ink-muted"><tr><th className="py-1 text-left font-medium">Semana</th><th className="text-right font-medium">Previsto</th><th className="text-right font-medium">Realizado</th><th className="text-right font-medium">%</th><th className="pl-3 text-left font-medium">Status</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {detail.previous.map((p) => {
                    const pp = weeklyPercent({ measure_type: row.measure_type, planned: p.planned, actual: p.actual, manual_percent: p.manual_percent });
                    return (
                      <tr key={p.week_start}>
                        <td className="py-1.5">{formatDateBR(p.week_start)}</td>
                        <td className="text-right tabular">{p.planned ?? p.planned_text ?? "—"}</td>
                        <td className="text-right tabular">{p.actual ?? p.actual_text ?? "—"}</td>
                        <td className="text-right tabular">{pp.value == null ? "—" : formatPercent(pp.value)}</td>
                        <td className="pl-3">{p.status ? labelOf(WEEKLY_STATUS, p.status) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="px-6 py-5">
            <h3 className="mb-3 text-sm font-semibold">Histórico de atualizações</h3>
            <HistoryTimeline entries={detail.history} resource={{ fields: Object.entries(FIELD_LABELS).map(([name, label]) => ({ name, label, type: "text" })) } as never} />
          </div>
        </>
      )}
    </div>
  );
}

function CopyDialog({ open, onClose, week, weeks }: { open: boolean; onClose: () => void; week: string; weeks: { week_start: string }[] }) {
  const router = useRouter();
  const [target, setTarget] = React.useState(addDays(week, 7));
  const [overwrite, setOverwrite] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm" title="Duplicar planejamento" description={`Origem: semana de ${formatWeekRange(week)}`}>
        <form onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const r = await copyPlanningAction(week, target, overwrite);
          setBusy(false);
          if (!r.ok) return toast.error(r.error);
          toast.success(`Planejamento copiado para ${r.data.updated} tema(s).`);
          onClose();
          router.push(`/semanal?semana=${target}`);
        }}>
          <div className="space-y-4 px-6 py-5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cp-target">Semana de destino (segunda-feira)</Label>
              <Input id="cp-target" type="date" value={target} onChange={(e) => setTarget(e.target.value)} step={7} required />
              {weeks.some((w) => w.week_start === target) && <p className="text-xs text-ink-muted">Semana já existe: só campos de planejamento vazios serão preenchidos{overwrite ? " (ou sobrescritos)" : ""}.</p>}
            </div>
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />Sobrescrever planejamento já preenchido no destino</label>
            <p className="rounded-lg bg-muted p-3 text-xs text-ink-muted">São copiados apenas <strong>informação esperada</strong> e <strong>previsto</strong>. Realizado, percentuais, status, destaques, desvios e evidências nunca são copiados.</p>
          </div>
          <DialogFooter><Button type="button" variant="secondary" onClick={onClose}><X />Cancelar</Button><Button type="submit" loading={busy}><Copy />Duplicar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
