-- Wachtwoorden: een rol kan alle wachtwoorden laten zien, en Medewerker doet
-- dat standaard.
--
-- Tot nu zag wie geen admin is alleen de wachtwoorden die per persoon waren
-- aangevinkt (permissions.credentials). Een nieuwe medewerker zag daardoor
-- een lege lijst, en een nieuw wachtwoord moest je bij iedereen apart
-- aanvinken.
--
-- Nieuw: de sleutel 'wachtwoorden_alle' (onderdeel "Alle wachtwoorden" in
-- Beheer → Rollen). Wie hem heeft, ziet elk wachtwoord, ook wat later
-- bijkomt. Zonder blijft de lijst per persoon gelden, zoals voorheen.
--
-- Wijzigt:
--   function public.user_has_credential_access(uuid)   + 'wachtwoorden_alle'
--   table    access_roles                               medewerker: wachtwoorden_alle = aan
--   table    auth.users                                 medewerkers krijgen de sleutel meteen
--
-- De sleutel zit in de login-token: wie al ingelogd is, ziet het na de
-- volgende token-verversing (binnen het uur) of na opnieuw inloggen.
-- Alles in één transactie.

begin;

-- 1. Toegang: beheer, de nieuwe sleutel, of aangevinkt per persoon.
--    get_credentials(), upsert_credential() en de RLS op credentials gaan
--    allemaal via deze functie.
create or replace function public.user_has_credential_access(target_id uuid)
returns boolean
language sql
stable
as $$
  select
    coalesce((auth.jwt() -> 'app_metadata' -> 'permissions' -> 'sections') ? 'beheer', false)
    or coalesce((auth.jwt() -> 'app_metadata' -> 'permissions' -> 'sections') ? 'wachtwoorden_alle', false)
    or coalesce((auth.jwt() -> 'app_metadata' -> 'permissions' -> 'credentials') ? target_id::text, false)
$$;

-- 2. De rollen: Medewerker en Admin aan. Stagiair blijft uit (laagste niveau).
update access_roles
set levels = levels || '{"wachtwoorden_alle": "aan"}'::jsonb,
    updated_at = now()
where id in ('medewerker', 'admin');

-- 3. Wie nu de rol Medewerker heeft, krijgt de sleutel meteen — anders pas
--    bij de volgende keer dat iemand de rol of het profiel opslaat. Alleen
--    als er een sleutellijst is en Bekijken erin staat; een afwijking op dit
--    nieuwe onderdeel kan nog niet bestaan.
update auth.users
set raw_app_meta_data = jsonb_set(
  raw_app_meta_data,
  '{permissions,sections}',
  (raw_app_meta_data -> 'permissions' -> 'sections') || '["wachtwoorden_alle"]'::jsonb
)
where raw_app_meta_data ->> 'role' = 'medewerker'
  and jsonb_typeof(raw_app_meta_data -> 'permissions' -> 'sections') = 'array'
  and (raw_app_meta_data -> 'permissions' -> 'sections') ? 'wachtwoorden_bekijken'
  and not (raw_app_meta_data -> 'permissions' -> 'sections') ? 'wachtwoorden_alle';

commit;
