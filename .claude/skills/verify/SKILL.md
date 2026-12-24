---
name: verify
description: Controleer een wijziging in Sporthouse Hub met types, lint, tests, build, migraties op de lokale testdatabase en browsertests. Gebruik voor je zegt dat een wijziging klaar is, voor je een PR opent, of als de gebruiker vraagt om iets te controleren of te testen.
---

# Wijziging controleren

Alles draait lokaal met nepdata; `testdb/README.md` legt de testdatabase uit. Blijf bij de `testdb:`-commando's: die houden de sleutels uit `.env.local` buiten de app, `npm run dev` en `npm start` niet.

## 1. Wat is er gewijzigd?

Bekijk `git status --short` en `git diff origin/main` (na `git fetch`), ook nieuwe bestanden. Noteer per zichtbaar gedrag of toegangsregel welke browsertest in `testdb/browser/` het dekt.

Dekt geen enkele test het? Schrijf er een, en laat hem eerst falen zonder de wijziging. Kan dat niet (Google-login, Drive, Asana, mail, meldingen), zet het dan op de lijst voor de preview.

Klaar als elk gewijzigd gedrag een test heeft of op die lijst staat.

Raakt de diff alleen tekst die de app niet inleest (`*.md`, `docs/`)? Meld dat en stop hier.

## 2. Ronde 1: alles wat los van elkaar kan

Eenmalig per worktree: `npm ci` en `npm run testdb:install`. Docker (OrbStack) moet draaien; zo niet, vraag de gebruiker om OrbStack te openen.

Start dit in één commando, met een timeout van 5 minuten:

```bash
L=$(mktemp -d); echo "logs: $L"
stap() { n=$1; shift; if "$@" >"$L/$n.log" 2>&1; then echo "ok   $n"; else echo "FOUT $n"; fi; }
db() { npm run testdb:reset && npm run testdb:check; }
stap types npx tsc --noEmit &
stap lint npx eslint . &
stap tests npm test &
stap database db &
wait
```

`testdb:reset` voert ook elke nieuwe migratie uit. Lees bij `FOUT` het logbestand.

Klaar als er vier keer `ok` staat.

## 3. Ronde 2: build en browser

Pas na ronde 1, want de build herschrijft `.next/types` (dat `tsc` leest) en de nepdata wordt teruggezet:

```bash
npm run testdb:browser
```

Dit bouwt de app zelf, dus een aparte `npm run build` is niet nodig. Tijdens het herstellen van een fout mag één onderdeel (`-- planning`); de laatste ronde is altijd volledig.

Raakt de diff toegangsregels (RLS, `hasSection`, rollen) of de browsertests zelf? Draai daarna ook `npm run testdb:browser:kapot`.

Klaar als alles slaagt op de code zoals ze nu is. Na elke herstelling: ronde 1 en 2 opnieuw.

Faalt een test die niets met de wijziging te maken lijkt te hebben? Zoek de oorzaak en vermeld hem; opnieuw draaien tot hij slaagt telt niet als geslaagd.

## 4. Melden

Hoogstens 10 regels:

- per controle: geslaagd of niet, met de aantallen van de tests
- welke test het gewijzigde gedrag dekt
- wat niet gecontroleerd is, en wat de gebruiker daarvoor op de preview van Vercel moet aanklikken
- bij een migratie: dat ze op een lege database slaagt, en dat de gebruiker ze zelf op de echte database uitvoert

Laat de testdatabase draaien zolang er nog aan de taak gewerkt wordt. Voer `npm run testdb:stop` uit voor de worktree wordt opgeruimd: daarna blijven de containers anders achter.
