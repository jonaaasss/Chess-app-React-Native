# Goal and evaluation of generated openings

Read this before changing the code that generates openings (`src/openingMap.ts`, `src/openingBuilder.ts`, `src/planGenerator.ts`, `src/planMaker.ts`, `src/variationMap.ts`, `src/nameDeviations.ts`, `src/ownMove.ts`). Agreed with Jonas on 2026-12-05; **never lower a criterion or a threshold without asking him**.

## Goal

From a start position (or a few opening names) the app makes, without help, an opening Jonas can study right away: the same kind of cards he makes by hand, with only his own plan on plan boards, every move and answer backed by enough Lichess games, and the source on every card. The same input always gives the same cards. Measured by the criteria below on a fixed test set: every criterion passes its threshold.

## Criteria

Score per criterion 0–1 (the mean of its parts; a part that doesn't apply is left out). Total = mean of the criteria that apply.

| # | Criterion | How it is measured (`scripts/eval/metrics.ts`) | Threshold | Source |
|---|---|---|---|---|
| a | Technically correct | a1 the opening as import JSON passes `parseOpeningImport` (format, limits, legal moves, arrow rules); a2 your light arrows can be played one after the other in colour order (free path, pawn rules); a3 the light colours used are green, orange, red, blue without skipping one (not on first-move boards); a4 "Reactions: first move" never has two boards with the same trigger and answer | a1 = 1, a2 ≥ 0.95, a3 ≥ 0.9, a4 = 1 | IMPORT_REGELS: format, limits, "Color order … Don't skip a color", "never two boards with the same answer" |
| b | Content rules | b1 on the boards of one card the same move of yours keeps one colour (consistency); b2 every plan board shows the plan with ≥ 2 arrows of yours; b3 board texts explain (a line with ≥ 3 ordinary words, not only moves, counts or the source; first-move boards keep their "If !X => Y"); b4 every move in the summary's Reply rows is on a card (summary = cards); b5 Key-like plan boards hold only your own moves (hidden reaction pairs allowed); b6 every single answer (first-move and "No …" boards, hidden reaction pairs) is played in ≥ 30 games of the explorer; b7 Reactions lines have ≤ 2 levels of variations; b8 no "do not / never" in texts | mean ≥ 0.75 | IMPORT_REGELS: Consistency first, general plans, "A Key board shows the whole plan with several arrows", Descriptions explain, summary must match, Key cards only own plan (+ exception 2026-12-05), Never turn one game into a rule, Reactions ≤ 2 levels |
| c | Faithful to the source | c1 every card has a "Source:" line; c2 every source names Lichess | 1 | LICHESS_BRONNEN (Jonas 2026-12-05: source on every card; Lichess 2200–2500; Stockfish only as referee) |
| d | Like Jonas's own cards | Italian only: d1 share of the reactions of his "Reactions: first move" (!X => Y) found anywhere in the generated texts; d2 F1 of the plan moves (his summary's Reply rows against your plan moves; a move counts as right when it is anywhere on his cards); d3 (Opening map) share of his card kinds present: Summary, Specific line !b4, Specific line !d4, Reactions: first move, Reaction !Bg5, Reaction !Nd5 | mean ≥ 0.6 | Gold set below |
| e | Usable in Study | at most 10 cards, at most 24 boards, ≥ 90% of the boards with at most 10 visible arrows (Summary 16) | all three | Jonas's Italian (6 cards, 11 boards, Summary 24 arrows of which 13 threats) |
| f | Repeatable | the same input generated twice (in two processes, the second only from the recording) gives exactly the same cards | 1 | prompt of 2026-12-05 |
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

**Gold set**: Jonas's opening "Italian" (Black repertoire) from his shared data (`scripts/eval/gold/italian.json`, made with `run.sh gold`): Summary (24 arrows, threats A–D, own threat A), Specific line !b4 (Evans), Specific line !d4 (after !c3), Reactions: first move (6 boards), Reaction: !Bg5, Reaction: !Nd5. His own score (as a check of the criteria) is in the baseline table.

## Running it

```bash
bash scripts/eval/run.sh generate --out web-build/eval-runs/<name>          # records missing Lichess/Stockfish answers
bash scripts/eval/run.sh generate --strict --out web-build/eval-runs/<name>2 # only from the recording
bash scripts/eval/run.sh score --run web-build/eval-runs/<name> --compare web-build/eval-runs/<name>2
```

`score` writes `report.md` and `scores.json` in the run folder; each opening is also written as import JSON (`<id>.import.json`) that the app can import (Add opening → Import PGN). The recording is not in git: a new session records it again (the Lichess token comes from the environment's proxy).

## Baseline

(filled in by the first run)

## For Jonas to judge

(filled in by the first run)

## Log

| Round | Change | Weakest criterion | Total before | Total after | Kept |
|---|---|---|---|---|---|
