-- Content Planner: de planning in de database, zodat collega's dezelfde zien.
-- Voorheen stond ze alleen in de browser van wie ze intypte.
--
-- Alleen de server leest en schrijft; die controleert de klanttoegang.
-- Zie src/app/api/content-planner/rows.
--
-- Verwijdert geen gegevens. Opnieuw draaien mag. Alles of niets.

begin;

create table if not exists public.content_planner_rows (
  id              uuid primary key,
  client_id       uuid not null references public.clients(id) on delete cascade,
  post_date       date,
  title           text not null default '',
  designer        text not null default '',
  notes           text not null default '',
  -- Welke taken al in Asana staan, zodat niemand een post dubbel verstuurt.
  pushed_pm       boolean not null default false,
  pushed_designer boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  updated_by      text
);
create index if not exists content_planner_rows_client_idx on public.content_planner_rows (client_id, created_at);

alter table public.content_planner_rows enable row level security;
revoke all on public.content_planner_rows from anon, authenticated;
grant all on public.content_planner_rows to service_role;

commit;
