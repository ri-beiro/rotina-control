"use server";
import { runAction } from "@/lib/server/action";
import { sql } from "@/lib/server/db";

export interface SearchHit {
  kind: string;
  label: string;
  title: string;
  subtitle: string | null;
  href: string | null;
  resourceKey: string | null;
  id: string;
}

/** Busca global por tema, ação, transportadora, NF, evidência, atividade e palavra-chave. */
export async function globalSearchAction(q: string) {
  return runAction("search", async () => {
    const term = q.trim();
    if (term.length < 2) return [] as SearchHit[];
    const like = `%${term}%`;
    const s = sql();
    const m = (col: string) => s`f_unaccent(coalesce(${s(col)}::text, '')) ilike f_unaccent(${like})`;
    const rows = await s`
      (select 'tema' as kind, 'Tema semanal' as label, number || '. ' || name as title, null::text as subtitle,
              '/semanal' as href, null::text as resource_key, id from themes where ${m("name")} limit 5)
      union all
      (select 'acao', 'Ação', code || ' · ' || title, owner_name, '/acoes/' || id, null, id from action_plans
        where deleted_at is null and (${m("title")} or ${m("code")} or ${m("description")} or ${m("owner_name")}) limit 8)
      union all
      (select 'transportadora', 'Transportadora', name, contact_name, '/transportadoras?transportadora=' || id, null, id from carriers
        where deleted_at is null and ${m("name")} limit 5)
      union all
      (select 'pendencia', 'Pendência / NF', 'NF ' || p.document_number, c.name, null, 'pending', p.id
         from carrier_pending_items p join carriers c on c.id = p.carrier_id
        where p.deleted_at is null and (${m("document_number")} or ${m("reason")}) limit 8)
      union all
      (select 'evidencia', 'Evidência', title, to_char(taken_on, 'DD/MM/YYYY'), '/evidencias?evidencia=' || id, null, id from evidence_files
        where deleted_at is null and (${m("title")} or ${m("caption")} or ${m("description")}) limit 8)
      union all
      (select 'rotina', 'Atividade da rotina', name, time_label, '/rotina', null, id from daily_routine_templates
        where valid_to is null and (${m("name")} or ${m("description")}) limit 5)
      union all
      (select 'cronograma', 'Cronograma', title, to_char(planned_date, 'DD/MM/YYYY'), null, 'schedule', id from monthly_schedule
        where deleted_at is null and (${m("title")} or ${m("location")}) limit 5)
      union all
      (select 'ocorrencia', 'Ocorrência', incident_type, left(description, 80), null, 'incidents', id from safety_incidents
        where deleted_at is null and (${m("description")} or ${m("incident_type")}) limit 5)
      union all
      (select 'inspecao', 'Inspeção de segurança', area || ' · ' || to_char(inspection_date, 'DD/MM/YYYY'), left(deviations, 80), null, 'safety_inspections', id
         from safety_inspections where deleted_at is null and (${m("area")} or ${m("deviations")} or ${m("notes")}) limit 5)
      union all
      (select 'inspecao_q', 'Inspeção de qualidade', area || ' · ' || to_char(inspection_date, 'DD/MM/YYYY'), left(deviations, 80), null, 'quality_inspections', id
         from quality_inspections where deleted_at is null and (${m("area")} or ${m("deviations")} or ${m("notes")}) limit 5)
      union all
      (select 'defeito', 'Defeito técnico', left(description, 80), reference, null, 'defects', id from quality_defects
        where deleted_at is null and (${m("description")} or ${m("reference")}) limit 5)
      union all
      (select 'nc', 'Não conformidade', left(description, 80), origin, null, 'nonconformities', id from quality_nonconformities
        where deleted_at is null and ${m("description")} limit 5)
      union all
      (select 'documento', 'Documento', name, identifier, null, 'documents', id from quality_documents
        where deleted_at is null and (${m("name")} or ${m("identifier")}) limit 5)
      union all
      (select 'atividade', 'Atividade', topic, to_char(activity_date, 'DD/MM/YYYY'), null, kind, id from activity_records
        where deleted_at is null and (${m("topic")} or ${m("result")} or ${m("notes")}) limit 5)
      union all
      (select 'treinamento', 'Treinamento', title, to_char(training_date, 'DD/MM/YYYY'), null, 'safety_trainings', id from safety_trainings
        where deleted_at is null and ${m("title")} limit 5)
      union all
      (select 'treinamento_q', 'Treinamento de qualidade', title, to_char(training_date, 'DD/MM/YYYY'), null, 'quality_trainings', id from quality_trainings
        where deleted_at is null and ${m("title")} limit 5)`;
    return rows.map((r) => ({
      kind: r.kind, label: r.label, title: r.title, subtitle: r.subtitle, href: r.href, resourceKey: r.resource_key, id: r.id,
    })) as SearchHit[];
  }, { rateLimit: false });
}
