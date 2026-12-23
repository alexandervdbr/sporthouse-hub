-- Expert AI: de tekst uit documenten (pdf, Word, Excel …), één keer uitgelezen
-- en hier bewaard, zodat niet elke vraag alles opnieuw uit Drive haalt.
-- Zie src/lib/file-text.ts.
--
-- Alleen de server leest en schrijft; die controleert de klanttoegang. Wordt
-- een bestand definitief verwijderd, dan verdwijnt zijn tekst mee.
--
-- Verwijdert geen gegevens. Opnieuw draaien mag. Alles of niets.

begin;

create table if not exists public.file_texts (
  file_id    uuid primary key references public.files(id) on delete cascade,
  client_id  uuid not null references public.clients(id) on delete cascade,
  -- read: tekst gevonden · empty: geen tekst (bv. een scan) · failed: onleesbaar
  status     text not null check (status in ('read', 'empty', 'failed')),
  content    text not null default '',
  updated_at timestamptz not null default now()
);
create index if not exists file_texts_client_idx on public.file_texts (client_id);

alter table public.file_texts enable row level security;
revoke all on public.file_texts from anon, authenticated;
grant all on public.file_texts to service_role;

commit;
