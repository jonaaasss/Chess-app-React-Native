# Beoordeling van wijzigingen (Jonas, 2026-12-27)

Elke wijziging aan de app (scherm, functie, tekst, gegenereerde kaart) wordt
tegen deze criteria gescoord voordat Jonas ze te zien krijgt. Claude verbetert
tot elk criterium slaagt ("excellent" = alles geslaagd) en zet de score in één
regel in het antwoord (bv. "Beoordeling: 9/9"). Generatoren worden daarnaast
gescoord met het evaluatieframework in `docs/DOEL_OPENINGEN.md`.

De criteria komen uit hoe Jonas reageerde op eerdere voorstellen. Geeft hij
feedback op een voorstel, dan komt er in dezelfde beurt een criterium bij of
wordt een bestaand scherper gemaakt, met de datum en zijn woorden als bron.

## Hoe scoren

- Kijk naar het resultaat, niet naar de code: de preview (web-build, Playwright
  of het artefact "Chess Playbook preview") met screenshots van elk betrokken
  scherm en elke stap van het verloop.
- Controleer met code over de hele opening of de hele dataset, niet alleen het
  voorbeeld dat je toont (Jonas: "Check de volledige opening. Niet gewoon wat
  ik zeg en doe het met code", 2026-12-21).
- Een criterium slaagt alleen met bewijs (screenshot, telling, script). Kan iets
  niet in de preview (telefoongevoel, Android-terugknop, Lichess-explorer),
  noem het als "niet te controleren", nooit als geslaagd.

## Criteria

| # | Criterium | Bron |
|---|---|---|
| B1 | **Meteen zichtbaar.** Wat je moet weten staat bij het ding zelf, zonder extra tik, legende of uitleg (bv. bij elk stuk wanneer het gespeeld wordt: "Bb5 als !Nc6"). | "Ik wil direct zien bij elk stuk wanneer het daar gespeeld wordt", 2026-12-21 |
| B2 | **Niets overbodigs of fout.** Geen zet, pijl, vakje of voorwaarde die niets toevoegt of geen verschil maakt; twee dingen die er hetzelfde uitzien hebben ook echt hetzelfde. | "Die f1 moet er echt niet bij … Er is geen verschil tussen de voorwaarden voor Bd3 en Bc4", 2026-12-21 |
| B3 | **De echte stelling.** Wordt naar een andere variant verwezen, dan toont het scherm die variant zelf, met het stuk waar het effectief staat; nooit een stuk op een vakje waar het geslagen kan worden als "referentie". | "dan wil ik wel de nieuwe variatie zien waar de loper dan effectief moet", 2026-12-22 |
| B4 | **Geen verzonnen cijfers of feiten.** Elk percentage, aantal of oordeel komt uit de data (explorer, Stockfish, de store); voorbeelddata staat als voorbeeld gemarkeerd. | Ideeënstapel c15: verzonnen 64% weggehaald, 2026-12-26 |
| B5 | **Schaakkundig juist.** Elke zet legaal via `chessEngine`, elke FEN klopt met de getoonde zetten, kleur en oriëntatie juist (zwart onderaan bij een zwart repertoire). | Ideeënstapel c13: FEN's verbeterd, 2026-12-26 |
| B6 | **Beeld boven tekst.** Eén korte zin per idee; wat getekend kan worden, wordt getekend. | "Jonas wil ideeën zien, niet lezen" (skill visuele opties); 3-zinnenregel, 2026-12-26 |
| B7 | **Volgens het ontwerp.** `docs/DESIGN.md`: groen = jij/juist, rood = fout, goud = opnieuw, grijs = tegenstander; knoppen ≥ 48dp; geen afgesneden of overlappende tekst, niets dat over knoppen valt. | Ideeënstapel-bugs (kaart over de knoppen, afgesneden tekst), 2026-12-26 |
| B8 | **Werkt van begin tot eind.** Elke knop doet wat hij zegt, elk venster gaat dicht (ook met terug), geen dood einde, de volgende stap is duidelijk. | Ideeënstapel: Quests-tab toonde nog de stapel, 2026-12-26 |
| B9 | **Jonas hoeft niets uit te zoeken.** Keuzes over regels, drempels en ontwerp zijn genomen en gemeld; wat hij moet doen staat als genummerd stappenplan met de exacte namen op het scherm. | "Jij beslist wat meest duidelijk en intuïtief is", 2026-12-21 |
| B10 | **Alles op één plek, geen heen en weer.** Wat Jonas moet bekijken of testen staat naast het ding zelf (de app met de testlijst ernaast); na elke keuze komt vanzelf het volgende, zonder terug te gaan. | "Ik wil daar de app open hebben met wat ik moet testen ernaast … nu moet ik steeds terug gaan", 2026-12-27 |
| B11 | **Voortgang in één blik.** Waar je begint, wat voltooid is, waar je nu bent en wat nog dicht is, zie je zonder iets te lezen (vlag, lint, figuurtje, mist); de volgorde loopt in één richting (van onder naar boven). | "duidelijker maken waar je begint en welke regio's voltooid zijn … Account helemaal onderaan … Play Store helemaal bovenaan", 2026-12-27 |
| B12 | **Aangekleed met een eigen thema.** Spelonderdelen zijn schaakwezens in een eigen wereld per onderdeel (bv. vuurwezens in een vulkaan), geen kale knoppen of klassieke stukken; zelf ontworpen, nooit nagetekend uit een bestaande game. Pixelkunst met genoeg detail: een figuur is minstens ongeveer 32 pixels hoog, met schaduw en eigen details, nooit een handvol blokjes ("het mag echt wel met meer pixels", 2026-12-27). | "schaakstukken zoals in de game Battle vs Chess waar je bv vuurwezens hebt en de achtergrond dan ook in die setting", 2026-12-27 |
| B13 | **Meteen een reactie.** Wat Jonas vraagt of doet, krijgt meteen zichtbaar antwoord of gevolg in hetzelfde scherm; niets blijft stil wachten op de volgende chat zonder dat er staat wanneer en waarom. | "ik lijk geen antwoord te krijgen van Claude nadat ik 'test vraag' ingeef", 2026-12-27 |
| B14 | **Een knop toont of hij nu iets doet.** Een knop die op dit moment niets te doen heeft, is grijs, en ernaast staat waarom en wanneer het vanzelf gebeurt; een knop die bezig is, zegt dat. | "maak wel duidelijk bij de knop dat het grayed out is als er geen veranderingen zijn om te doen", 2026-12-27 |
| B15 | **Testopdrachten kloppen met het scherm van nu.** Een testopdracht (`check`) gebruikt alleen namen van knoppen, figuren en schermen die er nu echt staan, als genummerde stappen, en zegt zichtbaar of het een test in de app of in de game is; verandert de game of de app, dan werk je de open testopdrachten mee bij. | "wat moet ik hier testen? Ik weet toch ook niet wie Ida is"; "maak een duidelijk onderscheid tussen tests die betrekking hebben tot de app en tot de game", 2026-12-28 |
| B16 | **Levels volgen Jonas' indeling.** 1 = de openingszetten; 2 = losse reacties en eigen dreigingen (één zet, geen lijnen); 3 = de hoofdvarianten (eerste zet van de tegenstander na de openingszetten, ≥ 10% op Jonas' niveau): setup als plankaart in volgorde tot rokade of alles op één licht stuk na ontwikkeld, met b-stappen en hun oorzaak, non-setup als reactiekaart tot de top 3 hoogstens 0,2 pion verschilt; 4 = het middenspelplan vanaf de eindstellingen van 3, met wanneer elke pionzet komt. | "Bij level 1 wil ik nog steeds de openingszetten zien. Bij level 2 de reacties … en de bedreigingen die ik zelf doe", 2026-12-31 |
| B17 | **Studeren in een logische volgorde, niets overlapt.** Wat de tegenstander dreigt of doet (rode dreigingspijl, gele laatste zet) verschijnt vóór je zelf moet tekenen; een pijl die jij moet tekenen wordt nooit bedekt door een andere pijl of badge (ook niet door de dreigingspijl); per stap één vraag, en het antwoord komt op hetzelfde bord. Controleer met code over alle borden van de gegenereerde openingen dat geen twee getoonde pijlen elkaar bedekken. | "De user moet bv een groene pijl tekenen die overlapt kan worden door de paarse dreigingspijl. Het is ook logischer dat die dreigingspijl eerst komt voor dat je een pijl moet tekenen enzovoort", 2027-01-01 |
| B18 | **Regels, geen gevoel; cijfers van je eigen account.** Elk begrip (openingszetten, main variant, reactie, voorwaarde, jouw zet) werkt volgens een vaste regel die de code kan nagaan, zonder AI. Aantallen en winrates komen van het gekoppelde Lichess-account: alleen het tijdsformaat met de meeste partijen en de rating in dat formaat. | "Ik wil dat je vanaf nu om het aantal games en de win rate te bepalen, de rating gebruikt van het geconnecteerde Lichess account … De terminologie en afspraken zijn niet altijd volledig rules-based", 2027-01-02 |
| B19 | **Eerst op het bord, tekst als het moet, stappen als het te veel is.** Een voorwaarde ("als g4 gedekt is", "als de dames elkaar zien na dxc6") staat op het bord: schild, penning, stippellijn, spookstuk. Tekst alleen waar het bord het niet kan tonen. Past het niet op één bord, dan in stappen (lint, tik, ›). Begrijpbaar op het eerste zicht. | "zoveel mogelijk dat je het in het bord duidelijk maakt maar het moet begrijpbaar blijven op het eerste zicht", 2027-01-02 |
| B20 | **Elk teken betekent één ding.** Een rode pijl is altijd een dreiging, van jou of van de tegenstander, en een dreiging is altijd een (rode) pijl, nooit alleen een ring. Een stippellijn is een voorwaarde: groen als ze klopt, rood als ze niet klopt. Het label zegt in woorden wat het stuk doet ("Bishop defends", "Queen stops Ng4"), geen zetnaam of veld ("Bc8", "Qxg4"), en klopt ook in de stelling (Bc8 verdedigt g4 pas als d7 leeg is). | "Een rode pijl moet steeds een dreiging zijn. exf6 & Nxe4 bv moeten dus een rode pijl zijn … Het is wel goed dat je stippellijnen gebruikt als voorwaarden. Hier moet de pijl zeggen 'Queen stops Ng4' ipv 'Qxg4'", 2027-01-02 |
