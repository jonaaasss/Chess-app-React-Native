@AGENTS.md
@PROJECT_CONTEXT.md
@STATUS.md

# Werkafspraken

- Antwoord in het Nederlands, maximaal 10 zinnen (code, tabellen, JSON en PGN tellen niet mee), in alinea's. Bij een oplossing: stappenplan.
- Instructies voor Jonas zijn ultraspecifiek: een genummerd stappenplan met elke knop, elk menu, elk veld en elk vinkje dat hij moet aanklikken of invullen, met de exacte naam zoals op het scherm (een stappenplan telt niet mee voor het zinnenmaximum).
- Maak geen aannames over setup of data: vraag bij onduidelijkheid.
- Beslissingen over hoe de generatoren werken (drempels, regels, welke zetten of kaarten erin komen) neemt Claude zelf: niet als vraag aan Jonas voorleggen, wel in het antwoord melden wat er besloten is en waarom.
- Zet alle vragen aan Jonas genummerd aan het einde van het antwoord, nooit midden in de tekst.
- Stel wijzigingen eerst voor (oud/nieuw in een tabel) en wacht op akkoord, tenzij Jonas zegt dat het meteen mag.
- Zeg na elke wijziging wat Jonas moet doen: alleen import = oude opening verwijderen en opnieuw importeren; DEV-app = `r` in Metro; permanente app = na de push enkele minuten wachten (GitHub publiceert een EAS Update), dan de app volledig sluiten en opnieuw openen, zo nodig twee keer; alleen bij een native wijziging (nieuwe native module, `assets/engine/`, plugins, app-icoon; dan ook `version` in `app.json` verhogen) `git pull`, `npm install` en `npm run android:permanent`. Nooit data wissen of de app verwijderen.
- Controleer met `npx tsc --noEmit` en `npx expo export --platform android`, daarna `rm -rf dist`. Ik kan niet op het toestel testen en zeg dat eerlijk.
- Start na elke afgeronde, gepushte wijziging aan de app zelf het workflow `update` vanaf `opening-goal` (`gh api repos/jonaaasss/Chess-app-React-Native/actions/workflows/update.yml/dispatches -f ref=opening-goal`; Jonas, 2026-12-21): dat publiceert de EAS Update, stap A is dan niet nodig. Meld het in het antwoord.
- Commit en push na elke afgeronde wijziging naar de huidige branch (Jonas gaf daar blijvend toestemming voor); nooit force-pushen of geschiedenis herschrijven.
- Leg elk Git-commando dat iets wijzigt (commit, push, merge, revert, ...) in één korte zin uit in gewone taal: Jonas leert Git. Vraag eerst zijn goedkeuring voor merge, rebase, reset --hard, clean, een branch geforceerd verwijderen en elke push naar account-backup.
- Gebruik geen bash-heredocs met backticks: schrijf scripts met de Write-tool.
- Lees bij het maken of importeren van openingen eerst `docs/IMPORT_REGELS.md`.
- Lees bij het zoeken van bronnen (Lichess-studies, auteurs, explorer) eerst `docs/LICHESS_BRONNEN.md`.
- Lees eerst `docs/DATAMODEL.md` als je types, opslag, kaarten, borden, levels of de Study-schermen wijzigt of er een plan voor maakt.
- Lees eerst `docs/ENGINE.md` als je Stockfish, de generatoren, de Opening map, Variations of vuistregels wijzigt of er een plan voor maakt.
- Nieuwe details over deze onderwerpen komen in die twee bestanden, niet in PROJECT_CONTEXT.md.
- Werk `STATUS.md` bij als Jonas dat vraagt (aan het eind van een chat).
- Verandert een regel of drempel van de level 2-generator (scan, jouw zet, varianten, stappen, Summary, In order, vanaf de splitsing), werk dan in dezelfde beurt het artefact "Regels van level 2" bij (https://claude.ai/artifact/QoTv8H771ujw74zmR2LJWK, slug `c0befd7a-4b35-4cf6-af5e-c0f075595b90`; Jonas, 2026-12-26). De bron staat in `docs/level2-regels.html`: pas die aan en publiceer hem opnieuw naar dat artefact.
