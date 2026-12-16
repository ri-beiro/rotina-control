"use client";
import * as React from "react";
import { formatDateTimeBR } from "@/lib/domain/dates";
import { AUDIT_KINDS, labelOf } from "@/lib/domain/labels";
import type { ResourceDef } from "@/lib/resources/registry";
import { cn } from "@/lib/utils";

export interface HistoryEntry {
  id: number | string;
  at: string;
  actor: string;
  change_kind: string;
  changed_fields: string[] | null;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
}

const HIDDEN = new Set(["id", "created_at", "updated_at", "import_run_id", "front_id", "lineage_id"]);

function show(v: unknown): string {
  if (v == null || v === "") return "vazio";
  if (typeof v === "boolean") return v ? "sim" : "não";
  if (typeof v === "object") return Array.isArray(v) ? `${v.length} item(ns)` : "…";
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s.split("-").reverse().join("/");
  return s.length > 80 ? `${s.slice(0, 80)}…` : s;
}

export function HistoryTimeline({ entries, resource }: { entries: HistoryEntry[]; resource?: ResourceDef }) {
  if (!entries.length) return <p className="text-[13px] text-ink-muted">Sem alterações registradas.</p>;
  const label = (f: string) => resource?.fields.find((x) => x.name === f)?.label ?? f.replace(/_/g, " ");
  return (
    <ol className="relative space-y-4 border-l border-line pl-5">
      {entries.map((e) => {
        const tone = e.change_kind === "exclusao" ? "bg-danger" : e.change_kind === "conclusao" ? "bg-success" : e.change_kind === "criacao" ? "bg-brand" : "bg-cyan";
        const fields = (e.changed_fields ?? []).filter((f) => !HIDDEN.has(f));
        return (
          <li key={e.id} className="relative">
            <span className={cn("absolute -left-[25px] top-1.5 size-2.5 rounded-full ring-4 ring-white", tone)} aria-hidden />
            <p className="text-[13px] font-medium text-ink">{labelOf(AUDIT_KINDS, e.change_kind)}</p>
            <p className="text-[11px] text-ink-muted">{formatDateTimeBR(e.at)} · {e.actor}</p>
            {fields.length > 0 && (
              <ul className="mt-1.5 space-y-0.5 text-xs text-ink-muted">
                {fields.slice(0, 8).map((f) => (
                  <li key={f}>
                    <span className="font-medium text-ink">{label(f)}</span>: <span className="line-through decoration-ink-subtle/60">{show(e.old_data?.[f])}</span> → {show(e.new_data?.[f])}
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}
