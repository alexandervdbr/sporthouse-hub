-- Na 0100 zijn deze twee lege buckets op de echte database met de hand gewist,
-- via het Storage-scherm. Supabase laat dat in SQL alleen toe met deze instelling.
begin;
set local storage.allow_delete_query = 'true';
delete from storage.buckets where id in ('freelancer-assignments', 'freelancer-avatars');
commit;
