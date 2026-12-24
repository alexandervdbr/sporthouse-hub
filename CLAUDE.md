# Project instructies voor Claude Code

## Git workflow

Dit project werkt met **GitHub Flow**. Vercel deployt automatisch vanuit `main`.
Nooit rechtstreeks committen of pushen naar `main`.

### Dagelijkse werkwijze

Elke taak krijgt een eigen worktree: een aparte map met een eigen branch. Zo
kunnen meerdere sessies tegelijk werken zonder elkaars branch te wisselen.

1. Start een taak vanuit de hoofdmap:
   ```bash
   claude -w naam-van-taak
   ```
   De map komt in `.claude/worktrees/`. `.env.local` gaat automatisch mee
   (zie `.worktreeinclude`).

2. Installeer de packages en geef de branch een naam volgens de tabel hieronder:
   ```bash
   npm ci
   git branch -m feature/naam-van-taak
   ```

3. Commit regelmatig zodra iets werkend is. Voeg bestanden bij naam toe, nooit
   met `git add .` of `git add -A`: er kunnen lokale bestanden staan die niet
   in Git horen.
   ```bash
   git add src/pad/naar/bestand.ts
   git commit -m "Korte beschrijving van wat je deed"
   ```

4. Push naar GitHub:
   ```bash
   git push -u origin feature/naam-van-taak
   # Daarna gewoon: git push
   ```

5. Open een Pull Request op GitHub. Een reviewer is optioneel — je mag zelf mergen als je zeker bent van de wijzigingen.

6. Merge naar main → Vercel deployt automatisch.

7. Ruim na de merge alleen je eigen worktree en branch op. Kijk eerst met
   `git status` of er niets meer in staat. Vanuit de hoofdmap:
   ```bash
   git worktree remove .claude/worktrees/naam-van-taak
   git branch -d feature/naam-van-taak
   git pull --ff-only   # alleen als de hoofdmap op main staat
   ```

Gebruik in een worktree nooit `git checkout main`: dat mislukt zolang de
hoofdmap op `main` staat. Wissel ook nooit de branch van de hoofdmap als daar
een andere sessie in werkt.

### Migraties

Geef een nieuwe migratie een tijdstempel in plaats van een volgnummer:

```bash
date +%Y%m%d%H%M%S   # → supabase/migrations/20261224153000_korte_naam.sql
```

Volgnummers botsten toen meerdere branches tegelijk hetzelfde nummer namen.
Hernoem de bestaande bestanden (`0001` t.e.m. `0113`) niet; een tijdstempel
sorteert er vanzelf achter.

### Branch naamgeving

| Prefix | Wanneer |
|---|---|
| `feature/` | Nieuwe functionaliteit bouwen |
| `fix/` | Bug oplossen |
| `style/` | Visuele aanpassingen zonder logica |

Voorbeelden: `feature/login`, `fix/navbar-bug`, `style/homepage`

### Commit messages

Schrijf korte, beschrijvende messages in de gebiedende wijs of tegenwoordige tijd:

- Goed: `Voeg loginpagina toe`, `Herstel validatie op contactformulier`
- Slecht: `fix`, `changes`, `wip`

### Conflicten oplossen

Als GitHub een conflict meldt bij je PR:
```bash
# in de worktree van je branch
git pull origin main        # haal de laatste main binnen
# los conflicten op in je editor
git add pad/naar/opgelost-bestand.ts
git commit -m "Los merge conflict op"
git push
```

---

## Richtlijnen voor Claude Code

- Herinner me eraan een nieuwe worktree en branch aan te maken als ik wijzigingen maak zonder actieve feature branch
- Stel voor te committen wanneer een afgeronde stap klaar lijkt
- Waarschuw me als ik op `main` sta en iets wil aanpassen
- Gebruik duidelijke commit messages op basis van wat er net gedaan is
- Vraag bevestiging voor je pusht naar `main`

## Rechten en rollen

Wie wat mag, loopt via rollen (Beheer → Rollen). Een rol is per onderdeel één
niveau; de server rekent dat om naar losse sleutels in
`app_metadata.permissions.sections`, en die controleert de code met
`hasSection(user, 'sleutel')`.

Bij een nieuwe feature die een recht nodig heeft:

1. Controleer het met `hasSection(user, 'nieuwe_sleutel')`.
2. Voeg de sleutel toe aan `ALL_MODULES` in `src/lib/access-roles.ts` — als
   niveau op een bestaand onderdeel of als nieuw onderdeel. Daar staat ook de
   uitleg.
3. Niets anders: bestaande rollen krijgen het laagste niveau, dus de feature
   staat uit tot een admin hem aanzet in Beheer → Rollen.

`src/lib/__tests__/access-coverage.test.ts` (draait in CI) faalt als stap 2
vergeten is. Onderdelen die tijdelijk uit staan, staan in `src/lib/features.ts`.

## Verbruik in de gaten houden

Dit project draait op de gratis plannen van Supabase en Vercel. In oktober
2026 liepen drie vaten over, allemaal door hetzelfde soort oorzaak: werk dat
zich herhaalt of per byte door onze eigen servers gaat.

Wat het veroorzaakte, als waarschuwing voor volgende keer:

- een pagina die elke 20 seconden de hele maand ophaalde — 217 kB per keer,
  39 MB per uur per openstaand tabblad
- uploads die door een eigen route liepen in plaats van rechtstreeks naar
  Drive — elke geuploade byte telde mee
- video die via een eigen function streamde in plaats van vanaf Google

Vuistregel bij een wijziging: alles wat op een timer staat, alles wat per rij
of per tegel een verzoek doet, en alles waar bestandsbytes doorheen gaan is
waar het verbruik ontstaat. De rest valt in het niet.

Om te zien of iets ontspoort:

```bash
npm run usage-audit
```

Dat toont elke terugkerende timer in `src/`, hoe zwaar de grote queries zijn,
en hoe hard de tabellen groeien. De dashboards van Supabase en Vercel blijven
de waarheid — dit script wijst de oorzaak aan, niet het gevolg.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
