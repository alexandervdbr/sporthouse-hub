-- Klanttools: toegangsregels rechtzetten op twee tabellen.
--
-- 1. liveshift_embargo_docs: enkel regels per klant. De namen van de bestaande
--    policies verschillen per omgeving, dus ze worden allemaal opgezocht en
--    vervangen in plaats van op naam verwijderd.
-- 2. expert_messages: gesprekken verwijderen en hernoemen. De app bewaart een
--    eigen titel als rij met rol 'meta'; daarvoor ontbraken de rol en de
--    policies, waardoor beide acties stil niets deden.
--
-- Verwijdert geen gegevens. Opnieuw draaien mag. Alles of niets.

begin;

do $$
declare
  p record;
begin
  if to_regclass('public.liveshift_embargo_docs') is null then
    return;
  end if;

  alter table public.liveshift_embargo_docs enable row level security;

  for p in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'liveshift_embargo_docs'
  loop
    execute format('drop policy %I on public.liveshift_embargo_docs', p.policyname);
  end loop;

  create policy "Client-scoped read" on public.liveshift_embargo_docs
    for select to authenticated using (user_has_client_access(client_id));
  create policy "Client-scoped insert" on public.liveshift_embargo_docs
    for insert to authenticated with check (user_has_client_access(client_id));
  create policy "Client-scoped update" on public.liveshift_embargo_docs
    for update to authenticated
    using (user_has_client_access(client_id)) with check (user_has_client_access(client_id));
  create policy "Client-scoped delete" on public.liveshift_embargo_docs
    for delete to authenticated using (user_has_client_access(client_id));
end $$;

do $$
declare
  c record;
begin
  if to_regclass('public.expert_messages') is null then
    return;
  end if;

  -- De controle op rol heeft niet overal dezelfde naam.
  for c in
    select conname from pg_constraint
    where conrelid = 'public.expert_messages'::regclass
      and contype = 'c' and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.expert_messages drop constraint %I', c.conname);
  end loop;
  alter table public.expert_messages
    add constraint expert_messages_role_check check (role in ('user', 'assistant', 'meta'));

  drop policy if exists "Client-scoped delete" on public.expert_messages;
  create policy "Client-scoped delete" on public.expert_messages
    for delete to authenticated using (user_has_client_access(client_id));

  -- Alleen de titel mag wijzigen, niet wat er gezegd is.
  drop policy if exists "Client-scoped title update" on public.expert_messages;
  create policy "Client-scoped title update" on public.expert_messages
    for update to authenticated
    using (role = 'meta' and user_has_client_access(client_id))
    with check (role = 'meta' and user_has_client_access(client_id));
end $$;

commit;
