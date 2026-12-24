-- Draait na alle migraties en voor de nepdata. Haalt de echte namen weg die de
-- oude migraties meebrengen. Wat daarna nog in de tabellen staat (rollen,
-- categorieën, instellingen), is de basis waar testdb:seed naar terugkeert.

delete from public.clients;

delete from public.planning_presets where category = 'werk' and name <> 'SHG';
insert into public.planning_presets (name, color, category) values
  ('FC Voorbeeld', '#1d4ed8', 'werk'),
  ('Testcup',      '#d97706', 'werk');

-- De migraties zetten Poolwagens nergens aan; dat gebeurt in Beheer → Rollen.
update public.access_roles
   set levels = levels || '{"poolwagens": "beheren"}' where id = 'admin';
update public.access_roles
   set levels = levels || '{"poolwagens": "gebruiken"}' where id in ('medewerker', 'stagiair');
