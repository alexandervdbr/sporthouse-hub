-- Copy Generator: gesprekken bewaren, en feedback die blijft gelden.
--
-- copy_chats     één gesprek per rij, zodat de lijst laadt zonder alle teksten
-- copy_messages  de berichten in een gesprek
-- copy_feedback  wat de AI voor deze klant altijd moet onthouden. Schrijven
--                loopt via /api/copy/feedback, dat het recht controleert.
--
-- Verwijdert geen gegevens. Opnieuw draaien mag. Alles of niets.

begin;

create table if not exists public.copy_chats (
  id             uuid primary key default gen_random_uuid(),
  client_id      uuid not null references public.clients(id) on delete cascade,
  title          text not null,
  copy_type_name text,
  created_by     text default (auth.jwt() ->> 'email'),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists copy_chats_client_idx on public.copy_chats (client_id, updated_at desc);

create table if not exists public.copy_messages (
  id         uuid primary key default gen_random_uuid(),
  chat_id    uuid not null references public.copy_chats(id) on delete cascade,
  role       text not null check (role in ('user', 'assistant')),
  content    text not null,
  created_at timestamptz not null default now()
);
create index if not exists copy_messages_chat_idx on public.copy_messages (chat_id, created_at);

create table if not exists public.copy_feedback (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references public.clients(id) on delete cascade,
  feedback   text not null,
  example    text,
  created_by text,
  created_at timestamptz not null default now()
);
create index if not exists copy_feedback_client_idx on public.copy_feedback (client_id, created_at desc);

alter table public.copy_chats    enable row level security;
alter table public.copy_messages enable row level security;
alter table public.copy_feedback enable row level security;

revoke all on public.copy_chats, public.copy_messages, public.copy_feedback from anon, authenticated;
grant select, insert, delete on public.copy_chats to authenticated;
grant update (title, updated_at) on public.copy_chats to authenticated;
grant select, insert on public.copy_messages to authenticated;
grant select on public.copy_feedback to authenticated;
grant all on public.copy_chats, public.copy_messages, public.copy_feedback to service_role;

drop policy if exists "Client-scoped read" on public.copy_chats;
create policy "Client-scoped read" on public.copy_chats
  for select to authenticated using (user_has_client_access(client_id));
drop policy if exists "Client-scoped insert" on public.copy_chats;
create policy "Client-scoped insert" on public.copy_chats
  for insert to authenticated with check (user_has_client_access(client_id));
drop policy if exists "Client-scoped update" on public.copy_chats;
create policy "Client-scoped update" on public.copy_chats
  for update to authenticated
  using (user_has_client_access(client_id)) with check (user_has_client_access(client_id));
drop policy if exists "Client-scoped delete" on public.copy_chats;
create policy "Client-scoped delete" on public.copy_chats
  for delete to authenticated using (user_has_client_access(client_id));

drop policy if exists "Client-scoped read" on public.copy_messages;
create policy "Client-scoped read" on public.copy_messages
  for select to authenticated using (exists (
    select 1 from public.copy_chats c where c.id = chat_id and user_has_client_access(c.client_id)));
drop policy if exists "Client-scoped insert" on public.copy_messages;
create policy "Client-scoped insert" on public.copy_messages
  for insert to authenticated with check (exists (
    select 1 from public.copy_chats c where c.id = chat_id and user_has_client_access(c.client_id)));

drop policy if exists "Client-scoped read" on public.copy_feedback;
create policy "Client-scoped read" on public.copy_feedback
  for select to authenticated using (user_has_client_access(client_id));

commit;
