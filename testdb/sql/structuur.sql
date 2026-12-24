-- Toont de structuur van de database als één blok tekst: tabellen, kolommen,
-- functies en toegangsregels. Leest alleen; er zit geen klant-, gebruikers- of
-- andere rij-inhoud in. Van functies staat er enkel een controlegetal.
--
-- Echte database: plak dit in de SQL-editor van Supabase en download het
-- resultaat als CSV of JSON. Daarna: npm run testdb:compare -- pad/naar/bestand
with
rel as (
  select c.*
  from pg_class c
  where c.relnamespace = 'public'::regnamespace
    and c.relkind in ('r', 'p', 'v', 'm', 'S', 'f')
    and not exists (select 1 from pg_depend d
                    where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
),
fn as (
  select p.*
  from pg_proc p
  where p.pronamespace = 'public'::regnamespace
    and not exists (select 1 from pg_depend d
                    where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
),
regels(soort, naam, inhoud) as (
  select 'tabel', relname::text,
         concat_ws(' ', 'soort=' || relkind::text, 'rls=' || relrowsecurity::text,
                   'force=' || relforcerowsecurity::text, array_to_string(reloptions, ','))
  from rel where relkind <> 'S'

  union all
  select 'kolom', r.relname || '.' || a.attname,
         concat_ws(' ', format_type(a.atttypid, a.atttypmod),
                   case when a.attnotnull then 'not null' end,
                   'default ' || pg_get_expr(ad.adbin, ad.adrelid),
                   'identity=' || nullif(a.attidentity::text, ''),
                   'generated=' || nullif(a.attgenerated::text, ''))
  from rel r
  join pg_attribute a on a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
  left join pg_attrdef ad on ad.adrelid = a.attrelid and ad.adnum = a.attnum
  where r.relkind <> 'S'

  union all
  select 'constraint', r.relname || '.' || c.conname, pg_get_constraintdef(c.oid)
  from pg_constraint c join rel r on r.oid = c.conrelid
  where c.contype <> 'n'

  union all
  select 'index', r.relname || '.' || i.indexrelid::regclass::text, pg_get_indexdef(i.indexrelid)
  from pg_index i join rel r on r.oid = i.indrelid

  union all
  select 'view', relname::text, md5(regexp_replace(pg_get_viewdef(oid), '\s+', ' ', 'g'))
  from rel where relkind in ('v', 'm')

  union all
  select 'toegangsregel', schemaname || '.' || tablename || ': ' || policyname,
         concat_ws(' ', permissive, cmd, 'voor ' || array_to_string(roles, ','),
                   'using ' || qual, 'check ' || with_check)
  from pg_policies where schemaname in ('public', 'storage')

  union all
  select 'functie', oid::regprocedure::text,
         concat_ws(' ', 'geeft ' || pg_get_function_result(oid),
                   'taal=' || (select lanname from pg_language l where l.oid = prolang),
                   'secdef=' || prosecdef::text, 'volatiel=' || provolatile::text,
                   array_to_string(proconfig, ','),
                   'code=' || md5(btrim(regexp_replace(prosrc, '\s+', ' ', 'g'))))
  from fn

  union all
  select 'trigger', t.tgrelid::regclass::text || '.' || t.tgname,
         pg_get_triggerdef(t.oid) || ' aan=' || t.tgenabled::text
  from pg_trigger t
  where not t.tgisinternal
    and (t.tgrelid in (select oid from rel) or t.tgfoid in (select oid from fn))

  union all
  select 'type', t.typname::text, string_agg(e.enumlabel, ',' order by e.enumsortorder)
  from pg_type t join pg_enum e on e.enumtypid = t.oid
  where t.typnamespace = 'public'::regnamespace
  group by t.typname

  -- Rechten, per rol
  union all
  select 'recht', x.naam || ' ' || x.rol, string_agg(x.recht, ',' order by x.recht)
  from (
    select distinct o.naam, case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee)::text end as rol,
           a.privilege_type || case when a.is_grantable then '*' else '' end as recht
    from (
      select 'schema public' as naam, nspacl as acl from pg_namespace where nspname = 'public'
      union all
      select 'tabel ' || relname,
             coalesce(relacl, acldefault((case when relkind = 'S' then 's' else 'r' end)::"char", relowner)) from rel
      union all
      select 'kolom ' || r.relname || '.' || at.attname, at.attacl
      from rel r join pg_attribute at on at.attrelid = r.oid and at.attacl is not null and not at.attisdropped
      union all
      select 'functie ' || oid::regprocedure::text, coalesce(proacl, acldefault('f', proowner)) from fn
      union all
      select 'nieuw ' || defaclobjtype::text || ' door ' || pg_get_userbyid(defaclrole), defaclacl
      from pg_default_acl where defaclnamespace = 'public'::regnamespace
    ) o
    cross join lateral aclexplode(o.acl) a
  ) x
  group by x.naam, x.rol

  union all
  select 'eigenaar', relname::text, pg_get_userbyid(relowner)::text from rel
  union all
  select 'eigenaar', oid::regprocedure::text, pg_get_userbyid(proowner)::text from fn

  union all
  select 'opslag', id, concat_ws(' ', 'public=' || public::text, 'limiet=' || file_size_limit::text,
                                 'types=' || array_to_string(allowed_mime_types, ','))
  from storage.buckets

  union all
  select 'realtime', schemaname || '.' || tablename, pubname::text
  from pg_publication_tables where pubname = 'supabase_realtime'

  union all
  select 'extensie', extname::text, 'schema ' || extnamespace::regnamespace::text from pg_extension

  union all
  select 'instelling', 'postgres', split_part(current_setting('server_version'), '.', 1)
  union all
  select 'instelling', 'search_path', current_setting('search_path')
)
select jsonb_object_agg(soort || ' | ' || naam, inhoud)::text as structuur
from regels;
