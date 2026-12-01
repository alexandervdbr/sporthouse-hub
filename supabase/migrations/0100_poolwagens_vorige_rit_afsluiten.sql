-- Poolwagens (/poolwagens), stap 11 van de database: de vorige rit afsluiten.
--
-- Een vergeten aankomst (of een no-show) houdt de wagen "te laat" en daardoor
-- start de volgende rit niet (0096). Wie de volgende reservatie heeft, kan de
-- vorige rit nu afsluiten met de kilometerstand op de teller. Dat is alleen
-- bedoeld als de wagen effectief terug is; het scherm vraagt dat te
-- bevestigen. Alleen als:
--   - je eigen reservatie (of een die jij maakte, of beheer) begonnen is en
--     zelf nog niet vertrokken, teruggebracht of geannuleerd;
--   - de vorige rit op dezelfde wagen eerder begon, nog open staat en zijn
--     geplande terugkomst voorbij is.
-- p_previous_id is de rit die op het scherm stond: is die intussen al
-- afgesloten, dan wordt er nooit ongezien een andere afgesloten.
--
-- Wanneer de wagen echt terug was, weten we niet. Als aankomst geldt het
-- begin van de volgende reservatie, zodat de ritten elkaar in de historiek
-- niet overlappen. arrival_closed_by(_name) bewaart wie afsloot.
-- Daarna start de volgende rit vanzelf bij het laden van de planning.
--
-- Raakt alleen pool_-objecten aan. Alles in één transactie.
--
-- Wijzigt:
--   table    public.pool_car_reservations   + arrival_closed_by, arrival_closed_by_name
--   function public.pool_close_previous_trip(uuid, uuid, int)   nieuw

begin;

alter table public.pool_car_reservations
  add column arrival_closed_by      uuid references auth.users(id) on delete set null,
  add column arrival_closed_by_name text;

create function public.pool_close_previous_trip(
  p_id          uuid,
  p_previous_id uuid,
  p_km          int
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r    public.pool_car_reservations;
  prev public.pool_car_reservations;
begin
  -- Bewust zonder slot op de eigen reservatie: pool_depart_reservation neemt
  -- eerst de wagen en dan de reservatie; hier enkel de vorige rit en de wagen.
  select * into r from public.pool_car_reservations where id = p_id;
  perform public.pool_check_reservation_access(r);
  if r.arrived_at is not null or r.departed_at is not null then
    raise exception 'Je rit is al gestart; er is geen vorige rit meer om af te sluiten.' using errcode = '22023';
  end if;
  if r.start_at > now() then
    raise exception 'Je reservatie is nog niet begonnen.' using errcode = '22023';
  end if;

  select * into prev from public.pool_car_reservations where id = p_previous_id for update;
  if prev.id is null or prev.id = r.id or prev.car_id <> r.car_id or prev.start_at >= r.start_at then
    raise exception 'Dat is niet de vorige rit met deze wagen.' using errcode = '22023';
  end if;
  if prev.departed_at is null or prev.arrived_at is not null or prev.cancelled_at is not null then
    raise exception 'De vorige rit is intussen al afgesloten. Herlaad de pagina.' using errcode = '22023';
  end if;
  if prev.end_at > now() then
    raise exception 'De vorige rit loopt nog volgens planning.' using errcode = '22023';
  end if;
  if p_km is null then
    raise exception 'Vul de kilometerstand op de teller in.' using errcode = '22023';
  end if;
  if p_km < prev.departure_km then
    raise exception 'De kilometerstand (%) moet minstens die bij vertrek van de vorige rit (%) zijn.', p_km, prev.departure_km
      using errcode = '22023';
  end if;

  update public.pool_car_reservations
     set arrived_at             = greatest(prev.departed_at, r.start_at),
         arrival_km             = p_km,
         arrival_closed_by      = auth.uid(),
         arrival_closed_by_name = public.pool_user_name(auth.uid())
   where id = prev.id;

  update public.pool_cars
     set current_km = greatest(current_km, p_km)
   where id = prev.car_id;
end $$;

revoke all on function public.pool_close_previous_trip(uuid, uuid, int) from public, anon;
grant execute on function public.pool_close_previous_trip(uuid, uuid, int) to authenticated;

commit;
