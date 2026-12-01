-- Dry-run van 0100 (freelancers opruimen). ALLEEN LEZEN. Eén resultaattabel.
-- Alleen te draaien vóór 0100: daarna bestaan de oude tabellen niet meer.
--
-- Oordeel:  STOP   0100 breekt hierop af (of: eerst overleggen)
--           bekijk verdwijnt; kijk of dat klopt
--           ok     niets te doen

with test as (
  select id, name from public.freelancers where name like 'TEST –%'
), r(nr, wat, aantal, verwacht) as (
  -- verwacht: 'stop' = moet 0 zijn, 'bekijk' = verdwijnt, 'info'
  select 10, 'Accounts met de freelancer-vlag', count(*), 'stop' from auth.users where raw_app_meta_data ->> 'freelancer' = 'true'
  union all select 11, 'Echte opdrachten (geen TEST, geen kopie van een samenwerking)', count(*), 'stop'
    from public.freelancer_assignments a where a.legacy_project_id is null and a.freelancer_id not in (select id from test)
  union all select 12, 'Samenwerkingen met een score buiten 1–5', count(*), 'stop' from public.freelancer_projects where score is not null and score not between 1 and 5
  union all select 20, 'Rijen freelancer_assignments', count(*), 'bekijk' from public.freelancer_assignments
  union all select 21, 'Rijen freelancer_assignment_events', count(*), 'bekijk' from public.freelancer_assignment_events
  union all select 22, 'Rijen freelancer_assignment_files', count(*), 'bekijk' from public.freelancer_assignment_files
  union all select 23, 'Rijen freelancer_reviews', count(*), 'bekijk' from public.freelancer_reviews
  union all select 24, 'Rijen freelancer_links', count(*), 'bekijk' from public.freelancer_links
  union all select 25, 'Rijen public_rate_limits', count(*), 'bekijk' from public.public_rate_limits
  union all select 30, 'TEST-freelancers die verdwijnen', count(*), 'bekijk' from test
  union all select 31, 'Samenwerkingen van TEST-freelancers', count(*), 'bekijk' from public.freelancer_projects where freelancer_id in (select id from test)
  union all select 32, 'Materiaalboekingen van TEST-freelancers (blijven, verwijzing wordt leeg)', count(*), 'bekijk' from public.gear_bookings where freelancer_id in (select id from test)
  union all select 33, 'Naam begint met TEST, maar niet met "TEST –" (blijft staan)', count(*), 'bekijk' from public.freelancers where name ilike 'test%' and id not in (select id from test)
  union all
  -- Via jsonb, zodat een kolom die niet bestaat gewoon 0 geeft. Alleen echte
  -- freelancers; 0093 zette deze waarden al over naar de nieuwe velden.
  select 40, 'Freelancers met een waarde in oude kolom ' || k, count(f.id), 'bekijk'
    from unnest(array['specialties', 'hourly_rate', 'bio', 'rating', 'tested', 'price_info', 'types', 'portfolio_url',
                      'created_by_email', 'avatar_url', 'available_from', 'availability_updated_by', 'overall_rating_updated_by']) k
    left join public.freelancers f on f.id not in (select id from test)
      and coalesce(to_jsonb(f) ->> k, '') not in ('', '[]')
   group by k
  union all select 50, 'Objecten in bucket ' || b, (select count(*) from storage.objects o where o.bucket_id = b), 'bekijk'
    from unnest(array['freelancer-avatars', 'freelancer-assignments']) b
  union all select 60, 'Drive-bestand: ' || coalesce(x.file_name, '?') || ' (' || coalesce(x.drive_file_id, 'geen id') || ')', 1, 'bekijk'
    from public.freelancer_assignment_files x where x.storage_provider = 'drive'
  union all select 70, 'TEST-freelancer: ' || name, 1, 'bekijk' from test
  union all select 80, 'Blijft: freelancers', count(*), 'info' from public.freelancers where id not in (select id from test)
  union all select 81, 'Blijft: samenwerkingen', count(*), 'info' from public.freelancer_projects where freelancer_id not in (select id from test)
)
select wat, aantal,
       case when verwacht = 'info' or aantal = 0 then 'ok' when verwacht = 'stop' then 'STOP' else 'bekijk' end as oordeel
  from r order by nr, wat;
