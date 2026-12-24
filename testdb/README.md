# Lokale testdatabase

Een volledige kopie van de databasestructuur op je eigen computer, met alleen verzonnen gegevens. Bedoeld om migraties uit te proberen voor ze op de echte database draaien.

Nodig: OrbStack of Docker moet draaien.

| Commando | Wat het doet |
|---|---|
| `npm run testdb:install` | Eenmalig per worktree: installeert wat de testdatabase nodig heeft |
| `npm run testdb:reset` | Maakt de testdatabase leeg en bouwt ze opnieuw met alle migraties en de nepdata |
| `npm run testdb:seed` | Zet alleen de nepdata terug, zonder opnieuw op te bouwen |
| `npm run testdb:check` | Logt met elk testaccount in en controleert wat het ziet en mag |
| `npm run testdb:stop` | Stopt de testdatabase en wist alles |
| `npm run testdb:compare -- bestand.csv` | Toont de verschillen met de echte database |

- Een nieuwe migratie in `supabase/migrations/` gaat vanzelf mee. Zit er een fout in, dan stopt de opbouw met de bestandsnaam en de melding.
- De echte database blijft altijd buiten beeld: het adres is vast `127.0.0.1` en `.env.local` wordt niet gelezen.
- Elke worktree heeft een eigen testdatabase.
- De volgorde van de bestanden, en de drie oude migraties die alleen live gegevens kopieerden, staan in `stack.mjs`.

Slaagt een migratie hier, dan klopt de SQL op een lege database. Of ze ook met de echte gegevens werkt, blijkt pas live: hou dus de controles in de migratie zelf.

## Testaccounts

Wachtwoord voor allemaal: `alleen-voor-de-testdatabase`. Dat werkt alleen op deze lokale database; de app zelf heeft geen login met wachtwoord.

| Account | Rol |
|---|---|
| `admin@example.com` | Admin |
| `medewerker@example.com` | Medewerker |
| `stagiair@example.com` | Stagiair: ziet één klant, account loopt 90 dagen |
| `zonderplanning@example.com` | Medewerker met Planning op Geen |

- Klanten, planning, materiaal en poolwagens staan in `nepdata.mjs`, met datums rond vandaag. Gebruik er nooit echte namen: de repo is openbaar.
- De rechten worden berekend met de code van de app (`buildAppMetadata`). De niveaus per rol komen uit de migraties, plus Poolwagens (`sql/nepdata-basis.sql`). Wat live in Beheer → Rollen is aangepast, staat hier dus niet in.

## Vergelijken met de echte database

1. Voer `sql/structuur.sql` uit in de SQL-editor van Supabase. Het leest alleen, en toont geen inhoud van tabellen.
2. Download het resultaat als CSV of JSON.
3. Voer `npm run testdb:compare -- pad/naar/bestand.csv` uit. Het script leest enkel dat bestand en de testdatabase.

Verwacht: 0 verschillen. Is er toch een, dan is er live iets veranderd buiten de migraties om: zet het in een migratie, of in `EXTRA_AFTER` in `stack.mjs` als het met de hand gebeurde.
