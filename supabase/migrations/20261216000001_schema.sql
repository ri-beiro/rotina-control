-- =====================================================================
-- Danone | Gestão Integrada de Segurança, Qualidade e Canhotos
-- Migration 001: esquema base
-- Compatível com Supabase (PostgreSQL 15+) e PostgreSQL puro.
-- =====================================================================

create extension if not exists pgcrypto;
create extension if not exists unaccent;

-- ---------------------------------------------------------------------
-- Funções utilitárias
-- ---------------------------------------------------------------------

-- Ator do registro de auditoria. O servidor define app.actor por transação;
-- sem login, o valor padrão é 'sistema-local'. Nunca é uma identidade pessoal.
create or replace function app_actor() returns text
language sql stable as $$
  select coalesce(nullif(current_setting('app.actor', true), ''), 'sistema-local')
$$;

create or replace function app_today() returns date
language sql stable as $$
  select (now() at time zone 'America/Sao_Paulo')::date
$$;

create or replace function set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- unaccent não é IMMUTABLE; este wrapper permite índices de busca.
do $do$
declare ext_schema text;
begin
  select n.nspname into ext_schema
    from pg_extension e join pg_namespace n on n.oid = e.extnamespace
   where e.extname = 'unaccent';
  execute format($f$
    create or replace function public.f_unaccent(text) returns text
    language sql immutable parallel safe strict as
    $b$ select %1$I.unaccent(%2$L::regdictionary, $1) $b$
  $f$, ext_schema, ext_schema || '.unaccent');
end
$do$;

-- ---------------------------------------------------------------------
-- Tipos enumerados (listas da aba "Opções da lista suspensa")
-- ---------------------------------------------------------------------
create type front_code as enum ('seguranca', 'qualidade', 'canhotos');
create type measure_type as enum ('quantitativo', 'qualitativo');
create type weekly_status as enum ('no_prazo', 'atencao', 'atrasado', 'concluido');
create type routine_entry_status as enum ('pendente', 'realizada', 'reprogramada', 'nao_aplicavel');
create type action_status as enum ('aberta', 'em_andamento', 'concluida');
create type action_priority as enum ('baixa', 'media', 'alta', 'critica');
create type action_origin as enum (
  'manual', 'tema_semanal', 'rotina_diaria', 'inspecao_seguranca', 'inspecao_qualidade',
  'nao_conformidade', 'pendencia_critica', 'ocorrencia', 'cronograma', 'observacao_sphera',
  'defeito_tecnico', 'atividade'
);
create type investigation_status as enum ('aberta', 'em_andamento', 'concluida');
create type carrier_status as enum (
  'aguardando_transportadora', 'em_tratativa', 'acordo_realizado', 'escalonada', 'encerrada'
);
create type schedule_type as enum ('inspecao', 'treinamento', 'campanha', 'reuniao_recorrente', 'outra');
create type schedule_status as enum ('previsto', 'realizado', 'reprogramado', 'cancelado');
create type generic_status as enum ('aberto', 'em_andamento', 'concluido', 'cancelado');
create type album_kind as enum ('inspecao', 'treinamento', 'campanha', 'semana', 'tema', 'frente', 'reuniao', 'outro');
create type presentation_kind as enum ('semanal', 'mensal', 'personalizada');
create type import_status as enum ('analisado', 'confirmado', 'cancelado', 'desfeito', 'erro');

-- ---------------------------------------------------------------------
-- Estrutura
-- ---------------------------------------------------------------------
create table fronts (
  id uuid primary key default gen_random_uuid(),
  code front_code not null unique,
  name text not null,
  color text not null,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table themes (
  id uuid primary key default gen_random_uuid(),
  front_id uuid not null references fronts(id) on delete restrict,
  number int not null unique check (number > 0),
  name text not null,
  expected_info text,
  measure_type measure_type not null default 'quantitativo',
  auto_source text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (front_id, name)
);

create table app_settings (
  key text primary key,
  value jsonb not null,
  description text,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Importação (staging + rollback)
-- ---------------------------------------------------------------------
create table import_runs (
  id uuid primary key default gen_random_uuid(),
  file_name text not null,
  file_sha256 text not null,
  file_size bigint not null check (file_size >= 0),
  status import_status not null default 'analisado',
  analysis jsonb not null default '{}'::jsonb,
  summary jsonb,
  confirmed_at timestamptz,
  cancelled_at timestamptz,
  undone_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table import_rows (
  id uuid primary key default gen_random_uuid(),
  import_run_id uuid not null references import_runs(id) on delete cascade,
  sheet text not null,
  row_number int not null,
  target text,
  raw jsonb not null,
  mapped jsonb,
  outcome text not null check (outcome in ('valido', 'ignorado', 'erro', 'duplicado', 'importado', 'atualizado')),
  message text,
  created_record_id uuid,
  created_at timestamptz not null default now(),
  unique (import_run_id, sheet, row_number)
);
create index import_rows_run_idx on import_rows(import_run_id);

-- ---------------------------------------------------------------------
-- Rotina diária
-- ---------------------------------------------------------------------
create table daily_routine_templates (
  id uuid primary key default gen_random_uuid(),
  lineage_id uuid not null default gen_random_uuid(),
  version int not null default 1 check (version > 0),
  name text not null,
  description text,
  time_label text not null,
  start_time time,
  end_time time,
  front_id uuid references fronts(id) on delete restrict,
  record_location text,
  expected_delivery text,
  -- {"type":"daily"} | {"type":"weekly","weekdays":[1..7]} | {"type":"monthly","rule":"last_business_day"|"until_day","day":2}
  recurrence jsonb not null,
  sort_order int not null default 0,
  valid_from date not null default app_today(),
  valid_to date,
  import_run_id uuid references import_runs(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (lineage_id, version),
  check (valid_to is null or valid_to >= valid_from),
  check (recurrence ? 'type')
);
create index daily_routine_templates_active_idx on daily_routine_templates(valid_from, valid_to);

create table weekly_periods (
  id uuid primary key default gen_random_uuid(),
  week_start date not null unique check (extract(isodow from week_start) = 1),
  week_end date generated always as (week_start + 6) stored,
  notes text,
  import_run_id uuid references import_runs(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table weekly_tracking (
  id uuid primary key default gen_random_uuid(),
  weekly_period_id uuid not null references weekly_periods(id) on delete cascade,
  theme_id uuid not null references themes(id) on delete restrict,
  expected_info text,
  planned numeric(14,2) check (planned is null or planned >= 0),
  planned_text text,
  actual numeric(14,2) check (actual is null or actual >= 0),
  actual_text text,
  manual_percent numeric(6,2) check (manual_percent is null or (manual_percent >= 0 and manual_percent <= 1000)),
  status weekly_status,
  highlights text,
  deviations text,
  pending_notes text,
  import_run_id uuid references import_runs(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (weekly_period_id, theme_id)
);
create index weekly_tracking_theme_idx on weekly_tracking(theme_id);

-- ---------------------------------------------------------------------
-- Segurança
-- ---------------------------------------------------------------------
create table safety_incidents (
  id uuid primary key default gen_random_uuid(),
  occurred_on date not null,
  incident_type text not null,
  description text not null,
  status investigation_status not null default 'aberta',
  due_date date,
  cause text,
  corrective_actions text,
  closed_on date,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (closed_on is null or closed_on >= occurred_on)
);
create index safety_incidents_date_idx on safety_incidents(occurred_on) where deleted_at is null;

create table safety_trainings (
  id uuid primary key default gen_random_uuid(),
  category text not null,
  title text not null,
  audience text,
  training_date date not null,
  planned_count int check (planned_count is null or planned_count >= 0),
  participants_count int check (participants_count is null or participants_count >= 0),
  pending_notes text,
  notes text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index safety_trainings_date_idx on safety_trainings(training_date) where deleted_at is null;

create table safety_inspections (
  id uuid primary key default gen_random_uuid(),
  inspection_date date not null,
  area text not null,
  inspector text,
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  deviations_count int not null default 0 check (deviations_count >= 0),
  deviations text,
  owner_name text,
  due_date date,
  notes text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index safety_inspections_date_idx on safety_inspections(inspection_date) where deleted_at is null;

create table safety_observations (
  id uuid primary key default gen_random_uuid(),
  observed_on date not null,
  description text not null,
  risk text,
  mitigation_plan text,
  owner_name text,
  due_date date,
  status generic_status not null default 'aberto',
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index safety_observations_date_idx on safety_observations(observed_on) where deleted_at is null;

create table masterplan_items (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  deliverable text,
  owner_name text,
  due_date date,
  status generic_status not null default 'aberto',
  completed_on date,
  risk text,
  needs_leadership_support boolean not null default false,
  support_notes text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- DDS, Road Safety, campanhas, reuniões, ativações de qualidade e reuniões com transportadoras.
create table activity_records (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in (
    'dds', 'road_safety', 'campanha_seguranca', 'reuniao_seguranca',
    'ativacao_qualidade', 'reuniao_qualidade', 'reuniao_transportadora'
  )),
  front_id uuid not null references fronts(id) on delete restrict,
  activity_date date not null,
  topic text not null,
  participants_count int check (participants_count is null or participants_count >= 0),
  participants text,
  result text,
  decisions text,
  deviations text,
  notes text,
  pending_notes text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index activity_records_kind_date_idx on activity_records(kind, activity_date) where deleted_at is null;

-- ---------------------------------------------------------------------
-- Qualidade
-- ---------------------------------------------------------------------
create table quality_defects (
  id uuid primary key default gen_random_uuid(),
  occurred_on date not null,
  reference text,
  description text not null,
  opening_status text not null default 'aberto',
  closing_status text not null default 'pendente',
  factory_feedback text,
  feedback_on date,
  due_date date,
  closed_on date,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index quality_defects_date_idx on quality_defects(occurred_on) where deleted_at is null;

create table quality_inspections (
  id uuid primary key default gen_random_uuid(),
  inspection_date date not null,
  area text not null,
  inspector text,
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  deviations_count int not null default 0 check (deviations_count >= 0),
  deviations text,
  recurrences text,
  owner_name text,
  due_date date,
  notes text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index quality_inspections_date_idx on quality_inspections(inspection_date) where deleted_at is null;

create table quality_documents (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  doc_type text not null,
  identifier text,
  issued_on date,
  valid_until date,
  owner_name text,
  notes text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (valid_until is null or issued_on is null or valid_until >= issued_on)
);
create index quality_documents_validity_idx on quality_documents(valid_until) where deleted_at is null;

create table quality_nonconformities (
  id uuid primary key default gen_random_uuid(),
  occurred_on date not null,
  description text not null,
  origin text,
  severity text check (severity is null or severity in ('baixa', 'media', 'alta', 'critica')),
  status generic_status not null default 'aberto',
  treatment text,
  due_date date,
  closed_on date,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index quality_nc_date_idx on quality_nonconformities(occurred_on) where deleted_at is null;

create table quality_trainings (
  id uuid primary key default gen_random_uuid(),
  category text not null,
  title text not null,
  audience text,
  training_date date not null,
  planned_count int check (planned_count is null or planned_count >= 0),
  participants_count int check (participants_count is null or participants_count >= 0),
  in_annual_plan boolean not null default true,
  recycle_due_on date,
  pending_notes text,
  notes text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index quality_trainings_date_idx on quality_trainings(training_date) where deleted_at is null;

-- ---------------------------------------------------------------------
-- Canhotos / Transportadoras
-- ---------------------------------------------------------------------
create table carriers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  contact_name text,
  contact_info text,
  notes text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index carriers_name_uniq on carriers (lower(f_unaccent(name))) where deleted_at is null;

create table carrier_pending_items (
  id uuid primary key default gen_random_uuid(),
  carrier_id uuid not null references carriers(id) on delete restrict,
  document_number text not null,
  reason text,
  amount numeric(14,2) check (amount is null or amount >= 0),
  opened_on date not null,
  status carrier_status not null default 'aguardando_transportadora',
  is_critical boolean not null default false,
  closed_on date,
  notes text,
  import_run_id uuid references import_runs(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (closed_on is null or closed_on >= opened_on),
  check ((status = 'encerrada') = (closed_on is not null))
);
create unique index carrier_pending_doc_uniq
  on carrier_pending_items (carrier_id, lower(trim(document_number))) where deleted_at is null;
create index carrier_pending_status_idx on carrier_pending_items(status) where deleted_at is null;

create table carrier_contacts (
  id uuid primary key default gen_random_uuid(),
  pending_item_id uuid not null references carrier_pending_items(id) on delete cascade,
  contact_at timestamptz not null,
  channel text not null,
  description text not null,
  response_received boolean not null default false,
  response_at timestamptz,
  response_summary text,
  next_step text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (response_received or response_at is null),
  check (response_at is null or response_at >= contact_at)
);
create index carrier_contacts_item_idx on carrier_contacts(pending_item_id, contact_at desc);

create table creco_records (
  id uuid primary key default gen_random_uuid(),
  reference_month date not null check (extract(day from reference_month) = 1),
  kind text not null check (kind in ('semanal', 'mensal')),
  reference_date date not null,
  status generic_status not null default 'aberto',
  treatments text,
  pending_notes text,
  notes text,
  closed_on date,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index creco_unique on creco_records(kind, reference_date) where deleted_at is null;

-- ---------------------------------------------------------------------
-- Cronograma mensal
-- ---------------------------------------------------------------------
create table monthly_schedule (
  id uuid primary key default gen_random_uuid(),
  month date generated always as (planned_date - (extract(day from planned_date)::int - 1)) stored,
  type schedule_type not null,
  title text not null,
  front_id uuid not null references fronts(id) on delete restrict,
  location text,
  planned_date date not null,
  owner_name text,
  status schedule_status not null default 'previsto',
  done_date date,
  rescheduled_from date,
  notes text,
  import_run_id uuid references import_runs(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'realizado') = (done_date is not null))
);
create index monthly_schedule_date_idx on monthly_schedule(planned_date) where deleted_at is null;

-- ---------------------------------------------------------------------
-- Plano de ação
-- ---------------------------------------------------------------------
create sequence action_code_seq;

create table action_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default ('AC-' || lpad(nextval('action_code_seq')::text, 4, '0')),
  title text not null,
  description text,
  front_id uuid not null references fronts(id) on delete restrict,
  theme_id uuid references themes(id) on delete set null,
  origin action_origin not null default 'manual',
  origin_weekly_tracking_id uuid references weekly_tracking(id) on delete set null,
  origin_routine_entry_id uuid,
  origin_safety_inspection_id uuid references safety_inspections(id) on delete set null,
  origin_quality_inspection_id uuid references quality_inspections(id) on delete set null,
  origin_nonconformity_id uuid references quality_nonconformities(id) on delete set null,
  origin_pending_item_id uuid references carrier_pending_items(id) on delete set null,
  origin_incident_id uuid references safety_incidents(id) on delete set null,
  origin_schedule_id uuid references monthly_schedule(id) on delete set null,
  origin_observation_id uuid references safety_observations(id) on delete set null,
  origin_defect_id uuid references quality_defects(id) on delete set null,
  origin_activity_id uuid references activity_records(id) on delete set null,
  owner_name text,
  opened_on date not null default app_today(),
  due_date date,
  original_due_date date,
  priority action_priority not null default 'media',
  status action_status not null default 'aberta',
  cause text,
  correction_plan text,
  expected_result text,
  notes text,
  completed_on date,
  completion_notes text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'concluida') = (completed_on is not null)),
  check (num_nonnulls(
    origin_weekly_tracking_id, origin_routine_entry_id, origin_safety_inspection_id,
    origin_quality_inspection_id, origin_nonconformity_id, origin_pending_item_id,
    origin_incident_id, origin_schedule_id, origin_observation_id, origin_defect_id,
    origin_activity_id) <= 1)
);
create index action_plans_open_due_idx on action_plans(due_date) where status <> 'concluida' and deleted_at is null;
create index action_plans_front_idx on action_plans(front_id) where deleted_at is null;
create index action_plans_theme_idx on action_plans(theme_id);

create table daily_routine_entries (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references daily_routine_templates(id) on delete restrict,
  entry_date date not null,
  name text not null,
  time_label text not null,
  front_id uuid references fronts(id) on delete restrict,
  status routine_entry_status not null default 'pendente',
  completed_at timestamptz,
  rescheduled_to date,
  notes text,
  action_id uuid references action_plans(id) on delete set null,
  weekly_tracking_id uuid references weekly_tracking(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (template_id, entry_date),
  check ((status = 'realizada') = (completed_at is not null)),
  check (status <> 'reprogramada' or rescheduled_to is not null)
);
create index daily_routine_entries_date_idx on daily_routine_entries(entry_date);

alter table action_plans
  add constraint action_plans_origin_routine_fk
  foreign key (origin_routine_entry_id) references daily_routine_entries(id) on delete set null;

create table action_subtasks (
  id uuid primary key default gen_random_uuid(),
  action_id uuid not null references action_plans(id) on delete cascade,
  title text not null,
  done boolean not null default false,
  due_date date,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index action_subtasks_action_idx on action_subtasks(action_id);

create table action_comments (
  id uuid primary key default gen_random_uuid(),
  action_id uuid not null references action_plans(id) on delete cascade,
  kind text not null default 'comentario' check (kind in ('comentario', 'atualizacao')),
  body text not null check (length(trim(body)) > 0),
  actor text not null default app_actor(),
  created_at timestamptz not null default now()
);
create index action_comments_action_idx on action_comments(action_id, created_at);

create table action_history (
  id uuid primary key default gen_random_uuid(),
  action_id uuid not null references action_plans(id) on delete cascade,
  event text not null,
  old_value text,
  new_value text,
  details text,
  actor text not null default app_actor(),
  at timestamptz not null default now()
);
create index action_history_action_idx on action_history(action_id, at);

-- ---------------------------------------------------------------------
-- Evidências
-- ---------------------------------------------------------------------
create table evidence_files (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  caption text,
  taken_on date not null default app_today(),
  front_id uuid references fronts(id) on delete restrict,
  theme_id uuid references themes(id) on delete set null,
  evidence_type text not null default 'fotografia'
    check (evidence_type in ('fotografia', 'pdf', 'planilha', 'documento', 'apresentacao', 'link', 'outro')),
  storage_path text unique,
  thumbnail_path text,
  external_url text,
  original_name text,
  mime_type text,
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  sha256 text,
  width int,
  height int,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (num_nonnulls(storage_path, external_url) = 1),
  check (external_url is null or external_url ~* '^https?://')
);
create unique index evidence_files_sha_uniq on evidence_files(sha256) where sha256 is not null and deleted_at is null;
create index evidence_files_date_idx on evidence_files(taken_on) where deleted_at is null;
create index evidence_files_front_idx on evidence_files(front_id) where deleted_at is null;

create table evidence_albums (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind album_kind not null default 'outro',
  description text,
  front_id uuid references fronts(id) on delete set null,
  cover_evidence_id uuid references evidence_files(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table evidence_album_items (
  id uuid primary key default gen_random_uuid(),
  album_id uuid not null references evidence_albums(id) on delete cascade,
  evidence_id uuid not null references evidence_files(id) on delete cascade,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  unique (album_id, evidence_id)
);

-- Vínculo com integridade referencial: exatamente uma FK preenchida.
create table record_evidence (
  id uuid primary key default gen_random_uuid(),
  evidence_id uuid not null references evidence_files(id) on delete cascade,
  action_id uuid references action_plans(id) on delete cascade,
  routine_entry_id uuid references daily_routine_entries(id) on delete cascade,
  weekly_tracking_id uuid references weekly_tracking(id) on delete cascade,
  safety_incident_id uuid references safety_incidents(id) on delete cascade,
  safety_training_id uuid references safety_trainings(id) on delete cascade,
  safety_inspection_id uuid references safety_inspections(id) on delete cascade,
  safety_observation_id uuid references safety_observations(id) on delete cascade,
  masterplan_item_id uuid references masterplan_items(id) on delete cascade,
  activity_record_id uuid references activity_records(id) on delete cascade,
  quality_defect_id uuid references quality_defects(id) on delete cascade,
  quality_inspection_id uuid references quality_inspections(id) on delete cascade,
  quality_document_id uuid references quality_documents(id) on delete cascade,
  quality_nonconformity_id uuid references quality_nonconformities(id) on delete cascade,
  quality_training_id uuid references quality_trainings(id) on delete cascade,
  carrier_pending_item_id uuid references carrier_pending_items(id) on delete cascade,
  carrier_contact_id uuid references carrier_contacts(id) on delete cascade,
  creco_record_id uuid references creco_records(id) on delete cascade,
  schedule_id uuid references monthly_schedule(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (num_nonnulls(
    action_id, routine_entry_id, weekly_tracking_id, safety_incident_id, safety_training_id,
    safety_inspection_id, safety_observation_id, masterplan_item_id, activity_record_id,
    quality_defect_id, quality_inspection_id, quality_document_id, quality_nonconformity_id,
    quality_training_id, carrier_pending_item_id, carrier_contact_id, creco_record_id, schedule_id) = 1)
);
create index record_evidence_evidence_idx on record_evidence(evidence_id);
create unique index record_evidence_uniq on record_evidence (
  evidence_id,
  coalesce(action_id, routine_entry_id, weekly_tracking_id, safety_incident_id, safety_training_id,
    safety_inspection_id, safety_observation_id, masterplan_item_id, activity_record_id,
    quality_defect_id, quality_inspection_id, quality_document_id, quality_nonconformity_id,
    quality_training_id, carrier_pending_item_id, carrier_contact_id, creco_record_id, schedule_id)
);
create index record_evidence_action_idx on record_evidence(action_id) where action_id is not null;
create index record_evidence_weekly_idx on record_evidence(weekly_tracking_id) where weekly_tracking_id is not null;
create index record_evidence_routine_idx on record_evidence(routine_entry_id) where routine_entry_id is not null;
create index record_evidence_pending_idx on record_evidence(carrier_pending_item_id) where carrier_pending_item_id is not null;

-- ---------------------------------------------------------------------
-- Apresentações
-- ---------------------------------------------------------------------
create table presentations (
  id uuid primary key default gen_random_uuid(),
  kind presentation_kind not null,
  title text not null,
  period_start date not null,
  period_end date not null,
  fronts front_code[] not null,
  filters jsonb not null default '{}'::jsonb,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (period_end >= period_start),
  check (cardinality(fronts) between 1 and 3)
);

create table presentation_snapshots (
  id uuid primary key default gen_random_uuid(),
  presentation_id uuid not null unique references presentations(id) on delete cascade,
  data jsonb not null,
  generated_at timestamptz not null default now()
);

create table presentation_slides (
  id uuid primary key default gen_random_uuid(),
  presentation_id uuid not null references presentations(id) on delete cascade,
  position int not null,
  layout text not null,
  hidden boolean not null default false,
  content jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index presentation_slides_idx on presentation_slides(presentation_id, position);

create table presentation_exports (
  id uuid primary key default gen_random_uuid(),
  presentation_id uuid not null references presentations(id) on delete cascade,
  format text not null check (format in ('pdf', 'pptx')),
  storage_path text not null,
  size_bytes bigint not null,
  slide_count int not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Auditoria (append-only)
-- ---------------------------------------------------------------------
create table audit_logs (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor text not null default app_actor(),
  table_name text not null,
  record_id uuid,
  operation text not null check (operation in ('INSERT', 'UPDATE', 'DELETE')),
  change_kind text not null,
  front_code front_code,
  summary text,
  old_data jsonb,
  new_data jsonb,
  changed_fields text[]
);
create index audit_logs_record_idx on audit_logs(table_name, record_id, at desc);
create index audit_logs_at_idx on audit_logs(at desc);
create index audit_logs_kind_idx on audit_logs(change_kind);

-- ---------------------------------------------------------------------
-- Limite de requisições
-- ---------------------------------------------------------------------
create table rate_limits (
  bucket text not null,
  window_start timestamptz not null,
  hits int not null default 0,
  primary key (bucket, window_start)
);

-- Erros e eventos relevantes do servidor
create table app_events (
  id bigserial primary key,
  at timestamptz not null default now(),
  level text not null check (level in ('info', 'warn', 'error')),
  source text not null,
  message text not null,
  context jsonb
);
create index app_events_at_idx on app_events(at desc);
