@AGENTS.md
@PROJECT_CONTEXT.md
@STATUS.md

# Werkafspraken

- Antwoord in het Nederlands en kort: hoogstens 3 zinnen (code, tabellen, JSON, PGN en stappenplannen tellen niet mee), plus hoogstens 2 knoppen met de keuze (WrapUp `ask` + `actions`). Details horen in een artefact, niet in de chat (Jonas, 2026-12-26). Bij een oplossing: stappenplan.
- Werkwijze bij elke wijziging aan de app (Jonas, 2026-12-27), in deze volgorde:
  1. **Beoordelen**: score het resultaat tegen `docs/BEOORDELING.md` (criteria uit Jonas' eerdere reacties; generatoren ook tegen `docs/DOEL_OPENINGEN.md`) en verbeter tot alles slaagt; meld de score in één regel. Geeft Jonas feedback op een voorstel, voeg dan in dezelfde beurt een criterium toe of maak er een scherper.
  2. **Preview**: Jonas test niet op de telefoon om te kijken. Een wijziging in code toon je in de app-preview, het artefact "Chess Playbook preview" (https://claude.ai/artifact/X8DxhLewrsaWu7KtXXJXJ5, slug `f3f45a6d-d04b-49e5-ade5-70be0ba2611e`): `bash scripts/webtest/build.sh`, `bash scripts/webtest/preview.sh`, dan `publish_files` van elk bestand in `web-build/preview` (republish met `slug` + `base_version`); zet er een screenshot van het betrokken scherm bij in de chat. Een nieuw scherm of een nieuwe functie die nog niet gecodeerd is: eerst een getekend voorbeeld als artefact (enkele minuten werk).
  3. **Naar de telefoon**: was de preview een getekend voorbeeld, dan codeer je pas na Jonas' akkoord (en doe je daarna 1 en 2 opnieuw). Was de preview al de echte app, dan start je het workflow `update` (EAS Update) pas na Jonas' akkoord op die preview.
  Laat lang werk (eval, builds) op de achtergrond lopen, zodat Jonas intussen verder kan.
- Ideeënstapel (https://claude.ai/artifact/81qwXDY7X4ZLoWpc53RgQ8, slug `38ce2187-b285-481f-a77d-d3dcd51f7759`, bron `docs/ideeenstapel.html`; Jonas, 2026-12-26): Claude bedenkt de ideeën voor de app, niet Jonas. Lees aan het begin van een chat `choices` en `quests` (db_list) en handel nieuwe keuzes, opmerkingen en problemen af. Een nieuw idee is een document in `cards` (velden `order`, `title`, `why` (één zin), `area`, `size` klein/middel/groot, `mock`: lijst van `{t: top|text|btn|chips|board|bar|list|stats, ...}`, zie `mock()` in de bron); vul aan tot minstens 5 open kaarten, verschillend van elkaar. Een quest (`quests/<kaart-id>`) heeft `stage`: gekozen (Jonas) → voorbeeld (Claude toonde een beeld) → gebouwd (gepusht, met `check` = wat Jonas op de telefoon test) → bevestigd of probleem (Jonas, met `problem`). Zet de stage in dezelfde beurt bij met db_write; een antwoord op een probleem gaat in `reply`.
- Instructies voor Jonas zijn ultraspecifiek: een genummerd stappenplan met elke knop, elk menu, elk veld en elk vinkje dat hij moet aanklikken of invullen, met de exacte naam zoals op het scherm (een stappenplan telt niet mee voor het zinnenmaximum).
- Maak geen aannames over setup of data: vraag bij onduidelijkheid.
- Beslissingen over hoe de generatoren werken (drempels, regels, welke zetten of kaarten erin komen) neemt Claude zelf: niet als vraag aan Jonas voorleggen, wel in het antwoord melden wat er besloten is en waarom.
- Zet alle vragen aan Jonas genummerd aan het einde van het antwoord, nooit midden in de tekst.
- Stel wijzigingen eerst voor (oud/nieuw in een tabel) en wacht op akkoord, tenzij Jonas zegt dat het meteen mag.
- Zeg na elke wijziging wat Jonas moet doen: alleen import = oude opening verwijderen en opnieuw importeren; DEV-app = `r` in Metro; permanente app = na de push enkele minuten wachten (GitHub publiceert een EAS Update), dan de app volledig sluiten en opnieuw openen, zo nodig twee keer; alleen bij een native wijziging (nieuwe native module, `assets/engine/`, plugins, app-icoon; dan ook `version` in `app.json` verhogen) `git pull`, `npm install` en `npm run android:permanent`. Nooit data wissen of de app verwijderen.
- Controleer met `npx tsc --noEmit` en `npx expo export --platform android`, daarna `rm -rf dist`. Ik kan niet op het toestel testen en zeg dat eerlijk.
- Start het workflow `update` vanaf `opening-goal` (`gh api repos/jonaaasss/Chess-app-React-Native/actions/workflows/update.yml/dispatches -f ref=opening-goal`; Jonas, 2026-12-21) zodra Jonas de preview van een gepushte wijziging aan de app goedkeurt (zie Werkwijze, stap 3): dat publiceert de EAS Update, stap A is dan niet nodig. Meld het in het antwoord. Een push naar `opening-goal` zonder dat workflow komt niet op de telefoon.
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
