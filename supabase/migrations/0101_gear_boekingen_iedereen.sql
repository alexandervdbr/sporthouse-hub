-- Materiaalplanner: iedereen met Reserveren mag elke boeking wijzigen,
-- annuleren of een samenvoeging ongedaan maken — ook die van een ander, ook
-- een afgelopen boeking, en ook een boeking naar het verleden verplaatsen.
-- Tot nu kon dat alleen Beheren (reservering_verwijderen). Boeken in het
-- verleden mocht al voor iedereen (0083).
--
-- Drie functies veranderen, de rest blijft:
--   gear_check_booking_access  enkel nog: bestaat, niet geannuleerd, Reserveren
--   gear_update_booking        de controle op verplaatsen naar het verleden valt weg
--   gear_unmerge_bookings      niet langer enkel wie samenvoegde
--
-- Dezelfde regel staat in de app: canChangeBooking() in src/lib/gear/access.ts.

create or replace function public.gear_check_booking_access(b public.gear_bookings)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if b.id is null then
    raise exception 'Boeking niet gevonden.' using errcode = 'P0002';
  end if;
  if b.cancelled_at is not null then
    raise exception 'Deze boeking is al geannuleerd.' using errcode = '22023';
  end if;
  if not public.gear_can('materiaal_reserveren') then
    raise exception 'Geen recht om boekingen te wijzigen.' using errcode = '42501';
  end if;
end $$;

revoke all on function public.gear_check_booking_access(public.gear_bookings) from public, anon, authenticated;

create or replace function public.gear_update_booking(
  p_booking_id        uuid,
  p_start_date        date,
  p_end_date          date,
  p_item_ids          uuid[] default '{}',
  p_kit_ids           uuid[] default '{}',
  p_excluded_item_ids uuid[] default '{}',
  p_user_id           uuid default null,
  p_freelancer_id     uuid default null,
  p_external_name     text default null,
  p_client_id         uuid default null,
  p_project_id        uuid default null,
  p_note              text default null,
  p_start_time        time default null,
  p_end_time          time default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b           public.gear_bookings;
  v_items     uuid[];
  v_person    text;
  v_conflicts text;
begin
  select * into b from public.gear_bookings where id = p_booking_id for update;
  perform public.gear_check_booking_access(b);

  perform public.gear_check_period(p_start_date, p_start_time, p_end_date, p_end_time);

  select array_agg(l.item_id) into v_items
    from public.gear_expand_lines(p_item_ids, p_kit_ids, p_excluded_item_ids) l;
  if v_items is null then
    raise exception 'Kies minstens één stuk materiaal.' using errcode = '22023';
  end if;
  v_person := public.gear_resolve_holder(p_user_id, p_freelancer_id, p_external_name, p_client_id);

  v_conflicts := public.gear_conflicts(v_items, public.gear_slot(p_start_date, p_start_time, p_end_date, p_end_time), p_booking_id);
  if v_conflicts is not null then
    raise exception 'Al geboekt: %', v_conflicts using errcode = '23P01';
  end if;

  -- Eerst weghalen wat niet meer meegaat, dan de periode, dan wat erbij komt.
  delete from public.gear_booking_items
   where booking_id = p_booking_id and not (item_id = any(v_items));

  update public.gear_bookings
     set start_date         = p_start_date,
         end_date           = p_end_date,
         start_time         = p_start_time,
         end_time           = p_end_time,
         booked_for_user_id = p_user_id,
         freelancer_id      = p_freelancer_id,
         external_name      = nullif(btrim(coalesce(p_external_name, '')), ''),
         person_name        = v_person,
         client_id          = p_client_id,
         project_id         = p_project_id,
         note               = nullif(btrim(coalesce(p_note, '')), '')
   where id = p_booking_id;

  update public.gear_booking_items bi
     set via_kit_id = l.via_kit_id, via_kit_name = l.via_kit_name
    from public.gear_expand_lines(p_item_ids, p_kit_ids, p_excluded_item_ids) l
   where bi.booking_id = p_booking_id and bi.item_id = l.item_id;

  insert into public.gear_booking_items (booking_id, item_id, via_kit_id, via_kit_name)
  select p_booking_id, l.item_id, l.via_kit_id, l.via_kit_name
    from public.gear_expand_lines(p_item_ids, p_kit_ids, p_excluded_item_ids) l
   where not exists (select 1 from public.gear_booking_items
                      where booking_id = p_booking_id and item_id = l.item_id);
end $$;

revoke all on function public.gear_update_booking(uuid, date, date, uuid[], uuid[], uuid[], uuid, uuid, text, uuid, uuid, text, time, time) from public, anon;
grant execute on function public.gear_update_booking(uuid, date, date, uuid[], uuid[], uuid[], uuid, uuid, text, uuid, uuid, text, time, time) to authenticated;

create or replace function public.gear_unmerge_bookings(p_merge_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.gear_booking_merges;
  t public.gear_bookings;
  b public.gear_bookings;
  v_moved uuid[];
begin
  select * into m from public.gear_booking_merges where id = p_merge_id for update;
  if m.id is null then
    raise exception 'Samenvoeging niet gevonden.' using errcode = 'P0002';
  end if;
  if m.undone_at is not null then
    raise exception 'Deze samenvoeging is al ongedaan gemaakt.' using errcode = '22023';
  end if;
  if not public.gear_can('materiaal_reserveren') then
    raise exception 'Geen recht om materiaal te boeken.' using errcode = '42501';
  end if;

  select * into t from public.gear_bookings where id = m.target_id for update;
  perform public.gear_check_booking_access(t);

  -- Intussen gewijzigd? Dan niet blind terugzetten.
  select array_agg((l ->> 'item_id')::uuid) into v_moved from jsonb_array_elements(m.lines) l;
  if (select count(*) from public.gear_booking_items
       where booking_id = t.id and item_id = any(coalesce(v_moved, '{}'))) <> coalesce(array_length(v_moved, 1), 0)
     or t.client_id  is distinct from (m.target_after ->> 'client_id')::uuid
     or t.project_id is distinct from (m.target_after ->> 'project_id')::uuid
     or t.note       is distinct from (m.target_after ->> 'note') then
    raise exception 'De boeking is intussen gewijzigd; samenvoegen ongedaan maken kan niet meer.' using errcode = '22023';
  end if;
  for b in select * from public.gear_bookings where id = any(m.absorbed_ids) order by id for update loop
    if b.merged_into_id is distinct from t.id then
      raise exception 'Een van de boekingen is intussen gewijzigd; ongedaan maken kan niet meer.' using errcode = '22023';
    end if;
    if b.start_date <> t.start_date or b.end_date <> t.end_date
       or b.start_time is distinct from t.start_time or b.end_time is distinct from t.end_time then
      raise exception 'De periode is intussen gewijzigd; samenvoegen ongedaan maken kan niet meer.' using errcode = '22023';
    end if;
  end loop;

  -- Eerst de boekingen terug (nog zonder regels), dan hun regels.
  update public.gear_bookings
     set cancelled_at = null, cancelled_by = null, cancelled_by_name = null, merged_into_id = null
   where id = any(m.absorbed_ids);

  update public.gear_booking_items bi
     set booking_id = (l ->> 'booking_id')::uuid
    from jsonb_array_elements(m.lines) l
   where bi.booking_id = t.id and bi.item_id = (l ->> 'item_id')::uuid;

  update public.gear_bookings
     set client_id  = (m.target_before ->> 'client_id')::uuid,
         project_id = (m.target_before ->> 'project_id')::uuid,
         note       = m.target_before ->> 'note'
   where id = t.id;

  update public.gear_booking_merges set undone_at = now() where id = m.id;
  return jsonb_build_object('target_id', t.id, 'restored_ids', to_jsonb(m.absorbed_ids));
end $$;
revoke all on function public.gear_unmerge_bookings(uuid) from public, anon;
grant execute on function public.gear_unmerge_bookings(uuid) to authenticated;
