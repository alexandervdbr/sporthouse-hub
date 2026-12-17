-- Materiaalplanner: statistieken die een beslissing ondersteunen in plaats
-- van alleen te tellen. Dezelfde functie gear_stats als 0105, met erbij:
--
-- Bijkopen?
--   models.near_days      dagen met nog maar één exemplaar vrij (modellen
--                         met minstens twee in dienst)
--   totals.short_days     dagen waarop minstens één model (met minstens twee
--                         in dienst) helemaal weg was; een stuk dat er maar
--                         één keer is, is altijd "alles weg" zodra het geboekt is
--   first_booking         eerste boeking ooit: een vorige periode van daarvoor
--                         zegt niets
--   previous              dezelfde totalen voor de even lange periode ervoor
--                         (alleen met een begindatum)
-- Wegdoen?
--   items.last_used       laatste dag dat het item geboekt was, tot het einde
--                         van de periode (ook vóór het begin)
--   items.since           sinds wanneer het item in de catalogus staat
--   items.breaks          keren dat het in de periode defect of beperkt werd
--                         gemeld (uit gear_status_log, vanuit ok)
--   kit_gaps              per kitonderdeel: hoe vaak de kit zonder dat
--                         onderdeel geboekt werd
-- Samen geboekt
--   pairs                 twee kits of modellen (los item zonder model: het
--                         item) die vaak in dezelfde boeking zitten
-- Hoe er geboekt wordt
--   behaviour             doorlooptijd (mediaan), last-minute, achteraf
--                         ingegeven, gemiddelde duur, annulaties
--   clients               per klant: boekingen en boekingsdagen
--
-- Samengevoegde boekingen (merged_into_id, 0094) tellen niet als annulatie.
-- Alleen lezen; geen tabellen gewijzigd.

-- ── Totalen voor een periode, voor de vergelijking met de vorige ────────────
-- Zelfde definities als de totalen in gear_stats. Niet rechtstreeks aan te
-- roepen: gear_stats (security definer) gebruikt ze.

create or replace function public.gear_stats_totals(
  p_start       date,
  p_end         date,
  p_category_id uuid default null
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with
  lines as (
    select b.id as booking_id, bi.item_id,
           greatest(b.start_date, p_start) as s, least(b.end_date, p_end) as e,
           coalesce(nullif(btrim(b.person_name), ''), c.name, 'Onbekend') as person
      from public.gear_bookings b
      join public.gear_booking_items bi on bi.booking_id = b.id
      join public.gear_items i          on i.id = bi.item_id
      left join public.clients c        on c.id = b.client_id
     where b.cancelled_at is null
       and b.start_date <= p_end and b.end_date >= p_start
       and (p_category_id is null or i.category_id = p_category_id)
  ),
  line_days as (
    select l.booking_id, l.item_id, d::date as day
      from lines l
      cross join lateral generate_series(l.s::timestamp, l.e::timestamp, interval '1 day') d
  ),
  item_days as (select distinct item_id, day from line_days),
  model_items as (
    select i.id, lower(btrim(i.model)) as key, i.status
      from public.gear_items i
     where nullif(btrim(i.model), '') is not null
       and (p_category_id is null or i.category_id = p_category_id)
  ),
  model_units as (
    select key, count(*) filter (where status <> 'uit_dienst') as units from model_items group by key
  ),
  model_day as (
    select mi.key, d.day, count(distinct d.item_id) as n
      from item_days d join model_items mi on mi.id = d.item_id
     group by mi.key, d.day
  )
  select jsonb_build_object(
    'start',        p_start,
    'end',          p_end,
    'bookings',     (select count(distinct booking_id) from lines),
    'item_days',    (select count(*) from item_days),
    'booking_days', (select count(distinct (booking_id, day)) from line_days),
    'people',       (select count(distinct person) from lines),
    'short_days',   (select count(distinct md.day) from model_day md join model_units mu on mu.key = md.key
                      where mu.units >= 2 and md.n >= mu.units)
  )
$$;

revoke all on function public.gear_stats_totals(date, date, uuid) from public, anon, authenticated;

-- ── De statistieken ─────────────────────────────────────────────────────────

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
    select i.id, i.name, i.model, i.status, i.sort_order, i.created_at,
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
           (select jsonb_build_object('id', k.id, 'name', k.name)
              from public.gear_kit_members m
              join public.gear_kits k on k.id = m.kit_id
             where m.item_id = ib.id and m.removed_at is null
             limit 1)                                                                                       as kit,
           -- Laatste geboekte dag tot het einde van de periode, ook van vóór het begin.
           (select max(least(b.end_date, v_end))
              from public.gear_booking_items bi
              join public.gear_bookings b on b.id = bi.booking_id
             where bi.item_id = ib.id and b.cancelled_at is null and b.start_date <= v_end)                as last_used,
           -- Een melding: van ok (of nieuw) naar defect of beperkt, binnen de periode.
           (select count(*)
              from public.gear_status_log sl
             where sl.item_id = ib.id
               and sl.new_status in ('defect', 'beperkt')
               and coalesce(sl.old_status, 'ok') = 'ok'
               and (sl.changed_at at time zone 'Europe/Brussels')::date between v_start and v_end)          as breaks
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
           coalesce((select count(*) from model_day md
                      where md.key = mu.key and mu.units >= 2 and md.n = mu.units - 1), 0)                  as near_days,
           coalesce((select max(md.n) from model_day md where md.key = mu.key), 0)                          as peak,
           coalesce((select count(distinct l.booking_id) from lines l
                       join model_items mi on mi.id = l.item_id where mi.key = mu.key), 0)                  as bookings,
           coalesce((select sum(ir.breaks) from item_rows ir
                       join model_items mi on mi.id = ir.id where mi.key = mu.key), 0)                      as breaks
      from model_units mu
     where mu.units > 0 or exists (select 1 from model_day md where md.key = mu.key)
  ),

  -- ── Samen geboekt ────────────────────────────────────────────────────────
  -- Een kit telt als één ding; een los item als zijn model (of zichzelf).
  entities as (
    select distinct l.booking_id,
           case when l.via_kit_id is not null then 'k:' || l.via_kit_id
                when nullif(btrim(i.model), '') is not null then 'm:' || lower(btrim(i.model))
                else 'i:' || l.item_id end as key,
           case when l.via_kit_id is not null then coalesce(k.name, 'Kit')
                else coalesce(nullif(btrim(i.model), ''), i.name) end as name,
           case when l.via_kit_id is not null then 'kit' else 'item' end as kind
      from lines l
      join public.gear_items i on i.id = l.item_id
      left join public.gear_kits k on k.id = l.via_kit_id
     where not v_detail
  ),
  entity_bookings as (
    select key, min(name) as name, min(kind) as kind, count(*) as bookings from entities group by key
  ),
  pair_rows as (
    select a.key as a_key, b.key as b_key, count(*) as together
      from entities a
      join entities b on b.booking_id = a.booking_id and a.key < b.key
     group by a.key, b.key
    having count(*) >= 2
  ),

  -- ── Kits zonder een onderdeel ────────────────────────────────────────────
  kit_bookings as (
    select distinct l.booking_id, l.via_kit_id as kit_id, b.start_date
      from lines l
      join public.gear_bookings b on b.id = l.booking_id
     where not v_detail and l.via_kit_id is not null
  ),
  gap_rows as (
    select k.id as kit_id, k.name as kit, i.id as item_id, i.name as item,
           count(*)                                                       as kit_bookings,
           count(*) filter (where not exists (
             select 1 from public.gear_booking_items bi
              where bi.booking_id = kb.booking_id and bi.item_id = m.item_id and bi.via_kit_id = k.id)) as left_out
      from public.gear_kits k
      join public.gear_kit_members m on m.kit_id = k.id and m.removed_at is null
      join public.gear_items i       on i.id = m.item_id
      join kit_bookings kb           on kb.kit_id = k.id
                                    and kb.start_date >= (m.added_at at time zone 'Europe/Brussels')::date
     where k.dissolved_at is null
     group by k.id, k.name, i.id, i.name
  ),

  -- ── Hoe er geboekt wordt ─────────────────────────────────────────────────
  -- Boekingen die in de periode beginnen (en in de categorie iets hebben).
  period_bookings as (
    select b.*,
           b.start_date - (b.created_at at time zone 'Europe/Brussels')::date as lead_days
      from public.gear_bookings b
     where not v_detail
       and b.start_date between v_start and v_end
       and b.merged_into_id is null
       and (p_category_id is null or exists (
             select 1 from public.gear_booking_items bi
               join public.gear_items i on i.id = bi.item_id
              where bi.booking_id = b.id and i.category_id = p_category_id))
  ),
  client_rows as (
    select c.id, c.name,
           count(distinct ld.booking_id)            as bookings,
           count(distinct (ld.booking_id, ld.day))  as booking_days
      from line_days ld
      join public.gear_bookings b on b.id = ld.booking_id
      join public.clients c       on c.id = b.client_id
     where not v_detail
     group by c.id, c.name
  )

  select jsonb_build_object(
    'start',  v_start,
    'end',    v_end,
    'days',   v_end - v_start + 1,
    'first_booking', (select min(start_date) from public.gear_bookings where cancelled_at is null),
    'totals', jsonb_build_object(
      'bookings',     (select count(distinct booking_id) from lines),
      'item_days',    (select count(*) from item_days),
      'booking_days', (select count(distinct (booking_id, day)) from line_days),
      'people',       (select count(distinct person) from lines),
      'short_days',   (select count(distinct md.day) from model_day md join model_units mu on mu.key = md.key
                        where mu.units >= 2 and md.n >= mu.units)
    ),
    'previous', case when p_start is not null and not v_detail
                     then public.gear_stats_totals(v_start - (v_end - v_start + 1), v_start - 1, p_category_id) end,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', id, 'name', name, 'model', nullif(btrim(model), ''), 'status', status,
               'category_id', category_id, 'category', category, 'color', color,
               'kit', kit, 'days', days, 'bookings', bookings, 'kit_days', kit_days,
               'last_used', last_used, 'since', (created_at at time zone 'Europe/Brussels')::date, 'breaks', breaks)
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
               'days', days, 'all_taken_days', all_taken_days, 'near_days', near_days,
               'peak', peak, 'bookings', bookings, 'breaks', breaks)
             order by all_taken_days desc, near_days desc, days desc, model)
        from model_rows), '[]'::jsonb),
    'pairs', coalesce((
      select jsonb_agg(p order by (p->>'together')::int desc, p->>'a', p->>'b')
        from (
          select jsonb_build_object(
                   'a', ea.name, 'a_kind', ea.kind, 'a_bookings', ea.bookings,
                   'b', eb.name, 'b_kind', eb.kind, 'b_bookings', eb.bookings,
                   'together', pr.together) as p
            from pair_rows pr
            join entity_bookings ea on ea.key = pr.a_key
            join entity_bookings eb on eb.key = pr.b_key
           order by pr.together desc,
                    pr.together::numeric / least(ea.bookings, eb.bookings) desc
           limit 15
        ) top), '[]'::jsonb),
    'kit_gaps', coalesce((
      select jsonb_agg(jsonb_build_object(
               'kit_id', kit_id, 'kit', kit, 'item_id', item_id, 'item', item,
               'kit_bookings', kit_bookings, 'left_out', left_out)
             order by left_out::numeric / kit_bookings desc, left_out desc, kit, item)
        from gap_rows where left_out > 0), '[]'::jsonb),
    'behaviour', case when v_detail then null else (
      select jsonb_build_object(
        'bookings',      count(*) filter (where cancelled_at is null),
        'lead_median',   percentile_cont(0.5) within group (order by greatest(lead_days, 0))
                           filter (where cancelled_at is null),
        'last_minute',   count(*) filter (where cancelled_at is null and lead_days between 0 and 1),
        'after_the_fact',count(*) filter (where cancelled_at is null and lead_days < 0),
        'ahead',         count(*) filter (where cancelled_at is null and lead_days >= 7),
        'avg_length',    round(avg(end_date - start_date + 1) filter (where cancelled_at is null), 1),
        'cancelled',     count(*) filter (where cancelled_at is not null),
        'cancelled_late',count(*) filter (where cancelled_at is not null
                                          and (cancelled_at at time zone 'Europe/Brussels')::date >= start_date - 1)
      ) from period_bookings) end,
    'clients', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'bookings', bookings, 'booking_days', booking_days)
             order by booking_days desc, bookings desc, name)
        from client_rows), '[]'::jsonb),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
               'name', name, 'is_client', is_client, 'bookings', bookings, 'days', days, 'item_days', item_days)
             order by days desc, bookings desc, name)
        from (
          select person as name, is_client,
                 count(distinct booking_id)     as bookings,
                 count(distinct day)            as days,
                 count(distinct (item_id, day)) as item_days
            from line_days
           group by person, is_client
        ) pr), '[]'::jsonb),
    'months', coalesce((
      select jsonb_agg(jsonb_build_object(
               'month', mo.month,
               'item_days',    (select count(*) from item_days d where to_char(d.day, 'YYYY-MM') = mo.month),
               'bookings',     (select count(distinct ld.booking_id) from line_days ld where to_char(ld.day, 'YYYY-MM') = mo.month),
               'booking_days', (select count(distinct (ld.booking_id, ld.day)) from line_days ld where to_char(ld.day, 'YYYY-MM') = mo.month))
             order by mo.month)
        from (
          select to_char(m, 'YYYY-MM') as month
            from generate_series(date_trunc('month', v_start::timestamp), date_trunc('month', v_end::timestamp), interval '1 month') m
        ) mo), '[]'::jsonb),
    'weekdays', coalesce((
      select jsonb_agg(jsonb_build_object(
               'dow', w,
               'item_days',    (select count(*) from item_days d where extract(isodow from d.day) = w),
               'booking_days', (select count(distinct (ld.booking_id, ld.day)) from line_days ld where extract(isodow from ld.day) = w))
             order by w)
        from generate_series(1, 7) w), '[]'::jsonb)
  ) into v_result;

  return v_result;
end $$;

revoke all on function public.gear_stats(date, date, uuid, uuid[], uuid) from public, anon;
grant execute on function public.gear_stats(date, date, uuid, uuid[], uuid) to authenticated;
