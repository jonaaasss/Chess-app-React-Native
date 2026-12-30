# Geplande verwerking van het Ontwikkeldorp

Dit voert een Claude Code-sessie uit die de geplande taak "Ontwikkeldorp verwerken" start (om 5:37, 11:37 en 16:37 Belgische tijd, of meteen als Jonas in de game op **Laat Claude Code dit nu doen** tikt). Niemand kijkt mee: stel geen vragen in de chat. Wat Jonas moet weten of beslissen, zet je in de game (`reply` van een quest, `answer` van een vraag, of `summary` hieronder).

Volg daarbij CLAUDE.md (en de bestanden die het noemt) zoals in elke chat: Nederlands, kort, Werkwijze (beoordelen, preview, pas naar de telefoon na Jonas' akkoord), commit en push naar `opening-goal`, nooit force-pushen.

Ontwikkeldorp-artefact: slug `38ce2187-b285-481f-a77d-d3dcd51f7759`. De gegevens lees en schrijf je met de tools `db_list`, `db_get` en `db_write` (een bestaand document schrijf je met `ifVersion`).

## Stappen

1. **Start melden.** `db_write` naar `status/claudecode` (merge): `startedAt` = nu (ISO), `by` = `gepland` of `knop` (knop als `requestedAt` minder dan 30 minuten oud is).
2. **Lezen.** `db_list` van `questions`, `notes`, `choices`, `quests` en `cards`.
3. **Te doen bepalen.**
   - Vragen zonder `answer`. Lees het snelle antwoord (`quick`) na en zet je eigen antwoord in `answer` en `answeredAt`, ook als het klopte (dan kort bevestigen).
   - Notities met `status` niet gelijk aan `verwerkt` (`text`, van `by` = `claude-in-game` of `jonas`). Voer uit wat erin staat als het binnen de afspraken van CLAUDE.md past, zet dan `status` = `verwerkt`, `result` (één of twee zinnen: wat je deed) en `doneAt`. Vraagt een notitie iets wat Jonas' akkoord nodig heeft, zet dan `status` = `wacht` en leg in `result` uit wat je nodig hebt.
   - Keuzes en quests die bij Claude liggen: een keuze `ja` zonder quest, quests met `stage` `gekozen`, `akkoord`, `afgekeurd` of `probleem`. Handel ze af volgens CLAUDE.md (Ontwikkeldorp: voorbeeld maken, bouwen, probleem oplossen) en zet de stage bij.
   - Minstens 5 open kaarten in `cards`, verschillend van elkaar.
4. **Niets te doen?** Ga dan meteen naar stap 7 met `summary` = "Niets te doen."
5. **Wijzigingen aan de app of de game:** volg de Werkwijze van CLAUDE.md. Start het workflow `update` alleen als Jonas de preview in de game goedkeurde (een quest op `akkoord` na een voorbeeld dat de echte app-preview was).
6. **Documenten en kennis bijwerken.**
   - Werk `STATUS.md` bij (datum van vandaag, wat er veranderde, wat op Jonas wacht).
   - Commit en push naar `opening-goal`. Wordt de push geweigerd omdat de remote nieuwer is: `git fetch origin opening-goal && git merge --no-edit FETCH_HEAD`, dan opnieuw pushen.
   - Kennispakket voor de Claude in de game: `node scripts/kennis.js`, dan `list_files` van het artefact en `publish_files` van elk bestand in `web-build/kennis` met `as` = `kennis/<pad binnen die map>` (republish met `slug` en `base_version`). Veranderde de app-preview, zet dan ook elk bestand van `web-build/preview` op het artefact als `app/<pad binnen die map>` (de testhal toont die kopie). Verander niets anders aan het artefact.
7. **Einde melden.** `db_write` naar `status/claudecode` (merge): `finishedAt` = nu, `summary` = hoogstens 2 korte zinnen in het Nederlands over wat je deed of wat op Jonas wacht, `commit` = de korte hash van de laatste push (als er een was).

## Grenzen

- Nooit geheimen (sleutels, de deelcode van Jonas, wachtwoorden) in de repo, de game of een bericht.
- Nooit naar `account-backup` pushen, geen merge, rebase of reset --hard.
- Geen data van Jonas wissen.
- Lukt een stap niet (een tool ontbreekt, een push wordt geweigerd), ga dan verder met de rest en zet in `summary` wat niet lukte.
