import "server-only";
import { sql } from "./db";

export interface Lookups {
  fronts: { id: string; code: string; name: string; color: string }[];
  themes: { id: string; number: number; name: string; front_id: string; front_code: string; measure_type: string; expected_info: string | null; auto_source: string | null }[];
  carriers: { id: string; name: string }[];
  albums: { id: string; name: string; kind: string }[];
  options: Record<string, unknown>;
  alerts: { action_due_soon_days: number; document_expiry_days: number; carrier_no_return_days: number; theme_stale_days: number };
  criticalRule: { min_days_open: number | null; min_amount: number | null };
  holidays: string[];
  branding: { logo_path: string | null; app_title: string };
}

export async function loadLookups(): Promise<Lookups> {
  const s = sql();
  const [fronts, themes, carriers, albums, settings] = await Promise.all([
    s`select id, code, name, color from fronts order by sort_order`,
    s`select t.id, t.number, t.name, t.front_id, f.code as front_code, t.measure_type, t.expected_info, t.auto_source
        from themes t join fronts f on f.id = t.front_id where t.active order by t.number`,
    s`select id, name from carriers where deleted_at is null order by name`,
    s`select id, name, kind from evidence_albums where deleted_at is null order by created_at desc`,
    s`select key, value from app_settings`,
  ]);
  const st = Object.fromEntries(settings.map((r) => [r.key, r.value])) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  return {
    fronts: fronts as never,
    themes: themes as never,
    carriers: carriers as never,
    albums: albums as never,
    options: st.options ?? {},
    alerts: { action_due_soon_days: 3, document_expiry_days: 30, carrier_no_return_days: 7, theme_stale_days: 7, ...(st.alerts ?? {}) },
    criticalRule: { min_days_open: 60, min_amount: null, ...(st.carrier_critical_rule ?? {}) },
    holidays: (st.holidays as string[]) ?? [],
    branding: { logo_path: null, app_title: "Gestão Integrada", ...(st.branding ?? {}) },
  };
}

export async function loadSettings() {
  const rows = await sql()`select key, value from app_settings`;
  return Object.fromEntries(rows.map((r) => [r.key as string, r.value])) as Record<string, unknown>;
}
