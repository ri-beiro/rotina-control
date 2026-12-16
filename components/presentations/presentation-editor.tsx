"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeft, ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Eye, EyeOff, FileDown, FileText, GripVertical, ImagePlus, MonitorPlay,
  Plus, RotateCcw, Trash2, X, AlertTriangle, Check, Loader2, Pencil, Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, FrontBadge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { Checkbox, Input, Label, Select, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { useConfirm } from "@/components/app/confirm";
import { SlideCanvas } from "./slide-canvas";
import {
  addSlideAction, deletePresentationAction, deleteSlideAction, exportDownloadAction, exportPresentationAction, renamePresentationAction,
  reorderSlidesAction, resetSlideAction, saveSlideAction, searchEvidenceForSlidesAction, setSlideHiddenAction,
} from "@/app/actions/presentations";
import { SLIDE_KEY_LABELS, type DeckMeta, type SlideContent, type SlideImage, type SlideLayout } from "@/lib/presentations/model";
import { formatDateBR, formatDateTimeBR } from "@/lib/domain/dates";
import { cn } from "@/lib/utils";

interface Slide { id: string; position: number; layout: SlideLayout; hidden: boolean; content: SlideContent }
interface ExportRow { id: string; format: "pdf" | "pptx"; size_bytes: number; slide_count: number; created_at: string }
interface Data {
  presentation: { id: string; title: string; kind: string; fronts: string[]; deleted_at: string | null; period_start: string; period_end: string };
  generatedAtLabel: string; periodLabel: string; appTitle: string; slides: Slide[]; exports: ExportRow[];
  evidencePool: (SlideImage & { kind: string })[];
}
type SaveState = "idle" | "saving" | "saved" | "error";

const maxImages = (l: SlideLayout) => (l === "evidencias" ? 6 : 3);
const fmtBytes = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.round(n / 1024)} KB`);

export function PresentationEditor({ data, imageUrls: initialUrls, thumbUrls: initialThumbs }: { data: Data; imageUrls: Record<string, string | null>; thumbUrls: Record<string, string | null> }) {
  const router = useRouter();
  const confirm = useConfirm();
  const pid = data.presentation.id;
  const [slides, setSlides] = React.useState<Slide[]>(data.slides);
  const [sel, setSel] = React.useState<string>(data.slides[0]?.id);
  const [save, setSave] = React.useState<SaveState>("idle");
  const [warnings, setWarnings] = React.useState<string[]>([]);
  const [urls, setUrls] = React.useState({ ...initialUrls });
  const [thumbs, setThumbs] = React.useState({ ...initialThumbs });
  const [present, setPresent] = React.useState(false);
  const [exporting, setExporting] = React.useState<"pdf" | "pptx" | null>(null);
  const [picker, setPicker] = React.useState(false);
  const [renaming, setRenaming] = React.useState(false);
  const deleted = !!data.presentation.deleted_at;

  // sincroniza com o servidor após operações estruturais (reordenar, adicionar…)
  const serverKey = data.slides.map((s) => `${s.id}:${s.position}:${s.hidden}`).join("|");
  React.useEffect(() => {
    setSlides((cur) => {
      const local = new Map(cur.map((s) => [s.id, s]));
      return data.slides.map((s) => (pending.current.has(s.id) ? { ...s, content: local.get(s.id)?.content ?? s.content } : s));
    });
    if (!data.slides.some((s) => s.id === sel)) setSel(data.slides[0]?.id);
  }, [serverKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const meta: DeckMeta = React.useMemo(() => ({ title: data.presentation.title, periodLabel: data.periodLabel, generatedAt: data.generatedAtLabel, appTitle: data.appTitle }), [data.presentation.title, data.periodLabel, data.generatedAtLabel, data.appTitle]);
  const visible = slides.filter((s) => !s.hidden);
  const pageOf = (id: string) => visible.findIndex((s) => s.id === id) + 1;
  const current = slides.find((s) => s.id === sel);

  // ------------------------------------------------------ autosave
  const pending = React.useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const flush = React.useCallback(async (id: string, content: SlideContent) => {
    pending.current.delete(id);
    setSave("saving");
    const r = await saveSlideAction(pid, id, content);
    if (!r.ok) {
      setSave("error");
      toast.error(r.fieldErrors ? Object.values(r.fieldErrors).flat()[0] ?? r.error : r.error);
      return;
    }
    setSave(pending.current.size ? "saving" : "saved");
  }, [pid]);
  const update = (id: string, fn: (c: SlideContent) => SlideContent) => {
    setSlides((cur) => cur.map((s) => {
      if (s.id !== id) return s;
      const content = fn(s.content);
      clearTimeout(pending.current.get(id));
      pending.current.set(id, setTimeout(() => flush(id, content), 700));
      return { ...s, content };
    }));
    setSave("saving");
  };
  React.useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (pending.current.size) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  // ------------------------------------------------- estrutura
  const run = async (p: Promise<{ ok: boolean; error?: string }>, okMsg?: string) => {
    const r = await p;
    if (!r.ok) { toast.error(r.error ?? "Erro"); return false; }
    if (okMsg) toast.success(okMsg);
    router.refresh();
    return true;
  };
  const move = async (id: string, dir: -1 | 1) => {
    const i = slides.findIndex((s) => s.id === id);
    const j = i + dir;
    if (j < 0 || j >= slides.length) return;
    const next = [...slides];
    [next[i], next[j]] = [next[j], next[i]];
    setSlides(next);
    await run(reorderSlidesAction(pid, next.map((s) => s.id)));
  };
  const dragId = React.useRef<string | null>(null);
  const dropOn = async (targetId: string) => {
    const from = dragId.current;
    dragId.current = null;
    if (!from || from === targetId) return;
    const next = slides.filter((s) => s.id !== from);
    const idx = next.findIndex((s) => s.id === targetId);
    next.splice(idx, 0, slides.find((s) => s.id === from)!);
    setSlides(next);
    await run(reorderSlidesAction(pid, next.map((s) => s.id)));
  };
  const toggleHidden = async (s: Slide) => {
    setSlides((cur) => cur.map((x) => (x.id === s.id ? { ...x, hidden: !s.hidden } : x)));
    const ok = await run(setSlideHiddenAction(pid, s.id, !s.hidden));
    if (!ok) setSlides((cur) => cur.map((x) => (x.id === s.id ? { ...x, hidden: s.hidden } : x)));
  };
  const add = async (layout: "conteudo" | "evidencias") => {
    const r = await addSlideAction(pid, layout, sel ?? null);
    if (!r.ok) return toast.error(r.error);
    setSel(r.data.id);
    router.refresh();
  };
  const removeSlide = async (s: Slide) => {
    if (!(await confirm({ title: "Excluir slide adicional?", description: `"${s.content.title}" será removido da apresentação.`, confirmLabel: "Excluir" }))) return;
    await run(deleteSlideAction(pid, s.id), "Slide excluído.");
  };
  const reset = async (s: Slide) => {
    if (!(await confirm({ title: "Restaurar conteúdo original?", description: "As edições deste slide serão substituídas pelo conteúdo gerado a partir do snapshot.", confirmLabel: "Restaurar", tone: "primary" }))) return;
    clearTimeout(pending.current.get(s.id));
    pending.current.delete(s.id);
    if (await run(resetSlideAction(pid, s.id), "Slide restaurado.")) setSlides((cur) => cur.map((x) => (x.id === s.id ? { ...x } : x)));
  };

  // -------------------------------------------------- exportação
  const doExport = async (format: "pdf" | "pptx") => {
    for (const [id, h] of pending.current) { clearTimeout(h); const s = slides.find((x) => x.id === id); if (s) await flush(id, s.content); }
    setExporting(format);
    const r = await exportPresentationAction(pid, format);
    setExporting(null);
    if (!r.ok) return toast.error(r.error);
    if (r.data.missingImages) toast.warning(`${r.data.missingImages} imagem(ns) não estavam mais disponíveis e foram sinalizadas no arquivo.`);
    toast.success(`${format.toUpperCase()} gerado (${fmtBytes(r.data.size)}).`);
    window.location.assign(r.data.url);
    router.refresh();
  };
  const download = async (x: ExportRow) => {
    const r = await exportDownloadAction(x.id);
    if (!r.ok) return toast.error(r.error);
    window.location.assign(r.data);
  };

  // ---------------------------------------------------- imagens
  const addImage = (img: SlideImage, url: string | null, thumb: string | null) => {
    if (!current) return;
    if (current.content.images.some((i) => i.evidenceId === img.evidenceId)) return toast.info("Esta evidência já está no slide.");
    if (current.content.images.length >= maxImages(current.layout)) return toast.error(`Máximo de ${maxImages(current.layout)} imagens neste slide.`);
    setUrls((u) => ({ ...u, [img.evidenceId]: u[img.evidenceId] ?? url ?? thumb }));
    setThumbs((u) => ({ ...u, [img.evidenceId]: u[img.evidenceId] ?? thumb ?? url }));
    update(current.id, (c) => ({ ...c, images: [...c.images, img] }));
  };

  const onWarnings = React.useCallback((w: string[]) => setWarnings(w), []);

  if (!current) return null;
  return (
    <div className="space-y-4">
      {/* cabeçalho */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href="/apresentacoes" className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted hover:text-brand"><ArrowLeft className="size-3.5" /> Apresentações</Link>
          <div className="mt-1 flex items-center gap-2">
            <h2 className="truncate text-xl font-semibold tracking-tight text-ink">{data.presentation.title}</h2>
            {!deleted && <Button size="icon-sm" variant="ghost" aria-label="Renomear" onClick={() => setRenaming(true)}><Pencil className="size-4" /></Button>}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-ink-muted">
            <span>{data.periodLabel}</span>
            <span aria-hidden>·</span>
            <span>Snapshot de {data.generatedAtLabel}</span>
            {data.presentation.fronts.map((f) => <FrontBadge key={f} code={f} />)}
            <SaveIndicator state={save} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => setPresent(true)}><MonitorPlay className="size-4" /> Apresentar</Button>
          <Button variant="secondary" onClick={() => doExport("pdf")} loading={exporting === "pdf"} disabled={!!exporting || deleted}><FileText className="size-4" /> Exportar PDF</Button>
          <Button onClick={() => doExport("pptx")} loading={exporting === "pptx"} disabled={!!exporting || deleted}><FileDown className="size-4" /> Exportar PPTX</Button>
        </div>
      </div>
      {deleted && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-warning-bg px-4 py-2.5 text-sm text-warning">
          Esta apresentação foi excluída. Restaure para editar ou exportar.
          <Button size="sm" variant="secondary" onClick={() => run(deletePresentationAction(pid, false), "Apresentação restaurada.")}>Restaurar</Button>
        </div>
      )}

      <div className={cn("grid grid-cols-1 gap-4 lg:grid-cols-[200px_minmax(0,1fr)] xl:grid-cols-[210px_minmax(0,1fr)_360px]", deleted && "pointer-events-none opacity-60")}>
        {/* miniaturas */}
        <Card className="h-fit p-2 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto">
          <ol className="flex gap-2 overflow-x-auto pb-1 lg:block lg:space-y-2 lg:overflow-visible lg:pb-0" aria-label="Slides">
            {slides.map((s, i) => (
              <li key={s.id} draggable onDragStart={() => (dragId.current = s.id)} onDragOver={(e) => e.preventDefault()} onDrop={() => dropOn(s.id)}
                className={cn("group relative w-40 shrink-0 rounded-lg border-2 p-1 transition lg:w-auto", s.id === sel ? "border-brand" : "border-transparent hover:border-brand-200")}>
                <button type="button" onClick={() => setSel(s.id)} className="block w-full cursor-pointer text-left" aria-label={`Slide ${i + 1}: ${s.content.title}`} aria-current={s.id === sel}>
                  <div className={cn("pointer-events-none overflow-hidden rounded border border-line", s.hidden && "opacity-35")}>
                    <SlideCanvas content={s.content} layout={s.layout} meta={meta} pageNo={pageOf(s.id) || 0} imageUrls={thumbs} />
                  </div>
                  <div className="mt-1 flex items-center gap-1 px-0.5 text-[11.5px]">
                    <GripVertical className="size-3 text-ink-subtle" aria-hidden />
                    <span className="tabular text-ink-subtle">{i + 1}</span>
                    <span className="flex-1 truncate font-medium text-ink">{SLIDE_KEY_LABELS[s.content.key] ?? s.content.title}</span>
                    {s.hidden && <EyeOff className="size-3 text-ink-subtle" aria-label="Oculto" />}
                  </div>
                </button>
                <div className="absolute right-1.5 top-1.5 hidden gap-0.5 rounded-md bg-white/95 p-0.5 shadow group-hover:flex group-focus-within:flex">
                  <IconBtn label="Mover para cima" onClick={() => move(s.id, -1)} disabled={i === 0}><ArrowUp /></IconBtn>
                  <IconBtn label="Mover para baixo" onClick={() => move(s.id, 1)} disabled={i === slides.length - 1}><ArrowDown /></IconBtn>
                  <IconBtn label={s.hidden ? "Mostrar slide" : "Ocultar slide"} onClick={() => toggleHidden(s)}>{s.hidden ? <Eye /> : <EyeOff />}</IconBtn>
                </div>
              </li>
            ))}
          </ol>
          <Menu>
            <MenuTrigger asChild><Button variant="soft" size="sm" className="mt-2 w-full"><Plus className="size-4" /> Adicionar slide</Button></MenuTrigger>
            <MenuContent align="start">
              <MenuItem onSelect={() => add("conteudo")}>Slide de texto e indicadores</MenuItem>
              <MenuItem onSelect={() => add("evidencias")}>Slide de evidências</MenuItem>
            </MenuContent>
          </Menu>
        </Card>

        {/* palco */}
        <div className="min-w-0 space-y-3">
          <div className="overflow-hidden rounded-xl border border-line shadow-[0_8px_30px_rgba(11,37,69,0.08)]">
            <SlideCanvas content={current.content} layout={current.layout} meta={meta} pageNo={pageOf(current.id) || 0} imageUrls={urls} onWarnings={onWarnings} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
            <div className="flex items-center gap-1">
              <Button size="icon-sm" variant="ghost" aria-label="Slide anterior" onClick={() => { const i = slides.findIndex((s) => s.id === sel); if (i > 0) setSel(slides[i - 1].id); }}><ChevronLeft /></Button>
              <span className="tabular text-ink-muted">Slide {slides.findIndex((s) => s.id === sel) + 1} de {slides.length}{current.hidden ? " · oculto (não será exportado)" : ""}</span>
              <Button size="icon-sm" variant="ghost" aria-label="Próximo slide" onClick={() => { const i = slides.findIndex((s) => s.id === sel); if (i < slides.length - 1) setSel(slides[i + 1].id); }}><ChevronRight /></Button>
            </div>
            <span className="text-ink-muted">{visible.length} slide(s) visível(is) na exportação</span>
          </div>
          {warnings.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-warning-bg px-3 py-2 text-[13px] text-warning" role="status">
              {warnings.map((w) => <p key={w} className="flex items-start gap-1.5"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {w}</p>)}
            </div>
          )}
          <Card>
            <CardHeader title="Arquivos exportados" description="Cada exportação fica armazenada e pode ser baixada novamente." />
            {data.exports.length === 0 ? (
              <p className="px-5 pb-4 text-sm text-ink-muted">Nenhuma exportação ainda. Use “Exportar PPTX” ou “Exportar PDF”.</p>
            ) : (
              <ul className="divide-y divide-line">
                {data.exports.map((x) => (
                  <li key={x.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                    <Badge tone={x.format === "pptx" ? "brand" : "neutral"}>{x.format.toUpperCase()}</Badge>
                    <span className="flex-1 text-ink-muted">{formatDateTimeBR(x.created_at)} · {x.slide_count} slide(s) · {fmtBytes(Number(x.size_bytes))}</span>
                    <Button size="sm" variant="ghost" onClick={() => download(x)}><FileDown className="size-3.5" /> Baixar</Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        {/* propriedades */}
        <div className="lg:col-span-2 xl:col-span-1">
          <Inspector
            key={current.id}
            slide={current}
            thumbs={thumbs}
            onChange={(fn) => update(current.id, fn)}
            onToggleHidden={() => toggleHidden(current)}
            onReset={() => reset(current)}
            onDelete={() => removeSlide(current)}
            onAddImages={() => setPicker(true)}
          />
        </div>
      </div>

      {picker && (
        <EvidencePickerDialog
          pool={data.evidencePool}
          thumbs={thumbs}
          front={current.content.front}
          selected={current.content.images.map((i) => i.evidenceId)}
          remaining={maxImages(current.layout) - current.content.images.length}
          onPick={addImage}
          onClose={() => setPicker(false)}
        />
      )}
      {renaming && <RenameDialog title={data.presentation.title} onClose={() => setRenaming(false)} onSave={async (t) => { if (await run(renamePresentationAction(pid, t), "Título atualizado.")) setRenaming(false); }} />}
      {present && <PresentMode slides={visible} meta={meta} urls={urls} startAt={Math.max(0, visible.findIndex((s) => s.id === sel))} onClose={() => setPresent(false)} />}
    </div>
  );
}

function SaveIndicator({ state }: { state: SaveState }) {
  if (state === "idle") return null;
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs", state === "error" ? "text-danger" : "text-ink-muted")} aria-live="polite">
      {state === "saving" && <><Loader2 className="size-3 animate-spin" /> Salvando…</>}
      {state === "saved" && <><Check className="size-3 text-success" /> Alterações salvas</>}
      {state === "error" && <><AlertTriangle className="size-3" /> Não salvo: revise o slide</>}
    </span>
  );
}

function IconBtn({ label, children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} className="grid size-6 cursor-pointer place-items-center rounded text-ink-muted hover:bg-brand-50 hover:text-brand disabled:opacity-30 [&_svg]:size-3.5" {...p}>{children}</button>
  );
}

// ------------------------------------------------------------- painel
function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="border-t border-line px-4 py-3.5 first:border-t-0">
      <div className="mb-2.5 flex items-center justify-between"><h3 className="text-[13px] font-semibold text-ink">{title}</h3>{action}</div>
      <div className="space-y-2.5">{children}</div>
    </section>
  );
}

function Inspector({ slide, thumbs, onChange, onToggleHidden, onReset, onDelete, onAddImages }: {
  slide: Slide; thumbs: Record<string, string | null>; onChange: (fn: (c: SlideContent) => SlideContent) => void;
  onToggleHidden: () => void; onReset: () => void; onDelete: () => void; onAddImages: () => void;
}) {
  const c = slide.content;
  const custom = c.key === "personalizado";
  const set = <K extends keyof SlideContent>(k: K, v: SlideContent[K]) => onChange((x) => ({ ...x, [k]: v }));
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-line bg-muted/40 px-4 py-2.5">
        <span className="text-[13px] font-semibold text-ink">{SLIDE_KEY_LABELS[c.key] ?? "Slide"}</span>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={onToggleHidden}>{slide.hidden ? <><Eye className="size-3.5" /> Mostrar</> : <><EyeOff className="size-3.5" /> Ocultar</>}</Button>
          {custom
            ? <Button size="sm" variant="danger-ghost" onClick={onDelete}><Trash2 className="size-3.5" /> Excluir</Button>
            : <Button size="sm" variant="ghost" onClick={onReset} title="Restaurar o conteúdo gerado a partir do snapshot"><RotateCcw className="size-3.5" /> Restaurar</Button>}
        </div>
      </div>

      <Section title="Títulos">
        <div><Label htmlFor="s-title">Título</Label><Input id="s-title" value={c.title} maxLength={120} onChange={(e) => set("title", e.target.value)} /></div>
        <div><Label htmlFor="s-sub">Subtítulo</Label><Input id="s-sub" value={c.subtitle} maxLength={200} onChange={(e) => set("subtitle", e.target.value)} /></div>
      </Section>

      {slide.layout === "conteudo" && (
        <Section title="Indicadores" action={custom && c.kpis.length < 6 ? <Button size="sm" variant="ghost" onClick={() => set("kpis", [...c.kpis, { id: `k${Date.now()}`, label: "Indicador", value: "—", hint: "", tone: "neutral", enabled: true }])}><Plus className="size-3.5" /> Adicionar</Button> : undefined}>
          {c.kpis.length === 0 && <p className="text-xs text-ink-muted">Sem indicadores neste slide.</p>}
          {c.kpis.map((k, i) => (
            <div key={k.id} className="flex items-start gap-2">
              <Checkbox className="mt-2.5" checked={k.enabled} onChange={(e) => set("kpis", c.kpis.map((x, j) => (j === i ? { ...x, enabled: e.target.checked } : x)))} aria-label={`Exibir ${k.label}`} />
              <div className="grid flex-1 grid-cols-[1fr_88px] gap-1.5">
                <Input value={k.label} maxLength={60} onChange={(e) => set("kpis", c.kpis.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} aria-label="Nome do indicador" />
                {custom
                  ? <Input value={k.value} maxLength={30} onChange={(e) => set("kpis", c.kpis.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} aria-label="Valor" />
                  : <div className="flex h-9 items-center justify-end rounded-lg bg-muted px-2 text-sm font-semibold tabular text-ink" title="Valor do snapshot (não editável)">{k.value}</div>}
              </div>
              {custom && <IconBtn label="Remover indicador" onClick={() => set("kpis", c.kpis.filter((_, j) => j !== i))}><X /></IconBtn>}
            </div>
          ))}
          {c.kpis.filter((k) => k.enabled).length > 6 && <p className="text-xs text-warning">Apenas os 6 primeiros indicadores marcados são exibidos.</p>}
        </Section>
      )}

      {c.chart && (
        <Section title="Gráfico">
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={c.chart.enabled} onChange={(e) => set("chart", { ...c.chart!, enabled: e.target.checked })} /> Exibir gráfico</label>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="c-kind">Tipo</Label>
              <Select id="c-kind" value={c.chart.kind} onChange={(e) => set("chart", { ...c.chart!, kind: e.target.value as "column" })}>
                <option value="column">Colunas</option><option value="bar">Barras horizontais</option><option value="line">Linha</option>
              </Select>
            </div>
            <label className="mt-6 flex items-center gap-2 text-sm"><Checkbox checked={c.chart.showValues} onChange={(e) => set("chart", { ...c.chart!, showValues: e.target.checked })} /> Rótulos de valor</label>
          </div>
          <div><Label htmlFor="c-title">Título do gráfico</Label><Input id="c-title" value={c.chart.title} maxLength={80} onChange={(e) => set("chart", { ...c.chart!, title: e.target.value })} /></div>
          {!c.chart.series.some((s) => s.values.some((v) => v)) && <p className="text-xs text-ink-muted">Sem valores no período: o gráfico não é exibido.</p>}
        </Section>
      )}

      {c.table && (
        <Section title="Tabela">
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={c.table.enabled} onChange={(e) => set("table", { ...c.table!, enabled: e.target.checked })} /> Exibir tabela ({c.table.rows.length} linha(s))</label>
          <div><Label htmlFor="t-title">Título da tabela</Label><Input id="t-title" value={c.table.title} maxLength={80} onChange={(e) => set("table", { ...c.table!, title: e.target.value })} /></div>
        </Section>
      )}

      {slide.layout !== "capa" && (
        <Section title="Textos" action={c.blocks.length < 3 ? <Button size="sm" variant="ghost" onClick={() => set("blocks", [...c.blocks, { id: `b${Date.now()}`, heading: "", items: [] }])}><Plus className="size-3.5" /> Bloco</Button> : undefined}>
          {c.blocks.length === 0 && <p className="text-xs text-ink-muted">Nenhum bloco de texto.</p>}
          {c.blocks.map((b, i) => (
            <div key={b.id} className="rounded-lg border border-line p-2.5">
              <div className="flex items-center gap-1.5">
                <Input value={b.heading} maxLength={80} placeholder="Título do bloco" onChange={(e) => set("blocks", c.blocks.map((x, j) => (j === i ? { ...x, heading: e.target.value } : x)))} aria-label="Título do bloco" />
                <IconBtn label="Remover bloco" onClick={() => set("blocks", c.blocks.filter((_, j) => j !== i))}><X /></IconBtn>
              </div>
              <Textarea className="mt-1.5 min-h-24 text-[13px]" value={b.items.join("\n")} placeholder="Um item por linha" aria-label="Itens (um por linha)"
                onChange={(e) => set("blocks", c.blocks.map((x, j) => (j === i ? { ...x, items: e.target.value.split("\n").slice(0, 12) } : x)))} />
            </div>
          ))}
        </Section>
      )}

      {slide.layout !== "capa" && (
        <Section title={`Evidências (${c.images.length}/${maxImages(slide.layout)})`} action={c.images.length < maxImages(slide.layout) ? <Button size="sm" variant="ghost" onClick={onAddImages}><ImagePlus className="size-3.5" /> Adicionar</Button> : undefined}>
          {c.images.length === 0 && <p className="text-xs text-ink-muted">{slide.layout === "evidencias" ? "Adicione fotografias do período ou de qualquer registro." : "Opcional: até 3 imagens junto aos indicadores."}</p>}
          {c.images.map((img, i) => (
            <div key={img.evidenceId} className="flex gap-2 rounded-lg border border-line p-2">
              {thumbs[img.evidenceId]
                ? <img src={thumbs[img.evidenceId]!} alt="" className="size-14 shrink-0 rounded object-cover" /> // eslint-disable-line @next/next/no-img-element
                : <div className="grid size-14 shrink-0 place-items-center rounded bg-muted text-[10px] text-ink-muted">sem prévia</div>}
              <div className="min-w-0 flex-1 space-y-1">
                <Input className="h-8 text-[13px]" value={img.caption} placeholder={img.title} maxLength={200} aria-label="Legenda"
                  onChange={(e) => set("images", c.images.map((x, j) => (j === i ? { ...x, caption: e.target.value } : x)))} />
                <Input className="h-8 text-[13px]" value={img.result} placeholder="Resultado (opcional)" maxLength={200} aria-label="Resultado"
                  onChange={(e) => set("images", c.images.map((x, j) => (j === i ? { ...x, result: e.target.value } : x)))} />
                <p className="text-[11px] text-ink-muted">{img.date ? formatDateBR(img.date) : "sem data"}</p>
              </div>
              <div className="flex flex-col gap-0.5">
                <IconBtn label="Mover para cima" disabled={i === 0} onClick={() => { const a = [...c.images]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; set("images", a); }}><ArrowUp /></IconBtn>
                <IconBtn label="Mover para baixo" disabled={i === c.images.length - 1} onClick={() => { const a = [...c.images]; [a[i + 1], a[i]] = [a[i], a[i + 1]]; set("images", a); }}><ArrowDown /></IconBtn>
                <IconBtn label="Remover do slide" onClick={() => set("images", c.images.filter((_, j) => j !== i))}><X /></IconBtn>
              </div>
            </div>
          ))}
        </Section>
      )}

      <Section title="Notas do apresentador">
        <Textarea className="min-h-20 text-[13px]" value={c.notes} maxLength={2000} onChange={(e) => set("notes", e.target.value)} placeholder="Exportadas como anotações no PowerPoint." aria-label="Notas do apresentador" />
      </Section>
    </Card>
  );
}

// ------------------------------------------------------- seletor
type Candidate = SlideImage & { thumbUrl?: string | null };
function EvidencePickerDialog({ pool, thumbs, front, selected, remaining, onPick, onClose }: {
  pool: Candidate[]; thumbs: Record<string, string | null>; front: string | null; selected: string[]; remaining: number;
  onPick: (img: SlideImage, url: string | null, thumb: string | null) => void; onClose: () => void;
}) {
  const [tab, setTab] = React.useState<"periodo" | "busca">(pool.length ? "periodo" : "busca");
  const [q, setQ] = React.useState("");
  const [results, setResults] = React.useState<Candidate[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [picked, setPicked] = React.useState<string[]>([]);
  React.useEffect(() => {
    if (tab !== "busca") return;
    setLoading(true);
    const h = setTimeout(async () => {
      const r = await searchEvidenceForSlidesAction(q, front ?? undefined);
      setLoading(false);
      if (r.ok) setResults(r.data);
      else toast.error(r.error);
    }, 250);
    return () => clearTimeout(h);
  }, [q, tab, front]);
  const list = tab === "periodo" ? pool : results;
  const left = remaining - picked.length;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Adicionar evidências" description={`Selecione até ${remaining} imagem(ns). Somente fotografias podem ser inseridas nos slides.`} size="lg">
        <div className="space-y-3 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg bg-muted p-1">
              {(["periodo", "busca"] as const).map((t) => (
                <button key={t} type="button" onClick={() => setTab(t)} className={cn("rounded-md px-3 py-1 text-[13px] font-medium cursor-pointer", tab === t ? "bg-white text-brand shadow-sm" : "text-ink-muted")}>
                  {t === "periodo" ? `Do período (${pool.length})` : "Buscar em todas"}
                </button>
              ))}
            </div>
            {tab === "busca" && (
              <div className="relative min-w-56 flex-1">
                <Search className="absolute left-2.5 top-2.5 size-4 text-ink-subtle" aria-hidden />
                <Input className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Título, legenda ou descrição…" autoFocus aria-label="Buscar evidências" />
              </div>
            )}
          </div>
          {loading && tab === "busca" ? <p className="py-8 text-center text-sm text-ink-muted">Buscando…</p> : list.length === 0 ? (
            <p className="py-8 text-center text-sm text-ink-muted">{tab === "periodo" ? "Nenhuma fotografia registrada no período para esta frente." : "Nenhuma fotografia encontrada."}</p>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {list.map((e) => {
                const already = selected.includes(e.evidenceId);
                const on = picked.includes(e.evidenceId);
                const src = e.thumbUrl ?? thumbs[e.evidenceId];
                return (
                  <li key={e.evidenceId}>
                    <button type="button" disabled={already || (!on && left <= 0)} onClick={() => setPicked(on ? picked.filter((x) => x !== e.evidenceId) : [...picked, e.evidenceId])}
                      className={cn("block w-full cursor-pointer overflow-hidden rounded-lg border-2 text-left disabled:cursor-not-allowed disabled:opacity-40", on ? "border-brand" : "border-line hover:border-brand-200")} aria-pressed={on}>
                      <div className="relative aspect-[4/3] bg-muted">
                        {src && <img src={src} alt="" className="size-full object-cover" />} {/* eslint-disable-line @next/next/no-img-element */}
                        {on && <span className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-brand text-white"><Check className="size-3.5" /></span>}
                        {already && <span className="absolute inset-x-0 bottom-0 bg-ink/70 px-2 py-0.5 text-[11px] text-white">Já no slide</span>}
                      </div>
                      <div className="px-2 py-1.5"><p className="truncate text-[12.5px] font-medium text-ink">{e.caption || e.title}</p><p className="text-[11px] text-ink-muted">{e.date ? formatDateBR(e.date) : ""}</p></div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <DialogFooter>
          <span className="mr-auto text-[13px] text-ink-muted">{picked.length} selecionada(s)</span>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button disabled={!picked.length} onClick={() => {
            for (const id of picked) {
              const e = [...pool, ...results].find((x) => x.evidenceId === id)!;
              const { thumbUrl, ...img } = e as Candidate & { kind?: string };
              delete (img as { kind?: string }).kind;
              onPick(img as SlideImage, null, thumbUrl ?? thumbs[id] ?? null);
            }
            onClose();
          }}>Inserir no slide</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RenameDialog({ title, onSave, onClose }: { title: string; onSave: (t: string) => void; onClose: () => void }) {
  const [v, setV] = React.useState(title);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Renomear apresentação" size="sm">
        <form className="space-y-3 p-5" onSubmit={(e) => { e.preventDefault(); onSave(v); }}>
          <Label htmlFor="r-title">Título</Label>
          <Input id="r-title" value={v} maxLength={120} onChange={(e) => setV(e.target.value)} autoFocus />
          <p className="text-xs text-ink-muted">O título da capa é atualizado junto.</p>
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit">Salvar</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PresentMode({ slides, meta, urls, startAt, onClose }: { slides: Slide[]; meta: DeckMeta; urls: Record<string, string | null>; startAt: number; onClose: () => void }) {
  const [i, setI] = React.useState(startAt);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") setI((x) => Math.min(slides.length - 1, x + 1));
      if (e.key === "ArrowLeft" || e.key === "PageUp") setI((x) => Math.max(0, x - 1));
    };
    window.addEventListener("keydown", onKey);
    document.documentElement.requestFullscreen?.().catch(() => {});
    return () => { window.removeEventListener("keydown", onKey); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); };
  }, [slides.length, onClose]);
  const s = slides[i];
  if (!s) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[#0b2545]" role="dialog" aria-label="Modo apresentação" onClick={() => setI((x) => Math.min(slides.length - 1, x + 1))}>
      <div className="w-full max-w-[min(100vw,calc(100vh*16/9))]">
        <SlideCanvas content={s.content} layout={s.layout} meta={meta} pageNo={i + 1} imageUrls={urls} />
      </div>
      <div className="absolute bottom-3 right-4 flex items-center gap-3 text-xs text-white/70" onClick={(e) => e.stopPropagation()}>
        <span className="tabular">{i + 1} / {slides.length}</span>
        <button type="button" className="cursor-pointer rounded px-2 py-1 hover:bg-white/10" onClick={onClose}>Sair (Esc)</button>
      </div>
    </div>
  );
}
