/**
 * Registro dos cadastros operacionais. Uma definição alimenta:
 * formulário (cliente), validação Zod (cliente e servidor), tabela,
 * busca e as operações CRUD genéricas do servidor. O servidor só aceita
 * tabelas e colunas declaradas aqui.
 */
import {
  ACTIVITY_KINDS, CARRIER_STATUS, GENERIC_STATUS, INVESTIGATION_STATUS, SEVERITY, SCHEDULE_STATUS, SCHEDULE_TYPE,
  ACTION_PRIORITY, ACTION_STATUS, ACTION_ORIGIN, type FrontCode, type Option,
} from "@/lib/domain/labels";

export type FieldType =
  | "text" | "textarea" | "date" | "datetime" | "int" | "number" | "money" | "boolean"
  | "select" | "front" | "theme" | "carrier" | "checklist";

export interface FieldDef {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: readonly Option[];
  /** chave em app_settings.options com a lista (texto livre sugerido) */
  optionsKey?: string;
  placeholder?: string;
  help?: string;
  wide?: boolean;
  min?: number;
  max?: number;
  /** não exibir no formulário (preenchido pelo servidor) */
  readOnly?: boolean;
  default?: unknown;
}

export interface ResourceDef {
  key: string;
  table: string;
  title: string;
  singular: string;
  front: FrontCode | "field";
  fields: FieldDef[];
  columns: string[];
  titleField: string;
  dateField: string;
  searchFields: string[];
  statusField?: string;
  statusOptions?: readonly Option[];
  /** coluna em record_evidence */
  evidenceFk: string;
  /** criação de ação a partir deste registro */
  actionOrigin?: { origin: string; fk: string };
  /** valores fixos gravados pelo servidor (ex.: tipo de atividade) */
  fixed?: Record<string, string>;
  /** front_id gravado pelo servidor a partir da frente fixa */
  fixedFrontColumn?: boolean;
  softDelete: boolean;
  /** temas semanais alimentados por este cadastro */
  themeNumbers?: number[];
}

const activity = (kind: string, title: string, singular: string, themeNumbers: number[]): ResourceDef => {
  const k = ACTIVITY_KINDS.find((a) => a.value === kind)!;
  return {
    key: kind,
    table: "activity_records",
    title,
    singular,
    front: k.front,
    fixed: { kind },
    fixedFrontColumn: true,
    fields: [
      { name: "activity_date", label: "Data", type: "date", required: true },
      { name: "topic", label: "Tema", type: "text", required: true, wide: true },
      { name: "participants_count", label: "Nº de participantes", type: "int", min: 0 },
      { name: "participants", label: "Participantes", type: "textarea", wide: true },
      { name: "result", label: "Resultado", type: "textarea", wide: true },
      { name: "decisions", label: "Decisões", type: "textarea", wide: true },
      { name: "deviations", label: "Desvios identificados", type: "textarea", wide: true },
      { name: "pending_notes", label: "Pendências", type: "textarea", wide: true },
      { name: "notes", label: "Observações", type: "textarea", wide: true },
    ],
    columns: ["activity_date", "topic", "participants_count", "result"],
    titleField: "topic",
    dateField: "activity_date",
    searchFields: ["topic", "participants", "result", "decisions", "notes"],
    evidenceFk: "activity_record_id",
    actionOrigin: { origin: "atividade", fk: "origin_activity_id" },
    softDelete: true,
    themeNumbers,
  };
};

const training = (key: string, table: string, front: FrontCode, title: string, categoriesKey: string, themeNumbers: number[], extra: FieldDef[] = []): ResourceDef => ({
  key,
  table,
  title,
  singular: "Treinamento",
  front,
  fields: [
    { name: "title", label: "Treinamento", type: "text", required: true, wide: true },
    { name: "category", label: "Categoria", type: "select", required: true, optionsKey: categoriesKey },
    { name: "training_date", label: "Data", type: "date", required: true },
    { name: "audience", label: "Público-alvo", type: "text" },
    { name: "planned_count", label: "Quantidade prevista", type: "int", min: 0 },
    { name: "participants_count", label: "Participantes", type: "int", min: 0 },
    ...extra,
    { name: "pending_notes", label: "Pendências", type: "textarea", wide: true },
    { name: "notes", label: "Observações", type: "textarea", wide: true },
  ],
  columns: ["training_date", "title", "category", "participants_count", "planned_count"],
  titleField: "title",
  dateField: "training_date",
  searchFields: ["title", "audience", "pending_notes", "notes"],
  evidenceFk: table === "safety_trainings" ? "safety_training_id" : "quality_training_id",
  softDelete: true,
  themeNumbers,
});

const inspection = (key: string, table: string, front: FrontCode, title: string, origin: string, fk: string, evidenceFk: string, themeNumbers: number[], extra: FieldDef[] = []): ResourceDef => ({
  key,
  table,
  title,
  singular: "Inspeção",
  front,
  fields: [
    { name: "inspection_date", label: "Data", type: "date", required: true },
    { name: "area", label: "Área", type: "select", required: true, optionsKey: "inspection_areas" },
    { name: "inspector", label: "Inspetor", type: "text" },
    { name: "items", label: "Itens avaliados", type: "checklist", wide: true, default: [] },
    { name: "deviations", label: "Desvios identificados", type: "textarea", wide: true },
    ...extra,
    { name: "owner_name", label: "Responsável pelo tratamento", type: "text" },
    { name: "due_date", label: "Prazo", type: "date" },
    { name: "notes", label: "Observações", type: "textarea", wide: true },
  ],
  columns: ["inspection_date", "area", "inspector", "deviations_count", "owner_name", "due_date"],
  titleField: "area",
  dateField: "inspection_date",
  searchFields: ["area", "inspector", "deviations", "notes"],
  evidenceFk,
  actionOrigin: { origin, fk },
  softDelete: true,
  themeNumbers,
});

export const RESOURCES: ResourceDef[] = [
  // ------------------------------------------------------------- Segurança
  {
    key: "incidents",
    table: "safety_incidents",
    title: "Investigações de acidentes",
    singular: "Ocorrência",
    front: "seguranca",
    fields: [
      { name: "occurred_on", label: "Data da ocorrência", type: "date", required: true },
      { name: "incident_type", label: "Tipo de ocorrência", type: "select", required: true, optionsKey: "incident_types" },
      { name: "description", label: "Descrição", type: "textarea", required: true, wide: true },
      { name: "status", label: "Status da investigação", type: "select", required: true, options: INVESTIGATION_STATUS, default: "aberta" },
      { name: "due_date", label: "Prazo", type: "date" },
      { name: "cause", label: "Causa identificada", type: "textarea", wide: true },
      { name: "corrective_actions", label: "Ações corretivas (resumo)", type: "textarea", wide: true, help: "Ações com prazo e responsável devem ser criadas no Plano de ação." },
      { name: "closed_on", label: "Data de encerramento", type: "date" },
    ],
    columns: ["occurred_on", "incident_type", "description", "status", "due_date"],
    titleField: "description",
    dateField: "occurred_on",
    searchFields: ["incident_type", "description", "cause"],
    statusField: "status",
    statusOptions: INVESTIGATION_STATUS,
    evidenceFk: "safety_incident_id",
    actionOrigin: { origin: "ocorrencia", fk: "origin_incident_id" },
    softDelete: true,
    themeNumbers: [1],
  },
  training("safety_trainings", "safety_trainings", "seguranca", "Treinamentos de segurança", "safety_training_categories", [2, 5, 8]),
  {
    key: "sphera",
    table: "safety_observations",
    title: "Sphera",
    singular: "Observação",
    front: "seguranca",
    fields: [
      { name: "observed_on", label: "Data", type: "date", required: true },
      { name: "description", label: "Observação registrada", type: "textarea", required: true, wide: true },
      { name: "risk", label: "Risco identificado", type: "textarea", wide: true },
      { name: "mitigation_plan", label: "Plano de mitigação", type: "textarea", wide: true },
      { name: "owner_name", label: "Responsável", type: "text" },
      { name: "due_date", label: "Prazo", type: "date" },
      { name: "status", label: "Status", type: "select", required: true, options: GENERIC_STATUS, default: "aberto" },
    ],
    columns: ["observed_on", "description", "owner_name", "due_date", "status"],
    titleField: "description",
    dateField: "observed_on",
    searchFields: ["description", "risk", "mitigation_plan", "owner_name"],
    statusField: "status",
    statusOptions: GENERIC_STATUS,
    evidenceFk: "safety_observation_id",
    actionOrigin: { origin: "observacao_sphera", fk: "origin_observation_id" },
    softDelete: true,
    themeNumbers: [3],
  },
  {
    key: "masterplan",
    table: "masterplan_items",
    title: "Masterplan",
    singular: "Item do Masterplan",
    front: "seguranca",
    fields: [
      { name: "title", label: "Ação prioritária", type: "text", required: true, wide: true },
      { name: "deliverable", label: "Entrega", type: "textarea", wide: true },
      { name: "owner_name", label: "Responsável", type: "text" },
      { name: "due_date", label: "Prazo", type: "date" },
      { name: "status", label: "Status", type: "select", required: true, options: GENERIC_STATUS, default: "aberto" },
      { name: "completed_on", label: "Data de conclusão", type: "date" },
      { name: "risk", label: "Riscos", type: "textarea", wide: true },
      { name: "needs_leadership_support", label: "Precisa de suporte da liderança", type: "boolean", default: false },
      { name: "support_notes", label: "Detalhe do suporte necessário", type: "textarea", wide: true },
    ],
    columns: ["title", "owner_name", "due_date", "status", "needs_leadership_support"],
    titleField: "title",
    dateField: "due_date",
    searchFields: ["title", "deliverable", "risk", "owner_name"],
    statusField: "status",
    statusOptions: GENERIC_STATUS,
    evidenceFk: "masterplan_item_id",
    softDelete: true,
    themeNumbers: [4],
  },
  inspection("safety_inspections", "safety_inspections", "seguranca", "Inspeções de segurança", "inspecao_seguranca", "origin_safety_inspection_id", "safety_inspection_id", [7]),
  activity("dds", "DDS", "DDS", [6]),
  activity("road_safety", "Road Safety", "Registro de Road Safety", [8]),
  activity("campanha_seguranca", "Campanhas de segurança", "Campanha", [9]),
  activity("reuniao_seguranca", "Reuniões de segurança", "Reunião", [10]),

  // ------------------------------------------------------------- Qualidade
  {
    key: "defects",
    table: "quality_defects",
    title: "Defeitos técnicos",
    singular: "Defeito técnico",
    front: "qualidade",
    fields: [
      { name: "occurred_on", label: "Data", type: "date", required: true },
      { name: "reference", label: "Ocorrência / referência", type: "text" },
      { name: "description", label: "Descrição", type: "textarea", required: true, wide: true },
      { name: "opening_status", label: "Status da abertura", type: "select", required: true, optionsKey: "defect_opening_status", default: "aberto" },
      { name: "closing_status", label: "Status da baixa", type: "select", required: true, optionsKey: "defect_closing_status", default: "pendente" },
      { name: "factory_feedback", label: "Devolutiva da fábrica", type: "textarea", wide: true },
      { name: "feedback_on", label: "Data da devolutiva", type: "date" },
      { name: "due_date", label: "Prazo", type: "date" },
      { name: "closed_on", label: "Data da baixa", type: "date" },
    ],
    columns: ["occurred_on", "reference", "description", "opening_status", "closing_status", "due_date"],
    titleField: "description",
    dateField: "occurred_on",
    searchFields: ["reference", "description", "factory_feedback"],
    statusField: "closing_status",
    evidenceFk: "quality_defect_id",
    actionOrigin: { origin: "defeito_tecnico", fk: "origin_defect_id" },
    softDelete: true,
    themeNumbers: [11],
  },
  inspection("quality_inspections", "quality_inspections", "qualidade", "Inspeções de qualidade", "inspecao_qualidade", "origin_quality_inspection_id", "quality_inspection_id", [12], [
    { name: "recurrences", label: "Reincidências", type: "textarea", wide: true, help: "Itens não conformes que já apareceram em inspeções anteriores da mesma área são indicados automaticamente." },
  ]),
  {
    key: "documents",
    table: "quality_documents",
    title: "Documentações",
    singular: "Documento",
    front: "qualidade",
    fields: [
      { name: "name", label: "Nome do documento", type: "text", required: true, wide: true },
      { name: "doc_type", label: "Tipo", type: "select", required: true, optionsKey: "document_types" },
      { name: "identifier", label: "Número / identificação", type: "text" },
      { name: "issued_on", label: "Data de emissão", type: "date" },
      { name: "valid_until", label: "Validade", type: "date" },
      { name: "owner_name", label: "Responsável", type: "text" },
      { name: "notes", label: "Observações", type: "textarea", wide: true },
    ],
    columns: ["name", "doc_type", "identifier", "valid_until", "owner_name"],
    titleField: "name",
    dateField: "valid_until",
    searchFields: ["name", "doc_type", "identifier", "owner_name"],
    evidenceFk: "quality_document_id",
    softDelete: true,
    themeNumbers: [13],
  },
  training("quality_trainings", "quality_trainings", "qualidade", "Treinamentos DNN e ECLA", "quality_training_categories", [14], [
    { name: "in_annual_plan", label: "Previsto no plano anual", type: "boolean", default: true },
    { name: "recycle_due_on", label: "Reciclagem prevista para", type: "date" },
  ]),
  activity("ativacao_qualidade", "Ativações de qualidade", "Ativação", [15]),
  {
    key: "nonconformities",
    table: "quality_nonconformities",
    title: "Não conformidades",
    singular: "Não conformidade",
    front: "qualidade",
    fields: [
      { name: "occurred_on", label: "Data", type: "date", required: true },
      { name: "description", label: "Descrição", type: "textarea", required: true, wide: true },
      { name: "origin", label: "Origem", type: "text" },
      { name: "severity", label: "Gravidade", type: "select", options: SEVERITY },
      { name: "status", label: "Status", type: "select", required: true, options: GENERIC_STATUS, default: "aberto" },
      { name: "treatment", label: "Tratativa", type: "textarea", wide: true },
      { name: "due_date", label: "Prazo", type: "date" },
      { name: "closed_on", label: "Data de encerramento", type: "date" },
    ],
    columns: ["occurred_on", "description", "severity", "status", "due_date"],
    titleField: "description",
    dateField: "occurred_on",
    searchFields: ["description", "origin", "treatment"],
    statusField: "status",
    statusOptions: GENERIC_STATUS,
    evidenceFk: "quality_nonconformity_id",
    actionOrigin: { origin: "nao_conformidade", fk: "origin_nonconformity_id" },
    softDelete: true,
    themeNumbers: [16],
  },
  activity("reuniao_qualidade", "Reuniões de qualidade", "Reunião", [17]),

  // ------------------------------------------------------------- Canhotos
  {
    key: "carriers",
    table: "carriers",
    title: "Transportadoras",
    singular: "Transportadora",
    front: "canhotos",
    fields: [
      { name: "name", label: "Nome", type: "text", required: true, wide: true },
      { name: "contact_name", label: "Contato", type: "text" },
      { name: "contact_info", label: "Telefone / e-mail", type: "text" },
      { name: "notes", label: "Observações", type: "textarea", wide: true },
    ],
    columns: ["name", "contact_name", "contact_info"],
    titleField: "name",
    dateField: "created_at",
    searchFields: ["name", "contact_name", "contact_info"],
    evidenceFk: "",
    softDelete: true,
  },
  {
    key: "pending",
    table: "carrier_pending_items",
    title: "Pendências com transportadoras",
    singular: "Pendência",
    front: "canhotos",
    fields: [
      { name: "carrier_id", label: "Transportadora", type: "carrier", required: true },
      { name: "document_number", label: "Documento / NF", type: "text", required: true },
      { name: "reason", label: "Motivo", type: "text", wide: true },
      { name: "amount", label: "Valor (R$)", type: "money", min: 0 },
      { name: "opened_on", label: "Abertura", type: "date", required: true },
      { name: "status", label: "Status", type: "select", required: true, options: CARRIER_STATUS, default: "aguardando_transportadora" },
      { name: "is_critical", label: "Crítica", type: "boolean", default: false },
      { name: "notes", label: "Observação", type: "textarea", wide: true },
    ],
    columns: ["document_number", "carrier_id", "amount", "opened_on", "status", "is_critical"],
    titleField: "document_number",
    dateField: "opened_on",
    searchFields: ["document_number", "reason", "notes"],
    statusField: "status",
    statusOptions: CARRIER_STATUS,
    evidenceFk: "carrier_pending_item_id",
    actionOrigin: { origin: "pendencia_critica", fk: "origin_pending_item_id" },
    softDelete: true,
    themeNumbers: [18, 22],
  },
  activity("reuniao_transportadora", "Reuniões com transportadoras", "Reunião", [21]),
  {
    key: "creco",
    table: "creco_records",
    title: "CRECO",
    singular: "Registro CRECO",
    front: "canhotos",
    fields: [
      { name: "kind", label: "Frequência", type: "select", required: true, options: [{ value: "semanal", label: "Semanal" }, { value: "mensal", label: "Mensal (último dia do mês)" }], default: "semanal" },
      { name: "reference_date", label: "Data de referência", type: "date", required: true },
      { name: "status", label: "Status", type: "select", required: true, options: GENERIC_STATUS, default: "aberto" },
      { name: "treatments", label: "Tratativas relacionadas", type: "textarea", wide: true },
      { name: "pending_notes", label: "Pendências", type: "textarea", wide: true },
      { name: "notes", label: "Observações", type: "textarea", wide: true },
      { name: "closed_on", label: "Data de fechamento", type: "date" },
    ],
    columns: ["reference_date", "kind", "status", "closed_on"],
    titleField: "reference_date",
    dateField: "reference_date",
    searchFields: ["treatments", "pending_notes", "notes"],
    statusField: "status",
    statusOptions: GENERIC_STATUS,
    evidenceFk: "creco_record_id",
    softDelete: true,
    themeNumbers: [23],
  },

  // ------------------------------------------------------------- Cronograma
  {
    key: "schedule",
    table: "monthly_schedule",
    title: "Cronograma mensal",
    singular: "Atividade do cronograma",
    front: "field",
    fields: [
      { name: "title", label: "Atividade", type: "text", required: true, wide: true },
      { name: "type", label: "Tipo", type: "select", required: true, options: SCHEDULE_TYPE },
      { name: "front_id", label: "Frente", type: "front", required: true },
      { name: "location", label: "Área / local", type: "text" },
      { name: "planned_date", label: "Data prevista", type: "date", required: true },
      { name: "owner_name", label: "Responsável", type: "text" },
      { name: "status", label: "Status", type: "select", required: true, options: SCHEDULE_STATUS, default: "previsto" },
      { name: "done_date", label: "Data realizada", type: "date" },
      { name: "notes", label: "Observações", type: "textarea", wide: true },
    ],
    columns: ["planned_date", "title", "type", "front_id", "location", "owner_name", "status"],
    titleField: "title",
    dateField: "planned_date",
    searchFields: ["title", "location", "owner_name"],
    statusField: "status",
    statusOptions: SCHEDULE_STATUS,
    evidenceFk: "schedule_id",
    actionOrigin: { origin: "cronograma", fk: "origin_schedule_id" },
    softDelete: true,
  },

  // ------------------------------------------------------------- Plano de ação
  {
    key: "actions",
    table: "action_plans",
    title: "Plano de ação",
    singular: "Ação",
    front: "field",
    fields: [
      { name: "title", label: "Título da ação", type: "text", required: true, wide: true },
      { name: "description", label: "Descrição detalhada", type: "textarea", wide: true },
      { name: "front_id", label: "Frente", type: "front", required: true },
      { name: "theme_id", label: "Tema de origem", type: "theme" },
      { name: "origin", label: "Origem do registro", type: "select", required: true, options: ACTION_ORIGIN, default: "manual" },
      { name: "owner_name", label: "Responsável", type: "text", required: true },
      { name: "opened_on", label: "Data de abertura", type: "date", required: true },
      { name: "due_date", label: "Prazo", type: "date", required: true },
      { name: "priority", label: "Prioridade", type: "select", required: true, options: ACTION_PRIORITY, default: "media" },
      { name: "status", label: "Status", type: "select", required: true, options: ACTION_STATUS, default: "aberta", help: "\"Atrasada\" é calculada automaticamente pelo prazo." },
      { name: "cause", label: "Causa identificada", type: "textarea", wide: true },
      { name: "correction_plan", label: "Plano de correção", type: "textarea", wide: true },
      { name: "expected_result", label: "Resultado esperado", type: "textarea", wide: true },
      { name: "notes", label: "Observações", type: "textarea", wide: true },
      { name: "completion_notes", label: "Registro de conclusão", type: "textarea", wide: true },
    ],
    columns: ["code", "title", "front_id", "owner_name", "due_date", "priority", "status"],
    titleField: "title",
    dateField: "due_date",
    searchFields: ["code", "title", "description", "owner_name", "cause"],
    statusField: "status",
    statusOptions: ACTION_STATUS,
    evidenceFk: "action_id",
    softDelete: true,
  },
];

export const ACTION_ORIGIN_FKS = [
  "origin_weekly_tracking_id", "origin_routine_entry_id", "origin_safety_inspection_id",
  "origin_quality_inspection_id", "origin_nonconformity_id", "origin_pending_item_id",
  "origin_incident_id", "origin_schedule_id", "origin_observation_id", "origin_defect_id", "origin_activity_id",
] as const;

export const EVIDENCE_FKS = [
  "action_id", "routine_entry_id", "weekly_tracking_id", "safety_incident_id", "safety_training_id",
  "safety_inspection_id", "safety_observation_id", "masterplan_item_id", "activity_record_id",
  "quality_defect_id", "quality_inspection_id", "quality_document_id", "quality_nonconformity_id",
  "quality_training_id", "carrier_pending_item_id", "carrier_contact_id", "creco_record_id", "schedule_id",
] as const;
export type EvidenceFk = (typeof EVIDENCE_FKS)[number];

/** Tabela referenciada por cada FK de evidência (para validação e rótulos). */
export const EVIDENCE_FK_TABLE: Record<EvidenceFk, { table: string; label: string; titleSql: string }> = {
  action_id: { table: "action_plans", label: "Ação", titleSql: "code || ' · ' || title" },
  routine_entry_id: { table: "daily_routine_entries", label: "Rotina diária", titleSql: "name || ' (' || to_char(entry_date, 'DD/MM/YYYY') || ')'" },
  weekly_tracking_id: { table: "weekly_tracking", label: "Tema semanal", titleSql: "(select name from themes t where t.id = theme_id)" },
  safety_incident_id: { table: "safety_incidents", label: "Ocorrência", titleSql: "incident_type || ' · ' || to_char(occurred_on, 'DD/MM/YYYY')" },
  safety_training_id: { table: "safety_trainings", label: "Treinamento de segurança", titleSql: "title" },
  safety_inspection_id: { table: "safety_inspections", label: "Inspeção de segurança", titleSql: "area || ' · ' || to_char(inspection_date, 'DD/MM/YYYY')" },
  safety_observation_id: { table: "safety_observations", label: "Sphera", titleSql: "left(description, 80)" },
  masterplan_item_id: { table: "masterplan_items", label: "Masterplan", titleSql: "title" },
  activity_record_id: { table: "activity_records", label: "Atividade", titleSql: "topic" },
  quality_defect_id: { table: "quality_defects", label: "Defeito técnico", titleSql: "left(description, 80)" },
  quality_inspection_id: { table: "quality_inspections", label: "Inspeção de qualidade", titleSql: "area || ' · ' || to_char(inspection_date, 'DD/MM/YYYY')" },
  quality_document_id: { table: "quality_documents", label: "Documento", titleSql: "name" },
  quality_nonconformity_id: { table: "quality_nonconformities", label: "Não conformidade", titleSql: "left(description, 80)" },
  quality_training_id: { table: "quality_trainings", label: "Treinamento de qualidade", titleSql: "title" },
  carrier_pending_item_id: { table: "carrier_pending_items", label: "Pendência", titleSql: "'NF ' || document_number" },
  carrier_contact_id: { table: "carrier_contacts", label: "Contato com transportadora", titleSql: "left(description, 80)" },
  creco_record_id: { table: "creco_records", label: "CRECO", titleSql: "'CRECO ' || kind || ' ' || to_char(reference_date, 'DD/MM/YYYY')" },
  schedule_id: { table: "monthly_schedule", label: "Cronograma", titleSql: "title" },
};

export function getResource(key: string): ResourceDef {
  const r = RESOURCES.find((x) => x.key === key);
  if (!r) throw new Error(`Cadastro desconhecido: ${key}`);
  return r;
}

export function resourcesForFront(front: FrontCode): ResourceDef[] {
  return RESOURCES.filter((r) => r.front === front);
}

/** Link da tela onde o registro é exibido. */
export function resourceHref(key: string): string {
  const r = getResource(key);
  if (key === "actions") return "/acoes";
  if (key === "schedule") return "/cronograma";
  if (key === "pending" || key === "carriers") return "/transportadoras";
  if (r.front === "seguranca") return `/seguranca?aba=${key}`;
  if (r.front === "qualidade") return `/qualidade?aba=${key}`;
  return `/canhotos?aba=${key}`;
}
