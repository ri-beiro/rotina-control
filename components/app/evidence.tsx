"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileText, FileSpreadsheet, FileImage, Link2, Upload, Paperclip, Download, Unlink, Search, X, Presentation as PptIcon, File as FileIcon, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea, Select, Label } from "@/components/ui/input";
import { DialogFooter } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty";
import { useLookups } from "./lookups-context";
import { uploadEvidence } from "@/lib/client/upload";
import { createExternalEvidenceAction, evidenceUrlAction, linkEvidenceAction, searchEvidenceAction, unlinkEvidenceAction } from "@/app/actions/evidence";
import type { EvidenceFk } from "@/lib/resources/registry";
import { todayISO, formatDateBR } from "@/lib/domain/dates";
import { cn } from "@/lib/utils";

export interface EvidenceItem {
  id: string;
  title: string;
  caption: string | null;
  taken_on: string;
  evidence_type: string;
  mime_type: string | null;
  external_url: string | null;
  thumbUrl: string | null;
  size_bytes: number | null;
  original_name: string | null;
  front_code?: string | null;
  link_count?: number;
  deleted_at?: string | null;
}

export function fileIcon(type: string) {
  switch (type) {
    case "fotografia": return FileImage;
    case "pdf": return FileText;
    case "planilha": return FileSpreadsheet;
    case "apresentacao": return PptIcon;
    case "link": return Link2;
    case "documento": return FileText;
    default: return FileIcon;
  }
}

export function formatBytes(n: number | null | undefined) {
  if (!n) return "";
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

export async function openEvidence(id: string, mode: "download" | "preview") {
  const r = await evidenceUrlAction(id, mode);
  if (!r.ok) return toast.error(r.error);
  window.open(r.data, "_blank", "noopener,noreferrer");
}

export function EvidenceThumb({ e, className }: { e: EvidenceItem; className?: string }) {
  const Icon = fileIcon(e.evidence_type);
  if (e.thumbUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={e.thumbUrl} alt={e.caption ?? e.title} loading="lazy" className={cn("size-full object-cover", className)} />;
  }
  return (
    <div className={cn("grid size-full place-items-center bg-brand-50 text-brand", className)}>
      <Icon className="size-7" aria-hidden />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Diálogo de nova evidência (upload múltiplo ou link externo)
// ---------------------------------------------------------------------------
export interface EvidenceUploadProps {
  links?: { fk: EvidenceFk; id: string }[];
  presetFrontId?: string | null;
  presetThemeId?: string | null;
  presetAlbumId?: string | null;
  presetDate?: string;
  onDone?: () => void;
  onCancel?: () => void;
}

export function EvidenceUploadForm({ links = [], presetFrontId, presetThemeId, presetAlbumId, presetDate, onDone, onCancel }: EvidenceUploadProps) {
  const lookups = useLookups();
  const router = useRouter();
  const [mode, setMode] = React.useState<"file" | "link">("file");
  const [files, setFiles] = React.useState<File[]>([]);
  const [titles, setTitles] = React.useState<string[]>([]);
  const [url, setUrl] = React.useState("");
  const [linkTitle, setLinkTitle] = React.useState("");
  const [date, setDate] = React.useState(presetDate ?? todayISO());
  const [frontId, setFrontId] = React.useState(presetFrontId ?? "");
  const [themeId, setThemeId] = React.useState(presetThemeId ?? "");
  const [albumId, setAlbumId] = React.useState(presetAlbumId ?? "");
  const [caption, setCaption] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [progress, setProgress] = React.useState<string | null>(null);
  const [drag, setDrag] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const arr = Array.from(list);
    setFiles((f) => [...f, ...arr]);
    setTitles((t) => [...t, ...arr.map((f) => f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "))]);
  };

  const meta = (title: string) => ({
    title, taken_on: date, caption: caption || null, description: description || null,
    front_id: frontId || null, theme_id: themeId || null,
  });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const albumIds = albumId ? [albumId] : [];
    try {
      if (mode === "link") {
        if (!linkTitle.trim()) throw new Error("Informe um título.");
        const r = await createExternalEvidenceAction({ url, meta: meta(linkTitle.trim()), links, albumIds });
        if (!r.ok) throw new Error(r.error);
        toast.success("Link registrado como evidência.");
      } else {
        if (!files.length) throw new Error("Selecione ao menos um arquivo.");
        let reused = 0;
        const failures: string[] = [];
        for (let i = 0; i < files.length; i++) {
          setProgress(`Enviando ${i + 1} de ${files.length}…`);
          try {
            const r = await uploadEvidence({ file: files[i], meta: meta(titles[i]?.trim() || files[i].name), links, albumIds });
            if (r.reused) reused++;
          } catch (err) {
            failures.push(`${files[i].name}: ${(err as Error).message}`);
          }
        }
        const ok = files.length - failures.length;
        if (ok) toast.success(`${ok} evidência(s) registrada(s).${reused ? ` ${reused} já existia(m) e foi(ram) apenas vinculada(s).` : ""}`);
        if (failures.length) {
          toast.error(failures.join("\n"));
          setFiles((f) => f.filter((x) => failures.some((m) => m.startsWith(x.name))));
          setTitles([]);
          router.refresh();
          return;
        }
      }
      router.refresh();
      onDone?.();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <form onSubmit={submit}>
      <div className="space-y-5 px-6 py-5">
        <div className="inline-flex rounded-lg border border-line bg-muted p-0.5" role="tablist">
          {(["file", "link"] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)}
              className={cn("cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium text-ink-muted", mode === m && "bg-white text-ink shadow-xs")}>
              {m === "file" ? "Arquivos" : "Link externo"}
            </button>
          ))}
        </div>

        {mode === "file" ? (
          <div>
            <div
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files); }}
              className={cn("flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-line-strong bg-muted/50 px-6 py-8 text-center transition-colors", drag && "border-brand bg-brand-50")}
            >
              <Upload className="mb-2 size-6 text-brand" aria-hidden />
              <p className="text-sm font-medium">Arraste fotos e documentos aqui</p>
              <p className="mt-1 text-xs text-ink-muted">JPG, PNG, PDF, Excel, Word e PowerPoint · até 15 MB (fotos) e 25 MB (documentos)</p>
              <Button type="button" variant="secondary" size="sm" className="mt-3" onClick={() => inputRef.current?.click()}>Selecionar arquivos</Button>
              <input ref={inputRef} type="file" multiple hidden aria-label="Selecionar arquivos"
                accept="image/*,.pdf,.xlsx,.xls,.csv,.docx,.doc,.pptx,.ppt,.txt" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
            </div>
            {files.length > 0 && (
              <ul className="mt-3 divide-y divide-line rounded-lg border border-line">
                {files.map((f, i) => (
                  <li key={`${f.name}-${i}`} className="flex items-center gap-3 px-3 py-2">
                    <Paperclip className="size-4 shrink-0 text-ink-muted" aria-hidden />
                    <Input className="h-8 flex-1" value={titles[i] ?? ""} onChange={(e) => setTitles((t) => t.map((x, j) => (j === i ? e.target.value : x)))} aria-label={`Título de ${f.name}`} />
                    <span className="hidden w-16 text-right text-xs text-ink-muted sm:block">{formatBytes(f.size)}</span>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remover ${f.name}`}
                      onClick={() => { setFiles((x) => x.filter((_, j) => j !== i)); setTitles((x) => x.filter((_, j) => j !== i)); }}><X /></Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="ev-url">Link (https://)<span className="text-danger">*</span></Label>
              <Input id="ev-url" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" required />
            </div>
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="ev-ltitle">Título<span className="text-danger">*</span></Label>
              <Input id="ev-ltitle" value={linkTitle} onChange={(e) => setLinkTitle(e.target.value)} required />
            </div>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ev-date">Data</Label>
            <Input id="ev-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ev-front">Frente</Label>
            <Select id="ev-front" value={frontId} onChange={(e) => { setFrontId(e.target.value); setThemeId(""); }}>
              <option value="">Não definida</option>
              {lookups.fronts.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ev-theme">Tema</Label>
            <Select id="ev-theme" value={themeId} onChange={(e) => setThemeId(e.target.value)}>
              <option value="">Sem tema</option>
              {lookups.themes.filter((t) => !frontId || t.front_id === frontId).map((t) => <option key={t.id} value={t.id}>{t.number}. {t.name}</option>)}
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ev-album">Álbum</Label>
            <Select id="ev-album" value={albumId} onChange={(e) => setAlbumId(e.target.value)}>
              <option value="">Nenhum</option>
              {lookups.albums.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          </div>
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="ev-caption">Legenda (aparece nas apresentações)</Label>
            <Input id="ev-caption" value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={500} />
          </div>
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="ev-desc">Descrição</Label>
            <Textarea id="ev-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
          </div>
        </div>
        {links.length > 0 && <p className="text-xs text-ink-muted">A evidência será vinculada a este registro e aparecerá também na Central de evidências.</p>}
      </div>
      <DialogFooter>
        {progress && <span className="mr-auto text-xs text-ink-muted" aria-live="polite">{progress}</span>}
        {onCancel && <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>Cancelar</Button>}
        <Button type="submit" loading={busy}>Registrar evidência</Button>
      </DialogFooter>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Painel de evidências de um registro
// ---------------------------------------------------------------------------
export function EvidencePanel({ fk, recordId, items, onAdd, onChanged }: {
  fk: EvidenceFk; recordId: string; items: EvidenceItem[]; onAdd: () => void; onChanged?: () => void;
}) {
  const router = useRouter();
  const [linking, setLinking] = React.useState(false);
  const unlink = async (id: string) => {
    const r = await unlinkEvidenceAction(id, { fk, id: recordId });
    if (!r.ok) return toast.error(r.error);
    toast.success("Evidência desvinculada. O arquivo continua na Central de evidências.");
    router.refresh();
    onChanged?.();
  };
  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Evidências <span className="font-normal text-ink-muted">({items.length})</span></h3>
        <div className="flex gap-1.5">
          <Button size="sm" variant="secondary" onClick={() => setLinking((v) => !v)}><Link2 />Vincular existente</Button>
          <Button size="sm" variant="soft" onClick={onAdd}><Upload />Adicionar</Button>
        </div>
      </div>
      {linking && <EvidencePicker onPick={async (eid) => {
        const r = await linkEvidenceAction(eid, { fk, id: recordId });
        if (!r.ok) return toast.error(r.error);
        toast.success("Evidência vinculada.");
        setLinking(false);
        router.refresh();
        onChanged?.();
      }} />}
      {items.length === 0 ? (
        <EmptyState compact icon={Paperclip} title="Nenhuma evidência vinculada" description="Fotos, documentos e links adicionados aqui aparecem também na Central de evidências." />
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {items.map((e) => (
            <li key={e.id} className="group overflow-hidden rounded-lg border border-line bg-white">
              <button type="button" className="block aspect-[4/3] w-full cursor-pointer overflow-hidden bg-muted" onClick={() => openEvidence(e.id, "preview")} aria-label={`Abrir ${e.title}`}>
                <EvidenceThumb e={e} />
              </button>
              <div className="p-2">
                <p className="truncate text-[13px] font-medium" title={e.title}>{e.title}</p>
                <p className="text-[11px] text-ink-muted">{formatDateBR(e.taken_on)}</p>
                <div className="mt-1 flex gap-0.5">
                  <Button size="icon-sm" variant="ghost" aria-label="Visualizar" onClick={() => openEvidence(e.id, "preview")}><Eye /></Button>
                  {!e.external_url && <Button size="icon-sm" variant="ghost" aria-label="Baixar" onClick={() => openEvidence(e.id, "download")}><Download /></Button>}
                  <Button size="icon-sm" variant="ghost" aria-label="Desvincular" onClick={() => unlink(e.id)}><Unlink /></Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function EvidencePicker({ onPick }: { onPick: (id: string) => void }) {
  const [q, setQ] = React.useState("");
  const [results, setResults] = React.useState<{ id: string; title: string; taken_on: string; evidence_type: string }[]>([]);
  React.useEffect(() => {
    const h = setTimeout(async () => {
      const r = await searchEvidenceAction(q);
      if (r.ok) setResults(r.data);
    }, 250);
    return () => clearTimeout(h);
  }, [q]);
  return (
    <div className="mb-3 rounded-lg border border-line p-2">
      <div className="relative">
        <Search className="absolute left-2.5 top-2.5 size-4 text-ink-subtle" aria-hidden />
        <Input className="pl-8" placeholder="Buscar evidência pelo título ou legenda…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus aria-label="Buscar evidência" />
      </div>
      <ul className="mt-2 max-h-56 overflow-y-auto">
        {results.map((r) => {
          const Icon = fileIcon(r.evidence_type);
          return (
            <li key={r.id}>
              <button type="button" onClick={() => onPick(r.id)} className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-brand-50">
                <Icon className="size-4 text-ink-muted" aria-hidden />
                <span className="flex-1 truncate">{r.title}</span>
                <span className="text-xs text-ink-muted">{formatDateBR(r.taken_on)}</span>
              </button>
            </li>
          );
        })}
        {!results.length && <li className="px-2 py-3 text-center text-xs text-ink-muted">Nenhuma evidência encontrada.</li>}
      </ul>
    </div>
  );
}
