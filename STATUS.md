# Status (update at the end of every chat)

Last updated: 2026-12-29 (Ontwikkeldorp only; the app sections below are from 2026-12-18).

## Code

- Work happens on `opening-goal`; Jonas merges it into `account-backup` himself ("step A": `git fetch origin`, `git checkout account-backup`, `git pull`, `git merge --ff-only origin/opening-goal`, `git push`). Claude never pushes to `account-backup` (that publishes an EAS Update; the push is refused anyway).
- Both branches are at `d328e34` "Rule boards: development pies follow the rule, shown after the answer"; the EAS Update for it was published (Actions → update, 2026-12-18, success). Tags `version-before-design` (`d7d6678`) and `version-before-ux-laws` (`db495ae`) exist on GitHub.
- Recent work (all on the phone through the EAS Update, **none confirmed on the phone yet**):
  - Design 5: rule boards (`BoardRule`: ask the rule, then why, share, marks, counterexample) and piece routes (ghost pieces on the Summary).
  - Generator: rules along the opening's own lines (`findLineRules`) on the card "Rules of thumb: step by step", threat-aware why texts, the "Taking back" note (bxc6, not dxc6); eval criterion d4 (Jonas's own Scotch rules, 8 of 8 found); eval mean 0.954 (run `r35`).
  - Rule boards in Study: the development pies appear only after the answer and are worked out after the rule's moves ("After !e5 Qe7: Bg7 89%").
- Apps on the OnePlus 6T: "Chess Playbook" (permanent, gets EAS Updates) and "Chess Playbook DEV" (Metro). From 2026-10-25, unknown whether still open: uncommitted local changes on Jonas's PC (`SummaryText.tsx`, `pieceArt.tsx`, `StudySessionOverlay.tsx`).

## Ontwikkeldorp (2026-12-29)

- Jonas saw "webpage not available" in the test hall. The app preview itself is fine (published files identical to a fresh build, starts without errors), so the error comes from showing it inside the game on his device; the cause there is not confirmed. The test hall now has "Opnieuw laden" and "Apart openen" under the app, tries again after a failed load, and loads the app only for app tests.

## Waiting for Jonas

- Ontwikkeldorp: open the test hall again and say whether the app shows, and if not, on which device and in which app or browser he opens the game.

- **Load Claude's changes** (Settings → Developer → Share my data with Claude): a version with the new opening "Scotch 4...Nf6" (version 5, 6 cards, 14 boards) in Black → Main Repertoire, nothing else changed. Based on his shared copy of 2026-12-14; if the app warns that the phone's data changed since, cancel, tap "Share now" and ask Claude to redo it. His older Scotch openings ("Scotch", "Scotch mapping", "Scotch mapping 2", "Scotch self") are untouched; deleting them is his choice.
- Check on the phone: the card "Rules of thumb: step by step" (steps 1–3 !e5 => Qe7, !Qe2 => Nd5, !c4 => Ba6), the pies on rule boards only after the answer, the "Taking back" note on the Summary's bxc6 arrow.

## Openings (generated, copy pages)

- Scotch 4...Nf6 as Black: https://claude.ai/artifact/SLKdVVFnmjU1dbjeZ1D6cZ (version 5, run `r35`). Known gap: !O-O => Be7 is no rule (Be7 comes only 1.86× as often after !O-O, the bar is 2); the f8 bishop's route to e7 on the Summary covers it.
- Maróczy (White): https://claude.ai/artifact/JsEFu6PgKW3MfcmcjntrNy
- Judgement page J1–J10 (still open): https://claude.ai/artifact/6jD9w3EsNxs5FPWfPQ6fTg
- Weakest in the eval: Italian via Variations (0.78), Italian rules of thumb (d 0.50). Details and the log of all rounds: `docs/DOEL_OPENINGEN.md`.

## Open: opening content (from 2026-10-25, not touched since)

- **Anti Scandinavian**: cards and PGN-from-cards are done. Open: "Reaction: !Bg4 / !Bb4 / !Be4" still have the old style with follow-up boards (convert to the situation-board style? ask); `?Bc4` or `!Bf5`; the text of RFM board 4 ("castled => Ne5" on a position without castling).
- **Vienna Game**: import JSON and PGN made, with three Bg4 situations: `!Bc5` without Bf4: Na4, then c3; `!Bc5` with Bf4: Qd2, then O-O-O; no `!Bc5` (e.g. 4...Be7): h3. To verify with Jonas: "Na5" in his overview was read as Na4; the meaning of "h3 Qxf3 Qf2". The cards "No bishop developped" and "Complete plan" are missing from his export.
- **Italian Game as Black (3...Bc5)**, by hand from web sources: his choices vs 4.c3 (4...Nf6 5.d4 exd4 6.cxd4 Bb4+), vs 4.d3 (...Nf6, ...d6, ...a6 or ...a5, ...Ba7, ...O-O), vs 4.b4 (4...Bxb4 5.c3 Ba5); still to add 4.O-O, 4.Nc3, maybe 4.d4; proposed cards waiting for his approval. Since then the Opening map can generate it (eval case `italian-map`).
- Copy pages: Vienna import https://claude.ai/artifact/ALVaiUnLmqrVcKoYscAYCk ; AI prompt for making cards https://claude.ai/artifact/AqLQgVnKh4DpnbaSHjCooS (version 6).

## Open: technical

- Email + password as a second sign-in method (not built).
- Gemini key in `aiImport.ts` is typed on the phone: move the calls to a server before others get the app. Also adopt the newer card prompt in `aiImport.ts`.
- Play Store: own signing key (SHA-1 into Firebase), `versionCode` per upload, privacy policy, a web page for account deletion requests, Data Safety form, closed test with 12 testers for 14 consecutive days (they must really use the app).
- Ideas, not approved: a local Lichess MCP. A Chessigma MCP is connected: opening guides (from White's side), `identify_opening`, `analyze_position` (legal moves, no evaluations).
