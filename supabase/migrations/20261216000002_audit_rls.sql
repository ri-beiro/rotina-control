-- =====================================================================
-- Migration 002: auditoria, histórico de ações, imutabilidade e RLS
-- =====================================================================

-- ---------------------------------------------------------------------
-- updated_at automático
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  for t in
    select c.table_name from information_schema.columns c
     where c.table_schema = 'public' and c.column_name = 'updated_at'
       and c.table_name <> 'app_settings'
  loop
    execute format('create trigger %I before update on %I for each row execute function set_updated_at()',
                   t || '_updated_at', t);
  end loop;
end $$;
create trigger app_settings_updated_at before update on app_settings for each row execute function set_updated_at();

-- ---------------------------------------------------------------------
-- Imutabilidade: históricos não podem ser alterados nem apagados
-- ---------------------------------------------------------------------
create or replace function forbid_mutation() returns trigger
language plpgsql as $$
begin
  raise exception 'O registro em % é imutável (histórico preservado).', tg_table_name
    using errcode = 'P0001';
end $$;

create trigger audit_logs_immutable before update or delete on audit_logs
  for each row execute function forbid_mutation();
create trigger audit_logs_no_truncate before truncate on audit_logs
  for each statement execute function forbid_mutation();
create trigger action_history_immutable before update or delete on action_history
  for each row execute function forbid_mutation();
create trigger action_comments_immutable before update or delete on action_comments
  for each row execute function forbid_mutation();
create trigger presentation_snapshots_immutable before update or delete on presentation_snapshots
  for each row execute function forbid_mutation();

-- Ações não são apagadas fisicamente: usam deleted_at.
create trigger action_plans_no_hard_delete before delete on action_plans
  for each row execute function forbid_mutation();

-- ---------------------------------------------------------------------
-- Auditoria genérica
-- TG_ARGV[0]: código da frente fixo para a tabela (opcional)
-- ---------------------------------------------------------------------
create or replace function audit_row() returns trigger
language plpgsql as $$
declare
  o jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  n jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  rec jsonb := coalesce(n, o);
  changed text[];
  kind text;
  fcode front_code;
  done_values text[] := array['concluida', 'concluido', 'realizada', 'realizado', 'encerrada'];
begin
  if tg_op = 'UPDATE' then
    select array_agg(k order by k) into changed
      from jsonb_object_keys(n) k
     where k not in ('updated_at') and (o -> k) is distinct from (n -> k);
    if changed is null then
      return new;
    end if;
  end if;

  if tg_op = 'INSERT' then
    kind := case tg_table_name
              when 'evidence_files' then 'upload_evidencia'
              when 'record_evidence' then 'vinculo_evidencia'
              when 'evidence_album_items' then 'vinculo_album'
              else 'criacao' end;
  elsif tg_op = 'DELETE' then
    kind := case tg_table_name
              when 'record_evidence' then 'desvinculo_evidencia'
              when 'evidence_album_items' then 'desvinculo_album'
              else 'exclusao' end;
  elsif 'deleted_at' = any(changed) then
    kind := case when n ->> 'deleted_at' is null then 'restauracao' else 'exclusao' end;
  elsif 'status' = any(changed) then
    kind := case when n ->> 'status' = any(done_values) then 'conclusao' else 'alteracao_status' end;
  elsif 'done' = any(changed) and (n ->> 'done')::boolean then
    kind := 'conclusao';
  elsif changed && array['due_date', 'planned_date', 'rescheduled_to', 'valid_until'] then
    kind := 'alteracao_prazo';
  elsif 'owner_name' = any(changed) then
    kind := 'alteracao_responsavel';
  else
    kind := 'edicao';
  end if;

  if tg_nargs > 0 then
    fcode := tg_argv[0]::front_code;
  elsif rec ? 'front_id' and rec ->> 'front_id' is not null then
    select f.code into fcode from fronts f where f.id = (rec ->> 'front_id')::uuid;
  end if;

  insert into audit_logs (table_name, record_id, operation, change_kind, front_code, summary,
                          old_data, new_data, changed_fields)
  values (
    tg_table_name,
    case when rec ? 'id' then (rec ->> 'id')::uuid end,
    tg_op,
    kind,
    fcode,
    left(coalesce(rec ->> 'code' || ' · ' || (rec ->> 'title'), rec ->> 'title', rec ->> 'name',
                  rec ->> 'topic', rec ->> 'document_number', rec ->> 'description',
                  rec ->> 'body'), 200),
    o,
    n,
    changed
  );
  return coalesce(new, old);
end $$;

do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('fronts', null), ('themes', null), ('app_settings', null),
      ('daily_routine_templates', null), ('daily_routine_entries', null),
      ('weekly_periods', null), ('weekly_tracking', null),
      ('action_plans', null), ('action_subtasks', null), ('action_comments', null),
      ('safety_incidents', 'seguranca'), ('safety_trainings', 'seguranca'),
      ('safety_inspections', 'seguranca'), ('safety_observations', 'seguranca'),
      ('masterplan_items', 'seguranca'), ('activity_records', null),
      ('quality_defects', 'qualidade'), ('quality_inspections', 'qualidade'),
      ('quality_documents', 'qualidade'), ('quality_nonconformities', 'qualidade'),
      ('quality_trainings', 'qualidade'),
      ('carriers', 'canhotos'), ('carrier_pending_items', 'canhotos'),
      ('carrier_contacts', 'canhotos'), ('creco_records', 'canhotos'),
      ('monthly_schedule', null),
      ('evidence_files', null), ('evidence_albums', null), ('evidence_album_items', null),
      ('record_evidence', null),
      ('presentations', null), ('presentation_slides', null), ('presentation_exports', null),
      ('import_runs', null)
    ) as v(tbl, fcode)
  loop
    if r.fcode is null then
      execute format('create trigger %I after insert or update or delete on %I for each row execute function audit_row()',
                     r.tbl || '_audit', r.tbl);
    else
      execute format('create trigger %I after insert or update or delete on %I for each row execute function audit_row(%L)',
                     r.tbl || '_audit', r.tbl, r.fcode);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Histórico semântico do plano de ação
-- ---------------------------------------------------------------------
create or replace function action_plans_history() returns trigger
language plpgsql as $$
declare
  other_fields text[];
begin
  if tg_op = 'INSERT' then
    insert into action_history(action_id, event, new_value)
      values (new.id, 'criada', new.status::text);
    return new;
  end if;

  if new.status is distinct from old.status then
    insert into action_history(action_id, event, old_value, new_value)
      values (new.id, case when new.status = 'concluida' then 'concluida' else 'status_alterado' end,
              old.status::text, new.status::text);
  end if;
  if new.due_date is distinct from old.due_date then
    insert into action_history(action_id, event, old_value, new_value)
      values (new.id, 'prazo_alterado', old.due_date::text, new.due_date::text);
  end if;
  if new.owner_name is distinct from old.owner_name then
    insert into action_history(action_id, event, old_value, new_value)
      values (new.id, 'responsavel_alterado', old.owner_name, new.owner_name);
  end if;
  if new.priority is distinct from old.priority then
    insert into action_history(action_id, event, old_value, new_value)
      values (new.id, 'prioridade_alterada', old.priority::text, new.priority::text);
  end if;
  if new.deleted_at is distinct from old.deleted_at then
    insert into action_history(action_id, event)
      values (new.id, case when new.deleted_at is null then 'restaurada' else 'excluida' end);
  end if;

  select array_agg(k order by k) into other_fields
    from jsonb_object_keys(to_jsonb(new)) k
   where k not in ('updated_at', 'status', 'due_date', 'owner_name', 'priority', 'deleted_at', 'completed_on')
     and (to_jsonb(old) -> k) is distinct from (to_jsonb(new) -> k);
  if other_fields is not null then
    insert into action_history(action_id, event, details)
      values (new.id, 'editada', array_to_string(other_fields, ', '));
  end if;
  return new;
end $$;

create trigger action_plans_history_trg after insert or update on action_plans
  for each row execute function action_plans_history();

create or replace function action_plans_defaults() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' and new.original_due_date is null then
    new.original_due_date := new.due_date;
  end if;
  if new.status = 'concluida' and new.completed_on is null then
    new.completed_on := app_today();
  elsif new.status <> 'concluida' then
    new.completed_on := null;
  end if;
  return new;
end $$;

create trigger action_plans_defaults_trg before insert or update on action_plans
  for each row execute function action_plans_defaults();

create or replace function action_comments_history() returns trigger
language plpgsql as $$
begin
  insert into action_history(action_id, event, details)
    values (new.action_id, case when new.kind = 'atualizacao' then 'atualizacao_registrada' else 'comentario_adicionado' end,
            left(new.body, 200));
  return new;
end $$;
create trigger action_comments_history_trg after insert on action_comments
  for each row execute function action_comments_history();

create or replace function action_subtasks_history() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    insert into action_history(action_id, event, details) values (new.action_id, 'subtarefa_criada', new.title);
  elsif tg_op = 'UPDATE' and new.done is distinct from old.done then
    insert into action_history(action_id, event, details)
      values (new.action_id, case when new.done then 'subtarefa_concluida' else 'subtarefa_reaberta' end, new.title);
  elsif tg_op = 'DELETE' then
    insert into action_history(action_id, event, details) values (old.action_id, 'subtarefa_removida', old.title);
  end if;
  return coalesce(new, old);
end $$;
create trigger action_subtasks_history_trg after insert or update or delete on action_subtasks
  for each row execute function action_subtasks_history();

create or replace function record_evidence_history() returns trigger
language plpgsql as $$
declare t text;
begin
  if tg_op = 'INSERT' and new.action_id is not null then
    select title into t from evidence_files where id = new.evidence_id;
    insert into action_history(action_id, event, details) values (new.action_id, 'evidencia_anexada', t);
  elsif tg_op = 'DELETE' and old.action_id is not null then
    select title into t from evidence_files where id = old.evidence_id;
    -- a ação pode estar sendo removida em cascata; só registra se ainda existir
    if exists (select 1 from action_plans where id = old.action_id) then
      insert into action_history(action_id, event, details) values (old.action_id, 'evidencia_removida', t);
    end if;
  end if;
  return coalesce(new, old);
end $$;
create trigger record_evidence_history_trg after insert or delete on record_evidence
  for each row execute function record_evidence_history();

-- Pendência encerrada: garante data de encerramento coerente.
create or replace function carrier_pending_defaults() returns trigger
language plpgsql as $$
begin
  if new.status = 'encerrada' and new.closed_on is null then
    new.closed_on := app_today();
  elsif new.status <> 'encerrada' then
    new.closed_on := null;
  end if;
  return new;
end $$;
create trigger carrier_pending_defaults_trg before insert or update on carrier_pending_items
  for each row execute function carrier_pending_defaults();

-- ---------------------------------------------------------------------
-- Row Level Security
-- RLS ativado em todas as tabelas e NENHUMA policy para anon/authenticated:
-- a chave pública do Supabase não lê nem grava dados. O acesso é feito
-- apenas pelo servidor Next.js, com a conexão do proprietário das tabelas.
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;

  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on all tables in schema public from anon';
    execute 'revoke all on all sequences in schema public from anon';
    execute 'revoke execute on all functions in schema public from anon';
    execute 'alter default privileges in schema public revoke all on tables from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on all tables in schema public from authenticated';
    execute 'revoke all on all sequences in schema public from authenticated';
    execute 'revoke execute on all functions in schema public from authenticated';
    execute 'alter default privileges in schema public revoke all on tables from authenticated';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Supabase Storage: buckets privados
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('evidencias', 'evidencias', false, 26214400),
           ('apresentacoes', 'apresentacoes', false, 104857600),
           ('importacoes', 'importacoes', false, 26214400)
    on conflict (id) do update set public = false;
  end if;
end $$;
