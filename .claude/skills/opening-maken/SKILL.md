---
name: opening-maken
description: Make, regenerate or improve a chess opening for Jonas's Chess Playbook app with the app's own generators (Opening map + Variations), scored by the evaluation framework in rounds, and deliver it as a Lichess PGN, an import JSON and a copy page. Use when Jonas asks for a new opening ("maak de Schotse met zwart", "doe hetzelfde voor de Vienna"), to regenerate one after feedback on its cards, to change the generator rules or the evaluation criteria, or to run an evaluation round. Not for hand-written PGN from Jonas's own notes (that follows docs/IMPORT_REGELS.md directly).
---

# Making an opening (generate → evaluate → deliver)

The cards are never written by hand: the app's generators make them from the Lichess explorer and Stockfish, the evaluation scores them, and the generator is improved until the scores and Jonas's feedback agree. Answer Jonas in Dutch (CLAUDE.md rules apply: at most 10 sentences, questions numbered at the end, generator decisions are yours to make and to report).

## 0. Read first

- `docs/IMPORT_REGELS.md`: card styles, arrow colours, threats, rules of thumb, the import format.
- `docs/DOEL_OPENINGEN.md`: the goal, criteria a–g (and the b-parts), the test set, the log of rounds and Jonas's feedback so far. Every round you run gets a log row there.
- `docs/LICHESS_BRONNEN.md` when outside sources are needed.
- `docs/ENGINE.md` for how Generate plan, the Opening map, Variations and rules of thumb decide; `docs/DATAMODEL.md` → "Levels in the Opening map" and "Summary sheet" for the cards per level and the Summary sheet.

## 1. Put the opening in the test set

Add a case to `TESTS` in `scripts/eval/testset.ts`: `id` (kebab-case, e.g. `vienna-combo`), `title`, `color` (`'w'`/`'b'` = Jonas's side), `pipeline: 'combo'` (Opening map cards plus the Variations plan boards: what Jonas gets), `startSans` = the moves from the standard start to the opening's start. Jonas's start is usually after his own answer (Scotch as Black: after 4...Nf6). Use `names` only for Variations by name (see `maroczy-names`). Ask Jonas the start position when it is not clear: never assume it.

## 2. Run a round

```bash
bash .claude/skills/opening-maken/scripts/round.sh r33 --only vienna-combo   # one opening, a few minutes
bash .claude/skills/opening-maken/scripts/round.sh r33                       # the whole set, about 15 minutes
```

Run it in the background (`run_in_background`) and wait for the notification; it prints FINISHED or CRASHED. It recompiles from `src/`, so code edits made during a round are not in it: restart the round after an edit. The first run in a new session records the Lichess and Stockfish answers in `web-build/eval-snapshot` (not in git; the Lichess token comes from the proxy, and a 429 makes it wait a minute); `--strict` then uses only that recording, and `--compare` checks that both runs are identical (criterion e). Run numbers continue from the last row of the log in `docs/DOEL_OPENINGEN.md`.

## 3. Read the result

```bash
python3 -I .claude/skills/opening-maken/scripts/scores.py r33 b13,b14,b15
node .claude/skills/opening-maken/scripts/show.js web-build/eval-runs/r33/vienna-combo.json            # all cards
node .claude/skills/opening-maken/scripts/show.js web-build/eval-runs/r33/vienna-combo.json Summary    # one card
```

`web-build/eval-runs/<run>/report.md` explains every score. Look at the cards yourself as Jonas would, with what he has rejected before (the feedback sections in `docs/DOEL_OPENINGEN.md`):

- A threat or rule must really threaten something where it comes (no `!Nd2` as a threat) and must be playable on its board (no `!Bb7` onto its own pawn).
- A reaction must be sound on the board itself: never an answer that hangs a piece (`!Ba3 => f6` hung the queen).
- A dark follow-up must really be the next move in most games after the arrow before it (`followUps`, `NEXT_SHARE`).
- A rule of thumb must be THE move there (most played, a close second, or clearly better by Stockfish) and come after one particular move; say in its text why.
- Nothing obvious (shield recaptures, free pieces), nothing the Summary already shows twice.

## 4. Improve the generator, not the cards

When a card is wrong, find the rule in `src/openingBuilder.ts`, `src/planMaker.ts`, `src/planGenerator.ts`, `src/rulesOfThumb.ts`, `src/openingMap.ts` or `src/variationMap.ts` that made it, change the rule, and add or sharpen a metric in `scripts/eval/metrics.ts` so the evaluation catches it next time (as b13–b15 did). Then run the whole set again: a change for one opening must not break the others (the Italian has a gold set). Keep a round only when the mean does not drop without a reason you can name. When the logic changes, update the docs in the same commit: PROJECT_CONTEXT.md, `docs/IMPORT_REGELS.md`, the technical help texts in `src/helpContent.ts`, and a log row plus a result section in `docs/DOEL_OPENINGEN.md`.

## 5. Check the app side when Study behaviour matters

`bash scripts/webtest/build.sh`, then `node scripts/webtest/run.js <steps.js>` (usage in that file) clicks through the web build: import the JSON (Add opening → Import PGN), study the cards, take screenshots. Study first shows the opening summary table and the card list (Continue, Continue), then "Round N" with an "i / N" counter.

## 6. Deliver

```bash
OUT=<scratchpad>/out/vienna
NODE_USE_ENV_PROXY=1 node -r ./scripts/eval/hook.js .claude/skills/opening-maken/scripts/final.js \
  web-build/eval-runs/r33/vienna-combo.json "Vienna Game (White)" $OUT vienna
NODE_USE_ENV_PROXY=1 node -r ./scripts/eval/hook.js .claude/skills/opening-maken/scripts/copy-page.js \
  web-build/eval-runs/r33/vienna-combo.json $OUT vienna $OUT/texts.json $OUT/vienna.html
node .claude/skills/opening-maken/scripts/copy-shot.js $OUT/vienna.html $OUT/shot
```

- `final.js` must report `PGN: … problems: none` and `Import: ok`.
- `texts.json` is written in Dutch for Jonas: `title`, `h1`, `alt` (the Summary board in words), `cap` (what the Summary shows and why), `note` (how to import).
- Look at both screenshots (phone `scrollWidth` must be 390) before publishing.
- Publish the page with the Artifact tool; for an opening that already has a copy page, update that URL (the links are in `docs/DOEL_OPENINGEN.md` and STATUS.md) instead of making a new one.
- Tell Jonas, as a numbered step plan: delete the old opening (row menu → Delete), Add opening → Import PGN, paste, Import. The PGN is for a Lichess study (Study → + → Import PGN).

## 7. Finish

`npx tsc --noEmit`, `npx expo export --platform android`, `rm -rf dist`; commit and push to the current branch (never force); say in the answer which rules changed and why, the scores before and after, what Jonas must do (import only, or an app change that needs the update) and that you cannot test on the phone.
