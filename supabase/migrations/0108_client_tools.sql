-- Tools per klant: een admin zet per klant tools aan of uit, op de
-- toolpagina van de klant ("Tools beheren") of in Beheer → Klanten.
-- Zie src/lib/client-tools.ts.
--
-- Alleen keuzes die een admin maakte staan hier. Ontbreekt een tool voor een
-- klant, dan geldt de standaard uit de catalogus (algemene tools aan,
-- Snippets aan voor podcasts, de rest uit).
--
-- Volledig additief. De seed onderaan zet de tools die tot nu toe op
-- klantnaam in de code stonden, zodat er na de deploy niets verandert.

create table if not exists client_tools (
  client_id  uuid not null references clients(id) on delete cascade,
  tool_id    text not null,
  enabled    boolean not null,
  updated_at timestamptz not null default now(),
  updated_by text,
  primary key (client_id, tool_id)
);

alter table client_tools enable row level security;

-- Lezen mag iedereen die ingelogd is: welke tools een klant heeft, is geen
-- geheim, en de toolpagina's moeten het weten.
drop policy if exists "Klanttools lezen" on client_tools;
create policy "Klanttools lezen"
  on client_tools for select to authenticated using (true);

-- Schrijven alleen via de server (de API controleert op admin).
drop policy if exists "Service role beheert klanttools" on client_tools;
create policy "Service role beheert klanttools"
  on client_tools for all to service_role using (true);

-- Seed: wat tot nu toe vast op naam in de code stond.
insert into client_tools (client_id, tool_id, enabled, updated_by)
select c.id, t.tool_id, true, 'migratie 0108'
from clients c
join (values
  ('Unibet Experts', 'giveaway'),
  ('Unibet Experts', 'content-planner'),
  ('Unibet Experts', 'club-lookup'),
  ('i-fitness',      'briefing-builder')
) as t(client_name, tool_id) on t.client_name = c.name
on conflict (client_id, tool_id) do nothing;
