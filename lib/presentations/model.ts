/**
 * Modelo de slide compartilhado entre servidor (geração e exportação) e cliente (editor).
 * Sem dependências de servidor: pode ser importado por componentes cliente.
 */
import { z } from "zod";

export const SLIDE_W = 13.333; // polegadas (16:9)
export const SLIDE_H = 7.5;

export const BRAND = {
  blue: "005EB8",
  navy: "0B2545",
  cyan: "00ACED",
  sky: "60CBF4",
  bg: "F2F7FC",
  line: "D5DEE8",
  text: "1F2933",
  muted: "5B6B7C",
  danger: "C62828",
  warning: "B26A00",
  success: "2E7D32",
} as const;

export const FRONT_COLORS: Record<string, string> = { seguranca: "005EB8", qualidade: "00ACED", canhotos: "7B5CD6" };
export const FRONT_NAMES: Record<string, string> = { seguranca: "Segurança", qualidade: "Qualidade", canhotos: "Canhotos" };

export const SLIDE_KEYS = [
  "capa", "resumo", "seguranca", "evidencias_seguranca", "qualidade", "evidencias_qualidade",
  "canhotos", "evidencias_canhotos", "plano_acao", "proximos_passos",
] as const;
export type SlideKey = (typeof SLIDE_KEYS)[number] | "personalizado";

export const SLIDE_KEY_LABELS: Record<string, string> = {
  capa: "Capa",
  resumo: "Resumo executivo",
  seguranca: "Segurança",
  evidencias_seguranca: "Evidências de Segurança",
  qualidade: "Qualidade",
  evidencias_qualidade: "Evidências de Qualidade",
  canhotos: "Canhotos",
  evidencias_canhotos: "Evidências e tratativas",
  plano_acao: "Plano de ação",
  proximos_passos: "Próximos passos",
  personalizado: "Slide adicional",
};

export type SlideLayout = "capa" | "conteudo" | "evidencias";
export type KpiTone = "neutral" | "danger" | "warning" | "success";

const kpi = z.object({
  id: z.string().max(60),
  label: z.string().max(60),
  value: z.string().max(30),
  hint: z.string().max(80).default(""),
  tone: z.enum(["neutral", "danger", "warning", "success"]).default("neutral"),
  enabled: z.boolean().default(true),
});
const block = z.object({
  id: z.string().max(60),
  heading: z.string().max(80),
  items: z.array(z.string().max(400)).max(12),
});
const series = z.object({
  name: z.string().max(60),
  values: z.array(z.number().finite().nullable()).max(24),
  color: z.string().regex(/^[0-9A-Fa-f]{6}$/),
});
const chart = z.object({
  id: z.string().max(60),
  title: z.string().max(80),
  kind: z.enum(["column", "bar", "line"]),
  categories: z.array(z.string().max(40)).max(24),
  series: z.array(series).min(1).max(4),
  showValues: z.boolean().default(true),
  enabled: z.boolean().default(true),
  unit: z.enum(["number", "brl", "percent"]).default("number"),
});
const table = z.object({
  title: z.string().max(80),
  columns: z.array(z.string().max(40)).min(1).max(7),
  rows: z.array(z.array(z.string().max(200))).max(40),
  enabled: z.boolean().default(true),
});
const image = z.object({
  evidenceId: z.string().uuid(),
  title: z.string().max(200),
  caption: z.string().max(200).default(""),
  date: z.string().nullable().default(null),
  result: z.string().max(200).default(""),
  path: z.string().nullable(),
  thumb: z.string().nullable(),
  mime: z.string().nullable(),
  width: z.number().nullable(),
  height: z.number().nullable(),
});

export const slideContentSchema = z.object({
  key: z.string().max(40),
  title: z.string().trim().min(1, "Informe o título do slide.").max(120),
  subtitle: z.string().max(200).default(""),
  front: z.enum(["seguranca", "qualidade", "canhotos"]).nullable().default(null),
  kpis: z.array(kpi).max(8).default([]),
  blocks: z.array(block).max(3).default([]),
  chart: chart.nullable().default(null),
  table: table.nullable().default(null),
  images: z.array(image).max(6).default([]),
  /** Capa: frentes exibidas */
  fronts: z.array(z.string()).max(3).default([]),
  notes: z.string().max(2000).default(""),
});

export type SlideContent = z.infer<typeof slideContentSchema>;
export type Kpi = z.infer<typeof kpi>;
export type TextBlock = z.infer<typeof block>;
export type ChartSpec = z.infer<typeof chart>;
export type TableSpec = z.infer<typeof table>;
export type SlideImage = z.infer<typeof image>;

export interface SlideRecord {
  id: string;
  position: number;
  layout: SlideLayout;
  hidden: boolean;
  content: SlideContent;
}

export interface DeckMeta {
  title: string;
  periodLabel: string;
  generatedAt: string;
  appTitle: string;
}

export function formatValue(v: number | null | undefined, unit: ChartSpec["unit"]): string {
  if (v == null || !Number.isFinite(v)) return "—";
  if (unit === "brl") {
    if (Math.abs(v) >= 1000) return "R$ " + (v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mil";
    return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }
  if (unit === "percent") return v.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";
  return v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
}
