/**
 * Restaura um backup lógico gerado em Configurações → Backup (ou GET /api/backup).
 *
 * Uso (banco com as migrations já aplicadas; TODOS os dados atuais serão substituídos):
 *   DATABASE_URL=postgres://... npx tsx scripts/restore-backup.ts caminho/backup.json --confirmar
 *
 * Os arquivos das evidências não fazem parte do JSON: copie o bucket "evidencias"
 * (e "apresentacoes") do Storage separadamente.
 */
import { readFileSync } from "node:fs";
import postgres from "postgres";

const ORDER = [
  "fronts", "themes", "app_settings", "import_runs", "import_rows", "daily_routine_templates", "weekly_periods", "weekly_tracking",
  "carriers", "safety_incidents", "safety_trainings", "safety_inspections", "safety_observations", "masterplan_items",
  "activity_records", "quality_defects", "quality_inspections", "quality_documents", "quality_nonconformities", "quality_trainings",
  "carrier_pending_items", "carrier_contacts", "creco_records", "monthly_schedule", "daily_routine_entries", "action_plans",
  "action_subtasks", "action_comments", "action_history", "evidence_files", "evidence_albums", "evidence_album_items", "record_evidence",
  "presentations", "presentation_snapshots", "presentation_slides", "presentation_exports", "audit_logs",
];
// colunas geradas não podem ser inseridas
const GENERATED: Record<string, string[]> = { weekly_periods: ["week_end"], monthly_schedule: ["month"] };

async function main() {
  const [file, flag] = process.argv.slice(2);
  if (!file || flag !== "--confirmar") {
    console.error("Uso: npx tsx scripts/restore-backup.ts backup.json --confirmar");
    process.exit(1);
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Defina DATABASE_URL.");
  const backup = JSON.parse(readFileSync(file, "utf8"));
  if (backup.format !== "rotina-control-backup") throw new Error("Arquivo não é um backup deste sistema.");
  const sql = postgres(url, { prepare: false, max: 1 });
  try {
    await sql.begin(async (t) => {
      // desativa gatilhos (auditoria, imutabilidade, defaults) durante a carga
      await t`set local session_replication_role = replica`;
      const jsonCols = new Set((await t`select table_name || '.' || column_name as k from information_schema.columns
                                          where table_schema = 'public' and data_type in ('json', 'jsonb')`).map((r) => r.k as string));
      await t.unsafe(`truncate ${[...ORDER].reverse().map((x) => `public.${x}`).join(", ")} cascade`);
      for (const table of ORDER) {
        const rows = (backup.tables[table] ?? []) as Record<string, unknown>[];
        if (!rows.length) continue;
        const skip = new Set(GENERATED[table] ?? []);
        const cols = Object.keys(rows[0]).filter((c) => !skip.has(c));
        for (let i = 0; i < rows.length; i += 500) {
          const chunk = rows.slice(i, i + 500).map((r) => Object.fromEntries(cols.map((c) => {
            const v = r[c];
            return [c, v !== null && jsonCols.has(`${table}.${c}`) ? t.json(v as never) : v];
          })));
          await t`insert into ${t(table)} ${t(chunk, cols)}`;
        }
        console.log(`${table}: ${rows.length}`);
      }
      await t`select setval('action_code_seq', greatest(1, coalesce((select max(substring(code from 4)::int) from action_plans where code ~ '^AC-[0-9]+$'), 0)), true)`;
      await t`select setval(pg_get_serial_sequence('audit_logs', 'id'), greatest(1, coalesce((select max(id) from audit_logs), 1)), true)`;
    });
    console.log("Restauração concluída.");
  } finally {
    await sql.end();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
