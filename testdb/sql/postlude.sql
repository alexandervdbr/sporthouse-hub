-- ============================================================
-- Postlude: things the migrations never created themselves
-- ============================================================

-- Storage buckets the app uses that weren't in any migration
-- (documents/files/posts are created above in schema.sql).
-- contact-photos is read via getPublicUrl, so it must be public.
insert into storage.buckets (id, name, public) values
  ('contact-photos', 'contact-photos', true),
  ('freelancer-assignments', 'freelancer-assignments', false),
  ('preassist', 'preassist', false),
  ('sporthouse-internal', 'sporthouse-internal', false)
on conflict (id) do nothing;

-- Encryption key for Wachtwoorden/credentials (see 0025). Generated randomly
-- here, so no key material is in this file. The old key died with the old
-- project, along with every stored password.
do $$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'credentials_encryption_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'credentials_encryption_key', 'Symmetric key for the Wachtwoorden/credentials table');
  end if;
end $$;
