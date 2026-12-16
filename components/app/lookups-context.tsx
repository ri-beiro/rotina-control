"use client";
import * as React from "react";
import type { Lookups } from "@/lib/server/lookups";

const Ctx = React.createContext<Lookups | null>(null);

export function LookupsProvider({ value, children }: { value: Lookups; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLookups(): Lookups {
  const v = React.useContext(Ctx);
  if (!v) throw new Error("LookupsProvider ausente");
  return v;
}

export function useFrontCode() {
  const l = useLookups();
  return React.useCallback((frontId: string | null | undefined) => l.fronts.find((f) => f.id === frontId)?.code ?? null, [l]);
}

/** Lista de opções configurável (app_settings.options). */
export function useOptionList(key: string | undefined): { value: string; label: string }[] {
  const l = useLookups();
  if (!key) return [];
  const raw = (l.options as Record<string, unknown>)[key];
  if (!Array.isArray(raw)) return [];
  return raw.map((o) => (typeof o === "string" ? { value: o, label: o.charAt(0).toUpperCase() + o.slice(1) } : (o as { value: string; label: string })));
}
