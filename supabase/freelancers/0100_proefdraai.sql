-- Proefdraai van 0100 (freelancers opruimen).
--
-- Voert 0100 uit, controleert het resultaat (ook met verschillende rechten) en
-- draait ALLES terug. Er blijft niets achter en er verdwijnt niets.
--
-- De migratie hieronder is een letterlijke kopie van
-- supabase/migrations/0100_freelancers_opruimen.sql; de test
-- freelancers-opruimen.test.ts bewaakt dat.
--
-- Verwacht: één rij "Proefdraai 0100 geslaagd — er is niets verwijderd".
-- Bij een fout: een melding, en ook dan is alles teruggedraaid.

begin;

-- Wat er van de echte freelancers moet overblijven, vooraf vastgelegd.
create temp table proef_0100 on commit drop as
  select (select count(*) from public.freelancers where name not like 'TEST –%') as freelancers,
         (select count(*) from public.freelancer_projects p join public.freelancers f on f.id = p.freelancer_id
           where f.name not like 'TEST –%') as samenwerkingen,
         (select count(*) from public.gear_bookings) as boekingen,
         (select md5(coalesce(string_agg(concat_ws('|', id, name, email, phone, disciplines, status, rate_amount, rate_unit,
            rate_note, overall_rating, overall_rating_note, portfolio_links, notes, archived_at), E'\n' order by id), ''))
            from public.freelancers where name not like 'TEST –%') as inhoud;

-- ════════════════════════════════════════════════════════════════════════════
-- 0100 — supabase/migrations/0100_freelancers_opruimen.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Freelancers: opruimen (Fase 4 van docs/freelancers-overzicht.md).
--
-- VERWIJDERT DEFINITIEF. Draai eerst, in deze volgorde:
--   1. supabase/freelancers/0100_dryrun.sql      alleen lezen, toont de aantallen
--   2. supabase/freelancers/0100_proefdraai.sql  deze migratie + controles + rollback
--
-- Weg: opdrachten, links, reviews, events, bestandsrijen en rate limits; de
-- oude profielkolommen; de TEST-freelancers (naam begint met "TEST –", B8).
--
-- Blijft: freelancers, freelancer_disciplines, freelancer_projects,
-- freelancer_picker(), user_can_view_freelancers(), de RLS uit 0092/0093/0094
-- en de databasefuncties die de oude freelancer-vlag lezen (B5).
--
-- Niet hier: de buckets freelancer-avatars en freelancer-assignments (leeg?
-- dan zelf via het Storage-scherm; Supabase wil geen deletes via SQL op
-- storage-tabellen) en de bestanden in Drive.
--
-- Bewust geen "cascade": hangt er iets onverwachts aan, dan stopt alles en
-- verandert er niets. Supabase draait dit in één transactie. Herhaalbaar.

-- ── 1. Controles vooraf ─────────────────────────────────────────────────────

do $$
declare n bigint;
begin
  if to_regprocedure('public.freelancer_picker()') is null
     or not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'freelancer_projects'
                     and policyname = 'freelancers section can update freelancer_projects') then
    raise exception 'Migratie 0100 gestopt: draai eerst 0092, 0093 en 0094_freelancer_projects_policies';
  end if;

  -- Geen account meer dat met de oude vlag binnenkomt.
  select count(*) into n from auth.users where raw_app_meta_data ->> 'freelancer' = 'true';
  if n > 0 then raise exception 'Migratie 0100 gestopt: % account(s) met de freelancer-vlag', n; end if;

  -- Een echte opdracht (niet van een TEST-freelancer en geen kopie van een
  -- samenwerking) staat nergens anders. Die gooien we niet ongezien weg.
  if to_regclass('public.freelancer_assignments') is not null then
    execute $q$
      select count(*) from public.freelancer_assignments a
        join public.freelancers f on f.id = a.freelancer_id
       where a.legacy_project_id is null and f.name not like 'TEST –%'
    $q$ into n;
    if n > 0 then raise exception 'Migratie 0100 gestopt: % echte opdracht(en), zie de dry-run', n; end if;
  end if;

  select count(*) into n from public.freelancer_projects where score is not null and score not between 1 and 5;
  if n > 0 then raise exception 'Migratie 0100 gestopt: % samenwerking(en) met een score buiten 1–5', n; end if;
end $$;

-- ── 2. View, tabellen, functies ─────────────────────────────────────────────

drop view if exists public.freelancer_stats;

drop table if exists public.freelancer_assignment_events;
drop table if exists public.freelancer_reviews;
drop table if exists public.freelancer_assignment_files;
drop table if exists public.freelancer_assignments;

drop trigger if exists freelancers_revoke_links_on_archive on public.freelancers;
drop function if exists public.freelancers_revoke_links_on_archive();
drop function if exists public.freelancer_link_pin_failed(uuid, int, int, int, int);
drop function if exists public.freelancer_link_pin_ok(uuid);
drop table if exists public.freelancer_links;

drop function if exists public.public_rate_hit(text, bytea, int, int);
drop table if exists public.public_rate_limits;

-- ── 3. TEST-freelancers (B8) ────────────────────────────────────────────────
-- Hun samenwerkingen gaan mee (cascade, 0094). Een materiaalboeking blijft
-- staan; alleen de verwijzing wordt leeg (0072), de naam staat in person_name.

delete from public.freelancers where name like 'TEST –%';

-- ── 4. Oude kolommen ────────────────────────────────────────────────────────

alter table public.freelancers
  drop column if exists availability,
  drop column if exists available_from,
  drop column if exists availability_updated_at,
  drop column if exists availability_updated_by,
  drop column if exists overall_rating_updated_at,
  drop column if exists overall_rating_updated_by,
  drop column if exists specialties,
  drop column if exists hourly_rate,
  drop column if exists bio,
  drop column if exists rating,
  drop column if exists tested,
  drop column if exists price_info,
  drop column if exists types,
  drop column if exists portfolio_url,
  drop column if exists created_by_email,
  drop column if exists avatar_url;

drop type if exists public.freelancer_assignment_status;
drop type if exists public.freelancer_availability;

-- ── 5. Score van een samenwerking: 1 tot 5, of leeg ─────────────────────────

alter table public.freelancer_projects drop constraint if exists freelancer_projects_score_check;
alter table public.freelancer_projects
  add constraint freelancer_projects_score_check check (score between 1 and 5);

-- ── 6. Slotcontrole ─────────────────────────────────────────────────────────

do $$
declare v text;
begin
  select string_agg(t, ', ') into v
    from unnest(array['freelancer_stats', 'freelancer_assignment_events', 'freelancer_reviews',
                      'freelancer_assignment_files', 'freelancer_assignments', 'freelancer_links',
                      'public_rate_limits']) t
   where to_regclass('public.' || t) is not null;
  if v is not null then raise exception 'Slotcontrole 0100: bestaat nog: %', v; end if;

  select string_agg(c, ', ') into v
    from unnest(array['id', 'name', 'email', 'phone', 'disciplines', 'status', 'rate_amount', 'rate_unit',
                      'rate_note', 'overall_rating', 'overall_rating_note', 'portfolio_links', 'notes',
                      'archived_at', 'created_at', 'updated_at']) c
   where not exists (select 1 from information_schema.columns
                      where table_schema = 'public' and table_name = 'freelancers' and column_name = c);
  if v is not null then raise exception 'Slotcontrole 0100: kolom(men) ontbreken: %', v; end if;

  if to_regprocedure('public.freelancer_picker()') is null
     or to_regprocedure('public.user_can_view_freelancers()') is null then
    raise exception 'Slotcontrole 0100: freelancer_picker() of user_can_view_freelancers() ontbreekt';
  end if;

  if not exists (select 1 from pg_constraint where conrelid = 'public.gear_bookings'::regclass and contype = 'f'
                  and confrelid = 'public.freelancers'::regclass and confdeltype = 'n') then
    raise exception 'Slotcontrole 0100: gear_bookings.freelancer_id verwijst niet meer naar freelancers';
  end if;
end $$;

-- ════════════════════════════════════════════════════════════════════════════
-- Controles
-- ════════════════════════════════════════════════════════════════════════════

do $$
declare v proef_0100%rowtype;
begin
  select * into v from proef_0100;
  if exists (select 1 from public.freelancers where name like 'TEST –%') then
    raise exception 'TEST MISLUKT: er staan nog TEST-freelancers';
  end if;
  if (select count(*) from public.freelancers) <> v.freelancers then
    raise exception 'TEST MISLUKT: er zijn echte freelancers verdwenen';
  end if;
  if (select count(*) from public.freelancer_projects) <> v.samenwerkingen then
    raise exception 'TEST MISLUKT: er zijn echte samenwerkingen verdwenen';
  end if;
  if (select count(*) from public.gear_bookings) <> v.boekingen then
    raise exception 'TEST MISLUKT: er zijn materiaalboekingen verdwenen';
  end if;
  if (select md5(coalesce(string_agg(concat_ws('|', id, name, email, phone, disciplines, status, rate_amount, rate_unit,
        rate_note, overall_rating, overall_rating_note, portfolio_links, notes, archived_at), E'\n' order by id), ''))
        from public.freelancers) <> v.inhoud then
    raise exception 'TEST MISLUKT: de inhoud van een freelancer is veranderd';
  end if;
end $$;

-- Testdata; archiveren raakte vroeger de links en moet nu gewoon werken.
insert into public.freelancers (name, email) values ('PROEF 0100', 'proef-0100@example.invalid'), ('PROEF 0100 archief', null);
update public.freelancers set archived_at = now() where name = 'PROEF 0100 archief';
insert into public.freelancer_projects (freelancer_id, project_name, score)
  select id, 'PROEF 0100', 5 from public.freelancers where name = 'PROEF 0100';

do $$
begin
  if (select email from public.freelancers where name = 'PROEF 0100') is distinct from 'proef-0100@example.invalid' then
    raise exception 'TEST MISLUKT: het e-mailadres voor de materiaalmails is niet leesbaar';
  end if;
  begin
    insert into public.freelancer_projects (freelancer_id, project_name, score)
      select id, 'mag niet', 6 from public.freelancers where name = 'PROEF 0100';
    raise exception 'TEST MISLUKT: een score van 6 wordt aanvaard';
  exception when check_violation then null;
  end;
end $$;

set local role authenticated;

select set_config('request.jwt.claims', '{"role":"authenticated","app_metadata":{"permissions":{"sections":["materiaal"]}}}', true);
do $$
begin
  if not exists (select 1 from public.freelancer_picker() where name = 'PROEF 0100') then
    raise exception 'TEST MISLUKT: freelancer_picker() toont de freelancer niet aan de materiaalplanner';
  end if;
  if exists (select 1 from public.freelancer_picker() where name = 'PROEF 0100 archief') then
    raise exception 'TEST MISLUKT: freelancer_picker() toont een gearchiveerde freelancer';
  end if;
  if exists (select 1 from public.freelancers) then
    raise exception 'TEST MISLUKT: met alleen materiaalrecht zijn freelancers zichtbaar';
  end if;
end $$;

select set_config('request.jwt.claims', '{"role":"authenticated","app_metadata":{"permissions":{"sections":["freelancers_bekijken"]}}}', true);
do $$
declare n int;
begin
  if not exists (select 1 from public.freelancers where name = 'PROEF 0100') then
    raise exception 'TEST MISLUKT: bekijken ziet de freelancers niet';
  end if;
  update public.freelancers set notes = 'mag niet' where name = 'PROEF 0100';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'TEST MISLUKT: bekijken mag een freelancer wijzigen'; end if;
end $$;

select set_config('request.jwt.claims', '{"role":"authenticated","app_metadata":{"permissions":{"sections":["freelancers"]}}}', true);
do $$
declare n int;
begin
  update public.freelancers set notes = 'gewijzigd' where name = 'PROEF 0100';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'TEST MISLUKT: beheren mag een freelancer niet wijzigen'; end if;
end $$;

reset role;

rollback;

-- Na de rollback: de SQL-editor toont alleen het laatste resultaat.
select 'Proefdraai 0100 geslaagd — er is niets verwijderd' as resultaat;
