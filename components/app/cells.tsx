"use client";
import * as React from "react";
import { Badge, FrontBadge } from "@/components/ui/badge";
import type { FieldDef, ResourceDef } from "@/lib/resources/registry";
import { formatDateBR, formatDateTimeBR } from "@/lib/domain/dates";
import { formatBRL, formatNumber, labelOf, toneOf } from "@/lib/domain/labels";
import { useOptionList } from "./lookups-context";

export const COLUMN_LABELS: Record<string, string> = {
  code: "Código",
  deviations_count: "Desvios",
  created_at: "Criado em",
  evidence_count: "Evidências",
};

export function columnLabel(r: ResourceDef, col: string) {
  return r.fields.find((f) => f.name === col)?.label ?? COLUMN_LABELS[col] ?? col;
}

export function CellValue({ resource, col, row }: { resource: ResourceDef; col: string; row: Record<string, unknown> }) {
  const f = resource.fields.find((x) => x.name === col);
  const v = row[col];
  return <FieldValue field={f} name={col} value={v} row={row} statusField={resource.statusField === col} />;
}

export function FieldValue({ field: f, name, value: v, row, statusField }: { field?: FieldDef; name: string; value: unknown; row: Record<string, unknown>; statusField?: boolean }) {
  const optionList = useOptionList(f?.optionsKey);
  if (name === "carrier_id") return <span>{(row.carrier_name as string) ?? "—"}</span>;
  if (name === "front_id") return <FrontBadge code={row.front_code as string} />;
  if (name === "theme_id") return <span>{(row.theme_label as string) ?? "—"}</span>;
  if (name === "created_at" || name === "updated_at") return <span className="tabular">{formatDateTimeBR(v as string)}</span>;
  if (name === "deviations_count") {
    const n = Number(v ?? 0);
    return n > 0 ? <Badge tone="warning">{n}</Badge> : <span className="text-ink-subtle">0</span>;
  }
  if (!f) return <span>{v == null || v === "" ? "—" : String(v)}</span>;
  if (v == null || v === "") return <span className="text-ink-subtle">—</span>;
  switch (f.type) {
    case "date":
      return <span className="tabular">{formatDateBR(v as string)}</span>;
    case "datetime":
      return <span className="tabular">{formatDateTimeBR(v as string)}</span>;
    case "money":
      return <span className="tabular">{formatBRL(Number(v))}</span>;
    case "int":
    case "number":
      return <span className="tabular">{formatNumber(Number(v), 2)}</span>;
    case "boolean":
      return v ? <Badge tone={name === "is_critical" ? "danger" : "brand"}>Sim</Badge> : <span className="text-ink-subtle">Não</span>;
    case "select": {
      const opts = f.options ?? optionList;
      if (f.options?.some((o) => o.tone) || statusField) return <Badge tone={toneOf(opts, String(v))} dot>{labelOf(opts, String(v))}</Badge>;
      return <span>{labelOf(opts, String(v))}</span>;
    }
    case "checklist": {
      const items = (v as { conforme: boolean | null }[]) ?? [];
      return <span>{items.length} itens</span>;
    }
    case "textarea":
      return <span className="line-clamp-2 whitespace-pre-line">{String(v)}</span>;
    default:
      return <span>{String(v)}</span>;
  }
}
