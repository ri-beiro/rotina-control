import "server-only";
import { sql } from "./db";

/** Tabelas exportadas no backup lógico, em ordem compatível com as chaves estrangeiras. */
export const BACKUP_TABLES = [
  "fronts", "themes", "app_settings", "import_runs", "import_rows", "daily_routine_templates", "weekly_periods", "weekly_tracking",
  "carriers", "safety_incidents", "safety_trainings", "safety_inspections", "safety_observations", "masterplan_items",
  "activity_records", "quality_defects", "quality_inspections", "quality_documents", "quality_nonconformities", "quality_trainings",
  "carrier_pending_items", "carrier_contacts", "creco_records", "monthly_schedule", "daily_routine_entries", "action_plans",
  "action_subtasks", "action_comments", "action_history", "evidence_files", "evidence_albums", "evidence_album_items", "record_evidence",
  "presentations", "presentation_snapshots", "presentation_slides", "presentation_exports", "audit_logs",
] as const;

export async function buildBackup() {
  const s = sql();
  const out: Record<string, unknown[]> = {};
  for (const t of BACKUP_TABLES) {
    out[t] = [...(await s`select * from ${s(t)}`)];
  }
  return {
    format: "rotina-control-backup",
    version: 1,
    generated_at: new Date().toISOString(),
    note: "Backup lógico dos dados. Os arquivos de evidências ficam no Storage e devem ser copiados à parte (bucket evidencias).",
    tables: out,
  };
}
