"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileSpreadsheet, Upload, Check, AlertTriangle, RotateCcw, Download, X, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Checkbox, Input, Label, Select } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty";
import { PageHeader } from "@/components/app/page-header";
import { useConfirm } from "@/components/app/confirm";
import { useUrlState } from "@/components/app/url-state";
import { putTo } from "@/lib/client/upload";
import { analyzeImportAction, prepareImportUploadAction, cancelImportAction, confirmImportAction, importRowsAction, suggestMappingAction, undoImportAction, updateSheetPlanAction } from "@/app/actions/import";
import { formatDateBR, formatDateTimeBR } from "@/lib/domain/dates";
import type { Tone } from "@/lib/domain/labels";
import { cn } from "@/lib/utils";

interface TargetInfo { key: string; label: string; description: string; fields: { key: string; label: string; required: boolean; computed: boolean }[] }
interface SheetPlan {
  name: string; state: string; headerRow: number | null; headers: { col: number; text: string }[];
  stats: { filled: number; empty: number; formulas: number; formulaErrors: number; dates: number; placeholder: number };
  validations: { range: string; type: string; source: string }[]; preamble: string[];
  target: string; mapping: Record<string, string>; params: { week_ref?: string | null }; optionMap?: Record<string, string>;
  counts?: Record<string, number>; unmatchedHeaders?: string[];
}
interface Run {
  run: { id: string; file_name: string; file_size: number; status: string; created_at: string; confirmed_at: string | null; undone_at: string | null; cancelled_at: string | null;
    analysis: { sheets: SheetPlan[]; fileName: string; previousImport?: { id: string; at: string } | null }; summary: Record<string, unknown> | null };
  counts: { sheet: string; outcome: string; n: number }[];
}
interface RunListItem { id: string; file_name: string; status: string; created_at: string; summary: Record<string, unknown> | null }

const STATUS: Record<string, { label: string; tone: Tone }> = {
  analisado: { label: "Em revisão", tone: "info" }, confirmado: { label: "Importada", tone: "success" }, cancelado: { label: "Cancelada", tone: "neutral" },
  desfeito: { label: "Desfeita", tone: "warning" }, erro: { label: "Erro", tone: "danger" },
};
const OUTCOME: Record<string, { label: string; tone: Tone }> = {
  valido: { label: "Válido", tone: "info" }, importado: { label: "Importado", tone: "success" }, atualizado: { label: "Atualizado", tone: "success" },
  duplicado: { label: "Duplicado", tone: "warning" }, erro: { label: "Erro", tone: "danger" }, ignorado: { label: "Ignorado", tone: "neutral" },
};
const STEPS = ["Arquivo", "Análise", "Pré-visualização", "Revisão", "Confirmação", "Resultado"];
const fmtKB = (n: number) => `${Math.max(1, Math.round(n / 1024))} KB`;

export function ImportView({ runs, current, targets, optionTargets }: { runs: RunListItem[]; current: Run | null; targets: TargetInfo[]; optionTargets: Record<string, string> }) {
  const { set, get } = useUrlState();
  if (!current) return <UploadStep runs={runs} onOpen={(id) => set({ execucao: id, etapa: "2" })} />;
  const done = ["confirmado", "desfeito"].includes(current.run.status);
  const step = done ? 6 : Math.min(5, Math.max(2, Number(get("etapa") ?? 2)));
  return (
    <div>
      <PageHeader title="Importação de dados" description={<>Arquivo <b className="text-ink">{current.run.file_name}</b> · {fmtKB(current.run.file_size)} · enviado em {formatDateTimeBR(current.run.created_at)}</>}
        actions={<Button variant="secondary" onClick={() => set({ execucao: null, etapa: null })}>Nova importação</Button>} />
      <ol className="mb-5 flex flex-wrap items-center gap-1.5 text-[13px]" aria-label="Etapas">
        {STEPS.map((s, i) => {
          const n = i + 1;
          const reachable = !done && n >= 2 && n <= 5;
          return (
            <li key={s} className="flex items-center gap-1.5">
              <button type="button" disabled={!reachable} onClick={() => set({ etapa: String(n) })} aria-current={n === step ? "step" : undefined}
                className={cn("flex items-center gap-1.5 rounded-full px-3 py-1.5 font-medium", n === step ? "bg-brand text-white" : n < step || done ? "bg-brand-50 text-brand" : "bg-muted text-ink-muted", reachable && "cursor-pointer")}>
                {n < step || (done && n < 6) ? <Check className="size-3.5" /> : <span className="tabular">{n}</span>} {s}
              </button>
              {n < 6 && <ChevronRight className="size-3.5 text-ink-subtle" aria-hidden />}
            </li>
          );
        })}
      </ol>
      {current.run.status === "cancelado" && <Notice tone="neutral">Esta importação foi cancelada em {formatDateTimeBR(current.run.cancelled_at)}. Nenhum dado foi gravado.</Notice>}
      {current.run.analysis.previousImport && current.run.status === "analisado" && (
        <Notice tone="warning">Este mesmo arquivo já foi importado em {formatDateTimeBR(current.run.analysis.previousImport.at)}. Registros existentes serão identificados como duplicados.</Notice>
      )}
      {step === 2 && <AnalysisStep run={current} targets={targets} onNext={() => set({ etapa: "3" })} />}
      {step === 3 && <PreviewStep run={current} targets={targets} onNext={() => set({ etapa: "4" })} />}
      {step === 4 && <ReviewStep run={current} targets={targets} optionTargets={optionTargets} onNext={() => set({ etapa: "5" })} />}
      {step === 5 && <ConfirmStep run={current} />}
      {step === 6 && <ResultStep run={current} />}
    </div>
  );
}

function Notice({ tone, children }: { tone: "warning" | "neutral" | "danger"; children: React.ReactNode }) {
  return <div className={cn("mb-4 flex items-start gap-2 rounded-lg border px-4 py-2.5 text-sm", tone === "warning" ? "border-amber-200 bg-warning-bg text-warning" : tone === "danger" ? "border-red-200 bg-danger-bg text-danger" : "border-line bg-muted text-ink-muted")}>
    <AlertTriangle className="mt-0.5 size-4 shrink-0" />{children}</div>;
}

// ----------------------------------------------------------- etapa 1
function UploadStep({ runs, onOpen }: { runs: RunListItem[]; onOpen: (id: string) => void }) {
  const [file, setFile] = React.useState<File | null>(null);
  const [busy, setBusy] = React.useState(false);
  const router = useRouter();
  const send = async () => {
    if (!file) return;
    setBusy(true);
    const prep = await prepareImportUploadAction({ fileName: file.name, size: file.size });
    if (!prep.ok) {
      setBusy(false);
      return toast.error(prep.error);
    }
    try {
      await putTo(prep.data.target, file, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    } catch (e) {
      setBusy(false);
      return toast.error((e as Error).message);
    }
    const r = await analyzeImportAction({ runId: prep.data.runId, fileName: file.name });
    setBusy(false);
    if (!r.ok) return toast.error(r.error);
    toast.success("Planilha analisada. Revise antes de importar.");
    onOpen(r.data.id);
    router.refresh();
  };
  return (
    <div>
      <PageHeader title="Importação de dados" description="Importe a planilha original em etapas: análise, pré-visualização, revisão e confirmação explícita. Nada é gravado antes da confirmação." />
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="1. Selecionar arquivo" description="Arquivo .xlsx de até 25 MB. Todas as abas são analisadas." />
          <CardBody className="space-y-4">
            <label className={cn("flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-10 text-center transition", file ? "border-brand bg-brand-50" : "border-line-strong hover:border-brand-200")}>
              <FileSpreadsheet className="size-8 text-brand" aria-hidden />
              <span className="text-sm font-medium text-ink">{file ? file.name : "Clique para escolher a planilha"}</span>
              <span className="text-xs text-ink-muted">{file ? fmtKB(file.size) : "Formato Excel (.xlsx)"}</span>
              <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" aria-label="Arquivo da planilha"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <ul className="space-y-1 text-xs text-ink-muted">
              <li>• Linhas vazias, fórmulas e espaços reservados não são importados como registros.</li>
              <li>• Erros de fórmula não viram números; valores vazios não viram zero.</li>
              <li>• Dados existentes não são sobrescritos; duplicidades são identificadas.</li>
              <li>• A importação pode ser desfeita depois de confirmada.</li>
            </ul>
            <Button className="w-full" onClick={send} disabled={!file} loading={busy}><Upload className="size-4" /> Analisar planilha</Button>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Histórico de importações" />
          {runs.length === 0 ? <EmptyState icon={FileSpreadsheet} title="Nenhuma importação realizada" description="As importações ficam registradas aqui, com resultado e opção de desfazer." /> : (
            <ul className="divide-y divide-line">
              {runs.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => onOpen(r.id)} className="flex w-full cursor-pointer items-center gap-3 px-5 py-3 text-left hover:bg-muted/50">
                    <FileSpreadsheet className="size-4 text-ink-muted" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-ink">{r.file_name}</span>
                      <span className="text-xs text-ink-muted">{formatDateTimeBR(r.created_at)}{r.summary ? ` · ${Number(r.summary.importados ?? 0)} importado(s), ${Number(r.summary.atualizados ?? 0)} atualizado(s)` : ""}</span>
                    </span>
                    <Badge tone={STATUS[r.status]?.tone}>{STATUS[r.status]?.label ?? r.status}</Badge>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

// ----------------------------------------------------------- etapa 2
function AnalysisStep({ run, targets, onNext }: { run: Run; targets: TargetInfo[]; onNext: () => void }) {
  const sheets = run.run.analysis.sheets;
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-muted">{sheets.length} aba(s) encontrada(s). Abaixo, o que foi lido em cada uma e o destino sugerido.</p>
      <div className="grid gap-4 lg:grid-cols-2">
        {sheets.map((s) => (
          <Card key={s.name}>
            <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-3">
              <div><h3 className="font-semibold text-ink">{s.name}</h3><p className="text-xs text-ink-muted">Cabeçalho na linha {s.headerRow ?? "—"}{s.state !== "visible" ? " · aba oculta" : ""}</p></div>
              <Badge tone={s.target === "nenhum" ? "neutral" : "brand"}>{targets.find((t) => t.key === s.target)?.label}</Badge>
            </div>
            <div className="space-y-3 px-5 py-3 text-[13px]">
              <dl className="grid grid-cols-3 gap-2">
                <Stat label="Linhas preenchidas" value={s.stats.filled} />
                <Stat label="Linhas vazias" value={s.stats.empty} />
                <Stat label="Só fórmulas / reservadas" value={s.stats.placeholder} />
                <Stat label="Fórmulas" value={s.stats.formulas} />
                <Stat label="Erros de fórmula" value={s.stats.formulaErrors} danger={s.stats.formulaErrors > 0} />
                <Stat label="Datas" value={s.stats.dates} />
              </dl>
              <div><p className="mb-1 text-xs font-medium text-ink-muted">Cabeçalhos</p>
                <div className="flex flex-wrap gap-1">{s.headers.length ? s.headers.map((h) => <span key={h.col} className="rounded bg-muted px-1.5 py-0.5 text-xs">{h.text}</span>) : <span className="text-xs text-ink-muted">Nenhum cabeçalho identificado.</span>}</div>
              </div>
              {s.preamble.length > 0 && <p className="text-xs text-ink-muted">Acima do cabeçalho: {s.preamble.join(" · ")}</p>}
              {s.params.week_ref !== undefined && <p className="text-xs"><b>Semana de referência:</b> {s.params.week_ref ? formatDateBR(s.params.week_ref) : "não identificada (defina na revisão)"}</p>}
              {s.validations.length > 0 && <p className="text-xs text-ink-muted">Listas suspensas: {s.validations.map((v) => `${v.range} ← ${v.source}`).join("; ")}</p>}
            </div>
          </Card>
        ))}
      </div>
      <div className="flex justify-end"><Button onClick={onNext}>Ver pré-visualização <ChevronRight className="size-4" /></Button></div>
    </div>
  );
}
function Stat({ label, value, danger }: { label: string; value: number; danger?: boolean }) {
  return <div className="rounded-lg bg-muted/60 px-2.5 py-1.5"><dt className="text-[11px] text-ink-muted">{label}</dt><dd className={cn("text-base font-semibold tabular", danger ? "text-danger" : "text-ink")}>{value}</dd></div>;
}

// ----------------------------------------------------------- etapa 3
function totals(run: Run) {
  const t: Record<string, number> = {};
  for (const c of run.counts) t[c.outcome] = (t[c.outcome] ?? 0) + c.n;
  return t;
}
function PreviewStep({ run, targets, onNext }: { run: Run; targets: TargetInfo[]; onNext: () => void }) {
  const t = totals(run);
  const sheets = run.run.analysis.sheets;
  const bySheet = (name: string, o: string) => run.counts.filter((c) => c.sheet === name || c.sheet === `${name} › listas`).filter((c) => c.outcome === o && !(c.sheet === name && sheets.find((s) => s.name === name)?.target === "opcoes")).reduce((a, c) => a + c.n, 0);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Registros encontrados" value={Object.values(t).reduce((a, b) => a + b, 0)} />
        <Stat label="Válidos para importar" value={t.valido ?? 0} />
        <Stat label="Ignorados" value={t.ignorado ?? 0} />
        <Stat label="Possíveis duplicidades" value={t.duplicado ?? 0} />
        <Stat label="Erros" value={t.erro ?? 0} danger={(t.erro ?? 0) > 0} />
      </div>
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-line bg-muted/50 text-left text-xs text-ink-muted"><tr><th className="px-4 py-2">Aba</th><th className="px-3 py-2">Destino</th><th className="px-3 py-2 text-right">Válidos</th><th className="px-3 py-2 text-right">Ignorados</th><th className="px-3 py-2 text-right">Duplicados</th><th className="px-3 py-2 text-right">Erros</th><th className="px-3 py-2">Campos sem correspondência</th></tr></thead>
            <tbody className="divide-y divide-line">
              {sheets.map((s) => (
                <tr key={s.name}>
                  <td className="px-4 py-2 font-medium">{s.name}</td>
                  <td className="px-3 py-2 text-ink-muted">{targets.find((x) => x.key === s.target)?.label}</td>
                  {["valido", "ignorado", "duplicado", "erro"].map((o) => <td key={o} className={cn("px-3 py-2 text-right tabular", o === "erro" && bySheet(s.name, o) > 0 && "font-semibold text-danger")}>{bySheet(s.name, o)}</td>)}
                  <td className="px-3 py-2 text-xs text-ink-muted">{s.unmatchedHeaders?.length ? s.unmatchedHeaders.join(", ") : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="flex justify-end"><Button onClick={onNext}>Revisar mapeamentos e linhas <ChevronRight className="size-4" /></Button></div>
    </div>
  );
}

// ----------------------------------------------------------- etapa 4
function ReviewStep({ run, targets, optionTargets, onNext }: { run: Run; targets: TargetInfo[]; optionTargets: Record<string, string>; onNext: () => void }) {
  const sheets = run.run.analysis.sheets;
  const [sheetName, setSheetName] = React.useState(sheets.find((s) => s.target !== "nenhum")?.name ?? sheets[0]?.name);
  const sheet = sheets.find((s) => s.name === sheetName)!;
  const editable = run.run.status === "analisado";
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
      <Card className="h-fit p-2">
        <ul>
          {sheets.map((s) => (
            <li key={s.name}>
              <button type="button" onClick={() => setSheetName(s.name)} className={cn("flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm", s.name === sheetName ? "bg-brand-50 font-medium text-brand" : "hover:bg-muted")}>
                <span className="truncate">{s.name}</span>
                {(s.counts?.erro ?? 0) > 0 && <Badge tone="danger">{s.counts!.erro}</Badge>}
              </button>
            </li>
          ))}
        </ul>
      </Card>
      <div className="min-w-0 space-y-4">
        <SheetEditor key={sheet.name + JSON.stringify(sheet.mapping) + sheet.target + (sheet.params.week_ref ?? "")} runId={run.run.id} sheet={sheet} targets={targets} optionTargets={optionTargets} editable={editable} />
        <RowsTable runId={run.run.id} sheet={sheet.target === "opcoes" ? `${sheet.name} › listas` : sheet.name} key={sheet.name + JSON.stringify(sheet.counts)} />
        <div className="flex justify-end"><Button onClick={onNext}>Ir para confirmação <ChevronRight className="size-4" /></Button></div>
      </div>
    </div>
  );
}

function SheetEditor({ runId, sheet, targets, optionTargets, editable }: { runId: string; sheet: SheetPlan; targets: TargetInfo[]; optionTargets: Record<string, string>; editable: boolean }) {
  const router = useRouter();
  const [target, setTarget] = React.useState(sheet.target);
  const [mapping, setMapping] = React.useState<Record<string, string>>(sheet.mapping);
  const [optionMap, setOptionMap] = React.useState<Record<string, string>>(sheet.optionMap ?? {});
  const [weekRef, setWeekRef] = React.useState(sheet.params.week_ref ?? "");
  const [busy, setBusy] = React.useState(false);
  const def = targets.find((t) => t.key === target)!;
  const dirty = target !== sheet.target || JSON.stringify(mapping) !== JSON.stringify(sheet.mapping) || JSON.stringify(optionMap) !== JSON.stringify(sheet.optionMap ?? {}) || (weekRef || null) !== (sheet.params.week_ref ?? null);
  const changeTarget = async (t: string) => {
    setTarget(t);
    const r = await suggestMappingAction(runId, sheet.name, t);
    setMapping(r.ok ? r.data : {});
  };
  const apply = async () => {
    setBusy(true);
    const r = await updateSheetPlanAction(runId, { sheet: sheet.name, target, mapping, optionMap: target === "opcoes" ? optionMap : undefined, weekRef: target === "semanal" ? weekRef || null : undefined });
    setBusy(false);
    if (!r.ok) return toast.error(r.error);
    toast.success("Mapeamento aplicado e linhas reavaliadas.");
    router.refresh();
  };
  const missing = def.fields.filter((f) => f.required && !Object.values(mapping).includes(f.key));
  return (
    <Card>
      <CardHeader title={`Aba “${sheet.name}”`} description={def.description} />
      <CardBody className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label htmlFor="rv-target">Importar como</Label>
            <Select id="rv-target" value={target} disabled={!editable} onChange={(e) => changeTarget(e.target.value)}>{targets.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</Select>
          </div>
          {target === "semanal" && <div><Label htmlFor="rv-week">Semana de referência</Label><Input id="rv-week" type="date" value={weekRef} disabled={!editable} onChange={(e) => setWeekRef(e.target.value)} /></div>}
        </div>
        {def.fields.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-line">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-ink-muted"><tr><th className="px-3 py-2">Coluna da planilha</th><th className="px-3 py-2">Campo do sistema</th></tr></thead>
              <tbody className="divide-y divide-line">
                {sheet.headers.map((h) => (
                  <tr key={h.col}>
                    <td className="px-3 py-1.5">{h.text}</td>
                    <td className="px-3 py-1.5">
                      <Select aria-label={`Campo para a coluna ${h.text}`} value={mapping[String(h.col)] ?? ""} disabled={!editable}
                        onChange={(e) => { const m = { ...mapping }; if (e.target.value) m[String(h.col)] = e.target.value; else delete m[String(h.col)]; setMapping(m); }}>
                        <option value="">— Não importar —</option>
                        {def.fields.map((f) => <option key={f.key} value={f.key} disabled={Object.entries(mapping).some(([c, k]) => k === f.key && c !== String(h.col))}>{f.label}{f.required ? " *" : ""}{f.computed ? " (ignorado)" : ""}</option>)}
                      </Select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {target === "opcoes" && (
          <div className="overflow-x-auto rounded-lg border border-line">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-ink-muted"><tr><th className="px-3 py-2">Lista na planilha</th><th className="px-3 py-2">Corresponde a</th></tr></thead>
              <tbody className="divide-y divide-line">
                {sheet.headers.map((h) => (
                  <tr key={h.col}><td className="px-3 py-1.5">{h.text}</td><td className="px-3 py-1.5">
                    <Select aria-label={`Lista para ${h.text}`} value={optionMap[String(h.col)] ?? "ignorar"} disabled={!editable} onChange={(e) => setOptionMap({ ...optionMap, [String(h.col)]: e.target.value })}>
                      <option value="ignorar">— Não importar —</option>
                      {Object.entries(optionTargets).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </Select>
                  </td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {missing.length > 0 && <p className="text-xs text-warning">Campos obrigatórios sem coluna: {missing.map((f) => f.label).join(", ")}. As linhas preenchidas ficarão com erro.</p>}
        {editable && <div className="flex justify-end"><Button onClick={apply} disabled={!dirty} loading={busy}>Aplicar e reavaliar linhas</Button></div>}
      </CardBody>
    </Card>
  );
}

interface RowItem { id: string; row_number: number; outcome: string; message: string | null; display: Record<string, string> }
function RowsTable({ runId, sheet }: { runId: string; sheet: string }) {
  const [outcome, setOutcome] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [data, setData] = React.useState<{ rows: RowItem[]; total: number } | null>(null);
  React.useEffect(() => {
    let live = true;
    importRowsAction(runId, { sheet, outcome: outcome || undefined, page }).then((r) => { if (live && r.ok) setData(r.data); });
    return () => { live = false; };
  }, [runId, sheet, outcome, page]);
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
        <h3 className="text-sm font-semibold text-ink">Linhas {data ? `(${data.total})` : ""}</h3>
        <Select className="w-44" aria-label="Filtrar por resultado" value={outcome} onChange={(e) => { setOutcome(e.target.value); setPage(1); }}>
          <option value="">Todos os resultados</option>
          {Object.entries(OUTCOME).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </Select>
      </div>
      {!data ? <p className="px-5 py-6 text-sm text-ink-muted">Carregando…</p> : data.rows.length === 0 ? <p className="px-5 py-6 text-sm text-ink-muted">Nenhuma linha com este filtro.</p> : (
        <ul className="divide-y divide-line">
          {data.rows.map((r) => (
            <li key={r.id} className="flex gap-3 px-5 py-2 text-[13px]">
              <span className="w-14 shrink-0 tabular text-ink-subtle">{sheet.includes("›") ? `col. ${r.row_number}` : `linha ${r.row_number}`}</span>
              <Badge tone={OUTCOME[r.outcome]?.tone} className="h-fit shrink-0">{OUTCOME[r.outcome]?.label ?? r.outcome}</Badge>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-ink">{Object.values(r.display).filter(Boolean).join(" · ") || "—"}</span>
                {r.message && <span className={cn("block text-xs", r.outcome === "erro" ? "text-danger" : "text-ink-muted")}>{r.message}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {data && data.total > 100 && (
        <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-2 text-xs">
          <Button size="sm" variant="ghost" disabled={page === 1} onClick={() => setPage(page - 1)}>Anterior</Button>
          <span>Página {page} de {Math.ceil(data.total / 100)}</span>
          <Button size="sm" variant="ghost" disabled={page * 100 >= data.total} onClick={() => setPage(page + 1)}>Próxima</Button>
        </div>
      )}
    </Card>
  );
}

// ----------------------------------------------------------- etapa 5
function ConfirmStep({ run }: { run: Run }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [ok, setOk] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const t = totals(run);
  const editable = run.run.status === "analisado";
  const doImport = async () => {
    setBusy(true);
    const r = await confirmImportAction(run.run.id, ok);
    setBusy(false);
    if (!r.ok) return toast.error(r.error);
    toast.success(`Importação concluída: ${r.data.importados} importado(s), ${r.data.atualizados} atualizado(s).`);
    router.refresh();
  };
  const cancel = async () => {
    if (!(await confirm({ title: "Cancelar importação?", description: "Nada será gravado. A análise fica registrada no histórico.", confirmLabel: "Cancelar importação" }))) return;
    const r = await cancelImportAction(run.run.id);
    if (!r.ok) return toast.error(r.error);
    toast.success("Importação cancelada.");
    router.refresh();
  };
  return (
    <Card className="max-w-2xl">
      <CardHeader title="5. Confirmação" description="Revise o resumo. A gravação só acontece após a confirmação explícita, em uma única transação." />
      <CardBody className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Serão gravados" value={t.valido ?? 0} />
          <Stat label="Duplicados (não gravados)" value={t.duplicado ?? 0} />
          <Stat label="Ignorados" value={t.ignorado ?? 0} />
          <Stat label="Com erro (não gravados)" value={t.erro ?? 0} danger={(t.erro ?? 0) > 0} />
        </div>
        {(t.erro ?? 0) > 0 && <Notice tone="warning">Linhas com erro não serão importadas. <a className="font-medium underline" href={`/api/importacao/${run.run.id}/erros`}>Baixar relatório de erros (CSV)</a></Notice>}
        {!(t.valido ?? 0) && <Notice tone="neutral">Não há registros novos para gravar. Se a planilha só contém a estrutura, o sistema já está configurado com ela.</Notice>}
        {editable ? (
          <>
            <label className="flex items-start gap-2 text-sm"><Checkbox checked={ok} onChange={(e) => setOk(e.target.checked)} className="mt-0.5" /> Confirmo que revisei a pré-visualização e quero importar os {t.valido ?? 0} registro(s) válido(s). Dados existentes não serão sobrescritos.</label>
            <div className="flex justify-between gap-2">
              <Button variant="danger-ghost" onClick={cancel}><X className="size-4" /> Cancelar importação</Button>
              <Button onClick={doImport} disabled={!ok || !(t.valido ?? 0)} loading={busy}><Check className="size-4" /> Confirmar importação</Button>
            </div>
          </>
        ) : <p className="text-sm text-ink-muted">Esta importação está com status “{STATUS[run.run.status]?.label}”.</p>}
      </CardBody>
    </Card>
  );
}

// ----------------------------------------------------------- etapa 6
function ResultStep({ run }: { run: Run }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [busy, setBusy] = React.useState(false);
  const s = (run.run.summary ?? {}) as Record<string, unknown> & { undo?: { revertidos: number; mantidos: string[] } };
  const undo = async () => {
    if (!(await confirm({ title: "Desfazer importação?", description: "Os registros criados por esta importação serão removidos e os campos preenchidos voltarão ao estado anterior. Registros alterados ou utilizados depois da importação são mantidos.", confirmLabel: "Desfazer" }))) return;
    setBusy(true);
    const r = await undoImportAction(run.run.id);
    setBusy(false);
    if (!r.ok) return toast.error(r.error);
    toast.success(`Importação desfeita: ${r.data.revertidos} alteração(ões) revertida(s)${r.data.mantidos.length ? `, ${r.data.mantidos.length} mantida(s)` : ""}.`);
    router.refresh();
  };
  return (
    <div className="space-y-4">
      <Card className="max-w-3xl">
        <CardHeader title="6. Resultado" description={run.run.status === "desfeito" ? `Importação desfeita em ${formatDateTimeBR(run.run.undone_at)}.` : `Importação confirmada em ${formatDateTimeBR(run.run.confirmed_at)}.`} />
        <CardBody className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Stat label="Registros importados" value={Number(s.importados ?? 0)} />
            <Stat label="Dados atualizados" value={Number(s.atualizados ?? 0)} />
            <Stat label="Duplicidades" value={Number(s.duplicados ?? 0)} />
            <Stat label="Ignorados" value={Number(s.ignorados ?? 0)} />
            <Stat label="Erros" value={Number(s.erros ?? 0)} danger={Number(s.erros ?? 0) > 0} />
          </div>
          {s.undo && (
            <div className="rounded-lg border border-line px-4 py-3 text-sm">
              <p className="font-medium">Desfazer: {s.undo.revertidos} alteração(ões) revertida(s).</p>
              {s.undo.mantidos.length > 0 && <ul className="mt-1 list-disc pl-5 text-xs text-ink-muted">{s.undo.mantidos.map((m) => <li key={m}>{m}</li>)}</ul>}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" asChild><a href={`/api/importacao/${run.run.id}/erros`}><Download className="size-4" /> Relatório de erros e duplicidades (CSV)</a></Button>
            {run.run.status === "confirmado" && <Button variant="danger-ghost" onClick={undo} loading={busy}><RotateCcw className="size-4" /> Desfazer importação</Button>}
          </div>
        </CardBody>
      </Card>
      <RowsTable runId={run.run.id} sheet="" />
    </div>
  );
}
