-- Materiaalplanner: statistieken zoals in de oude planner — één ranglijst
-- van wat mensen echt boeken (kits, en losse items die niet via een kit
-- geboekt werden), en per persoon wat ze boekten.
--
-- Nieuw, naast wat er al was (0104, 0105):
--
--   items.loose_days       dagen waarop het item los geboekt was (niet via een kit)
--   items.loose_bookings   boekingen waarin het item los zat
--   people.units           wat die persoon boekte: kits en losse items, met
--                          het aantal dagen; hooguit 15, meest eerst
--
-- Verder dezelfde functie als 0105.

create or replace function public.gear_stats(
  p_start       date   default null,
  p_end         date   default null,
  p_category_id uuid   default null,
  p_item_ids    uuid[] default null,
  p_kit_id      uuid   default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_end    date := coalesce(p_end, current_date);
  v_start  date;
  v_detail boolean := p_item_ids is not null or p_kit_id is not null;
  v_result jsonb;
begin
  if not coalesce(public.gear_can('stats_materiaal'), false) then
    raise exception 'Geen recht om de statistieken te bekijken.' using errcode = '42501';
  end if;

  if p_start is not null and p_start > v_end then
    raise exception 'Het begin ligt na het einde.' using errcode = '22023';
  end if;
  -- Zonder begin: vanaf de eerste boeking (en nooit na het einde).
  v_start := least(coalesce(
    p_start,
    (select min(start_date) from public.gear_bookings where cancelled_at is null),
    v_end
  ), v_end);
  if v_end - v_start > 3660 then
    raise exception 'Kies een periode van hooguit tien jaar.' using errcode = '22023';
  end if;

  with
  lines as (
    select b.id                                   as booking_id,
           bi.item_id,
           bi.via_kit_id,
           greatest(b.start_date, v_start)        as s,
           least(b.end_date, v_end)               as e,
           coalesce(nullif(btrim(b.person_name), ''), c.name, 'Onbekend') as person,
           (nullif(btrim(b.person_name), '') is null and c.name is not null) as is_client
      from public.gear_bookings b
      join public.gear_booking_items bi on bi.booking_id = b.id
      join public.gear_items i          on i.id = bi.item_id
      left join public.clients c        on c.id = b.client_id
     where b.cancelled_at is null
       and b.start_date <= v_end
       and b.end_date   >= v_start
       and (p_category_id is null or i.category_id = p_category_id)
       and (p_item_ids    is null or bi.item_id = any(p_item_ids))
       and (p_kit_id      is null or bi.via_kit_id = p_kit_id)
  ),
  line_days as (
    select l.booking_id, l.item_id, l.via_kit_id, l.person, l.is_client, d::date as day
      from lines l
      cross join lateral generate_series(l.s::timestamp, l.e::timestamp, interval '1 day') d
  ),
  item_days as (
    select distinct item_id, day from line_days
  ),

  -- ── Items ────────────────────────────────────────────────────────────────
  item_base as (
    select i.id, i.name, i.model, i.status, i.sort_order,
           cat.id as category_id, cat.name as category, cat.color, cat.sort_order as category_sort
      from public.gear_items i
      join public.gear_categories cat on cat.id = i.category_id
     where not v_detail
       and (p_category_id is null or i.category_id = p_category_id)
       and (i.status <> 'uit_dienst' or exists (select 1 from lines l where l.item_id = i.id))
  ),
  item_rows as (
    select ib.*,
           coalesce((select count(*) from item_days d where d.item_id = ib.id), 0)                          as days,
           coalesce((select count(distinct l.booking_id) from lines l where l.item_id = ib.id), 0)          as bookings,
           coalesce((select count(distinct d.day) from line_days d
                      where d.item_id = ib.id and d.via_kit_id is not null), 0)                             as kit_days,
           coalesce((select count(distinct d.day) from line_days d
                      where d.item_id = ib.id and d.via_kit_id is null), 0)                                 as loose_days,
           coalesce((select count(distinct l.booking_id) from lines l
                      where l.item_id = ib.id and l.via_kit_id is null), 0)                                 as loose_bookings,
           (select jsonb_build_object('id', k.id, 'name', k.name)
              from public.gear_kit_members m
              join public.gear_kits k on k.id = m.kit_id
             where m.item_id = ib.id and m.removed_at is null
             limit 1)                                                                                       as kit
      from item_base ib
  ),

  -- ── Kits ─────────────────────────────────────────────────────────────────
  kit_base as (
    select k.id, k.name, k.dissolved_at, k.sort_order,
           cat.id as category_id, cat.name as category, cat.color, cat.sort_order as category_sort
      from public.gear_kits k
      join public.gear_categories cat on cat.id = k.category_id
     where not v_detail
       and (p_category_id is null or k.category_id = p_category_id)
       and (k.dissolved_at is null or exists (select 1 from lines l where l.via_kit_id = k.id))
  ),
  kit_rows as (
    select kb.*,
           coalesce((select count(distinct d.day) from line_days d where d.via_kit_id = kb.id), 0)          as days,
           coalesce((select count(distinct l.booking_id) from lines l where l.via_kit_id = kb.id), 0)       as bookings,
           (select count(*) from public.gear_kit_members m where m.kit_id = kb.id and m.removed_at is null)  as items
      from kit_base kb
  ),

  -- ── Modellen ─────────────────────────────────────────────────────────────
  model_items as (
    select i.id, lower(btrim(i.model)) as key, btrim(i.model) as model, i.status, i.sort_order,
           cat.id as category_id, cat.name as category, cat.color, cat.sort_order as category_sort
      from public.gear_items i
      join public.gear_categories cat on cat.id = i.category_id
     where not v_detail
       and nullif(btrim(i.model), '') is not null
       and (p_category_id is null or i.category_id = p_category_id)
  ),
  model_units as (
    select key,
           count(*) filter (where status <> 'uit_dienst') as units,
           (array_agg(model order by category_sort, sort_order))[1]            as model,
           (array_agg(category_id order by category_sort, sort_order))[1]      as category_id,
           (array_agg(category order by category_sort, sort_order))[1]         as category,
           (array_agg(color order by category_sort, sort_order))[1]            as color
      from model_items
     group by key
  ),
  model_day as (
    select mi.key, d.day, count(distinct d.item_id) as n
      from item_days d
      join model_items mi on mi.id = d.item_id
     group by mi.key, d.day
  ),
  model_rows as (
    select mu.*,
           coalesce((select count(*) from model_day md where md.key = mu.key), 0)                           as days,
           coalesce((select count(*) from model_day md where md.key = mu.key and md.n >= mu.units), 0)      as all_taken_days,
           coalesce((select max(md.n) from model_day md where md.key = mu.key), 0)                          as peak,
           coalesce((select count(distinct l.booking_id) from lines l
                       join model_items mi on mi.id = l.item_id where mi.key = mu.key), 0)                  as bookings
      from model_units mu
     where mu.units > 0 or exists (select 1 from model_day md where md.key = mu.key)
  ),

  -- ── Personen, maanden, weekdagen ─────────────────────────────────────────
  -- Wat elke persoon boekte: een kit als geheel, of een los item.
  person_units as (
    select ld.person, ld.is_client,
           coalesce(ld.via_kit_id, ld.item_id) as unit_id,
           ld.via_kit_id is not null           as is_kit,
           count(distinct ld.day)              as days
      from line_days ld
     group by ld.person, ld.is_client, coalesce(ld.via_kit_id, ld.item_id), ld.via_kit_id is not null
  ),
  person_unit_names as (
    select pu.*,
           coalesce(case when pu.is_kit then (select k.name from public.gear_kits k where k.id = pu.unit_id)
                         else (select i.name from public.gear_items i where i.id = pu.unit_id) end, '?') as name,
           row_number() over (partition by pu.person, pu.is_client order by pu.days desc) as rn
      from person_units pu
  ),
  people_rows as (
    select person as name, is_client,
           count(distinct booking_id)                    as bookings,
           count(distinct day)                           as days,
           count(distinct (item_id, day))                as item_days
      from line_days
     group by person, is_client
  ),
  months as (
    select to_char(m, 'YYYY-MM') as month
      from generate_series(date_trunc('month', v_start::timestamp), date_trunc('month', v_end::timestamp), interval '1 month') m
  ),
  month_rows as (
    select mo.month,
           coalesce((select count(*) from item_days d where to_char(d.day, 'YYYY-MM') = mo.month), 0)              as item_days,
           coalesce((select count(distinct ld.booking_id) from line_days ld where to_char(ld.day, 'YYYY-MM') = mo.month), 0) as bookings,
           coalesce((select count(distinct (ld.booking_id, ld.day)) from line_days ld where to_char(ld.day, 'YYYY-MM') = mo.month), 0) as booking_days
      from months mo
  ),
  weekday_rows as (
    select w as dow,
           coalesce((select count(*) from item_days d where extract(isodow from d.day) = w), 0) as item_days,
           coalesce((select count(distinct (ld.booking_id, ld.day)) from line_days ld where extract(isodow from ld.day) = w), 0) as booking_days
      from generate_series(1, 7) w
  )

  select jsonb_build_object(
    'start',  v_start,
    'end',    v_end,
    'days',   v_end - v_start + 1,
    'totals', jsonb_build_object(
      'bookings',  (select count(distinct booking_id) from lines),
      'item_days', (select count(*) from item_days),
      'booking_days', (select count(distinct (booking_id, day)) from line_days),
      'people',    (select count(distinct person) from lines)
    ),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', id, 'name', name, 'model', nullif(btrim(model), ''), 'status', status,
               'category_id', category_id, 'category', category, 'color', color,
               'kit', kit, 'days', days, 'bookings', bookings, 'kit_days', kit_days,
               'loose_days', loose_days, 'loose_bookings', loose_bookings)
             order by days desc, bookings desc, category_sort, sort_order, name)
        from item_rows), '[]'::jsonb),
    'kits', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', id, 'name', name, 'dissolved', dissolved_at is not null,
               'category_id', category_id, 'category', category, 'color', color,
               'items', items, 'days', days, 'bookings', bookings)
             order by days desc, bookings desc, category_sort, sort_order, name)
        from kit_rows), '[]'::jsonb),
    'models', coalesce((
      select jsonb_agg(jsonb_build_object(
               'key', key, 'model', model, 'units', units,
               'category_id', category_id, 'category', category, 'color', color,
               'days', days, 'all_taken_days', all_taken_days, 'peak', peak, 'bookings', bookings)
             order by all_taken_days desc, days desc, model)
        from model_rows), '[]'::jsonb),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
               'name', name, 'is_client', is_client, 'bookings', bookings, 'days', days, 'item_days', item_days,
               'units', coalesce((
                 select jsonb_agg(jsonb_build_object('id', pn.unit_id, 'name', pn.name, 'is_kit', pn.is_kit, 'days', pn.days)
                                  order by pn.days desc, pn.name)
                   from person_unit_names pn
                  where pn.person = pr.name and pn.is_client = pr.is_client and pn.rn <= 15), '[]'::jsonb))
             order by days desc, bookings desc, name)
        from people_rows pr), '[]'::jsonb),
    'months', coalesce((
      select jsonb_agg(jsonb_build_object('month', month, 'item_days', item_days, 'bookings', bookings, 'booking_days', booking_days) order by month)
        from month_rows), '[]'::jsonb),
    'weekdays', coalesce((
      select jsonb_agg(jsonb_build_object('dow', dow, 'item_days', item_days, 'booking_days', booking_days) order by dow)
        from weekday_rows), '[]'::jsonb)
  ) into v_result;

  return v_result;
end $$;

revoke all on function public.gear_stats(date, date, uuid, uuid[], uuid) from public, anon;
grant execute on function public.gear_stats(date, date, uuid, uuid[], uuid) to authenticated;
