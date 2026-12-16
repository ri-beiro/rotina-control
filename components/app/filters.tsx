"use client";
import * as React from "react";
import { X } from "lucide-react";
import { Select, Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useUrlState } from "./url-state";
import { FRONTS } from "@/lib/domain/labels";
import { addDays, endOfMonth, startOfMonth, startOfWeek, todayISO, addMonths } from "@/lib/domain/dates";

/** Filtros globais: frente e período (semana, mês ou datas). */
export function GlobalFilters({ showFront = true, showPeriod = true, children }: { showFront?: boolean; showPeriod?: boolean; children?: React.ReactNode }) {
  const { get, set, pending } = useUrlState();
  const today = todayISO();
  const presets: Record<string, [string, string]> = {
    semana: [startOfWeek(today), addDays(startOfWeek(today), 6)],
    semana_anterior: [addDays(startOfWeek(today), -7), addDays(startOfWeek(today), -1)],
    mes: [startOfMonth(today), endOfMonth(today)],
    mes_anterior: [startOfMonth(addMonths(today, -1)), endOfMonth(addMonths(today, -1))],
    ultimos_30: [addDays(today, -29), today],
  };
  const from = get("de") ?? "";
  const to = get("ate") ?? "";
  const preset = Object.entries(presets).find(([, [a, b]]) => a === from && b === to)?.[0] ?? (from || to ? "personalizado" : "");
  const active = !!(get("frente") || from || to);
  return (
    <div className="flex flex-wrap items-center gap-2" aria-busy={pending}>
      {showFront && (
        <Select aria-label="Frente" className="h-9 w-auto min-w-40" value={get("frente") ?? ""} onChange={(e) => set({ frente: e.target.value })}>
          <option value="">Todas as frentes</option>
          {FRONTS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
        </Select>
      )}
      {showPeriod && (
        <>
          <Select aria-label="Período" className="h-9 w-auto min-w-44" value={preset} onChange={(e) => {
            const v = e.target.value;
            if (!v) return set({ de: null, ate: null });
            if (v === "personalizado") return set({ de: from || startOfMonth(today), ate: to || today });
            set({ de: presets[v][0], ate: presets[v][1] });
          }}>
            <option value="">Todo o período</option>
            <option value="semana">Esta semana</option>
            <option value="semana_anterior">Semana anterior</option>
            <option value="mes">Este mês</option>
            <option value="mes_anterior">Mês anterior</option>
            <option value="ultimos_30">Últimos 30 dias</option>
            <option value="personalizado">Personalizado…</option>
          </Select>
          {preset === "personalizado" && (
            <div className="flex items-center gap-1.5">
              <Input type="date" aria-label="Data inicial" className="h-9 w-auto" value={from} onChange={(e) => set({ de: e.target.value })} />
              <span className="text-xs text-ink-muted">até</span>
              <Input type="date" aria-label="Data final" className="h-9 w-auto" value={to} onChange={(e) => set({ ate: e.target.value })} />
            </div>
          )}
        </>
      )}
      {children}
      {active && <Button variant="ghost" size="sm" onClick={() => set({ frente: null, de: null, ate: null, status: null })}><X />Limpar filtros</Button>}
    </div>
  );
}
