-- Poolwagens (/poolwagens), stap 12 van de database: iedereen met Gebruiken
-- mag elke reservatie en rit wijzigen, ook die van een ander, en een
-- teruggebrachte rit nog verbeteren.
--
-- Tot nu kon wie geen beheerder is alleen zijn eigen reservaties wijzigen,
-- annuleren of afsluiten, en alleen zolang de wagen niet terug was. De
-- kilometers van een rit kon niemand meer verbeteren, ook beheer niet: een
-- nulletje te veel bij de aankomst bleef staan, ook op de stand van de wagen
-- en op het vertrek van de volgende rit.
--
-- Nieuw:
--   - pool_check_reservation_access: enkel nog bestaan, niet geannuleerd en
--     Gebruiken. Dat geldt dus voor wijzigen, annuleren, aankomst registreren
--     en de vorige rit afsluiten (zoals de materiaalboekingen in 0101).
--   - pool_update_reservation: ook na de terugkomst en in het verleden.
--     De overige regels blijven (een gestarte rit niet naar een andere wagen,
--     geldige periode, geen overlap). Annuleren na de terugkomst blijft
--     onmogelijk: die rit is gereden.
--   - pool_correct_trip: een teruggebrachte rit verbeteren — vertrek, km bij
--     vertrek, aankomst, km bij aankomst, klant en notitie. Een verbeterde
--     km bij aankomst schuift door naar de volgende rit met die wagen als die
--     de foute stand overnam, en naar de stand van de wagen.
--   - corrected_at/_by/_by_name: wie een rit het laatst verbeterde.
--
-- Raakt alleen pool_-objecten aan. Alles in één transactie.
--
-- Wijzigt:
--   table    public.pool_car_reservations   + corrected_at, corrected_by, corrected_by_name
--   function public.pool_check_reservation_access(pool_car_reservations)   vervangen
--   function public.pool_update_reservation(uuid, uuid, timestamptz, timestamptz, uuid, text, text)   vervangen
--   function public.pool_correct_trip(uuid, timestamptz, int, timestamptz, int, uuid, text, text)   nieuw

begin;

alter table public.pool_car_reservations
  add column corrected_at      timestamptz,
  add column corrected_by      uuid references auth.users(id) on delete set null,
  add column corrected_by_name text;

create or replace function public.pool_check_reservation_access(r public.pool_car_reservations)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if r.id is null then
    raise exception 'Reservatie niet gevonden.' using errcode = 'P0002';
  end if;
  if not public.poolwagen_can('poolwagens') then
    raise exception 'Je hebt geen toegang tot de poolwagens.' using errcode = '42501';
  end if;
  if r.cancelled_at is not null then
    raise exception 'Deze reservatie is geannuleerd.' using errcode = '22023';
  end if;
end $$;

create or replace function public.pool_update_reservation(
  p_id          uuid,
  p_car_id      uuid,
  p_start_at    timestamptz,
  p_end_at      timestamptz,
  p_client_id   uuid default null,
  p_client_name text default null,
  p_note        text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r           public.pool_car_reservations;
  v_client    text;
  v_block     text;
  v_conflicts text;
  v_departed  timestamptz;
  v_km        int;
begin
  select * into r from public.pool_car_reservations where id = p_id for update;
  perform public.pool_check_reservation_access(r);

  if r.departed_at is not null and p_car_id is distinct from r.car_id then
    raise exception 'Een rit die al gestart is, kan niet naar een andere wagen.' using errcode = '22023';
  end if;
  if p_start_at is null or p_end_at is null or p_end_at <= p_start_at then
    raise exception 'Kies een geldige periode: de terugkomst ligt na het vertrek.' using errcode = '22023';
  end if;
  -- Een klant die intussen verwijderd is (client_id werd null), houdt zijn
  -- naam; wie niets verandert aan de klant, stuurt die naam gewoon terug.
  v_client := public.pool_resolve_client(p_client_id, p_client_name);

  perform 1 from public.pool_cars where id = p_car_id for update;
  if not found then
    raise exception 'Wagen niet gevonden.' using errcode = 'P0002';
  end if;

  -- Een gestarte rit op een intussen geblokkeerde wagen mag verlengd worden:
  -- wie ermee rijdt, moet hem kunnen terugbrengen.
  if r.departed_at is null
     and (p_car_id <> r.car_id or p_start_at < r.start_at or p_end_at > r.end_at) then
    v_block := public.pool_car_block_reason(p_car_id);
    if v_block is not null then
      raise exception '% en kan niet gereserveerd worden.', v_block using errcode = '23514';
    end if;
  end if;

  v_conflicts := public.pool_conflicts(p_car_id, p_start_at, p_end_at, p_id);
  if v_conflicts is not null then
    raise exception 'Deze wagen is dan al gereserveerd: %', v_conflicts using errcode = '23P01';
  end if;

  -- Het vertrek van een lopende rit schuift mee met het geplande vertrek;
  -- ligt dat in de toekomst, dan is de rit nog niet begonnen (0099). Een
  -- teruggebrachte rit houdt zijn vertrek; dat verbeter je met
  -- pool_correct_trip.
  v_departed := r.departed_at;
  v_km := r.departure_km;
  if r.departed_at is not null and r.arrived_at is null and p_start_at <> r.start_at then
    if p_start_at > now() then
      v_departed := null;
      v_km := null;
    else
      v_departed := p_start_at;
    end if;
  end if;

  update public.pool_car_reservations
     set car_id       = p_car_id,
         start_at     = p_start_at,
         end_at       = p_end_at,
         client_id    = p_client_id,
         client_name  = v_client,
         note         = nullif(btrim(coalesce(p_note, '')), ''),
         departed_at  = v_departed,
         departure_km = v_km
   where id = p_id;
end $$;

-- Een teruggebrachte rit verbeteren. Vertrek en aankomst mogen null zijn:
-- dan blijven ze. De periode van de rit volgt het verbeterde vertrek en de
-- verbeterde aankomst, maar alleen als die veranderen: een rit die te laat
-- terugkwam, blijft anders ongemoeid.
create function public.pool_correct_trip(
  p_id           uuid,
  p_departed_at  timestamptz,
  p_departure_km int,
  p_arrived_at   timestamptz,
  p_arrival_km   int,
  p_client_id    uuid default null,
  p_client_name  text default null,
  p_note         text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r           public.pool_car_reservations;
  nxt         public.pool_car_reservations;
  v_client    text;
  v_start     timestamptz;
  v_end       timestamptz;
  v_conflicts text;
  v_car_km    int;
  v_later     boolean;
  v_dep       timestamptz;
  v_arr       timestamptz;
begin
  -- Eerst de wagen, dan de reservaties: dezelfde volgorde als
  -- pool_depart_reservation, zodat ze elkaar niet blokkeren.
  select * into r from public.pool_car_reservations where id = p_id;
  perform public.pool_check_reservation_access(r);
  select current_km into v_car_km from public.pool_cars where id = r.car_id for update;
  select * into r from public.pool_car_reservations where id = p_id for update;

  if r.arrived_at is null then
    raise exception 'Deze rit is nog niet teruggebracht; wijzig hem gewoon via Wijzigen.' using errcode = '22023';
  end if;
  -- Een tijdstip dat niet meekomt, blijft zoals het was (het formulier
  -- kent alleen minuten; zo verschuift een onaangeroerd tijdstip niet).
  v_dep := coalesce(p_departed_at, r.departed_at);
  v_arr := coalesce(p_arrived_at, r.arrived_at);
  if p_departure_km is null or p_arrival_km is null then
    raise exception 'Vul de kilometerstand bij vertrek en bij aankomst in.' using errcode = '22023';
  end if;
  if p_departure_km < 0 then
    raise exception 'De kilometerstand is een geheel getal vanaf 0.' using errcode = '22023';
  end if;
  if p_arrival_km < p_departure_km then
    raise exception 'De kilometerstand bij aankomst (%) moet minstens die bij vertrek (%) zijn.', p_arrival_km, p_departure_km
      using errcode = '22023';
  end if;
  if v_arr < v_dep then
    raise exception 'De aankomst ligt vóór het vertrek.' using errcode = '22023';
  end if;
  if v_arr > now() + interval '5 minutes' then
    raise exception 'De aankomst ligt in de toekomst.' using errcode = '22023';
  end if;
  v_client := public.pool_resolve_client(p_client_id, p_client_name);

  v_start := r.start_at;
  v_end := r.end_at;
  if v_dep <> r.departed_at or v_arr <> r.arrived_at then
    v_start := v_dep;
    v_end := greatest(v_arr, v_dep + interval '1 minute');
    v_conflicts := public.pool_conflicts(r.car_id, v_start, v_end, r.id);
    if v_conflicts is not null then
      raise exception 'Dan overlapt de rit met: %', v_conflicts using errcode = '23P01';
    end if;
  end if;

  -- De volgende rit met deze wagen. Nam die bij vertrek de oude stand over,
  -- dan krijgt hij de verbeterde.
  select * into nxt from public.pool_car_reservations o
   where o.car_id = r.car_id and o.id <> r.id
     and o.cancelled_at is null and o.departed_at is not null
     and (o.departed_at, o.id) > (r.departed_at, r.id)
   order by o.departed_at, o.id
   limit 1
   for update;
  v_later := nxt.id is not null;

  if v_later and p_arrival_km <> r.arrival_km and nxt.departure_km = r.arrival_km then
    if nxt.arrival_km is not null and nxt.arrival_km < p_arrival_km then
      raise exception 'De volgende rit (% km bij aankomst) kan dan niet meer kloppen; verbeter eerst die rit.', nxt.arrival_km
        using errcode = '22023';
    end if;
    update public.pool_car_reservations set departure_km = p_arrival_km where id = nxt.id;
  end if;

  update public.pool_car_reservations
     set start_at          = v_start,
         end_at            = v_end,
         departed_at       = v_dep,
         departure_km      = p_departure_km,
         arrived_at        = v_arr,
         arrival_km        = p_arrival_km,
         client_id         = p_client_id,
         client_name       = v_client,
         note              = nullif(btrim(coalesce(p_note, '')), ''),
         corrected_at      = now(),
         corrected_by      = auth.uid(),
         corrected_by_name = public.pool_user_name(auth.uid())
   where id = r.id;

  -- De stand van de wagen: kwam die van de foute aankomst, dan volgt hij de
  -- verbetering. Is dit de laatste rit, dan minstens de nieuwe aankomst.
  if v_car_km = r.arrival_km then
    v_car_km := p_arrival_km;
  elsif not v_later then
    v_car_km := greatest(v_car_km, p_arrival_km);
  end if;
  update public.pool_cars set current_km = v_car_km where id = r.car_id;
end $$;

revoke all on function public.pool_correct_trip(uuid, timestamptz, int, timestamptz, int, uuid, text, text) from public, anon;
grant execute on function public.pool_correct_trip(uuid, timestamptz, int, timestamptz, int, uuid, text, text) to authenticated;

commit;
