"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Search, X, ChevronDown, ArrowUpRight, Undo2, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, FrontBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty";
import { useUrlState } from "@/components/app/url-state";
import { Pagination } from "@/components/app/resource-section";
import { deleteRecordAction } from "@/app/actions/resources";
import { AUDIT_KINDS, FRONTS, labelOf } from "@/lib/domain/labels";
import { formatDateTimeBR } from "@/lib/domain/dates";
import { cn } from "@/lib/utils";

interface AuditRow {
  id: string; at: string; actor: string; table_name: string; table_label: string; record_id: string | null; change_kind: string;
  front_code: string | null; title: string | null; changed_fields: string[]; old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null; href: string | null;
}
const HIDDEN = new Set(["updated_at", "created_at", "id"]);
const KIND_TONE: Record<string, "success" | "danger" | "brand" | "warning" | "neutral" | "info"> = { criacao: "brand", exclusao: "danger", restauracao: "info", conclusao: "success", alteracao_prazo: "warning", alteracao_status: "info" };

function show(v: unknown): string {
  if (v == null || v === "") return "vazio";
  if (typeof v === "boolean") return v ? "sim" : "não";
  if (typeof v === "object") return Array.isArray(v) ? `${v.length} item(ns)` : JSON.stringify(v).slice(0, 80);
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s.split("-").reverse().join("/");
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return formatDateTimeBR(s);
  return s.length > 120 ? `${s.slice(0, 120)}…` : s;
}

export function HistoryView({ tab, audit, deleted, tables }: {
  tab: string; audit: { rows: AuditRow[]; total: number; page: number; pageSize: number } | null;
  deleted: { key: string; label: string; id: string; title: string; deleted_at: string }[] | null; tables: Record<string, string>;
}) {
  const { set } = useUrlState();
  return (
    <div className="space-y-5">
      <nav aria-label="Seções" className="flex gap-1 border-b border-line">
        {([["auditoria", "Trilha de auditoria"], ["excluidos", "Registros excluídos"]] as const).map(([k, label]) => (
          <button key={k} type="button" onClick={() => set({ aba: k === "auditoria" ? null : k })} aria-current={tab === k ? "page" : undefined}
            className={cn("-mb-px h-10 cursor-pointer border-b-2 px-3 text-[13px] font-medium", tab === k ? "border-brand text-brand" : "border-transparent text-ink-muted hover:text-ink")}>{label}</button>
        ))}
      </nav>
      {tab === "excluidos" && deleted ? <Deleted rows={deleted} /> : audit && <Audit data={audit} tables={tables} />}
    </div>
  );
}

function Audit({ data, tables }: { data: { rows: AuditRow[]; total: number; page: number; pageSize: number }; tables: Record<string, string> }) {
  const { get, set } = useUrlState();
  const [q, setQ] = React.useState(get("q") ?? "");
  const [open, setOpen] = React.useState<Set<string>>(new Set());
  React.useEffect(() => {
    const h = setTimeout(() => { if ((get("q") ?? "") !== q) set({ q }); }, 350);
    return () => clearTimeout(h);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const active = ["q", "modulo", "tipo", "frente", "de", "ate"].some((k) => get(k));
  const exportCsv = () => {
    const header = ["Data/hora", "Operador", "Módulo", "Operação", "Registro", "Campos alterados"];
    const lines = data.rows.map((r) => [formatDateTimeBR(r.at), r.actor, r.table_label, labelOf(AUDIT_KINDS, r.change_kind), r.title ?? r.record_id ?? "", r.changed_fields.join(", ")].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(";"));
    const blob = new Blob(["﻿" + [header.join(";"), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "historico.csv"; a.click(); URL.revokeObjectURL(a.href);
  };
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <div className="relative min-w-52 flex-1 sm:max-w-xs">
          <Search className="absolute left-2.5 top-2.5 size-4 text-ink-subtle" aria-hidden />
          <Input className="pl-8" placeholder="Buscar no conteúdo alterado…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar no histórico" />
        </div>
        <Select aria-label="Módulo" className="w-auto max-w-60" value={get("modulo") ?? ""} onChange={(e) => set({ modulo: e.target.value })}>
          <option value="">Todos os módulos</option>
          {Object.entries(tables).sort((a, b) => a[1].localeCompare(b[1], "pt-BR")).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Select aria-label="Tipo de alteração" className="w-auto" value={get("tipo") ?? ""} onChange={(e) => set({ tipo: e.target.value })}>
          <option value="">Todas as operações</option>
          {AUDIT_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
        </Select>
        <Select aria-label="Frente" className="w-auto" value={get("frente") ?? ""} onChange={(e) => set({ frente: e.target.value })}>
          <option value="">Todas as frentes</option>
          {FRONTS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
        </Select>
        <div className="flex items-center gap-1.5">
          <Input type="date" aria-label="Data inicial" className="w-auto" value={get("de") ?? ""} onChange={(e) => set({ de: e.target.value })} />
          <span className="text-xs text-ink-muted">a</span>
          <Input type="date" aria-label="Data final" className="w-auto" value={get("ate") ?? ""} onChange={(e) => set({ ate: e.target.value })} />
        </div>
        {active && <Button variant="ghost" size="sm" onClick={() => { setQ(""); set({ q: null, modulo: null, tipo: null, frente: null, de: null, ate: null }); }}><X />Limpar</Button>}
        <Button variant="ghost" size="sm" className="ml-auto" onClick={exportCsv} disabled={!data.rows.length}><Download />CSV</Button>
      </div>
      {data.rows.length === 0 ? <EmptyState title="Nenhuma alteração encontrada" description={active ? "Ajuste os filtros." : "As operações realizadas no sistema aparecem aqui automaticamente."} /> : (
        <ul className="divide-y divide-line">
          {data.rows.map((r) => {
            const fields = r.changed_fields.filter((f) => !HIDDEN.has(f));
            const expanded = open.has(r.id);
            return (
              <li key={r.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="w-36 text-xs text-ink-muted tabular">{formatDateTimeBR(r.at)}</span>
                  <Badge tone={KIND_TONE[r.change_kind] ?? "neutral"}>{labelOf(AUDIT_KINDS, r.change_kind)}</Badge>
                  <span className="text-xs font-medium text-ink-muted">{r.table_label}</span>
                  {r.front_code && <FrontBadge code={r.front_code} />}
                  <span className="min-w-0 flex-1 truncate text-sm">
                    {r.href ? <Link href={r.href} className="inline-flex items-center gap-1 hover:text-brand">{r.title ?? "Abrir registro"}<ArrowUpRight className="size-3.5" /></Link> : r.title ?? <span className="text-ink-subtle">—</span>}
                  </span>
                  <span className="text-xs text-ink-muted">{r.actor}</span>
                  {(fields.length > 0 || r.change_kind === "criacao" || r.change_kind === "exclusao") && (
                    <Button size="icon-sm" variant="ghost" aria-expanded={expanded} aria-label="Ver detalhes" onClick={() => setOpen((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })}>
                      <ChevronDown className={cn("transition", expanded && "rotate-180")} />
                    </Button>
                  )}
                </div>
                {expanded && (
                  <div className="mt-2 rounded-lg bg-muted/70 p-3 text-xs">
                    {fields.length > 0 ? (
                      <ul className="space-y-1">
                        {fields.map((f) => <li key={f}><span className="font-medium text-ink">{f.replace(/_/g, " ")}</span>: <span className="text-ink-muted line-through decoration-ink-subtle/60">{show(r.old_data?.[f])}</span> → {show(r.new_data?.[f])}</li>)}
                      </ul>
                    ) : (
                      <ul className="grid gap-1 sm:grid-cols-2">
                        {Object.entries(r.new_data ?? r.old_data ?? {}).filter(([k, v]) => !HIDDEN.has(k) && v != null && v !== "" && !k.endsWith("_id")).slice(0, 16).map(([k, v]) => <li key={k} className="truncate"><span className="font-medium text-ink">{k.replace(/_/g, " ")}</span>: {show(v)}</li>)}
                      </ul>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Pagination total={data.total} page={data.page} pages={Math.max(1, Math.ceil(data.total / data.pageSize))} onPage={(p) => set({ page: p })} />
    </Card>
  );
}

function Deleted({ rows }: { rows: { key: string; label: string; id: string; title: string; deleted_at: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  if (!rows.length) return <Card><EmptyState title="Nenhum registro excluído" description="Registros excluídos aparecem aqui e podem ser restaurados. Evidências excluídas ficam na lixeira da Central de evidências." /></Card>;
  return (
    <Card className="overflow-hidden">
      <p className="border-b border-line px-4 py-2.5 text-xs text-ink-muted">Evidências excluídas ficam na <Link href="/evidencias?visao=lixeira" className="text-brand hover:underline">lixeira da Central de evidências</Link>.</p>
      <table className="w-full text-left text-sm">
        <thead className="bg-muted/70 text-xs text-ink-muted"><tr><th className="px-4 py-2.5 font-medium">Excluído em</th><th className="px-4 py-2.5 font-medium">Cadastro</th><th className="px-4 py-2.5 font-medium">Registro</th><th className="px-4 py-2.5" /></tr></thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={`${r.key}:${r.id}`}>
              <td className="whitespace-nowrap px-4 py-2.5 text-xs text-ink-muted tabular">{formatDateTimeBR(r.deleted_at)}</td>
              <td className="px-4 py-2.5 text-[13px]">{r.label}</td>
              <td className="max-w-md truncate px-4 py-2.5">{r.title}</td>
              <td className="px-4 py-2.5 text-right">
                <Button size="sm" variant="secondary" loading={busy === r.id} onClick={async () => {
                  setBusy(r.id);
                  const res = await deleteRecordAction(r.key, r.id, false);
                  setBusy(null);
                  if (!res.ok) return toast.error(res.error);
                  toast.success("Registro restaurado.");
                  router.refresh();
                }}><Undo2 />Restaurar</Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
