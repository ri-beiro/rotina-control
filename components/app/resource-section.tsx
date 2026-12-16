"use client";
import * as React from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Plus, Search, Paperclip, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty";
import { CellValue, columnLabel } from "./cells";
import { usePanels } from "./panels";
import { useUrlState } from "./url-state";
import { getResource } from "@/lib/resources/registry";
import { cn } from "@/lib/utils";

export interface ResourceListData {
  rows: Record<string, unknown>[];
  total: number;
  page: number;
  pageSize: number;
}

/** Tabela de um cadastro com busca, filtro de status, ordenação, paginação e exportação CSV. */
export function ResourceSection({ resourceKey, data, toolbar, emptyHint, rowExtra }: {
  resourceKey: string;
  data: ResourceListData;
  toolbar?: React.ReactNode;
  emptyHint?: string;
  rowExtra?: (row: Record<string, unknown>) => React.ReactNode;
}) {
  const r = getResource(resourceKey);
  const panels = usePanels();
  const { get, set, pending } = useUrlState();
  const [q, setQ] = React.useState(get("q") ?? "");
  React.useEffect(() => {
    const h = setTimeout(() => { if ((get("q") ?? "") !== q) set({ q }); }, 350);
    return () => clearTimeout(h);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const deepLink = get("registro");
  React.useEffect(() => {
    if (deepLink && /^[0-9a-f-]{36}$/i.test(deepLink)) panels.openRecord(resourceKey, deepLink);
  }, [deepLink]); // eslint-disable-line react-hooks/exhaustive-deps

  const sort = get("sort");
  const dir = get("dir") === "asc" ? "asc" : "desc";
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const hasFilters = !!(get("q") || get("status") || get("de") || get("ate") || get("frente"));

  const exportCsv = () => {
    const cols = r.columns;
    const header = cols.map((c) => columnLabel(r, c));
    const lines = data.rows.map((row) => cols.map((c) => {
      const v = c === "carrier_id" ? row.carrier_name : c === "front_id" ? row.front_code : row[c];
      const s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
      return `"${s.replace(/"/g, '""')}"`;
    }).join(";"));
    const blob = new Blob(["﻿" + [header.join(";"), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${r.key}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <div className="relative min-w-52 flex-1 sm:max-w-xs">
          <Search className="absolute left-2.5 top-2.5 size-4 text-ink-subtle" aria-hidden />
          <Input className="pl-8" placeholder={`Buscar em ${r.title.toLowerCase()}…`} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar" />
        </div>
        {r.statusOptions && (
          <Select aria-label="Status" className="w-auto min-w-40" value={get("status") ?? ""} onChange={(e) => set({ status: e.target.value })}>
            <option value="">Todos os status</option>
            {r.statusOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        )}
        {toolbar}
        <div className="ml-auto flex gap-2">
          <Button variant="ghost" size="sm" onClick={exportCsv} disabled={!data.rows.length}><Download />CSV</Button>
          <Button size="sm" onClick={() => panels.openForm({ key: resourceKey })}><Plus />Novo(a) {r.singular.toLowerCase()}</Button>
        </div>
      </div>

      {data.rows.length === 0 ? (
        <EmptyState
          title={hasFilters ? "Nenhum registro encontrado com estes filtros" : `Nenhum registro de ${r.title.toLowerCase()}`}
          description={hasFilters ? "Ajuste ou limpe os filtros para ver outros registros." : emptyHint ?? "Os registros criados aqui alimentam automaticamente os indicadores e o acompanhamento semanal."}
          action={!hasFilters && <Button size="sm" onClick={() => panels.openForm({ key: resourceKey })}><Plus />Registrar</Button>}
        />
      ) : (
        <div className={cn("overflow-x-auto transition-opacity", pending && "opacity-60")}>
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/70 text-xs text-ink-muted">
              <tr>
                {r.columns.map((c) => {
                  const sortable = c !== "carrier_id" && c !== "front_id";
                  const activeSort = (sort ?? r.dateField) === c;
                  return (
                    <th key={c} scope="col" className="whitespace-nowrap px-4 py-2.5 font-medium" aria-sort={activeSort ? (dir === "asc" ? "ascending" : "descending") : undefined}>
                      {sortable ? (
                        <button type="button" className="inline-flex cursor-pointer items-center gap-1 hover:text-ink" onClick={() => set({ sort: c, dir: activeSort && dir === "desc" ? "asc" : "desc" })}>
                          {columnLabel(r, c)}
                          {activeSort && (dir === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
                        </button>
                      ) : columnLabel(r, c)}
                    </th>
                  );
                })}
                {r.evidenceFk && <th className="px-4 py-2.5 font-medium"><span className="sr-only">Evidências</span><Paperclip className="size-3.5" aria-hidden /></th>}
                {rowExtra && <th className="px-4 py-2.5"><span className="sr-only">Ações</span></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.rows.map((row) => (
                <tr key={String(row.id)} tabIndex={0} className="cursor-pointer hover:bg-brand-50/50 focus:bg-brand-50/60 focus:outline-none"
                  onClick={() => panels.openRecord(resourceKey, String(row.id))}
                  onKeyDown={(e) => { if (e.key === "Enter") panels.openRecord(resourceKey, String(row.id)); }}>
                  {r.columns.map((c, i) => (
                    <td key={c} className={cn("px-4 py-2.5 align-top", i === 1 || c === r.titleField ? "max-w-md" : "whitespace-nowrap")}>
                      <CellValue resource={r} col={c} row={row} />
                    </td>
                  ))}
                  {r.evidenceFk && <td className="px-4 py-2.5 text-xs text-ink-muted tabular">{Number(row.evidence_count ?? 0) || ""}</td>}
                  {rowExtra && <td className="px-4 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>{rowExtra(row)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination total={data.total} page={data.page} pages={pages} onPage={(p) => set({ page: p })} />
    </div>
  );
}

export function Pagination({ total, page, pages, onPage }: { total: number; page: number; pages: number; onPage: (p: number) => void }) {
  if (total === 0) return null;
  return (
    <div className="flex items-center justify-between border-t border-line px-4 py-2.5 text-xs text-ink-muted">
      <span>{total} registro(s)</span>
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon-sm" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Página anterior"><ChevronLeft /></Button>
        <span className="tabular">Página {page} de {pages}</span>
        <Button variant="ghost" size="icon-sm" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Próxima página"><ChevronRight /></Button>
      </div>
    </div>
  );
}
