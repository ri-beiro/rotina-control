-- Armazenamento de arquivos no próprio Postgres (STORAGE_DRIVER=database).
-- Alternativa ao Supabase Storage quando a chave service_role não está disponível.
-- Os arquivos ficam em partes de até ~4 MB para respeitar o limite de corpo das funções da Vercel.
-- Acesso somente pelo servidor: RLS ativa e nenhuma política (anon/authenticated sem acesso).

create table if not exists public.app_files (
  bucket text not null check (bucket in ('evidencias', 'apresentacoes', 'importacoes')),
  path text not null check (length(path) between 1 and 500),
  content_type text not null default 'application/octet-stream',
  size bigint not null check (size >= 0),
  parts int not null check (parts between 1 and 64),
  created_at timestamptz not null default now(),
  primary key (bucket, path)
);

create table if not exists public.app_file_parts (
  bucket text not null,
  path text not null,
  part int not null check (part between 0 and 63),
  data bytea not null,
  created_at timestamptz not null default now(),
  primary key (bucket, path, part)
);

alter table public.app_files enable row level security;
alter table public.app_file_parts enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on public.app_files, public.app_file_parts from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on public.app_files, public.app_file_parts from authenticated';
  end if;
end $$;

comment on table public.app_files is 'Metadados dos arquivos (driver de armazenamento "database").';
comment on table public.app_file_parts is 'Conteúdo binário dos arquivos, em partes ordenadas.';
