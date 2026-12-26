# Goal and evaluation of generated openings

Read this before changing the code that generates openings (`src/openingMap.ts`, `src/openingBuilder.ts`, `src/planGenerator.ts`, `src/planMaker.ts`, `src/variationMap.ts`, `src/nameDeviations.ts`, `src/ownMove.ts`). Agreed with Jonas on 2026-12-05; **never lower a criterion or a threshold without asking him**.

## Goal

From a start position (or a few opening names) the app makes, without help, an opening Jonas can study right away: the same kind of cards he makes by hand, with only his own plan on plan boards, every move and answer backed by enough Lichess games, and the source on every card. The same input always gives the same cards. Measured by the criteria below on a fixed test set: every criterion passes its threshold.

## Criteria

Score per criterion 0–1 (the mean of its parts; a part that doesn't apply is left out). Total = mean of the criteria that apply.

| # | Criterion | How it is measured (`scripts/eval/metrics.ts`) | Threshold | Source |
|---|---|---|---|---|
| a | Technically correct | a1 the opening as import JSON passes `parseOpeningImport` (format, limits, legal moves, arrow rules); a2 your light arrows can be played one after the other in colour order (free path, pawn rules); a3 the light colours used are green, orange, red, blue without skipping one (not on first-move boards); a4 "Reactions: first move" never has two boards with the same trigger and answer; a5 (added 2026-12-06, generated openings only) every dark or threat arrow starts where its piece stands, read in the order the generator stores them (the opponent's move first, then your answer): yours on one of your pieces or at the end of one of your light arrows or an earlier arrow of the same pair, the opponent's never on one of your pieces and, unless it is a threat (Jonas draws a later threat from an empty square), on one of its own pieces or at the end of an earlier arrow of its pair (2026-12-09) (the app decides whose move an arrow is from the piece on its start square); a6 (added 2026-12-06) the opening as a Lichess study PGN (`scripts/eval/pgn.ts`) replays, variations included, and its `[%cal]`/`[%csl]` are valid | a1 = 1, a2 ≥ 0.95, a3 ≥ 0.9, a4 = 1, a5 = 1, a6 = 1 | IMPORT_REGELS: format, limits, "Color order … Don't skip a color", "never two boards with the same answer" |
| b | Content rules | b1 on the boards of one card the same move of yours keeps one colour (consistency); b2 every plan board shows the plan with ≥ 2 arrows of yours; b3 board texts explain (a line with ≥ 3 ordinary words, not only moves, counts or the source; first-move boards keep their "If !X => Y"); b4 every move in the summary's Reply rows is on a card (summary = cards); b5 Key-like plan boards hold only your own moves (hidden reaction pairs allowed); b6 every single answer on a first-move or "No …" board is played in ≥ 30 games of the explorer in that position (hidden reaction pairs can't be checked this way: their opponent move comes later in the game); b7 Reactions lines have ≤ 2 levels of variations; b8 no "do not / never" in texts; b9 (2026-12-12) on the Summary and other boards not drawn by Generate plan, your green arrows are your next move in ≥ 15% of the games from the board's position (after the opponent's usual replies when it is the opponent's move; the Scotch's light-green d5: 0%); b10 a Rules of thumb / Reactions: first move board shows the opponent's move as an arrow on the position before it, with your answer; b11 a rule's answer comes after its move: at the board's position at least half of the games where it is played right after one of the opponent's usual moves come after this one, or it is played ≥ 2× as often after it, in ≥ 30 games; b12 a Summary threat threatens something where it comes (takes, check, pin, attacks a piece or an undefended pawn; checked on its linked board, else on the Summary when it can be played there) <br>b13 a numbered dark arrow of yours on the Summary is your next move after the previous one in ≥ 50% of the games (opponent replies weighted), or an alternative answer played right after the opponent's move in ≥ 15%<br>b14 a hidden reaction (`belongsTo`) is right on its board: with the opponent's move played there, the answer is at most 0.1 pawn from Stockfish's best and the plan move it replaces at least 0.3 pawn worse (or not playable)<br>b15 a rule of thumb is the most played move on its board, or Stockfish rates it at least 0.3 pawn better than the most played one | mean ≥ 0.75 | IMPORT_REGELS: A light colour is a turn, A threat threatens something, Rules of thumb come after one move, Consistency first, general plans, "A Key board shows the whole plan with several arrows", Descriptions explain, summary must match, Key cards only own plan (+ exception 2026-12-05), Never turn one game into a rule, Reactions ≤ 2 levels |
| c | Faithful to the source | c1 every card has a "Source:" line; c2 every source names Lichess | 1 | LICHESS_BRONNEN (Jonas 2026-12-05: source on every card; Lichess 2200–2500; Stockfish only as referee) |
| d | Like Jonas's own cards | Italian (gold set): d1 share of the reactions of his "Reactions: first move" (!X => Y) found anywhere in the generated texts; d2 F1 of the plan moves (his summary's Reply rows against your plan moves; a move counts as right when it is anywhere on his cards); d3 (Opening map) share of his card kinds present: Summary, Specific line !b4, Specific line !d4, Reactions: first move, Reaction !Bg5, Reaction !Nd5. Scotch 4...Nf6 (added 2026-12-17): d4 share of Jonas's own rules of thumb found as asked (`scripts/eval/testset.ts` `JONAS_RULES`, 8 parts from his message of 2026-12-17: !Nc3 => Bb4 and !Nxc6 => bxc6 anywhere; !e5 => Qe7, !Qe2 => Nd5, !c4 => Ba6 on a Rules of thumb board whose explanation names exf6 / d5; why not dxc6 (!Qxd8+); the f8-bishop's routes to g7 and e7 on the Summary) | mean ≥ 0.6 | Gold set below; Jonas's message |
| e | Usable in Study | at most 10 cards, at most 24 boards, ≥ 90% of the boards with at most 10 visible arrows (Summary 16) | all three | Jonas's Italian (6 cards, 11 boards, Summary 24 arrows of which 13 threats) |
| f | Repeatable | the same input generated twice (in two processes, the second only from the recording) gives exactly the same cards | 1 | prompt of 2026-12-05 |
| g | Covers the opponent's moves (added 2026-12-06, `scripts/eval/coverage.ts`) | from the opening's start the Lichess explorer (2200–2500) is walked: every opponent move that keeps ≥ 3% of all games is followed, and in every position with your move (up to 6 of your moves) the opening must name one of the moves played there (≥ 15% of the games); weighted by how often the position comes up. The opening names a move by: a recorded Reactions line through that position; a light arrow on a board with that position; a move on the way to a board (its notation and "After …" text); an answer to the opponent's last move (a pair or threat on a board on the way); the not-yet-played plan moves of the deepest board on the way (piece still on its square, move legal). Not measured for Variations by name (other second moves are left to other openings) | ≥ 0.8 | Jonas 2026-12-06: a PGN made without AI that he can study as his repertoire |
| h | Levels (added 2026-12-19, openings whose cards have levels) | h1 level 1 "The moves" replays exactly the opening's start moves; h2 level 2 is one variation (one family on its sheet) and its "In order" line plays every step of it; h3 at each of your moves in the level 3a Specific lines one move is clearly the best (Stockfish at least 0.3 pawn better than every other move played in 10% of the games there and its top 3), the rule the lines are followed by; h4 each level 3b threat is at most 0.1 pawn from Stockfish's best on its board and its text says when it works (or that players miss it); h5 every opponent move with ≥ 10% of the games at the first opponent decision has a variation on a level 2 or 4 sheet (its moves or its label: "!O-O / !d3"; a sheet without splits, one family with no moves in front, covers them all) or a Specific line; h6 every card has a level; h8 (2026-12-24, a must: below 1.00 fails h) on the Summary of an opening with variations, every duplicate of a piece with more than one and every duplicate outside the most played variation shows when it is played, and a piece's duplicates never show the same text; h9 (2026-12-25, a must) on every level 2 card played from the split (`compare`) each of your moves is either the same as in the main In order line (it plays itself) or says why it goes elsewhere and, when that piece moves there, has that piece's move (legal, same kind of piece), and every legend variation with 10% of the games whose move doesn't confront you has such a card. Adapted for levels (no threshold changed): "Your threats" counts as a one-answer card like Rules of thumb (not in b1, b2, b9); a board with a Summary sheet shows its plan by its steps (b2: ≥ 2 steps per family); d4's piece routes are read from every sheet, not only the Summary's; the combo pipeline adds no "Key plans" card (level 4 holds the other variations) | mean ≥ 0.8 | Jonas 2026-12-19: the levels |
| J | Jonas judges | ≤ 10 generated cards with yes/no questions (see below) | ≥ 70% "yes" | Jonas |

All Lichess and Stockfish answers are recorded (`web-build/eval-snapshot`), so a score only changes when the code changes. Stockfish under Node is the app's own build (`assets/engine/stockfish-18-asm.js`), depth 12 as in the app; the Lichess cloud analysis comes first, as in the app.

## Test set

| Id | Opening | Colour | Pipeline | Gold |
|---|---|---|---|---|
| italian-map | Italian, 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 | Black | Opening map | Jonas's "Italian" |
| italian-var | same | Black | Variations | Jonas's "Italian" |
| scotch-map | Scotch, 1.e4 e5 2.Nf3 Nc6 3.d4 exd4 4.Nxd4 | Black | Opening map | – |
| scotch-var | same | Black | Variations | – |
| maroczy-map | Accelerated Dragon, Maróczy Bind, 1.e4 c5 2.Nf3 Nc6 3.d4 cxd4 4.Nxd4 g6 5.c4 | White | Opening map | – |
| maroczy-names | by name: Accelerated Dragon / Kan / O'Kelly, Maróczy Bind (from 1.e4 c5 2.Nf3) | White | Variations by name | – |
| scotch-nf6-combo | Scotch with 4...Nf6, 1.e4 e5 2.Nf3 Nc6 3.d4 exd4 4.Nxd4 Nf6 (added 2026-12-09: Jonas's own Scotch openings start there) | Black | Combined | – |
| italian-combo, scotch-combo, maroczy-combo | as above (added 2026-12-06) | | Combined: the Opening map's cards plus Variations' plan boards (Generate plan, depth 4) as one card "Key plans" after the Summary; a plan whose position is already on a map card gets no board, its text compares with that card ("different from the Summary") | Italian: Jonas's |

**Gold set**: Jonas's opening "Italian" (Black repertoire) from his shared data (`scripts/eval/gold/italian.json`, made with `run.sh gold`): Summary (24 arrows, threats A–D, own threat A), Specific line !b4 (Evans), Specific line !d4 (after !c3), Reactions: first move (6 boards), Reaction: !Bg5, Reaction: !Nd5. His own score (as a check of the criteria) is in the baseline table.

## Running it

```bash
bash scripts/eval/run.sh generate --out web-build/eval-runs/<name>          # records missing Lichess/Stockfish answers
bash scripts/eval/run.sh generate --strict --out web-build/eval-runs/<name>2 # only from the recording
bash scripts/eval/run.sh score --run web-build/eval-runs/<name> --compare web-build/eval-runs/<name>2
```

`score` writes `report.md` and `scores.json` in the run folder; each opening is also written as import JSON (`<id>.import.json`) that the app can import (Add opening → Import PGN) and as a Lichess study PGN (`<id>.pgn`; again from a run with `run.sh pgn <run>/<id>.json <out.pgn>`). The recording is not in git: a new session records it again (the Lichess token comes from the environment's proxy).

## Baseline

Run `base` of 2026-12-05 (code of commit 229333d on `account-backup`; 1,656 Lichess answers and 225 Stockfish searches recorded; about 50 minutes, most of it waiting for Lichess). ✓ = passes, ✗ = fails, – = does not apply.

| Opening | a Technical | b Content | c Source | d Like Jonas | e Usable | f Repeatable | Total |
|---|---|---|---|---|---|---|---|
| Italian (Jonas), as a check | 1.00 ✓ | 0.84 ✓ | – | 1.00 ✓ | 1.00 ✓ | – | 0.96 |
| Italian, Opening map | 0.97 ✗ | 0.75 ✓ | 1.00 ✓ | 0.24 ✗ | 1.00 ✓ | 1.00 ✓ | 0.83 |
| Italian, Variations | 0.96 ✗ | 0.62 ✗ | 1.00 ✓ | 0.57 ✗ | 1.00 ✓ | 1.00 ✓ | 0.86 |
| Scotch, Opening map | 0.75 ✗ | 0.75 ✓ | 1.00 ✓ | – | 1.00 ✓ | 1.00 ✓ | 0.90 |
| Scotch, Variations | 0.95 ✗ | 0.80 ✓ | 1.00 ✓ | – | 1.00 ✓ | 1.00 ✓ | 0.95 |
| Maróczy, Opening map | 0.75 ✗ | 0.75 ✓ | 0.75 ✗ | – | 1.00 ✓ | 1.00 ✓ | 0.85 |
| Maróczy, Variations by name | 0.99 ✓ | 0.70 ✗ | 1.00 ✓ | – | 1.00 ✓ | 1.00 ✓ | 0.94 |

Mean total of the six generated openings: **0.887**; none passes every criterion. What fails most:

- **b3 Descriptions explain: 0.00 everywhere.** The generated texts only list moves ("Key moves: …", "Key reactions: !X => Y"), the share and the source.
- **a2 / a3 Arrows**: light arrows that can't be played (Bxc3 with no bishop on b4, a5 and then a6, exf5 with nothing on f5, captures of pieces that are not there yet), and Opening map summaries that start with orange or jump from green to blue.
- **b1 Consistency** (Variations): Generate plan colours by turn (1st move green, 2nd orange …), so the same move gets another colour on the next board (O-O green on one board, red on another).
- **d Like Jonas** (Italian): the Opening map makes 3 cards (Summary, Reaction: !d4, Reaction: !d3) and none of his "Reactions: first move" pairs (!d4 => Bxd4, !Be3 => Bxe3, !Bg5 => h6 …); its "reactions" are whole lines (!d4 => exd4 d5 Nxe4 Bxc3).
- **c Source**: the Opening map's "Reactions: first move" card has no Source line.
- **f Repeatable** passes: the same recording gives exactly the same cards, and 20 of 20 Stockfish searches run again live gave identical answers.

Jonas's own Italian scores 0.20 on b3 (most of his texts are short lists too) and 0.83 on b6 (Ba7 after !Na4 on his board 4 has only 2 games in that exact position).

## For Jonas to judge

Each card is judged on a page with yes/no buttons; criterion J = share of "yes". Plan cards (J1–J6): Are the light arrows the plan you would play here? · Are the colour groups in the order you would play them? · Does the text tell you something the arrows do not? · Would you keep this card as it is? First-move cards (J7–J9): Is every answer on this card the move you would play? · Is every trigger a real threat (not a quiet developing move)? · Would you keep this card as it is? A line (J10): Is this the critical line you want to know? · Is it short enough to remember? · Would you keep this card as it is?

| # | Opening | Card | Boards |
|---|---|---|---|
| J1 | Italian, Opening map | Summary | 1 |
| J2 | Italian, Variations | Variations | 5 |
| J3 | Scotch, Opening map | Summary | 1 |
| J4 | Scotch, Variations | Variations | 4 |
| J5 | Maróczy, Opening map | Summary | 1 |
| J6 | Maróczy, by name | Accelerated Dragon, Maróczy Bind | 4 |
| J7 | Italian, Opening map | Reactions: first move | 4 |
| J8 | Maróczy, Opening map | Reactions: first move | 4 |
| J9 | Maróczy, by name | No Maróczy Bind | 6 |
| J10 | Italian, Opening map | Specific line: 4.b4 | 1 |

## Log

| Round | Change | Weakest criterion | Total before | Total after | Kept |
|---|---|---|---|---|---|
| 1 | Rules of thumb for "Reactions: first move" (`src/rulesOfThumb.ts`): threatening side moves answered the same way in several positions (If !Bg5 => h6, If !d4 => Bxd4), with what the move threatens, how often the answer is played (≥ 30 games in the position shown) and the source; fix: a pawn's attack was looked for on the wrong side of the square, so !d4/!b4 against a bishop were no threat | d (0.41) | 0.887 | 0.902 | yes |
| 2 | Opening map follows opponent moves from 10% instead of 15% (and splits from 10%), so 4.b4 (Evans, 14%) gets its own card | d (0.49) | 0.902 | 0.892 | no: the Evans became a quiet "Reaction: !b4" card (not a Specific line) with unplayable and skipped colours, and the Italian Summary lost its plan (a 0.98 → 0.70, e 1.00 → 0.94, d 0.41 → 0.40) |
| 3 | Light colours without a gap in the Opening map (`planGenerator.ts` and the Summary in `openingBuilder.ts`): the turns with a light move get green, orange, red, blue in order, also after the Summary drops moves that are not general | a3 colour order (0.00 in the Scotch and Maróczy maps, the part furthest below its threshold after round 2 failed on d) | 0.902 | 0.919 | yes |
| 4 | "Ideas:" line in generated descriptions (`src/moveIdeas.ts`; Generate plan, Variations and the Opening map's Summary, Reaction and Specific line cards): what each plan move is for, from the position only ("h6 keeps !Bg5 and !Ng5 out", "Bg4 pins the knight on f3", "Be6 offers a trade of bishops") | b3 descriptions explain (0.00 everywhere) | 0.919 | 0.959 | yes |
| 5 | Generate plan (`planMaker.ts`, also Variations) only takes a plan move that can be played on the board after the plan's earlier moves (else the next candidate), coloured by its place in the plan | a2 playable (0.85 Italian and 0.81 Scotch Variations, below 0.95) | 0.959 | 0.961 | yes (a passes in five of six openings; b of the Italian Variations 0.82 → 0.78, still above 0.75) |
| 6 | A group is forcing (Specific line) when its main line or a variation has two captures or checks in six moves, and forcing lines no longer take moves out of the Summary's general plan | d (0.41 Italian map, 0.58 Italian Variations) | 0.961 | 0.958 | no: the Italian's 5.d4 stayed a quiet card (its 6.cxd4 branch is under 10% of all games), and the Scotch Summary got two alternatives for the same bishop (...Be7 and ...Bc5, a 1.00 → 0.93) |
| 7 | The Opening map's plan (`planGenerator.ts`) leaves out a light move that can't be played after the ones before it (as round 5 for Generate plan) | a2 playable (0.93 Italian map: ...Bxc3 without a bishop on b4) | 0.961 | 0.960 | no: a passes everywhere, but without ...Bxc3 the 5.d4 group changes fewer than 3 moves, so its Reaction card disappears while the Summary row still names exd4 and Nxe4 (b4 1.00 → 0.75) |
| 8 | Gambits in the Opening map (`isGambit`: a non-capture that leaves the moved piece or pawn en prise): followed from 10% instead of 15%, a group from 10%, always a Specific line, and its line doesn't take moves out of the Summary's general plan (the Evans: 4.b4 Bxb4 5.c3 Ba5 6.d4 d6 7.Qb3 Qd7) | d (0.41 Italian map) | 0.961 | 0.962 | yes (d 0.41 → 0.46, a 0.98 → 1.00; b 1.00 → 0.97: with 4.b4 as a group the first split is at move 4, so the 5.d4 / 5.d3 cards are gone) |
| 9 | A quiet group of the first split that splits again further on (4.c3 / 4.O-O, then 5.d4 or 5.d3) gives way to the groups of that later split, so they get their cards back after round 8 | d (0.46 Italian map) | 0.962 | 0.964 | no: the total rose (d 0.46 → 0.51), but a of the Italian map fell below its threshold again (the Reaction: !d4 card's ...Bxc3 arrow starts on b4, where no bishop stands) |
| 10 | Round 9 again, together with the cause of its failure: a light move of the Opening map's plan that can't be played after the earlier light moves (...Bxc3 from b4) stays in Key moves but gets no arrow | d (0.46 Italian map) | 0.962 | 0.964 | yes (d 0.46 → 0.51; a passes in all six openings) |
| 11 | The plan on an Opening map "Reaction: !X" card goes 5 of your moves deep instead of 4 (Jonas's plan cards show 5 to 7 moves) | d (0.51 Italian map) | 0.964 | 0.965 | yes (d 0.51 → 0.53: ...Ba7 is now on the 5.d3 card) |
| 12 | A line is forcing with two captures or checks in its first eight moves (four of each side) instead of six | d (0.53 Italian map) | 0.965 | 0.965 | no: nothing changed; the 5.d4 group's recorded line stops after 5...exd4, because no White reply there reaches 10% of all games and the most played one has under half of the games |
| 13 | Recorded lines go on with the most played opponent move when none reaches 10% of all games, and the eight-move forcing window of round 12 | d (0.53 Italian map) | 0.965 | 0.957 | no: the 4.c3 / 4.O-O group itself became forcing, so its later split (5.d4 / 5.d3) and the rules of thumb were lost (d 0.53 → 0.27) |
| 14 | Criterion a gets a5 (every dark or threat arrow starts where its piece stands; the app reads whose move an arrow is from that square), found by reading the generated cards: the Summary drew If !Bd5 => Nf6 from e4 (a White pawn there, so shown as White's move), If !c3 => Ne6 from an empty d4 and the Maróczy's ...Qd1 from an empty g4. Change: the Opening map draws such an arrow on the Summary only when it starts right there (your answer on your piece, or at the end of one of your light arrows with the same piece, or of an earlier answer of its pair); the threat stays on Reactions: first move | a5 (0.91 Italian map, 0.92 Maróczy map; measured again on round 11: total 0.964) | 0.964 | 0.965 | yes (a passes in all six openings again; nothing else changed) |
| 15 | Phase 3 (Jonas 2026-12-06: a Maróczy PGN made by code only). New criterion **g** (covers the opponent's moves) and a6 (the Lichess PGN replays); the gold Italian's start is the test set's (it was made before openings had one). New **combined pipeline** (Opening map cards + Variations' plan boards as "Key plans") for all three openings; `belongsTo` in the import format so hidden reactions survive an import | g (0.18–0.22 Variations alone: their boards are deep in the lines and nothing says how to get there; fixed in the measure by counting the moves on the way to a board) | 0.897 (r14 with g, six openings) | 0.958 (nine openings) | yes: the combined openings pass every criterion, the Italian one also d (0.67, the first opening to pass d); Jonas's own Italian scores g 0.84, so 0.8 is a fair threshold |
| 16 | Generate plan's acceptable moves up to 0.25 pawn from Stockfish's best instead of 0.1 (`margin`), found by reading the Maróczy's "Key plans": after 9...Bd7 the plan was Nc2 h3 f4 b3 (the cloud analysis prefers Nc2 by 0.14 pawn) while players play Qd2 27%, f3 22%, Rc1 19% | g (0.97 Maróczy combined: the one gap is after 9...Bd7, 12% of the games) | 0.958 | 0.948 | no: with more moves acceptable everywhere, the move acceptable in the most lines wins, so castling and side moves push out the main moves (Gurgenidze 9.Be3 57% became O-O Bg5 Qe3 Rab1); Italian combined d 0.67 → 0.57, Maróczy combined g 0.97 → 0.93 |
| 17 | "Key reactions" names a pair's answers as alternatives (`!Nxd4 => Qxd4 / Bxd4`, also in `planGenerator.ts`) and on the Summary only the answers drawn there: it said "!Nxd4 => Qxd4 Qd1 Bxd4", with Qd1 from the 8.Qxg4 Nxd4 9.Qd1 line (found by reading the cards). The PGN names a reaction by playing it ("if !Nxd4, play Bxd4", not "Bd4") | b (0.90 Maróczy combined) | 0.958 | 0.958 | yes (text only; every score the same) |
| 18 | Jonas (2026-12-07, Maróczy in the app): no obvious reactions. `obviousAnswer` (`planGenerator.ts`): a recapture the shield already shows (If !Nxd4 => Bxd4, If !Bxd4 => Bxd4, If !Bxc3 => Qxc3) or taking a free piece (If !Ng4 => Qxg4) is never drawn: not in Generate plan's hidden reactions, the Opening map's pairs and reactions, or the rules of thumb | — (Jonas's own judgement) | 0.958 | 0.948 | partly: the four pairs he named are gone (the Maróczy Summary keeps threat A !Qb6 => Nb3, Reactions: first move one board), but the measures still asked for them (g counted the recaptures as not covered: Maróczy combined 0.97 → 0.92, map 0.96 → 0.82; d asked for his old !Bxe6 => fxe6) and a dropped answer could become a light plan move (Kxf7, Nxb4 in the Italian: d 0.67 → 0.60) |
| 19 | Round 18's side effects: an obvious pair still counts as an answer (its move stays out of the light plan) but is never drawn; a hidden reaction pair only when it can be played on the board (no !Bb7 onto the pawn on b7); g counts an obvious answer as covered and d no longer asks for Jonas's old !Bxe6 => fxe6 (made before shields existed) | g, d | 0.948 | 0.958 | yes: Maróczy combined g 0.97 and map 0.94 again, Italian combined d 0.65 (one found pair less to find: 3 of 5 instead of 4 of 6), no light Kxf7 or Nxb4 |
| 20 | The Maróczy Summary drew !Nxd4 alone with "Key reactions: !Nxd4 => Qd1" (9.Qd1 of the 8.Qxg4 line, not drawable there, was the one answer left): a Summary pair is drawn and named only with an answer drawn there | b, e (read on the cards) | 0.958 | 0.958 | yes: every score the same; the Summary has Nc3 Be3 Be2 O-O Qd2 and threat A !Qb6 => Nb3 |
| 21 | Jonas (2026-12-08): a dark-tint reaction such as !a6 => a4 reads as "only at this moment of the plan". Generate plan: reactions only from 10% of the lines at their moment (`reactionShare`); a reaction whose answer is at most 0.1 pawn from Stockfish's best at its own moment and at up to three other moments (at least two) is "any time": no dark arrows, "Any time: !X => Y" in the Description, a threat on a Summary (editor) and, in the combined pipeline, a board on Reactions: first move plus a Summary threat when drawable | — (Jonas's own judgement) | 0.958 | 0.958 | yes: every score the same. Maróczy: !a6 => a4 (6%) gone, no reaction there passes the any-time test. Italian: !Be3 => Bxe3 found as any time (Jonas's own rule), but also !d4 => Ba7 next to the rule of thumb !d4 => Bxd4 |
| 22 | An any-time reaction is not added next to another rule for the same opponent move (Reactions: first move, Summary threats; in the editor a threat that already starts with that move) | b (read on the cards) | 0.958 | 0.958 | yes: same scores; the Italian's Reactions: first move keeps If !d4 => Bxd4 and gains If !Be3 => Bxe3 |
| 23–25 | Jonas (2026-12-08): rules of thumb on their own card "Rules of thumb", found with Stockfish rather than by popularity (`findStockfishRules`: an answer within 0.1 pawn of the best wherever the opponent's move comes, at least two positions, one exception among four; not when it is also about best if the opponent passes or plays its other main moves; "when your knight is on d4"); "Reactions: first move" keeps only the plans' own reactions; rule threats on the Summary only when both moves can be played there with the same pieces; Key plans / Variations boards only for plans in at least 10% of the games; an import carries the opening's start (`opening.start`), so "% of games" counts from there | — (Jonas's own judgement) | 0.958 | 0.951 | yes: Maróczy b 0.90 → 0.97, g 0.97 → 0.99 (combined), Rules of thumb: !a5 => Ndb5, !Ng4 => Bxg4, !b6 => Qd5, !Rc8 => b3, !Re8 => Rac1, !Nd7 => Bxg7; Italian: !Be3 => Bxe3 and !Bg5 => h6 found by Stockfish, !d4 => Bxd4 not (not about best after 4.c3 Nf6 5.d4), d 0.55 → 0.50; the Italian Variations keep one board (the other plans come up in 2–8% of the games), b 0.78 → 1.00 but d 0.53 → 0.18 and g 0.67 → 0.28 |
| 26 | Scotch 4...Nf6 for Black (Jonas, 2026-12-09: "the same for the anti-Scotch as Black with the Berlin"): a rule of thumb never contradicts the opening's own line (the scan's own answers tried first); a Key plans board for a plan inside a Specific line starts at the line's end ("the end of the card Specific line: 5.Nxc6, the plan goes on from there") | b (read on the cards: If !c4 => Nb6 next to the line's 8...Ba6; Key plans boards that skipped the line's 8...Ba6) | 0.951 | 0.948 | no: the Italian lost !Bg5 => h6 and !Re1 => O-O (d 0.50 → 0.43) because the scan plays 7.Bg5 d6 in a line no card shows; Key plans in both Scotch openings: O-O red on one board, green on the other (b1), the price of starting at the line's end |
| 27 | The check only against the Specific lines (what a card shows), one conflict allowed when it is the exception the rule names; on the Summary an opponent's dark arrow starts on its own piece of that kind (the Scotch's !exd6 from an empty e5 read as yours; a5 checks it too) | b, a5 (read on the cards) | 0.948 | 0.950 | yes: Italian d back to 0.50 (!Bg5 => h6 again, !Re1 => Ng4 instead of O-O: the Pianissimo's f2 idea); Scotch 4...Nf6 8 rules |
| 28 | The Summary's "Key reactions" names exceptions of its drawn light moves only ("!Bd3 => cxd5" belonged to a plan move the Summary doesn't show) | b (read on the cards) | 0.950 | 0.950 | yes: same scores; only the Scotch Summaries change |
| 29 | Jonas's feedback on the imported Scotch (2026-12-12): a light colour on the Summary is a turn, so only the general moves forming an unbroken run from green stay light and a later general move is drawn after each group's answer in that group's dark tint (d5 becomes dark green 2 after !Nxc6 bxc6, dark orange 2 after !Nc3 Bb4); a rule of thumb's board is the position before the opponent's move, with that move and your answer in dark green; a rule must come after one move (at least half of the games where the answer is played right after one of the opponent's 5 most played moves there come after this one, ≥ 30 games: no !h3 => c5 "after which move?", no O-O as a rule); a Summary threat only when the move threatens something where it comes (no !Nd2 => Bc5 as threat A); Reactions: first move boards before the move too. New metrics b9 (green is your next move in ≥ 15% of the games), b10 (the rule board shows the opponent's move), b11 (the rule comes after one move), b12 (a threat threatens) | b (r28 rescored: b10 0 everywhere, b11 and b12 flagged !Nd2 => Bc5, !b6 => Qd5, !a5) | 0.917 (r28 rescored) | 0.946 | yes, with one loss: the Italian lost !Bg5 => h6 (d 0.50 → 0.43) because ...h6 is also played before Bg5, to prevent it |
| 30 | A rule also counts when the answer is played at least twice as often right after this move as after the opponent's other moves there (lift ≥ 2, still ≥ 30 games); b9 skips boards drawn by Generate plan (Variations, Key plans), whose green is a Stockfish-acceptable move by design | d (0.43) | 0.946 | 0.952 | yes: Italian d back to 0.50 (!Bg5 => h6, "right after !Bg5 it is played 3 times as often"); every generated opening b10 = b11 = 1 |
| 31 | Jonas's second Scotch feedback (2026-12-12). New criteria b13 (a numbered dark follow-up on the Summary is your next move in ≥ 50% of the games), b14 (a hidden reaction is right on its board: answer within 0.1 pawn of the best, plan move ≥ 0.3 pawn worse) and b15 (a rule is THE move); round 30 rescored with them: 0.952 → 0.934 (b13 = b14 = 0 on the Scotch). Then the generator: Summary follow-ups only from 50% (`followUps`), hidden reactions only from lines where the plan move can still be played and only when Stockfish agrees (`reactionCheck`), rules only when the answer is the most played move or ≥ 0.3 pawn better | b13, b14, b15 | 0.934 | 0.947 | yes: the Scotch has no numbered d5, no !Ba3 => f6, !Nc3 => Be6 or !b3 => Bb7, no !Qf3 => Re8; but the Italian lost all its rules (d 0.50 → 0.37: !Bg5 => h6 next to d6 is only 0.2 pawn better) |
| 32 | A rule's answer also counts as THE move when players choose it at least half as often as the most played move (`closeSecond`, b15 the same; "Players choose between d6 (38%) and h6 (35%) here."), and a rule the Summary already shows as a pair from the same position is left out (the Scotch's !Nc3 => Bb4) | d (0.37), b15 | 0.947 | 0.950 | yes: Italian d 0.43 (!Bg5 => h6 back), b15 = 1 everywhere; Scotch 4...Nf6 0.975 |
| 33 | Measurement fix in b13 (2026-12-17, found with the Summary-board previews for the Scotch): a numbered move that is both your next move after the previous arrow (≥ 50%) and also played right after the opponent's move (6.e5 Nd5) now counts as a follow-up, so the next arrow is judged after it; before, the chain stopped and Ba6, g6, Bg7 and O-O were judged in the wrong position (0%). Tools: `scripts/eval/summarydata.ts` (the Scotch tree for the previews), `scripts/eval/summaryviews.ts` (scores a Summary design by putting its boards into a generated opening) | b13 | 0.950 | 0.950 | yes: r32 rescored, a, b, c, d, e and g identical for all 11 openings; only Summary designs with long dark chains are affected |
| 34 | Design 5 (Jonas, 2026-12-17: "Ontwerp 5 bouwen"): the Summary board gets `pieceRoutes` (`src/pieceRoutes.ts`: from the scan's start every line is followed and per piece its first move counts, weighted by the games; per destination its share of the piece's lines (from 10%, at most 4), the opponent move that tells it apart (in ≥ 60% of these lines and ≥ 0.3 less in the piece's other lines: !e5 for ...Qe7, !Nc3 for ...Bb4), else the move right before it, plus what the move does; the colour of the Summary's family; pawns only when they move in ≥ 30% of their lines) and every Rules of thumb board a `rule` (steps numbered in the order they come, an exception when the answer sends a piece where its routes never go, taking back when it takes back on the square just taken; why from `moveIdeas`; pin/threat marks from those ideas; a counterexample from the rule's `notAfter` with what players play there instead) | a (the import checks both), new count of design-5 parts (below) | 0.950 | 0.950 | yes: a–g identical for all 11 openings and repeatable (r33 against a second run r33b); every Opening map opening gets routes (5–9 pieces, all with a move or castling as condition except one Scotch route) and every rule board a `rule` with why (Maróczy 2 of 3) and a counterexample (Maróczy 2 of 3) |
| 35 | Jonas's rules as rule boards (2026-12-17: "Ja als vuistregelbord"). New: rules along the opening's own lines (`findLineRules` in `src/rulesOfThumb.ts`: a step of the scan, the opponent's move and your scan move after it, whose position comes up in ≥ 2% of all games (≥ 30 games), played by ≥ 50% of the players there, within 0.1 pawn of Stockfish's best, and after the opponent's 5 most played other moves there played ≥ 0.3 less often and at most half as often; no recapture, nothing obvious; one rule per pair on its heaviest position, "The same after …"; at most 8) on a card of their own, "Rules of thumb: step by step" (a card holds at most 8 boards), numbered along their line; why names what the opponent's move threatens and how your answer meets it (`threatsMade` / `threatAnswer` in `src/moveIdeas.ts`: "!Qe2 threatens exf6; Nd5 moves the knight away", "after Ba6, cxd5 runs into Bxe2", "Qe7 pins the pawn on e5"), with a threat mark; the counterexample is the opponent's other move there (a quiet one first). On the Summary a pair whose answer takes back gets a Taking back note (the most played other recapture and Stockfish's best reply to it). New criterion d4: Jonas's own Scotch rules (8 parts) found on the cards | d4 (new), a | 0.950 | 0.954 | yes: Scotch 4...Nf6 d4 = 1.00 (8 of 8), a = f = 1.00 everywhere, Italian d 0.43 → 0.50; a first try (`r34`) put all rules on one card of up to 13 boards and failed the import (a 0.83), fixed by the second card |
| 36 | Summary sheet, design B2 (Jonas, 2026-12-18: "this is not a good summary yet", then "B2 bouwen"): the Opening map's Summary board gets `sheet` (`src/summarySheet.ts` `buildSummarySheet`/`annotateSheet`/`toBoardSheet`: per family of the first split its steps in order, 'If !X' or 'Then', its exceptions and per piece every square; shown in Study by `SummarySheetView` instead of drawing the arrows; `pieceRoutes` only when no sheet can be made), and the scan goes 7 of your moves deep instead of 6 (at 6 the sheet missed ...O-O and the exceptions after !Qf2 and !Bg5; the Scotch 4...Nf6 needs 213 explorer answers instead of 111, the cap stays 260). d4 also reads the sheet's pieces for the route parts | – (none below its bar except the Italian's known d) | 0.954 | 0.954 | yes: every opening's total the same as `r35` (two identical runs `r36` and `r36b` for f); only the Scotch 4...Nf6's g drops 0.98 → 0.97 because the deeper scan finds more positions (25): after 9.Nd2 (7%) the cards say nothing about g6, the sheet does (step 5 "Then g6, usually after !b3, !Nd2, !g3") but g does not read the sheet |
| 37 | Levels (Jonas, 2026-12-19: "Zo bouwen"): the Opening map proposes cards per level (1 The moves; 2 Summary and In order of the most played variation; 3a Specific lines followed while one move is clearly best, Rules of thumb with the confronting steps and the main variation's exceptions to them; 3b Your threats; 4 Other variations with "Instead of …" and In order: other variations); new criterion h (h1–h6, threshold 0.8). Run `l2` (first full run): 0.921, a failed (links on a Plan card, a level 1 board from the standard start refused by the import), d4 0.75 (the "!X => Y" texts gone), e 11 cards, h5 0.50. Fixes up to `l6`: the import takes a Reactions board without moves whose main line goes through `opening.start`; level 2 and 4 texts list the rules as "!Nxc6 => bxc6, !e5 => Qe7, g6, Bg7" (d4 back to 8 of 8); a group that splits again further on gives its other merged moves a family of their own (Italian "4.O-O"), named by all its moves; families in tree order (the most played branch at each decision first), so the Italian's level 2 is the Center Attack and not the larger unsplit 4.O-O; a forcing try where not even your first answer is clearly best gets no Specific line (the Scotch's 5.Nc3: Bb4, Bc5 and Nxe4 within 0.2 pawn; h3 0.67 → 1.00); a "Reaction: !X" card is left out when a level 2 or 4 sheet shows its variation and the combo adds no "Key plans" (e back to ≤ 10 cards); the Other variations board has no arrows (an answer such as bxc6 means nothing on the start position; a sides 0.98 → 1.00, b5 0.50 → 1.00) and opens on the first other variation; a threat nobody plays (fewer than 30 games wherever it works) only when Stockfish rates it clearly better, its board where players do play it; the failing position reads "Right after 4.c3 it does not work" (it read as a condition). Metric adaptations (no threshold changed): h5 also reads a family's label and counts a sheet without splits as covering every move | d (Italian 0.48, as before) | 0.954 (`r36`) | 0.960 (a–g only 0.958) | yes |

## Result after Phase 2

Run `r14` of 2026-12-06 (commit after round 14), against the baseline. ✓ = passes, ✗ = fails, – = does not apply.

| Opening | Baseline total | a | b | c | d | e | f | Total now |
|---|---|---|---|---|---|---|---|---|
| Italian, Opening map | 0.83 | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 0.53 ✗ | 1.00 ✓ | 1.00 ✓ | 0.92 |
| Italian, Variations | 0.86 | 1.00 ✓ | 0.78 ✓ | 1.00 ✓ | 0.58 ✗ | 1.00 ✓ | 1.00 ✓ | 0.89 |
| Scotch, Opening map | 0.90 | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | – | 1.00 ✓ | 1.00 ✓ | 1.00 |
| Scotch, Variations | 0.95 | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | – | 1.00 ✓ | 1.00 ✓ | 1.00 |
| Maróczy, Opening map | 0.85 | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | – | 1.00 ✓ | 1.00 ✓ | 1.00 |
| Maróczy, Variations by name | 0.94 | 1.00 ✓ | 0.87 ✓ | 1.00 ✓ | – | 1.00 ✓ | 1.00 ✓ | 0.97 |

Mean total **0.887 → 0.965** (a5 added in round 14 counts in the new figure). Every criterion passes in four of the six openings; only **d, "like Jonas's own cards"**, fails, in both Italian openings (threshold 0.6).

Why d stops here: the gap is made of Jonas's own choices, not of rules the explorer can find.

- **!Be3 => Bxe3**: on Lichess 2200–2500 after !Be3 Black plays Bb6 (27%), O-O (24%) and Bxe3 (18%) — no rule of thumb, and Bxe3 is never the most played.
- **Specific line !d4 (after !c3)**: Jonas plays 5...exd4 6.cxd4 Bb4+, but 6.e5 is played more, and no White move after 5...exd4 reaches 10% of all games, so the recorded line stops there (rounds 12 and 13).
- **4.Nc3 lines (!Nd5 => Nxd5, !Na4 => Ba7)** come up in under 15% of the games, and **!Bxe6 => fxe6** only deep in the 4.c3 / 5.d3 lines.

Closing this needs Jonas to choose in the app (his own answer where the explorer has several, or a rarer line he wants), which changes the Opening map's screens: a UI decision, so it is put to him. Rounds 12 and 13 brought nothing; round 14 fixed a defect that a new check (a5) found, without changing d.

**J (Jonas's judgement)** is still open: the page https://claude.ai/artifact/6jD9w3EsNxs5FPWfPQ6fTg shows the ten cards J1–J10 of run `r14` (boards with their arrows, texts, the line step by step) with yes/no buttons and a note per card; the answers are kept in the page's own store (collection `answers`, one document per card) and read back by Claude.

## Result after Phase 3: the Maróczy (2026-12-06)

Run `r17`, the combined pipeline (Opening map + Variations' plan boards), Accelerated Dragon, Maróczy Bind as White (1.e4 c5 2.Nf3 Nc6 3.d4 cxd4 4.Nxd4 g6 5.c4):

| Pipeline | a | b | c | e | f | g | Total |
|---|---|---|---|---|---|---|---|
| Combined (delivered) | 1.00 ✓ | 0.90 ✓ | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 0.97 ✓ | 0.98 |
| Opening map | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 0.96 ✓ | 0.99 |
| Variations by name | 1.00 ✓ | 0.87 ✓ | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | – | 0.97 |

(d has no gold set for the Maróczy.) The combined opening: Summary (Nc3 Be3 Be2 O-O Qd2, !Nxd4 => Qxd4 / Bxd4, threats A–D), "Key plans" (after 9.O-O; the Gurgenidze 8.Qxd4 Bg7: Be3 Qd2 f3 Rc1; the Breyer 9...Ne6 and 9...e5), "Reactions: first move" (!Ng4 => Qxg4, !Qb6 => Nb3, !Bxd4 => Bxd4, !Bxc3 => Qxc3): 3 cards, 9 boards, 18 PGN chapters. Combined is also the only pipeline that passes d in the Italian (0.67).

Known gap (g): after 9...Bd7 (12% of the games) Key plans board 1 says Nc2 h3 f4 b3 while players play Qd2 27%, f3 22%, Rc1 19%: Generate plan only accepts moves within 0.1 pawn of Stockfish's best and the cloud analysis puts Nc2 0.14 above Qd2. A wider margin made the other plans worse (round 16).

Delivered to Jonas as a copy page (PGN for a Lichess study, import text for the app): https://claude.ai/artifact/JsEFu6PgKW3MfcmcjntrNy

Version 2 (2026-12-07, run `r20`, after Jonas's feedback in the app: no obvious reactions, rounds 18–20): same scores (combined a 1.00, b 0.90, c 1.00, e 1.00, f 1.00, g 0.97, total 0.98). Summary: Nc3 Be3 Be2 O-O Qd2 and threat A !Qb6 => Nb3; Key plans 4 boards (hidden reactions !a5 => Rc1, !a6 => a4 on board 1; !Be6 => O-O; !O-O => Qd2; !O-O => Nd5); Reactions: first move 1 board (If !Qb6 => Nb3): 3 cards, 6 boards, 12 PGN chapters. Gone: !Nxd4 => Qxd4 / Bxd4 (Summary and Key plans board 1), !Ng4 => Qxg4, !Bxd4 => Bxd4, !Bxc3 => Qxc3, and !Bb7 => Qd2 (not playable on its board).

Version 3 (2026-12-08, run `r22`, Jonas: reactions from 10%, "any time" reactions): same scores and cards (3 cards, 6 boards, 12 PGN chapters); Key plans board 1 loses !a6 => a4 (6% of the lines), the other hidden reactions (!a5 => Rc1, !Be6 => O-O, !O-O => Qd2, !O-O => Nd5) stay because Stockfish does not find their answer about best at the other moments the opponent's move comes up.

Version 4 (2026-12-08, run `r25`, Jonas: rules of thumb with Stockfish on their own card, plan boards from 10%, the import's start position): combined a 1.00, b 0.97, c 1.00, e 1.00, f 1.00, g 0.99, total 0.99. Summary: Nc3 Be3 Be2 O-O Qd2 and threat A !a5 => Ndb5; Key plans 2 boards (21% and 14% of the games; the 5% and 3% boards are gone); Rules of thumb 6 boards (!a5 => Ndb5, !Ng4 => Bxg4, !b6 => Qd5, !Rc8 => b3, !Re8 => Rac1, !Nd7 => Bxg7); Reactions: first move is gone (!Qb6 => Nb3 was a popularity rule and Stockfish does not confirm it): 3 cards, 9 boards, 13 PGN chapters. The import text has `"start": "e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6 c4"`.


## Result: the Scotch with 4...Nf6 as Black (2026-12-09)

Jonas: "the same for the anti-Scotch as Black with the Berlin". His Black repertoire answers the Spanish with the Berlin (3...Nf6) and all his own Scotch openings start after 4...Nf6, so the opening starts there: 1.e4 e5 2.Nf3 Nc6 3.d4 exd4 4.Nxd4 Nf6. Run `r28`, combined pipeline (`scotch-nf6-combo`):

| Pipeline | a | b | c | e | f | g | Total |
|---|---|---|---|---|---|---|---|
| Combined (delivered) | 1.00 ✓ | 0.86 ✓ | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 0.97 ✓ | 0.97 |

(d has no gold set for the Scotch.) The opening: Summary (light d5; dark pairs !Nxc6 => bxc6 and !Nc3 => Bb4, each linked to its Specific line; threat A !Nd2 => Bc5); Key plans 3 boards (the Mieses after 9.b3, 18%: g6, O-O-O, Bg7, d6, hidden reaction !Ba3 => f6; the Four Knights after 9.O-O, 22%: c6, Be6, O-O, Re8; after 8.O-O Be7, 10%: O-O, Rb8, h6, hidden reactions !Nc3 => Be6, !b3 => Bb7), the first two starting where their Specific line ends; Specific line: 5.Nxc6 (6.e5 Qe7 7.Qe2 Nd5 8.c4 Ba6 9.b3, and 6.Bd3 d5); Specific line: 5.Nc3 (Bb4, 6.Nxc6 bxc6 7.Bd3 d5 8.exd5 cxd5 9.O-O); Rules of thumb 8 boards (!Nc3 => Bb4, !Bg5 => Qb4+, !Qf3 => Be6, !Nd2 => Bc5, !h3 => c5, !Bf4 => Bd6, !Nf3 => Qb4+, !Bd2 => O-O): 5 cards, 14 boards, 18 PGN chapters. The import text has `"start": "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6"`.

Known gaps: b1 (O-O red on Key plans board 2, green on board 3: each board's colours follow its own move order); g: after 5.Nc3 Bb4 6.Nxc6 bxc6 7.Bd3 d5 8.exd5 cxd5 9.O-O O-O 10.h3 (6%) players choose c6 (57%), the opening says c5 (the rule !h3 => c5, about Stockfish's best but rarely played); after 7.Qe2 Nd5 8.h4 a5 9.c4 (5%) nothing.

Delivered to Jonas as a copy page (PGN for a Lichess study, import text for the app): https://claude.ai/artifact/SLKdVVFnmjU1dbjeZ1D6cZ

### Update after Jonas's feedback (2026-12-12, run `r30`)

| Pipeline | a | b | c | e | f | g | Total |
|---|---|---|---|---|---|---|---|
| Combined (delivered) | 1.00 ✓ | 0.87 ✓ | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 0.99 ✓ | 0.98 |

What changed on the cards: the Summary has no light arrows (Black's next move depends on White's: ...bxc6 or ...Bb4), only dark green !Nxc6, bxc6 1, d5 2 and dark orange !Nc3, Bb4 1, d5 2, each linked to its Specific line, and no threat (!Nd2 threatens nothing). Rules of thumb, 8 boards, each the position before White's move with that move and the answer in dark green and "where the answer comes at that point, it comes right after !X in N% of the games": !Nc3 => Bb4 (99%), !Bg5 => Qb4+ (57%), !Qf3 => Re8 (59%), !Nd2 => Bc5 (7 times as often as after White's other moves), !h3 => c5 (60%), !Bf4 => Bd6 (73%), !Nf3 => Qb4+ (97%), !Bd2 => O-O (98%). Key plans and the Specific lines are unchanged: 5 cards, 14 boards, 17 PGN chapters. In the app the board editor now shows the link icon on an arrow's note badge, and every board in the editor and in Study has "Moves from the start".

Known gaps: b1 as before (O-O red on Key plans board 2, green on board 3); g: after 7.Qe2 Nd5 8.h4 a5 9.c4 (5%) players choose Ba6 (70%) or Nb6 (25%), the opening says nothing.

### Rules of thumb along the lines (2026-12-17, run `r35`)

| Pipeline | a | b | c | d | e | f | g | Total |
|---|---|---|---|---|---|---|---|---|
| Combined (delivered) | 1.00 ✓ | 0.90 ✓ | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 0.98 ✓ | 0.982 |

Jonas's own rules (criterion d4, all 8 parts found): !Nc3 => Bb4 (Summary pair), !e5 => Qe7, !Qe2 => Nd5 and !c4 => Ba6 as steps 1–3 with a why that names exf6 and d5, !Nxc6 => bxc6 with the dxc6 note, and the f8-bishop's routes to g7 and e7. New card "Rules of thumb: step by step", 5 boards: step 1 !e5 => Qe7 ("!e5 attacks the knight on f6; Qe7 pins the pawn on e5, so exf6 is not possible"; after !Bd3 instead most players play d5, 75%), step 2 !Qe2 => Nd5 ("!Qe2 threatens exf6 (the knight on f6); Nd5 moves the knight away"; after !f4 instead d6 60%), step 3 !c4 => Ba6 ("after Ba6, cxd5 runs into Bxe2"; after !Nd2 instead g6 44%), the exception !e5 => Ng4 after ...d5, and step 1 !Bd3 => d5 ("The same after 5.Nxc6 bxc6 6.Bd3"). Rules of thumb keeps the three Stockfish rules (!Bg5 => Qb4+, !Bd2 => O-O, !Nd2 => Bc5). The Summary text has "Taking back: bxc6, not dxc6 (3% of the players): after dxc6, !Qxd8+ trades the queens and only your king can take back, so you can no longer castle.", also as the note on the bxc6 arrow. 6 cards, 14 boards.

Known gaps: !O-O => Be7 (Jonas's "e7 without !Nc3") is not a rule: Be7 is also played after !Bg5 and !Qe2+, so it comes only 1.86 times as often after !O-O (the bar is 2); the f8-bishop's route to e7 on the Summary covers it. Jonas's condition for dxc6 ("when the queen can't take my queen with a rook taking back") is shown for this position only, not as a general rule.

Delivered: the same copy page, version 5: https://claude.ai/artifact/SLKdVVFnmjU1dbjeZ1D6cZ

### Five White openings, levels 1 and 2 (2026-12-23, run `w6`)

Jonas: per colour one dashed move of theirs and one arrow of your piece, the rest in the row's note and on a tap; a legend colour shows only that variation; then five White openings with "Levels 1 and 2", run by the code only. New test cases (pipeline `openingMap`, `upTo: '2'`): `vienna-gambit-l2` (1.e4 e5 2.Nc3 Nf6 3.f4), `vienna-l2` (1.e4 e5 2.Nc3), `tarrasch-l2` (1.e4 e6 2.d4 d5 3.Nd2), `scandi-l2` (1.e4 d5 2.exd5), `maroczy-l2` (the Accelerated Dragon Maróczy, 5.c4). Their live explorer answers took about 17 minutes per opening (recorded in the snapshot; later runs one minute).

Eval changes: h3–h5 are not measured for a Levels 1 and 2 opening (no level 3 and 4 cards); new h7: on the Summary every arrow starts where the piece stands in that colour (its square, a duplicate of the most played variation or of the same colour, a ring or the end of another arrow of that colour) and each colour's first arrow comes with the opponent's move or a label. Coverage (g) reads the duplicates (`ghostAdvice` in `coverage.ts`): it found Vienna Gambit 0.72 → 0.85 and the Italian 0.94 → 0.98, both from duplicates the old reading missed.

Rounds:
- `w1`/`w1b` (first output): Tarrasch h7 0.86, the Open System's Bxc6+ and Bxd7+ started on b5 while that colour's bishop went to c4 → a rule's piece first gets its way there along the rule's own line, labelled after the opponent's move before it ("Bb5 !Nc6 after !c5").
- Vienna Game g 0.72: 2...Nf6 47% and 2...Nc6 41%, and only the first had an In order card → `CLOSE_SECOND` 0.75: a variation played at least 3/4 as often as the most played one gets its own level 2 card "In order: Max Lange Defense" (and no level 4 drill); g 0.88.
- `w3`: that change also left the old "Summary" card in (two Summary cards, parse failed on 12 openings) → fixed (`w4`, mean 0.969).
- Web test of the five Summaries: the Maróczy queen had a duplicate on its own square d1 (an exception after !Ng4 Qxg4 !Nxd4 read from d1) → exceptions follow the piece along their own line (Qd1 is the arrow g4 → d1).

Results `w6` (compare `w6b`, same code); all five pass every criterion:

| Opening | g | h | Total |
|---|---|---|---|
| Vienna Gambit | 0.85 ✓ | 1.00 ✓ | 0.98 |
| Vienna Game | 0.88 ✓ | 1.00 ✓ | 0.98 |
| Anti French: Tarrasch | 0.81 ✓ | 1.00 ✓ | 0.97 |
| Anti Scandinavian | 0.86 ✓ | 1.00 ✓ | 0.98 |
| Anti Sicilian: Maróczy | 1.00 ✓ | 1.00 ✓ | 1.00 |

Mean of all 16 test openings 0.969 (was 0.961 at `n12`); a, b, c, e and f are 1.00 for all five. Known gaps: pawn moves of a variation without an In order card are not on the Summary (Vienna Gambit after !f5: d3; Tarrasch after !c5 Ngf3 Nc6: exd5); the Vienna Game's Falkbeer line goes 3.f4 (the shared rule's pick), so it overlaps the Vienna Gambit.

### Variations from 10% (2026-12-26, run `t1`)

Jonas: "zet de varianten op 10%". The scan's opponent moves (`DEFAULT_MAP_OPTIONS.minShare`) and a group's share of all games (`MIN_GROUP`, so a position is split from 20%) went from 15% to 10%; the cards already used 10%. The scan stays at 260 positions: all five White openings reach that cap (the Tarrasch did at 15% too), and 600 positions gave the same variations for the Tarrasch and the Vienna Gambit.

New variations: Vienna Gambit 3...d6 (13%), Vienna Game 3...Bc5 (12%), Tarrasch 3...c5 now splits into the Chistyakov Defense 4...Qxd5 (14%) and the Open System 4...exd5 (11%, before a branch card "Open System, !exd5"). The Scandinavian's Portuguese Gambit 3...Bg4 (13%) appears on the Summary but gets no In order card: it attacks the queen and changes one of your moves, so it stays a reaction (level 3a). Results `t1` (compare `t1b`): all five pass, mean 0.997 (was 0.994); every import file passes `parseOpeningImport`. The rules page (artifact "Regels van level 2", source `docs/level2-regels.html`) was updated.

### Played from the split (2026-12-25, run `s5`)

Jonas chose option B ("Naspelen vanaf de splitsing"): every other variation with at least 10% of the games gets a level 2 "In order" card played from the opening's start, compared with the most played variation (`board.compare`): your moves that are the same there play themselves, after each other one a small board shows where that piece goes in the most played variation and why it goes elsewhere here. New criterion h9 (a must, see Criteria). Baseline = the previous code on the same snapshot (`base5`): mean 0.974, Vienna Gambit h9 0.00 (5...Nc6 and Bardeleben had no card). Fixes along the way: a piece's second move was compared with its first one in the main line (Qxe4 against 5.Qf3), the why repeated the move ("Bb5 pins …"), g3 against Qh4+ now "blocks the check and attacks the queen on h4", a branch whose move starts another variation is named after that variation ("Modern Variation, !Nxd5", not "Mieses-Kotrč, !Nf6"). Result `s5` (compare `s5b`): all five pass, h9 1.00, f 1.00, mean 0.994; g rose with the new cards (Tarrasch 0.81 → 0.97, Vienna Gambit 0.85 → 0.93, Scandinavian 0.86 → 0.98, Vienna Game 0.88 → 0.90). New cards: Tarrasch Open System, 3...dxe4, Open System !exd5; Vienna Game Max Lange, Falkbeer !Nxc3, Max Lange !Bc5; Vienna Gambit 5...Nc6, Bardeleben; Scandinavian Modern, Modern !Nxd5, Mieses-Kotrč !Qd6; Maróczy none (no other variation with 10%). Known gap: the scan follows an opponent move only from 15% of the games at its position (`minShare`), so a variation of 10–15% there (Vienna Gambit 3...d6, 13%) is not scanned and gets no card.

### When each duplicate is played (2026-12-24, run `w12`)

Jonas, on the Tarrasch Summary: "there is no difference between the conditions for Bd3 and Bc4" — Bd3 (green) and Bc4 (orange) had no chip, so only the colour told them apart, and the legend named the variations, not their moves. The eval passed it because h7 counted a variation's own move as "says when" and nothing checked the chips on the board.

New criterion h8 (a must: below 1.00 fails h): on the Summary of an opening with variations every duplicate of a piece with more than one, and every duplicate outside the most played variation, shows when it is played (the text under it, `ghostChips`), and a piece's duplicates never show the same text. h7 no longer counts a variation's own move as saying when.

Rounds:
- `w6` scored again with h8: Vienna Gambit 0.67, Vienna Game 0.40, Tarrasch 0.78, Scandinavian 0.83 (Bd3, Be2, Bf4, Bg2 said nothing; Ne2 and Nf3 both "after !Nc6"; Bb5 and Bc4 both "!Nc6").
- `w8`: the most played variation's duplicates say its move ("after !Nf6"); two duplicates of a piece with the same label in one variation get the opponent's move right before them → wrong reasons when checked against the lines: Tarrasch Bc4 "!cxd4" (the difference with Bb5 is 4...Qxd5 vs 4...exd5), Bf4 "!O-O" (it answers ...Bd6), Vienna Be2 and Bb5 both "!Nc6 after !Nf6".
- `w9`: the deciding move is the latest opponent's move whose piece the duplicate hits from its new square (Bc4 the queen of !Qxd5, Bf4 the bishop of !Bd6, Bb5 the knight of !Nc6), else where its line leaves the nearest other duplicate's line (Scandinavian Bg2 after !Bg4), else the move right before it; a label whose move is also played in another duplicate's line is replaced too (Scandinavian Bc4 "!Nf6" → "!c6").
- Web test: chips of neighbouring squares overlapped and "after !Nf6" stood under almost every green piece → the chip shows the deciding move only, with "after !X" only where two duplicates of a piece would read the same; the legend names each variation's move ("Closed Variation · !Nf6 (37%)", new optional `san`).

Results `w12` (compare `w12b`): every opening h8 1.00 (the Maróczy cases have no variations: not measured), all other scores unchanged, mean 0.969. Every chip of the five White openings checked against its line: Tarrasch Bd3 after !Nf6, Bc4 !Qxd5, Bb5 !Nc6, Bd2 !Bb4+, Bf4 !Bd6, Ne2 !Nc6, Qe2 !Qc7; Vienna Game Bb5 !Nc6 after !Nf6, Bc4 !Nc6, Be2 !f5, Nf3 !Bc5, Ne2 !Bb4; Scandinavian Bb5 !Nc6, Bc4 !c6, Bg2 !Bg4; Vienna Gambit Bd3 after !Nxc3, Bb5 !Nc6, Be2 after !f5.

### Levels 1 and 2 from the app (2026-12-22, run `n12`)

Jonas: "a new opening, its moves, then an option to make levels 1 and 2". New opening → "Levels 1 and 2 (Lichess)" is the Opening map with `upTo: '2'`: the same level 1 and 2 cards (Scotch 4...Nf6 in the eval with `EVAL_UP_TO=2`: identical to the full run, 24 s instead of 46 s; in the web test build with the live explorer the same Summary with the ring on g4). Your threats (3b) and the other variations (4) are skipped; the Specific lines and rules of thumb are still worked out because the Summary's arrows come from them.

### A ring where a piece stays (2026-12-22, run `n10`)

Jonas on the phone: "still a mess; I only need to know where the knight goes, not the rest of my moves; for green Nd5 and Nb6 are enough". A piece now shows only its own moves. When the most played answer to an attack does not move it, it gets a ring on its square in that variation's colour, with the attack dashed and one list row ("Ng4 · !h3 after !Bf4 · Stays: g5, h5, then h4"); only in the other variations, never in the most played one. Scotch 4...Nf6, the knight: green Nd5 (!Qe2), Nb6 (!Qf2, !Qe4); blue Ng4 (!e5), Nxe5 (!h3) and the ring on g4 (!h3 after !Bf4). !f4 (3% after 7...Ng4; then Bc5 88%, and after !h3 Qh4+ 60% or Nf2 39%) stays out: under the 10% bar, Jonas agreed. Then (Jonas: "that it stays is not clear") the knight itself is drawn see-through in the ring with a lock badge, the label says "!h3 after !Bf4: stays", the legend "stays put", the list "Ng4 stays · g5 and h5 keep it, then h4" (run `n11`).

### Numbers per colour, how a piece is kept (2026-12-22, run `n9`)

Mean of all generated openings 0.961 (`n8`: 0.961), a and h 1.00 everywhere. Jonas on the phone: number the threats from 1 within each colour (green 1, 2 and blue 1, 2, not 1, 3 and 2, 4); "what do I do after !Bf4, which defends e5, and then !h3, when Nxe5 is not possible?"; the two answers to !Nb3 get their labels on the board; labels in English. Now: numbers per colour (only in a colour with two or more threats), two answers to one move share its number and show their labels ("!Nb3", "!Nb3 after !exd5"); when the most played answer to an attack does not move the piece, the piece's list gets your pawn moves on the way that defend it or attack an opponent's piece and that answer. Scotch 4...Nf6, the knight on g4 in 6.Bd3 (blue): after !h3 Nxe5 (69%), but after !Bf4 g5 (50%), after !Bg3 h5 (99%) and then !h3 h4 (99%, "!h3 after !Bf4"); the knight stays. The context of a second answer is the opponent's capture after the two lines part, else their first move there. Taking back the piece that took (bxc6 after !Nxc6 on Bb4) is no answer. "na" became "after" in every label.

### One colour per variation (2026-12-21, run `n8`)

Mean of all generated openings 0.961 (`n7`: 0.961), every criterion as before, a and h 1.00 everywhere. Jonas: "as little text as possible": the labels under the duplicates go, every other variation gets one colour (orange, blue, red, purple, pink, most played first) for its opponent's move (a dashed arrow) and your pieces in it; green stays the most played variation. A variation is a Summary-sheet family or an opponent's move outside them that a rule answers (6.Nd2, its share from the explorer). An answer to a direct threat draws that move dashed when the piece is tapped, numbered when there are several. A piece that only moves after the line's end becomes a green duplicate (Rae8: the a8 rook leaves its square), and a red piece's own next move needs a position with at least 500 games (Rb4 after Rb8, 293 games, is gone). Scotch 4...Nf6: 5.Nc3 orange (30%: Bb4), 6.Bd3 blue (19%: Be7, Rb8, Ng4, then !h3 Nxe5), 6.Nd2 red (2%: Bc5, then !Nb3 Bb6 or Bd6). Metric h2: a green "Later" duplicate is beyond the In order line and not counted; another variation's duplicate counts with its colour (a metric adaptation, no threshold changed).

### Red only after a direct threat (2026-12-21, run `n7`)

Mean of all generated openings 0.961 (`n6`: 0.961), every criterion as before. Jonas on the phone: red and orange arrows together were unclear (Bc5: Bb6 red after !Nb3, Bd6 orange), and Rb8 "!Bh4 na !Bd3" has little to do with !Bh4. Now an arrow is red only when the opponent's move right before yours is a direct threat (a check, or a new capture that wins material, `threatsMade`); otherwise orange with the variation it belongs to ("na !Bd3"). A second, other answer to the same attack gets the opponent's move before it ("!Nb3 na !exd5" → Bd6, "!Nb3" → Bb6), and your move right after an attack on the piece in the followed line counts as an answer (Bd6 was "later"). Scotch 4...Nf6: Rb8 and Be7 "na !Bd3", Bb4 "!Nc3", Bc5 "!Nd2"; red: Nd5 !Qe2, Ng4 !e5 na !Bd3, Nb6 !Qf2, !Qe4, Nxe5 !h3, Qb4+ !Bg5, Qb6 !c3, Bb6 / Bd6 after !Nb3. In Study, labels that would cover each other move apart, and every duplicate with arrows has its badge (`c44b646`).

### What a red piece does next (2026-12-21, run `n6`)

Mean of all generated openings 0.961 (`n4`: 0.961), every criterion as before. Jonas: "Bb5 and then !a6: from the Summary I don't know what to do." From each red duplicate or red arrow the generator now follows the explorer: an opponent's move (≥ 10% of the games) that attacks that piece, and the most played answer that moves it, as a red arrow with that move; the piece's own next move as an orange one. Scotch 4...Nf6: Qb4+, then !c3: Qb6; Ng4, then !h3: Nxe5; Bc5, then !Nb3: Bb6. Also fixed: a rule's path now includes the opponent's move (the rule boards show the position before it), notes are cut at 40 characters (`n5`: "Later: 73% of the players play Nb6 here" was 41), and in Study a tap on a piece selects that piece, not the chosen piece whose arrow ends there.

### Where your pieces go, option B (2026-12-20, run `n4`)

| Pipeline | a | b | c | d | e | f | g | h | Total |
|---|---|---|---|---|---|---|---|---|---|
| Combined (delivered) | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 0.98 ✓ | 1.00 ✓ | 1.00 |

Mean of all generated openings 0.961 (`n2`: 0.960). Jonas (option B, "Je mag bouwen"): level 2 starts with "Summary: where your pieces go", the opening's start with duplicates of your pieces (`board.ghosts`): green where a piece goes first in the most played variation (the piece itself then leaves its square), red where it goes in another variation, an exception or after a rule's move, with the opponent's move under it ("!Nc3", "!e5 na !Bd3"); a tap on a piece shows its arrows (red after their move, orange later) and its list. No pawn duplicates. Metric: h2 also checks this card (a green duplicate's square is reached by the In order line, a red one has a label): 1.00 everywhere; the card is not counted in the Summary-arrow criteria (it has no arrows). Run `n3` found two problems, fixed in `n4`: the Italian's c5 bishop got 10 arrows (the import allows 8; now at most 8 duplicates and 8 arrows a piece, the first ones win) and the Italian went to 25 boards (budget 24; with levels the last rule board of the least played line is now left out). Scotch 4...Nf6: 8 cards, 19 boards. Its Summary: Nf6 to d5 (!Qe2), g4 (!e5 na !Bd3) and from d5 to b6 (!Qf2, !Qe4); Ba6 green; the f8 bishop Bg7 green, Be7 (!Bd3), Bb4 (!Nc3), Bc5 (!Nd2), later Bxe5; Qe7 green, then Qb4+ (!Bg5); castling green (king and rook); Rb8 (!Bh4 na !Bd3), later Rae8.

### Level 2 as one card with a preview (2026-12-20, run `n2`)

| Pipeline | a | b | c | d | e | f | g | h | Total |
|---|---|---|---|---|---|---|---|---|---|
| Combined (delivered) | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 0.98 ✓ | 1.00 ✓ | 1.00 |

Mean of all generated openings 0.960 (`m7`: 0.957). Jonas (option E): level 2 is one card, "In order: Mieses Variation", which you play yourself; its steps (bxc6, Qe7, Nd5, Ba6, g6, Bg7, O-O, with the taking-back note) are its preview (`board.sheet` on the Reactions board): the Preview button at the top right of Study shows them one by one, Hint on a move that is a step shows that step and its arrow (a slip, like Show solution). No Setup card and no arrows on the start position. Scotch 4...Nf6: 7 cards, 18 boards.

Metrics: h2 reads the preview (one family, the line plays every step), d4 and g read its steps like the setup board's arrows (Jonas's rules 8 of 8; Italian g 0.86 → 0.94, Maróczy back to 0.99), b5 skips the opponent's arrows on level 4 setup boards (they say which variation it is).

Known gaps: Scotch g: after 5.Nc3 Bb4 … 11.h3 (6%) players choose c6 (57%), after 7.Bd3 d5 8.e5 Ng4 9.O-O (3%) Bc5 (71%), the opening says nothing there; the Italian's d 0.42 (its Summary slot is gone at Jonas's request).

### Setup boards and merged rules (2026-12-19, run `m7`)

| Pipeline | a | b | c | d | e | f | g | h | Total |
|---|---|---|---|---|---|---|---|---|---|
| Combined (delivered) | 1.00 ✓ | 0.98 ✓ | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 0.98 ✓ | 1.00 ✓ | 0.99 |

Mean of all generated openings 0.957 (`l6`: 0.960). After Jonas's feedback on the levels opening: level 2 is a "Setup: <variation>" board (one numbered green arrow per piece, from where it stands to where it ends up, drawn by you), level 4 a board per other variation (the opponent's moves that make it that variation, then your pieces, all dark green so they show at once), the opening Summary is gone. Scotch 4...Nf6, 8 cards, 19 boards: 1 The moves; 2 Setup: Mieses Variation (bxc6, Qe7, Nd5, Ba6, g6, Bg7, O-O, with the taking-back note) and In order: Mieses Variation; 3a Specific line: 5.Nxc6 and Rules of thumb (8 boards: !e5 => Qe7, !Qe2 => Nd5, !c4 => Ba6, !Bg5 => Qb4+, !Bh4 => Rb8, !e5 => Ng4, !Nd2 => Bc5, and the merged rule "If the queen leaves e2 and d3 => Nb6" with the pin line Ba6–c4–e2 as a purple band, e2 and d3 framed green, the queen's other squares as orange dots); 3b Your threats; 4 Other variations (6.Bd3 19%, 5.Nc3 30%) and In order: other variations.

Decisions: two rules with the same answer for the same piece's moves are merged into one; when the opponent's piece keeps a pin only on some squares, the rule names those squares. Stockfish checks every move of that piece played in at least 30 games and 2% of them: a move is an exception when the answer is more than 0.3 pawn worse than the best there (after !Qf2 Nb6 is 0.2 worse than Nf6, which is not "clearly better", so no exception). "In order" for a variation is only made when no line card covers its whole main line. Metrics: a, h2, h5, d2 and d4 read the setup boards (their arrows are named by the piece's last move, f8-g7 = Bg7).

Known gaps: the Italian's d 0.44 (`l6` 0.48): d3 lost its Summary slot (the Summary is gone at Jonas's request); its Opening map has 25 boards (e 0.99, the bar is 24). Scotch g: after 7.Bd3 d5 8.e5 Ng4 9.O-O (3%) players choose Bc5 (71%), the opening says nothing.

### Levels (2026-12-19, run `l6`)

| Pipeline | a | b | c | d | e | f | g | h | Total |
|---|---|---|---|---|---|---|---|---|---|
| Combined (delivered) | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 0.96 ✓ | 1.00 ✓ | 0.99 |

Scotch 4...Nf6 with levels, 9 cards: 1 The moves (1.e4 e5 2.Nf3 Nc6 3.d4 exd4 4.Nxd4 Nf6); 2 Summary: Mieses Variation (41% of the games, 7 steps: !Nxc6 => bxc6, !e5 => Qe7, !Qe2 => Nd5, !c4 => Ba6, g6, Bg7, O-O; bxc6 with its taking-back note) and In order: Mieses Variation; 3a Specific line: 5.Nxc6 (followed to 8.c4 and 8.O-O, where two or three moves are about as good), Rules of thumb (8 + 1 boards: the steps !e5 => Qe7, !Qe2 => Nd5, !c4 => Ba6 with their threats, !Bg5 => Qb4+, !Bh4 => Rb8, !e5 => Ng4 after ...d5, !Nd2 => Bc5, and the Mieses exceptions !Qf2 and !Qe4 => Nb6); 3b Your threats (Bb4 after !Nc3, h6 once you have played c6, Qb4+ after !Nf3); 4 Other variations (6.Bd3 19%: Be7 instead of Bg7; 5.Nc3 30%: Bb4 instead of Bg7; the Mieses quiet reply !h4 => a5) and In order: other variations. 5.Nc3 has no Specific line any more: Bb4 is not clearly the best there (Bc5 −0.2, Nxe4 −0.1). Jonas's rules: 8 of 8.

Known gaps: the Italian's d stays 0.48 (its plan moves Bxd4, Ba5, Bb6, Na5, Ne7 are on the level 4 sheet, which d2 does not read); the Maróczy's b3 0.67.

### Summary sheet, design B2 (2026-12-18, run `r36`)

| Pipeline | a | b | c | d | e | f | g | Total |
|---|---|---|---|---|---|---|---|---|
| Combined (delivered) | 1.00 ✓ | 0.90 ✓ | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 0.97 ✓ | 0.981 |

The Summary board now carries the sheet (shown in Study instead of drawing its arrows; the arrows stay for the editor). Scotch 4...Nf6: three families, Mieses Variation (41% of the games, 7 steps: bxc6, Qe7, Nd5, Ba6, g6, Bg7, O-O; exceptions !h4 a5 then the same order, !Bg5 Qb4+ at any time, !Qe4 Nb6, !Qf2 Nb6), 5.Nc3 (30%, 7 steps from If !Nc3 → Bb4, 1 exception) and 6.Bd3 (19%, 6 steps, 3 exceptions); 11 pieces under Per piece. bxc6 carries the taking-back note (not dxc6: !Qxd8+). Jonas's rules: 8 of 8 (d4), the f8-bishop's routes now read from the sheet.

Known gaps: g reads the cards, not the sheet (see round 36); after 7.Bd3 d5 8.e5 Ng4 9.O-O (3%) players choose Bc5 (71%), the opening says nothing.

### Design 5 (2026-12-17, run `r33`)

Same scores as `r32` (a–g unchanged; the new fields pass the app's own import check). New on the cards: the Summary shows where each of your pieces goes, from the scan (`pieceRoutes`): ...Bb4 after !Nc3 (pins the knight on c3, 44% of the bishop's lines), ...Bg7 after !c4 (29%), ...Be7 after !exd5 (14%); ...Qe7 after !e5 (66%); ...Nd5 after !Qe2 (64%); ...Ba6 after !Qe2 and !c4 (60%); ...O-O (54%); bxc6 after !Nxc6 (100%), d5 after !Bd3 (68%), g6 after !Qe2 and !b3 (53%). The three Rules of thumb boards ask the rule first and then show why and a counterexample: !Nd2 => Bc5 is an exception (the f8-bishop's routes are b4, g7 and e7; after !e5 instead most players play Qe7, 82%), !Bg5 => Qb4+ (step 1, the threat on the queen marked), !Bd2 => O-O (step 2).

Count of the design-5 parts in `r33` (`pieces` = pieces with routes):

| Opening | pieces | routes | with a move as condition | rule boards | with why | with marks | with counterexample |
|---|---|---|---|---|---|---|---|
| Italian (Black), Map + plans | 9 | 14 | 14 | 4 | 4 | 2 | 4 |
| Scotch (Black), Map + plans | 8 | 9 | 8 | 5 | 5 | 3 | 5 |
| Scotch 4...Nf6 (Black), Map + plans | 8 | 10 | 10 | 3 | 3 | 1 | 3 |
| Maróczy (White), Map + plans | 5 | 7 | 7 | 3 | 2 | 1 | 2 |

Known gaps: the rule finder itself is unchanged, so the hand-checked rules of the design-5 preview (!Qe2 => Nd5, !c4 => Ba6, !Qf2 => Nb6, the dxc6 exception) appear as routes on the Summary, not as rule boards; a rule's "why" is sometimes only "develops the bishop".

Delivered then as version 4 of the copy page.

### Update after Jonas's second feedback (2026-12-12, run `r32`)

| Pipeline | a | b | c | e | f | g | Total |
|---|---|---|---|---|---|---|---|
| Combined (delivered) | 1.00 ✓ | 0.89 ✓ | 1.00 ✓ | 1.00 ✓ | 1.00 ✓ | 0.96 ✓ | 0.975 |

What changed on the cards: the Summary has only !Nxc6 bxc6 (dark green) and !Nc3 Bb4 (dark orange), each linked to its Specific line; the numbered d5 is gone (after ...Bb4 it only comes after 6.Nxc6 bxc6 7.Bd3, after ...bxc6 only after 6.Bd3, 28%), and 6.Bd3 d5 is a variation on the Specific line 5.Nxc6 ("Key reactions: !Bd3 => d5"). Key plans has no hidden reactions any more: !Ba3 => f6 (hung the queen on that board), !Nc3 => Be6 and !b3 => Bb7 (about as good as the plan move there) all fail Stockfish's check. Rules of thumb, 3 boards: !Bg5 => Qb4+ (players choose between Qe6 40% and Qb4+ 37%), !Nd2 => Bc5 (d5 55%, Bc5 33%; 7 times as often after !Nd2), !Bd2 => O-O (Nxe5 40%, O-O 21%); !Qf3 => Re8 (3% of the players) and the Summary's own !Nc3 => Bb4 are gone. 9 boards in all.

Known gaps: b1 (O-O red on Key plans board 2, green on board 3); g: after 7.Qe2 Nd5 8.c4 Ba6 9.Nd2 (7%) players choose g6 (59%), and after 8.h4 a5 9.c4 (5%) Ba6 (70%), the opening says nothing. The copy page above has this version.
