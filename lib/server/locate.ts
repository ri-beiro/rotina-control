import "server-only";
import { sql } from "./db";
import { EVIDENCE_FKS, type EvidenceFk } from "@/lib/resources/registry";

const FRONT_TAB: Partial<Record<EvidenceFk, [string, string]>> = {
  safety_incident_id: ["seguranca", "incidents"],
  safety_training_id: ["seguranca", "safety_trainings"],
  safety_inspection_id: ["seguranca", "safety_inspections"],
  safety_observation_id: ["seguranca", "sphera"],
  masterplan_item_id: ["seguranca", "masterplan"],
  quality_defect_id: ["qualidade", "defects"],
  quality_inspection_id: ["qualidade", "quality_inspections"],
  quality_document_id: ["qualidade", "documents"],
  quality_nonconformity_id: ["qualidade", "nonconformities"],
  quality_training_id: ["qualidade", "quality_trainings"],
  creco_record_id: ["canhotos", "creco"],
};

/** URL da tela onde o registro é exibido (usada por evidências, busca e apresentações). */
export async function locateRecord(fk: string, id: string): Promise<string | null> {
  if (!(EVIDENCE_FKS as readonly string[]).includes(fk)) return null;
  const k = fk as EvidenceFk;
  const s = sql();
  if (k === "action_id") return `/acoes/${id}`;
  const ft = FRONT_TAB[k];
  if (ft) return `/${ft[0]}?aba=${ft[1]}&registro=${id}`;
  if (k === "carrier_pending_item_id") return `/transportadoras?registro=${id}`;
  if (k === "schedule_id") return `/cronograma?visao=lista&registro=${id}`;
  if (k === "routine_entry_id") {
    const [r] = await s`select entry_date from daily_routine_entries where id = ${id}`;
    return r ? `/rotina?data=${r.entry_date}` : null;
  }
  if (k === "weekly_tracking_id") {
    const [r] = await s`select p.week_start from weekly_tracking w join weekly_periods p on p.id = w.weekly_period_id where w.id = ${id}`;
    return r ? `/semanal?semana=${r.week_start}&tema=${id}` : null;
  }
  if (k === "carrier_contact_id") {
    const [r] = await s`select pending_item_id from carrier_contacts where id = ${id}`;
    return r ? `/transportadoras?registro=${r.pending_item_id}` : null;
  }
  if (k === "activity_record_id") {
    const [r] = await s`select a.kind, f.code from activity_records a join fronts f on f.id = a.front_id where a.id = ${id}`;
    return r ? `/${r.code}?aba=${r.kind}&registro=${id}` : null;
  }
  return null;
}
