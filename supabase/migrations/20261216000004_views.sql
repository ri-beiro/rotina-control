-- =====================================================================
-- Migration 004: visão consolidada dos registros operacionais
-- Usada pelos gráficos de evolução e pela apuração dos temas semanais.
-- =====================================================================
create or replace view v_operational_records as
  select 'seguranca'::front_code as front, occurred_on as event_date, 'incidents' as resource_key, id, incident_type || ': ' || left(description, 120) as title
    from safety_incidents where deleted_at is null
  union all
  select 'seguranca', training_date, 'safety_trainings', id, title from safety_trainings where deleted_at is null
  union all
  select 'seguranca', inspection_date, 'safety_inspections', id, 'Inspeção ' || area from safety_inspections where deleted_at is null
  union all
  select 'seguranca', observed_on, 'sphera', id, left(description, 120) from safety_observations where deleted_at is null
  union all
  select 'seguranca', coalesce(completed_on, due_date, created_at::date), 'masterplan', id, title from masterplan_items where deleted_at is null
  union all
  select f.code, a.activity_date, a.kind, a.id, a.topic from activity_records a join fronts f on f.id = a.front_id where a.deleted_at is null
  union all
  select 'qualidade', occurred_on, 'defects', id, left(description, 120) from quality_defects where deleted_at is null
  union all
  select 'qualidade', inspection_date, 'quality_inspections', id, 'Inspeção ' || area from quality_inspections where deleted_at is null
  union all
  select 'qualidade', occurred_on, 'nonconformities', id, left(description, 120) from quality_nonconformities where deleted_at is null
  union all
  select 'qualidade', training_date, 'quality_trainings', id, title from quality_trainings where deleted_at is null
  union all
  select 'canhotos', opened_on, 'pending', p.id, 'NF ' || p.document_number from carrier_pending_items p where p.deleted_at is null
  union all
  select 'canhotos', (c.contact_at at time zone 'America/Sao_Paulo')::date, 'carrier_contacts', c.id, left(c.description, 120)
    from carrier_contacts c join carrier_pending_items p on p.id = c.pending_item_id where p.deleted_at is null
  union all
  select 'canhotos', reference_date, 'creco', id, 'CRECO ' || kind from creco_records where deleted_at is null;

alter view v_operational_records set (security_invoker = true);
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on v_operational_records from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on v_operational_records from authenticated';
  end if;
end $$;
