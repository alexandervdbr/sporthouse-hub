-- Content Kalender: status 'gepost' toelaten.
-- Snippets: gevonden snippets bewaren. Het transcript zelf bewaren we niet.
--
-- snippet_runs: alleen de server leest en schrijft; die controleert de
-- klanttoegang. Zie src/app/api/snippets.
--
-- Verwijdert geen gegevens. Opnieuw draaien mag. Alles of niets.

begin;

alter table public.content_posts drop constraint if exists content_posts_status_check;
alter table public.content_posts add constraint content_posts_status_check
  check (status in ('to_shoot', 'in_productie', 'afgewerkt', 'gepost'));

create table if not exists public.snippet_runs (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references public.clients(id) on delete cascade,
  title      text not null,
  snippets   jsonb not null,
  created_by text,
  created_at timestamptz not null default now()
);
create index if not exists snippet_runs_client_idx on public.snippet_runs (client_id, created_at desc);

alter table public.snippet_runs enable row level security;
revoke all on public.snippet_runs from anon, authenticated;
grant all on public.snippet_runs to service_role;

commit;
