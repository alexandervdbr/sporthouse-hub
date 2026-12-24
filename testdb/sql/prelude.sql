-- Prelude: 0028 references sporthouse_document_folders (created in 0008),
-- while 0008 alters sporthouse_documents (created in 0028). Create the
-- folders table first so the baseline can run; 0008 is then a no-op for it.
create table if not exists sporthouse_document_folders (
  id uuid primary key default gen_random_uuid(),
  section text not null check (section in ('finance', 'administration')),
  name text not null,
  parent_id uuid references sporthouse_document_folders(id) on delete cascade,
  drive_folder_id text,
  created_by text,
  created_at timestamptz not null default now()
);
