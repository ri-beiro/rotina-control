"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Upload, Search, X, LayoutGrid, List, FolderOpen, Trash2, Download, ExternalLink, Undo2, Plus, Pencil, Link2, Star, FolderPlus, ArrowUpRight, Check,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, FrontBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Checkbox, Input, Label, Select, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Kpi } from "@/components/app/page-header";
import { usePanels } from "@/components/app/panels";
import { useConfirm } from "@/components/app/confirm";
import { useLookups } from "@/components/app/lookups-context";
import { useUrlState } from "@/components/app/url-state";
import { Pagination } from "@/components/app/resource-section";
import { EvidenceThumb, fileIcon, formatBytes, openEvidence, type EvidenceItem } from "@/components/app/evidence";
import { HistoryTimeline, type HistoryEntry } from "@/components/app/history-timeline";
import {
  albumItemsAction, deleteAlbumAction, evidenceDetailAction, purgeEvidenceAction, saveAlbumAction, setAlbumCoverAction,
  trashEvidenceAction, unlinkEvidenceAction, updateEvidenceAction,
} from "@/app/actions/evidence";
import { ALBUM_KINDS, EVIDENCE_TYPES, FRONTS, labelOf } from "@/lib/domain/labels";
import { formatDateBR, formatDateTimeBR, todayISO } from "@/lib/domain/dates";
import type { EvidenceFk } from "@/lib/resources/registry";
import { cn } from "@/lib/utils";

type Ev = EvidenceItem & { description: string | null; front_id: string | null; theme_id: string | null; theme_label: string | null; created_at: string; fileUrl: string | null; width: number | null; height: number | null };
interface Album { id: string; name: string; kind: string; description: string | null; front_id: string | null; front_code: string | null; item_count: number; thumbUrl: string | null; cover_evidence_id: string | null }

export function EvidenceCenter({ view, data, albums, stats, openId }: {
  view: string; data: { rows: Ev[]; total: number; page: number; pageSize: number } | null; albums: Album[];
  stats: { total: number; trashed: number; bytes: number; unlinked: number }; openId: string | null;
}) {
  const { get, set } = useUrlState();
  const panels = usePanels();
  const router = useRouter();
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [albumDialog, setAlbumDialog] = React.useState<Album | "new" | null>(null);
  const open = get("evidencia") ?? openId;
  React.useEffect(() => setSelected(new Set()), [data]);
  const albumId = get("album");
  const currentAlbum = albums.find((a) => a.id === albumId) ?? null;
  const upload = () => panels.openEvidenceUpload({ presetAlbumId: currentAlbum?.id, onDone: () => router.refresh() });
  const views = [["galeria", "Galeria", LayoutGrid], ["lista", "Lista", List], ["albuns", "Álbuns", FolderOpen], ["lixeira", `Lixeira (${stats.trashed})`, Trash2]] as const;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Evidências ativas" value={stats.total} onClick={() => set({ visao: null, vinculo: null })} />
        <Kpi label="Sem vínculo com registros" value={stats.unlinked} tone={stats.unlinked ? "warning" : "default"} onClick={() => set({ visao: null, vinculo: "sem" })} hint="Ficam disponíveis para vincular depois" />
        <Kpi label="Álbuns" value={albums.length} onClick={() => set({ visao: "albuns" })} />
        <Kpi label="Armazenamento usado" value={stats.bytes ? formatBytes(stats.bytes) : "0 KB"} hint={`${stats.trashed} na lixeira`} />
      </div>
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
          <div role="tablist" aria-label="Visualização" className="inline-flex rounded-lg bg-muted p-0.5">
            {views.map(([k, label, Icon]) => (
              <button key={k} role="tab" aria-selected={view === k} onClick={() => set({ visao: k === "galeria" ? null : k })}
                className={cn("inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-medium text-ink-muted", view === k && "bg-white text-ink shadow-sm")}><Icon className="size-4" />{label}</button>
            ))}
          </div>
          <div className="ml-auto flex gap-2">
            {view === "albuns" ? <Button size="sm" onClick={() => setAlbumDialog("new")}><FolderPlus />Novo álbum</Button>
              : view !== "lixeira" && <Button size="sm" onClick={upload}><Upload />Enviar evidências</Button>}
          </div>
        </div>
        {view !== "albuns" && <Filters albums={albums} />}
      </Card>

      {currentAlbum && view !== "albuns" && (
        <div className="flex flex-wrap items-center gap-3 rounded-card border border-brand-100 bg-brand-50 px-4 py-3 text-sm">
          <FolderOpen className="size-4 text-brand" />
          <span>Álbum <strong>{currentAlbum.name}</strong> · {labelOf(ALBUM_KINDS, currentAlbum.kind)} · {currentAlbum.item_count} item(ns)</span>
          {currentAlbum.description && <span className="text-ink-muted">— {currentAlbum.description}</span>}
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setAlbumDialog(currentAlbum)}><Pencil />Editar álbum</Button>
          <Button size="sm" variant="ghost" onClick={() => set({ album: null })}><X />Sair do álbum</Button>
        </div>
      )}

      {view === "albuns" ? <AlbumsGrid albums={albums} onEdit={setAlbumDialog} />
        : data && (
          <>
            {selected.size > 0 && <BulkBar ids={[...selected]} trash={view === "lixeira"} albums={albums} currentAlbum={currentAlbum} onClear={() => setSelected(new Set())} />}
            {data.rows.length === 0 ? (
              <Card><EmptyState icon={view === "lixeira" ? Trash2 : Upload}
                title={view === "lixeira" ? "A lixeira está vazia" : get("q") || get("frente") || get("tipo") || albumId || get("vinculo") || get("de") ? "Nenhuma evidência com estes filtros" : "Nenhuma evidência enviada"}
                description={view === "lixeira" ? "Evidências excluídas ficam aqui até serem restauradas ou excluídas definitivamente." : "Envie fotos, PDFs, planilhas e documentos ou registre links externos. Elas podem ser vinculadas a ações, temas, inspeções e outros registros."}
                action={view !== "lixeira" && <Button size="sm" onClick={upload}><Upload />Enviar evidências</Button>} /></Card>
            ) : view === "lista" ? <ListView rows={data.rows} selected={selected} setSelected={setSelected} />
              : <Gallery rows={data.rows} selected={selected} setSelected={setSelected} trash={view === "lixeira"} />}
            <Card><Pagination total={data.total} page={data.page} pages={Math.max(1, Math.ceil(data.total / data.pageSize))} onPage={(p) => set({ page: p })} /></Card>
          </>
        )}

      <Dialog open={!!open} onOpenChange={(o) => !o && set({ evidencia: null }, { resetPage: false })}>
        {open && (
          <DialogContent side="right" title="Evidência" description="Visualização, dados e vínculos">
            <EvidenceDetail id={open} albums={albums} currentAlbum={currentAlbum} onClose={() => set({ evidencia: null }, { resetPage: false })} />
          </DialogContent>
        )}
      </Dialog>
      {albumDialog && <AlbumDialog album={albumDialog === "new" ? null : albumDialog} onClose={() => setAlbumDialog(null)} />}
    </div>
  );
}

function Filters({ albums }: { albums: Album[] }) {
  const { get, set } = useUrlState();
  const lookups = useLookups();
  const [q, setQ] = React.useState(get("q") ?? "");
  React.useEffect(() => {
    const h = setTimeout(() => { if ((get("q") ?? "") !== q) set({ q }); }, 350);
    return () => clearTimeout(h);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const active = ["q", "frente", "tema", "tipo", "album", "de", "ate", "vinculo"].some((k) => get(k));
  return (
    <div className="flex flex-wrap items-center gap-2 px-4 py-3">
      <div className="relative min-w-52 flex-1 sm:max-w-xs">
        <Search className="absolute left-2.5 top-2.5 size-4 text-ink-subtle" aria-hidden />
        <Input className="pl-8" placeholder="Título, legenda, descrição, arquivo…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar evidências" />
      </div>
      <Select aria-label="Frente" className="w-auto" value={get("frente") ?? ""} onChange={(e) => set({ frente: e.target.value })}>
        <option value="">Todas as frentes</option>
        {FRONTS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
      </Select>
      <Select aria-label="Tema" className="w-auto max-w-56" value={get("tema") ?? ""} onChange={(e) => set({ tema: e.target.value })}>
        <option value="">Todos os temas</option>
        {lookups.themes.map((t) => <option key={t.id} value={t.id}>{t.number}. {t.name}</option>)}
      </Select>
      <Select aria-label="Tipo" className="w-auto" value={get("tipo") ?? ""} onChange={(e) => set({ tipo: e.target.value })}>
        <option value="">Todos os tipos</option>
        {EVIDENCE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
      </Select>
      <Select aria-label="Álbum" className="w-auto max-w-48" value={get("album") ?? ""} onChange={(e) => set({ album: e.target.value })}>
        <option value="">Todos os álbuns</option>
        {albums.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </Select>
      <Select aria-label="Vínculo" className="w-auto" value={get("vinculo") ?? ""} onChange={(e) => set({ vinculo: e.target.value })}>
        <option value="">Com e sem vínculo</option>
        <option value="com">Vinculadas a registros</option>
        <option value="sem">Sem vínculo</option>
      </Select>
      <div className="flex items-center gap-1.5">
        <Input type="date" aria-label="Data inicial" className="w-auto" value={get("de") ?? ""} onChange={(e) => set({ de: e.target.value })} />
        <span className="text-xs text-ink-muted">a</span>
        <Input type="date" aria-label="Data final" className="w-auto" value={get("ate") ?? ""} onChange={(e) => set({ ate: e.target.value })} />
      </div>
      {active && <Button variant="ghost" size="sm" onClick={() => { setQ(""); set({ q: null, frente: null, tema: null, tipo: null, album: null, de: null, ate: null, vinculo: null }); }}><X />Limpar</Button>}
    </div>
  );
}

function toggle(set: React.Dispatch<React.SetStateAction<Set<string>>>, id: string) {
  set((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
}

function Gallery({ rows, selected, setSelected, trash }: { rows: Ev[]; selected: Set<string>; setSelected: React.Dispatch<React.SetStateAction<Set<string>>>; trash: boolean }) {
  const { set } = useUrlState();
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
      {rows.map((e) => (
        <li key={e.id} className={cn("group relative overflow-hidden rounded-card border bg-white transition", selected.has(e.id) ? "border-brand ring-2 ring-brand/30" : "border-line hover:border-brand-200")}>
          <button type="button" className="block w-full cursor-pointer text-left" onClick={() => set({ evidencia: e.id }, { resetPage: false })}>
            <div className={cn("aspect-[4/3] overflow-hidden bg-muted", trash && "opacity-60 grayscale")}><EvidenceThumb e={e} /></div>
            <div className="space-y-0.5 p-2.5">
              <p className="truncate text-[13px] font-medium">{e.title}</p>
              <p className="flex items-center gap-2 text-[11px] text-ink-muted">
                <span className="tabular">{formatDateBR(e.taken_on)}</span>
                {e.front_code && <FrontBadge code={e.front_code} />}
              </p>
              <p className="text-[11px] text-ink-muted">{Number(e.link_count) ? `${e.link_count} vínculo(s)` : "Sem vínculo"}{e.size_bytes ? ` · ${formatBytes(e.size_bytes)}` : ""}</p>
            </div>
          </button>
          <label className={cn("absolute left-2 top-2 grid size-7 cursor-pointer place-items-center rounded-md bg-white/90 shadow-sm transition", !selected.has(e.id) && "opacity-0 focus-within:opacity-100 group-hover:opacity-100")}>
            <Checkbox checked={selected.has(e.id)} onChange={() => toggle(setSelected, e.id)} aria-label={`Selecionar ${e.title}`} />
          </label>
        </li>
      ))}
    </ul>
  );
}

function ListView({ rows, selected, setSelected }: { rows: Ev[]; selected: Set<string>; setSelected: React.Dispatch<React.SetStateAction<Set<string>>> }) {
  const { set } = useUrlState();
  const all = rows.every((r) => selected.has(r.id));
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead className="bg-muted/70 text-xs text-ink-muted">
            <tr>
              <th className="w-10 px-4 py-2.5"><Checkbox checked={all} onChange={() => setSelected(all ? new Set() : new Set(rows.map((r) => r.id)))} aria-label="Selecionar todas" /></th>
              {["", "Título", "Data", "Tipo", "Frente", "Tema", "Vínculos", "Tamanho"].map((h, i) => <th key={i} className="whitespace-nowrap px-3 py-2.5 font-medium">{h}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((e) => {
              const Icon = fileIcon(e.evidence_type);
              return (
                <tr key={e.id} className="cursor-pointer hover:bg-brand-50/50" onClick={() => set({ evidencia: e.id }, { resetPage: false })}>
                  <td className="px-4 py-2" onClick={(ev) => ev.stopPropagation()}><Checkbox checked={selected.has(e.id)} onChange={() => toggle(setSelected, e.id)} aria-label={`Selecionar ${e.title}`} /></td>
                  <td className="px-3 py-2"><div className="size-10 overflow-hidden rounded-md">{e.thumbUrl ? <EvidenceThumb e={e} /> : <div className="grid size-full place-items-center bg-brand-50 text-brand"><Icon className="size-4" /></div>}</div></td>
                  <td className="max-w-xs px-3 py-2"><p className="truncate font-medium">{e.title}</p>{e.caption && <p className="truncate text-xs text-ink-muted">{e.caption}</p>}</td>
                  <td className="whitespace-nowrap px-3 py-2 tabular">{formatDateBR(e.taken_on)}</td>
                  <td className="px-3 py-2">{labelOf(EVIDENCE_TYPES, e.evidence_type)}</td>
                  <td className="px-3 py-2"><FrontBadge code={e.front_code} /></td>
                  <td className="max-w-48 truncate px-3 py-2 text-[13px] text-ink-muted">{e.theme_label ?? "—"}</td>
                  <td className="px-3 py-2 tabular">{Number(e.link_count) || "—"}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-ink-muted">{formatBytes(e.size_bytes) || (e.external_url ? "link" : "—")}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function BulkBar({ ids, trash, albums, currentAlbum, onClear }: { ids: string[]; trash: boolean; albums: Album[]; currentAlbum: Album | null; onClear: () => void }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [album, setAlbum] = React.useState("");
  const run = async (fn: (id: string) => Promise<{ ok: boolean; error?: string }>, msg: string) => {
    let fail = 0;
    for (const id of ids) { const r = await fn(id); if (!r.ok) fail++; }
    if (fail) toast.error(`${fail} item(ns) não puderam ser processados.`); else toast.success(msg);
    onClear();
    router.refresh();
  };
  return (
    <div className="sticky top-16 z-10 flex flex-wrap items-center gap-2 rounded-card border border-brand-200 bg-white px-4 py-2.5 shadow-md">
      <span className="text-sm font-medium">{ids.length} selecionada(s)</span>
      {trash ? (
        <>
          <Button size="sm" variant="secondary" onClick={() => run((id) => trashEvidenceAction(id, false), "Evidências restauradas.")}><Undo2 />Restaurar</Button>
          <Button size="sm" variant="danger-ghost" onClick={async () => {
            if (!(await confirm({ title: `Excluir ${ids.length} evidência(s) definitivamente?`, description: "Os arquivos serão apagados do armazenamento. Esta operação não pode ser desfeita; o registro permanece apenas no histórico de auditoria.", confirmLabel: "Excluir definitivamente" }))) return;
            run((id) => purgeEvidenceAction(id), "Evidências excluídas definitivamente.");
          }}><Trash2 />Excluir definitivamente</Button>
        </>
      ) : (
        <>
          <Select aria-label="Álbum de destino" className="h-8 w-auto" value={album} onChange={(e) => setAlbum(e.target.value)}>
            <option value="">Adicionar ao álbum…</option>
            {albums.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
          <Button size="sm" variant="secondary" disabled={!album} onClick={async () => {
            const r = await albumItemsAction(album, ids, "add");
            if (!r.ok) return toast.error(r.error);
            toast.success("Adicionadas ao álbum."); onClear(); router.refresh();
          }}><FolderPlus />Adicionar</Button>
          {currentAlbum && <Button size="sm" variant="secondary" onClick={async () => {
            const r = await albumItemsAction(currentAlbum.id, ids, "remove");
            if (!r.ok) return toast.error(r.error);
            toast.success("Removidas do álbum."); onClear(); router.refresh();
          }}>Remover do álbum</Button>}
          <Button size="sm" variant="danger-ghost" onClick={async () => {
            if (!(await confirm({ title: `Mover ${ids.length} evidência(s) para a lixeira?`, description: "Elas deixam de aparecer nos registros, mas podem ser restauradas pela lixeira.", confirmLabel: "Mover para lixeira" }))) return;
            run((id) => trashEvidenceAction(id, true), "Evidências movidas para a lixeira.");
          }}><Trash2 />Mover para lixeira</Button>
        </>
      )}
      <Button size="sm" variant="ghost" className="ml-auto" onClick={onClear}><X />Limpar seleção</Button>
    </div>
  );
}

function AlbumsGrid({ albums, onEdit }: { albums: Album[]; onEdit: (a: Album | "new") => void }) {
  const { set } = useUrlState();
  if (!albums.length) return <Card><EmptyState icon={FolderOpen} title="Nenhum álbum criado" description="Agrupe evidências por inspeção, treinamento, campanha, semana, tema, frente ou reunião." action={<Button size="sm" onClick={() => onEdit("new")}><FolderPlus />Novo álbum</Button>} /></Card>;
  return (
    <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
      {albums.map((a) => (
        <li key={a.id} className="group overflow-hidden rounded-card border border-line bg-white transition hover:border-brand-200">
          <button type="button" className="block w-full cursor-pointer text-left" onClick={() => set({ visao: null, album: a.id })}>
            <div className="grid aspect-[16/10] place-items-center overflow-hidden bg-brand-50 text-brand">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {a.thumbUrl ? <img src={a.thumbUrl} alt="" className="size-full object-cover" /> : <FolderOpen className="size-8" aria-hidden />}
            </div>
            <div className="p-3">
              <p className="truncate font-medium">{a.name}</p>
              <p className="mt-0.5 flex items-center gap-2 text-xs text-ink-muted">{labelOf(ALBUM_KINDS, a.kind)} · {a.item_count} item(ns) {a.front_code && <FrontBadge code={a.front_code} />}</p>
            </div>
          </button>
          <div className="flex justify-end border-t border-line px-2 py-1.5">
            <Button size="sm" variant="ghost" onClick={() => onEdit(a)}><Pencil />Editar</Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function AlbumDialog({ album, onClose }: { album: Album | null; onClose: () => void }) {
  const lookups = useLookups();
  const router = useRouter();
  const confirm = useConfirm();
  const { set } = useUrlState();
  const [v, setV] = React.useState({ name: album?.name ?? "", kind: album?.kind ?? "inspecao", description: album?.description ?? "", front_id: album?.front_id ?? "" });
  const [busy, setBusy] = React.useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm" title={album ? "Editar álbum" : "Novo álbum"}>
        <form onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const r = await saveAlbumAction(album?.id ?? null, { ...v, kind: v.kind as never, front_id: v.front_id || null });
          setBusy(false);
          if (!r.ok) return toast.error(r.error);
          toast.success(album ? "Álbum atualizado." : "Álbum criado.");
          onClose();
          router.refresh();
        }}>
          <div className="space-y-4 px-6 py-5">
            <div className="flex flex-col gap-1.5"><Label htmlFor="al-name">Nome</Label><Input id="al-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} required /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5"><Label htmlFor="al-kind">Tipo</Label><Select id="al-kind" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })}>{ALBUM_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</Select></div>
              <div className="flex flex-col gap-1.5"><Label htmlFor="al-front">Frente</Label><Select id="al-front" value={v.front_id} onChange={(e) => setV({ ...v, front_id: e.target.value })}><option value="">Transversal</option>{lookups.fronts.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</Select></div>
            </div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="al-desc">Descrição</Label><Textarea id="al-desc" rows={2} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></div>
          </div>
          <DialogFooter>
            {album && <Button type="button" variant="danger-ghost" className="mr-auto" onClick={async () => {
              if (!(await confirm({ title: "Excluir álbum?", description: "As evidências não são apagadas; apenas o agrupamento é removido.", confirmLabel: "Excluir álbum" }))) return;
              const r = await deleteAlbumAction(album.id);
              if (!r.ok) return toast.error(r.error);
              toast.success("Álbum excluído."); onClose(); set({ album: null }); router.refresh();
            }}><Trash2 />Excluir</Button>}
            <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
            <Button type="submit" loading={busy}>Salvar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface Detail {
  evidence: Ev & { storage_path: string | null; mime_type: string | null };
  links: { fk: EvidenceFk; id: string; label: string; title: string }[];
  albums: { id: string; name: string }[];
  history: HistoryEntry[];
}

function EvidenceDetail({ id, albums, currentAlbum, onClose }: { id: string; albums: Album[]; currentAlbum: Album | null; onClose: () => void }) {
  const [d, setD] = React.useState<Detail | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [editing, setEditing] = React.useState(false);
  const [addAlbum, setAddAlbum] = React.useState("");
  const router = useRouter();
  const confirm = useConfirm();
  const load = React.useCallback(() => evidenceDetailAction(id).then((r) => (r.ok ? setD(r.data as Detail) : setError(r.error))), [id]);
  React.useEffect(() => { load(); }, [load]);
  if (error) return <p className="p-6 text-sm text-danger">{error}</p>;
  if (!d) return <div className="space-y-3 p-6"><Skeleton className="aspect-video" /><Skeleton className="h-10" /><Skeleton className="h-10" /></div>;
  const e = d.evidence;
  const trashed = !!e.deleted_at;
  const changed = () => { load(); router.refresh(); };
  const isImage = e.mime_type?.startsWith("image/");
  const isPdf = e.mime_type === "application/pdf";
  const Icon = fileIcon(e.evidence_type);
  return (
    <div className="divide-y divide-line">
      <div className="bg-muted/60 p-4">
        {isImage && e.fileUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={e.fileUrl} alt={e.caption ?? e.title} className="mx-auto max-h-[52vh] rounded-lg object-contain" />
        ) : (
          <div className="grid place-items-center gap-2 py-10 text-brand"><Icon className="size-12" aria-hidden /><p className="text-sm text-ink-muted">{e.original_name ?? e.external_url}</p></div>
        )}
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {e.external_url ? <Button size="sm" variant="secondary" onClick={() => openEvidence(e.id, "preview")}><ExternalLink />Abrir link</Button> : (
            <>
              {(isImage || isPdf) && <Button size="sm" variant="secondary" onClick={() => openEvidence(e.id, "preview")}><ExternalLink />Abrir em nova aba</Button>}
              <Button size="sm" variant="secondary" onClick={() => openEvidence(e.id, "download")}><Download />Baixar</Button>
            </>
          )}
        </div>
      </div>
      {trashed && (
        <div className="flex flex-wrap items-center gap-2 bg-danger-bg px-6 py-3 text-sm text-danger">
          Na lixeira desde {formatDateTimeBR(e.deleted_at!)}.
          <Button size="sm" variant="secondary" className="ml-auto" onClick={async () => { const r = await trashEvidenceAction(id, false); if (!r.ok) return toast.error(r.error); toast.success("Evidência restaurada."); changed(); }}><Undo2 />Restaurar</Button>
          <Button size="sm" variant="danger" onClick={async () => {
            if (!(await confirm({ title: "Excluir definitivamente?", description: "O arquivo será apagado do armazenamento e não poderá ser recuperado.", confirmLabel: "Excluir definitivamente" }))) return;
            const r = await purgeEvidenceAction(id); if (!r.ok) return toast.error(r.error);
            toast.success("Evidência excluída definitivamente."); router.refresh(); onClose();
          }}><Trash2 />Excluir definitivamente</Button>
        </div>
      )}
      {editing ? <MetaForm e={e} onDone={() => { setEditing(false); changed(); }} onCancel={() => setEditing(false)} /> : (
        <div className="px-6 py-5">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <h3 className="text-base font-semibold">{e.title}</h3>
              {e.caption && <p className="mt-0.5 text-sm text-ink-muted">{e.caption}</p>}
            </div>
            {!trashed && <Button size="sm" variant="secondary" onClick={() => setEditing(true)}><Pencil />Editar</Button>}
          </div>
          {e.description && <p className="mt-3 whitespace-pre-wrap text-sm">{e.description}</p>}
          <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
            <div><dt className="text-xs text-ink-muted">Data</dt><dd>{formatDateBR(e.taken_on)}</dd></div>
            <div><dt className="text-xs text-ink-muted">Tipo</dt><dd>{labelOf(EVIDENCE_TYPES, e.evidence_type)}</dd></div>
            <div><dt className="text-xs text-ink-muted">Frente</dt><dd><FrontBadge code={e.front_code} /></dd></div>
            <div className="col-span-2"><dt className="text-xs text-ink-muted">Tema</dt><dd>{e.theme_label ?? "—"}</dd></div>
            <div><dt className="text-xs text-ink-muted">Tamanho</dt><dd>{formatBytes(e.size_bytes) || "—"}{e.width ? ` · ${e.width}×${e.height}` : ""}</dd></div>
            <div className="col-span-full"><dt className="text-xs text-ink-muted">Enviada em</dt><dd>{formatDateTimeBR(e.created_at)}{e.original_name ? ` · ${e.original_name}` : ""}</dd></div>
          </dl>
        </div>
      )}
      <div className="px-6 py-5">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Link2 className="size-4 text-brand" />Registros vinculados ({d.links.length})</h3>
        {d.links.length === 0 ? <p className="text-[13px] text-ink-muted">Sem vínculo. Vincule a partir do registro (ação, tema, inspeção…) usando &ldquo;Vincular existente&rdquo;.</p> : (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {d.links.map((l) => (
              <li key={`${l.fk}:${l.id}`} className="flex items-center gap-3 px-3 py-2 text-sm">
                <Badge>{l.label}</Badge>
                <Link href={`/r/${l.fk}/${l.id}`} className="flex flex-1 items-center gap-1 truncate hover:text-brand">{l.title}<ArrowUpRight className="size-3.5 shrink-0" /></Link>
                {!trashed && <Button size="icon-sm" variant="ghost" aria-label="Desvincular" title="Desvincular" onClick={async () => {
                  const r = await unlinkEvidenceAction(id, { fk: l.fk, id: l.id });
                  if (!r.ok) return toast.error(r.error);
                  toast.success("Vínculo removido."); changed();
                }}><X /></Button>}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="px-6 py-5">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold"><FolderOpen className="size-4 text-brand" />Álbuns</h3>
        <div className="flex flex-wrap gap-2">
          {d.albums.length === 0 && <p className="text-[13px] text-ink-muted">Não está em nenhum álbum.</p>}
          {d.albums.map((a) => (
            <span key={a.id} className="inline-flex items-center gap-1 rounded-full bg-brand-50 py-0.5 pl-2.5 pr-1 text-xs text-brand-700">
              {a.name}
              {!trashed && <button type="button" className="cursor-pointer rounded-full p-0.5 hover:bg-brand-100" aria-label={`Remover do álbum ${a.name}`} onClick={async () => { const r = await albumItemsAction(a.id, [id], "remove"); if (!r.ok) return toast.error(r.error); changed(); }}><X className="size-3" /></button>}
            </span>
          ))}
        </div>
        {!trashed && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Select className="h-8 w-auto" value={addAlbum} onChange={(ev) => setAddAlbum(ev.target.value)} aria-label="Adicionar a álbum">
              <option value="">Adicionar a um álbum…</option>
              {albums.filter((a) => !d.albums.some((x) => x.id === a.id)).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
            <Button size="sm" variant="secondary" disabled={!addAlbum} onClick={async () => { const r = await albumItemsAction(addAlbum, [id], "add"); if (!r.ok) return toast.error(r.error); setAddAlbum(""); changed(); }}><Plus />Adicionar</Button>
            {currentAlbum && d.albums.some((a) => a.id === currentAlbum.id) && (isImage || e.thumbUrl) && (
              <Button size="sm" variant="ghost" disabled={currentAlbum.cover_evidence_id === id} onClick={async () => { const r = await setAlbumCoverAction(currentAlbum.id, id); if (!r.ok) return toast.error(r.error); toast.success("Capa do álbum definida."); router.refresh(); }}>
                {currentAlbum.cover_evidence_id === id ? <><Check />Capa do álbum</> : <><Star />Usar como capa</>}
              </Button>
            )}
          </div>
        )}
      </div>
      {!trashed && (
        <div className="px-6 py-4">
          <Button variant="danger-ghost" size="sm" onClick={async () => {
            if (!(await confirm({ title: "Mover para a lixeira?", description: d.links.length ? `A evidência deixa de aparecer em ${d.links.length} registro(s) vinculado(s), mas pode ser restaurada.` : "Ela pode ser restaurada pela lixeira.", confirmLabel: "Mover para lixeira" }))) return;
            const r = await trashEvidenceAction(id, true); if (!r.ok) return toast.error(r.error);
            toast.success("Evidência movida para a lixeira."); router.refresh(); onClose();
          }}><Trash2 />Mover para a lixeira</Button>
        </div>
      )}
      <div className="px-6 py-5">
        <h3 className="mb-3 text-sm font-semibold">Histórico</h3>
        <HistoryTimeline entries={d.history} />
      </div>
    </div>
  );
}

function MetaForm({ e, onDone, onCancel }: { e: Ev; onDone: () => void; onCancel: () => void }) {
  const lookups = useLookups();
  const [v, setV] = React.useState({ title: e.title, caption: e.caption ?? "", description: e.description ?? "", taken_on: e.taken_on, front_id: e.front_id ?? "", theme_id: e.theme_id ?? "", evidence_type: e.evidence_type });
  const [busy, setBusy] = React.useState(false);
  const themes = lookups.themes.filter((t) => !v.front_id || t.front_id === v.front_id);
  const upd = (k: keyof typeof v) => (ev: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV((s) => ({ ...s, [k]: ev.target.value }));
  return (
    <form className="grid gap-4 px-6 py-5 sm:grid-cols-2" onSubmit={async (ev) => {
      ev.preventDefault();
      setBusy(true);
      const r = await updateEvidenceAction(e.id, { ...v, evidence_type: v.evidence_type as never });
      setBusy(false);
      if (!r.ok) return toast.error(r.error);
      toast.success("Evidência atualizada.");
      onDone();
    }}>
      <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="ev-title">Título</Label><Input id="ev-title" value={v.title} onChange={upd("title")} required /></div>
      <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="ev-cap">Legenda</Label><Input id="ev-cap" value={v.caption} onChange={upd("caption")} /></div>
      <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="ev-desc">Descrição</Label><Textarea id="ev-desc" rows={2} value={v.description} onChange={upd("description")} /></div>
      <div className="flex flex-col gap-1.5"><Label htmlFor="ev-date">Data</Label><Input id="ev-date" type="date" max={todayISO()} value={v.taken_on} onChange={upd("taken_on")} required /></div>
      <div className="flex flex-col gap-1.5"><Label htmlFor="ev-type">Tipo</Label><Select id="ev-type" value={v.evidence_type} onChange={upd("evidence_type")}>{EVIDENCE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</Select></div>
      <div className="flex flex-col gap-1.5"><Label htmlFor="ev-front">Frente</Label><Select id="ev-front" value={v.front_id} onChange={(ev) => setV((s) => ({ ...s, front_id: ev.target.value, theme_id: "" }))}><option value="">Transversal</option>{lookups.fronts.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</Select></div>
      <div className="flex flex-col gap-1.5"><Label htmlFor="ev-theme">Tema</Label><Select id="ev-theme" value={v.theme_id} onChange={upd("theme_id")}><option value="">Sem tema</option>{themes.map((t) => <option key={t.id} value={t.id}>{t.number}. {t.name}</option>)}</Select></div>
      <div className="flex justify-end gap-2 sm:col-span-2"><Button type="button" variant="secondary" onClick={onCancel}>Cancelar</Button><Button type="submit" loading={busy}>Salvar</Button></div>
    </form>
  );
}
