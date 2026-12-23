-- Welkompagina voor stagiairs: de inhoud in de database, zodat admins ze zelf
-- aanpassen op /welcome. Eén rij. Is er geen rij, dan toont de app de
-- standaardtekst uit src/lib/welcome-page.ts.
--
-- version telt op bij elke keer bewaren; zo overschrijven twee admins elkaar
-- niet ongemerkt.
--
-- Lezen en schrijven loopt via de server (die controleert het recht), dus er
-- is geen toegang voor gewone gebruikers.
--
-- Verwijdert geen gegevens. Opnieuw draaien mag. Alles of niets.

begin;

create table if not exists public.welcome_page (
  id         int primary key default 1 check (id = 1),
  content    jsonb not null,
  version    int not null default 1,
  updated_at timestamptz not null default now(),
  updated_by text
);

alter table public.welcome_page enable row level security;
revoke all on public.welcome_page from anon, authenticated;
grant all on public.welcome_page to service_role;

commit;
