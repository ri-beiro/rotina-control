import "server-only";
import { sql } from "./db";
import { EVIDENCE_FK_TABLE, RESOURCES, type EvidenceFk } from "@/lib/resources/registry";
import type { FrontCode } from "@/lib/domain/labels";

/** Nome legível de cada tabela auditada. */
export const TABLE_LABELS: Record<string, string> = {
  ...Object.fromEntries(RESOURCES.filter((r) => r.table !== "activity_records").map((r) => [r.table, r.title])),
  activity_records: "Atividades (DDS, campanhas, reuniões)",
  action_plans: "Plano de ação",
  action_subtasks: "Subtarefas de ações",
  daily_routine_entries: "Rotina diária",
  daily_routine_templates: "Modelos da rotina diária",
  weekly_tracking: "Acompanhamento semanal",
  weekly_periods: "Semanas",
  themes: "Temas",
  evidence_files: "Evidências",
  evidence_albums: "Álbuns",
  evidence_album_items: "Itens de álbum",
  record_evidence: "Vínculos de evidências",
  carrier_contacts: "Contatos com transportadoras",
  presentations: "Apresentações",
  presentation_slides: "Slides",
  app_settings: "Configurações",
  import_runs: "Importações",
  fronts: "Frentes",
};

const TABLE_FK: Record<string, EvidenceFk> = Object.fromEntries(
  (Object.entries(EVIDENCE_FK_TABLE) as [EvidenceFk, { table: string }][]).map(([fk, v]) => [v.table, fk]),
);

export interface HistoryFilters { table?: string; kind?: string; q?: string; from?: string; to?: string; front?: FrontCode; page?: number }

export async function listAudit(f: HistoryFilters) {
  const s = sql();
  const conds = [s`true`];
  if (f.table && TABLE_LABELS[f.table]) conds.push(s`table_name = ${f.table}`);
  if (f.kind) conds.push(s`change_kind = ${f.kind}`);
  if (f.front) conds.push(s`front_code = ${f.front}`);
  if (f.from) conds.push(s`at >= (${f.from}::date)::timestamp at time zone 'America/Sao_Paulo'`);
  if (f.to) conds.push(s`at < ((${f.to}::date + 1)::timestamp at time zone 'America/Sao_Paulo')`);
  if (f.q?.trim()) {
    const like = `%${f.q.trim()}%`;
    conds.push(s`(f_unaccent(coalesce(new_data::text, old_data::text, '')) ilike f_unaccent(${like}) or f_unaccent(coalesce(summary, '')) ilike f_unaccent(${like}))`);
  }
  const where = conds.reduce((a, b) => s`${a} and ${b}`);
  const pageSize = 50;
  const page = Math.max(1, f.page ?? 1);
  const rows = await s`
    select id, at, actor, table_name, record_id, operation, change_kind, front_code, summary, changed_fields,
           old_data, new_data, count(*) over() as total_count
      from audit_logs where ${where}
     order by at desc, id desc limit ${pageSize} offset ${(page - 1) * pageSize}`;
  const total = rows.length ? Number(rows[0].total_count) : 0;
  return {
    rows: rows.map((r) => {
      const data = (r.new_data ?? r.old_data ?? {}) as Record<string, unknown>;
      const title = ["code", "title", "name", "document_number", "topic", "description", "area", "incident_type"]
        .map((k) => data[k]).find((v) => typeof v === "string" && v.trim()) as string | undefined;
      const fk = TABLE_FK[r.table_name as string];
      return {
        id: String(r.id), at: r.at as string, actor: r.actor as string, table_name: r.table_name as string,
        table_label: TABLE_LABELS[r.table_name as string] ?? (r.table_name as string), record_id: r.record_id as string | null,
        change_kind: r.change_kind as string, front_code: r.front_code as string | null,
        title: (data.code && data.title ? `${data.code} · ${data.title}` : title)?.slice(0, 140) ?? null,
        changed_fields: (r.changed_fields as string[] | null) ?? [],
        old_data: r.old_data, new_data: r.new_data,
        href: fk && r.record_id && r.change_kind !== "exclusao" ? `/r/${fk}/${r.record_id}` : null,
      };
    }),
    total, page, pageSize,
  };
}

/** Registros excluídos logicamente que podem ser restaurados. */
export async function listDeleted() {
  const s = sql();
  const out: { key: string; label: string; id: string; title: string; deleted_at: string }[] = [];
  const keys = new Set<string>();
  for (const r of RESOURCES) {
    if (!r.softDelete) continue;
    const tableKey = r.table + JSON.stringify(r.fixed ?? {});
    if (keys.has(tableKey)) continue;
    keys.add(tableKey);
    const fixed = r.fixed ? Object.entries(r.fixed).map(([k, v]) => s`and ${s(k)} = ${v}`).reduce((a, b) => s`${a} ${b}`, s``) : s``;
    const rows = await s`select id, ${s(r.titleField)}::text as title, deleted_at ${r.key === "actions" ? s`, code` : s``}
                           from ${s(r.table)} where deleted_at is not null ${fixed} order by deleted_at desc limit 200`;
    for (const row of rows) out.push({ key: r.key, label: r.title, id: row.id as string, title: (row.code ? `${row.code} · ` : "") + String(row.title ?? "—"), deleted_at: row.deleted_at as string });
  }
  return out.sort((a, b) => b.deleted_at.localeCompare(a.deleted_at));
}
