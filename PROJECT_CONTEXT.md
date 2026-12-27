# Chess Playbook — Project Context

## What this app is

"Chess Playbook" (formerly "Chess Opening Flashcards"; the package id and slug are unchanged) is a React Native / Expo app for studying chess opening repertoires as flashcards. The user (Jonas) builds a repertoire per color (White/Black): **Repertoires → Openings → Cards**. Each card has one of three modes (see Data model, `docs/DATAMODEL.md`). Personal project under active development; a Play Store release is planned but nothing is published yet.

## Environment

- **Location**: `C:\Dev\ChessApp-ReactNative` (Windows; PowerShell primary, Git Bash works). **Repo**: `https://github.com/jonaaasss/Chess-app-React-Native`.
- **Branches** (each created from the previous): `repertoire-page-finished` (tag `version-before-ux-laws` = `db495ae`) → `ux-laws` (UX audit, 3 phases) → `account-backup` (Google sign-in + cloud backup, import, summaries) → `opening-goal` (generators, design overhaul; tag `version-before-design` = `d7d6678`). Always verify the current branch before assuming.
- **Stack**: Expo SDK ~57, React Native 0.86, React 19.2, TypeScript (strict), `react-native-svg` (all board/piece/arrow drawing), `@react-navigation/native-stack`, `@react-native-async-storage/async-storage` (the local store is the source of truth, works fully offline), Firebase Auth + Firestore (optional cloud backup only).
- **Two apps on Jonas's OnePlus 6T** (package ids differ, so they live side by side with separate data):
  - **"Chess Playbook"** — release build, package `com.jonas.chessopeningflashcards`, holds the real repertoires. Build/update: `npm run android:permanent` (pick the OnePlus). Never wipe its data or uninstall it.
  - **"Chess Playbook DEV"** — debug build, package `com.jonas.chessopeningflashcards.dev`, loads its code from Metro, starts empty. Start with `npm run android`; JS changes: press `r` in Metro. Open it from the phone — plain `npx expo run:android` and Metro's `a` key open the *other* package.
  - **EAS Update** (over the air, permanent app only): `expo-updates`, project `@jonaaassss-team/chess-opening-flashcards` (id in `app.json`), channel `production`, `runtimeVersion` policy `appVersion`. `.github/workflows/update.yml` publishes an update on every push to `account-backup` (secret `EXPO_TOKEN`, a robot token with role Developer); the app downloads it on start and runs it on the next start (close and reopen, sometimes twice). The app only takes an update whose publish time is **newer** than its own build, so after every local build publish again (any push, or Actions → update → Run workflow). `expo run:android` does not regenerate an existing `android/`, so after changing `app.json` or plugins run `npx expo prebuild --platform android --clean` first. JavaScript and assets only: after a native change (new native module, `assets/engine/`, plugins, app icon) bump `version` in `app.json` and rebuild with `npm run android:permanent`. The DEV app (debug build) keeps loading from Metro. Settings → "App updates" (`UpdatesSection.tsx`) shows what is running and has "Check for updates" (checks, downloads and restarts; shows the exact reason when there is no update) and "Show log" (expo-updates log of the last hour).
  - `plugins/withPermanentBuild.js` re-applies the `.dev` suffix and both app names on every `expo prebuild` (`android/` is gitignored and regenerated). `plugins/withStockfishAssets.js` copies `assets/engine/` into the native project.
  - Both are signed with the standard debug keystore (its SHA-1 is registered in Firebase). A Play Store release needs its own keystore and that SHA-1 added to Firebase.
- **No test framework.** Verification = `tsc` + a Metro export (see below). Claude cannot run the app; Jonas tests on the phone. `adb` works from this PC (`%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe`) for installs, screenshots and logcat.
- **Recurring gotchas** (diagnose before assuming a code regression):
  - adb port forward drops after a USB re-enumeration → "Unable to load script". Fix: `adb reverse tcp:8081 tcp:8081`; also check `adb devices -l` (a phone showing "unauthorized" needs USB debugging re-authorized).
  - `android/local.properties` is wiped by every prebuild; if Gradle says "SDK location not found": `sdk.dir=C:\\Users\\jonas\\AppData\\Local\\Android\\Sdk`.
  - Metro "Failed to start watch mode" that survives `-c`: Windows-level (stuck watcher handle after force-killing node → reboot; or Defender → exclude the project and `node.exe`).
  - Ctrl+C on `npx` commands may prompt `Terminate batch job (Y/N)?` off-screen. Release builds take 5–10 minutes and fail at `:app:packageRelease` when the phone is not authorized; `.\gradlew.bat --stop` first.

## Data model (src/types.ts)

All details: `docs/DATAMODEL.md` (read it before changing or planning types, storage, cards, boards, levels or the Study screens). Hard rules that always hold:

- When changing the data shape, always add a backfill in `storage.ts` `migrate()` and keep old data (and old backups) loadable.
- A new field on `ReactionBoard` is copied by `cloneReactionBoard`; a new import field is validated in `src/importOpening.ts` and documented in `docs/IMPORT_REGELS.md`.
- Always replay face moves from `faceBaseState(board, face)`, never from the standard position.
- Every move goes through `src/chessEngine.ts`; the example repertoire (`exampleContent.ts`) is always derived through the real engine, never hand-written.
- Orientation is display only: a Black repertoire flips via `flipIndex`; never change `squareIndex`/`squareFromIndex`.
- At most one Summary card per opening, always first.
- Study text lives on each board in one "Description" field (`board.front.text` for Reactions, `board.back.text` for Plan).

## Import and AI import

- `src/importOpening.ts` (`parseOpeningImport`): turns pasted JSON (`format: "chess-playbook-import"`, `version: 1`) into an opening with Plan cards. Every move is replayed through `chessEngine`, every arrow and note is validated; one error = nothing is created. An arrow may carry `belongsTo` ("d1d2", a dark tint): one of Generate plan's hidden reactions of the plan arrow with those squares on the same board. Entered via "Import PGN" behind **Add opening** (`ImportPgnOverlay`).
- `src/aiImport.ts` + `AiImportOverlay`: sends a pasted PGN to Gemini, runs the answer through the same checker and asks the model to fix errors (2 rounds). **Testing only**: the API key is typed in and stored on the phone; before other people get the app, these calls must move to a small server that holds the key.
- Format, limits, summary syntax, card styles and arrow rules: **`docs/IMPORT_REGELS.md`** (read it before making or reviewing opening content).
- Dev aid: Settings → Developer toggle enables `DevExportOverlay`/`devExport.ts`, which dumps a repertoire as plain text.

## Account and backup (Firebase)

- Firebase project `chess-app-3c7e6` (Spark plan, free; no card). Firestore in `europe-west1`; Firebase Auth itself is US-only (a Google restriction). Public config and the Google Web client ID live in `src/firebaseConfig.ts` (identifiers, not secrets). Firestore rules: only `users/{uid}/**` for that same uid.
- Sign-in: `@react-native-google-signin/google-signin` → Firebase credential (`account.ts`); the session persists in AsyncStorage. Email + password is **not built yet**. In-app "Delete account and backups" exists (Play also requires a web page for deletion requests).
- Backup (`backup.ts`): the whole store as JSON → gzip (`pako`) → base64, at `users/{uid}/backups/{ms}` (payload over ~100 KB is split into `chunks/` documents). The last 10 are kept. Each carries device name, counts and a hash.
- Phone-side state is in its own AsyncStorage key `chess-flashcards-backup-meta` (not in the store, so the data format is untouched).
- Auto backup (`autoBackup.ts`): 60 s after a change (max one per 10 min), when the app goes to the background, shortly after start/sign-in, with retries; skipped when nothing changed. **Nothing is uploaded until the account's existing-backup question is settled** (`resolvedUid`; `backupFlow.ts`), and a phone with only the example repertoire never uploads.
- Restore replaces the local store; the previous store is kept under `chess-flashcards-data.before-restore` for Undo. UI: `AccountSection` at the top of Settings; a reminder on Home after 3 own cards when signed out.
- **Share my data with Claude** (Settings → Developer, `ClaudeShareSection`, `src/claudeShare.ts`; off by default, needs sign-in): a copy of the whole store at `shared/{code}` (+ `chunks/`) under a 40-character secret code, refreshed about 30 s after each change, when the app goes to the background and from "Share now"; turning it off deletes the copy and the code. Claude reads it without an account (Firestore REST, `scripts/webtest/share.js pull <code>`) and opens it in the web test build (`run.js --data`). The status shows when it was last shared and, when the app looked again since without finding anything new, "nothing new since (checked …)" (`lastCheckedAt`). Claude can leave a version at `shared/{code}/fromClaude/` (`share.js push`); "Load Claude's changes" is grey with "No changes from Claude yet." when there is none (`hasClaudeVersion`, checked when Settings opens, after Share now and when the app comes back) and loads it like a restore (warns when the phone's data changed since Claude's copy, `baseHash`; Undo in the snackbar) and deletes it from the cloud. Phone-side state in AsyncStorage key `claudeShare`. The Firestore rules for it are in `docs/firestore.rules` (Jonas publishes them in the Firebase console).

## Engine (Stockfish)

All details: `docs/ENGINE.md` (read it before changing or planning Stockfish, the generators, the Opening map, Variations or rules of thumb). Hard rules that always hold:

- Hermes has no WebAssembly: Stockfish runs in a hidden `react-native-webview` page (`assets/engine/index.html`) over UCI `postMessage`. Never "upgrade" to WASM (WASM NNUE needs SIMD, which faults on the phone); keep `stockfish-18-asm.js`.
- `index.html` loads the engine with `XMLHttpRequest` (`fetch()` hangs) and starts the Worker from a Blob.
- Never send `position`/`go` before the previous search's `bestmove`: keep the queue (`searchingRef`/`pendingRef`) and the start-up retries in `useStockfishEngine.tsx`; don't simplify them.
- A one-off search starts with `ucinewgame`, so the same position always gets the same evaluation.
- `assets/engine/*.js` stays in `metro.config.js`'s `blockList`; editing `assets/engine/` is a native change (bump `version` in `app.json`, rebuild).
- Your move is one shared rule (`src/ownMove.ts` `pickOwnMove`): Variations and the Opening map never pick different moves.
- Lichess writes castling as the king taking its rook (e8h8); `engineLinesFor` turns it into e8g8, always go through it.
- The explorer database is one shared setting (`getExplorerDb`/`setExplorerDb`); evals are from White's perspective.

## Key files

- `src/summarySheet.ts` (the Summary sheet from the Opening map scan), `src/sheetText.ts` (its words), `src/components/SummarySheetView.tsx` (its Study view).
- `src/openingNames.ts` (named openings: levels, search, lines), `src/nameDeviations.ts` (the "No …" card), `src/data/openingNamesData.ts` (generated name list).
- `src/chessEngine.ts` (full rules, SAN), `src/chess.ts` (squares, board/face construction and cloning, move-tree helpers), `src/types.ts`, `src/theme.ts` (colors, `touchTarget` = 48, `arrowColors`, `variationColor`, `boardStyles`).
- `src/storage.ts` — whole persistence layer (one AsyncStorage key, in-memory cache, CRUD, settings, migration, backup export/replace, restore helpers for Undo).
- `src/overlay.tsx` — modal/dialog system (`showOverlay`, `confirmDialog`, `choiceDialog`, `promptDialog`, menus), `useOverlayBack` (per-window Android back handling) and the snackbar (`showSnackbar`, `SnackbarLayer`).
- Navigation stack: `HomeScreen` → `RepertoiresScreen` → `OpeningsScreen` → `CardsScreen` (routing in `App.tsx`); `SettingsScreen` + `AccountSection`. Full-screen editors are overlays, not navigation screens: `CardEditorOverlay`, `ReactionBoardEditorOverlay` (the one board editor for all modes; the most complex screen), `MoveDuplicateOverlay`, `ArrowNotesOverlay`, `OpeningSummaryOverlay`, `OpeningStartPositionOverlay`.
- Study: `StudySessionOverlay` (queue, rounds, routing; Others rendered inline), `ReactionStudy`, `PlanStudy`, `SummaryText`/`MoveText` (summary tables and colored moves), `ArrowNoteBody`.
- Components: `AppText.tsx` (the app's `Text`), `Icons.tsx`, `ChessBoard.tsx` (`PieceGlyph`, `ArrowsSvg`, `NumberedArrowsSvg`/`NumberedArrowBadges`, `ChessBoardView`), `PieceAnimation.tsx`, `Common.tsx` (`Screen`, `TopBar`, tappable `Breadcrumb`, `BigButton`, `CircleIconButton`, `IconTile`, `Card`/`Divider`, `SectionLabel`, `EmptyState`), `ToggleRow.tsx`, `ModeTip.tsx`, `pieceArt.tsx`.
- Guide and tutorial: `guideContent.ts` + `GuideCoach.tsx` ("Study Your First Opening"), `tutorial.tsx` + `tutorialContent.ts` ("Make Your First Card"); both are started from the "Getting started" card on Home, which Settings → Study can hide.

## UI/UX conventions

- **Design system: `docs/DESIGN.md`** (overhaul 2026-12-13; the version before it is `d7d6678`, tag `version-before-design`). Colours from the logo in `src/theme.ts` (navy layers bg < surface < surfaceHigh < control, `field` for inputs; green `primary` for the one main action, `primaryText` for green text; gold for help/retry; cream for the selected option of every segmented control; `modeColors` per card type). Every file imports `Text` from `src/components/AppText.tsx` (Inter in the right weight). Buttons: `BigButton` variants primary / gold / secondary / outline / danger / dangerOutline; destructive buttons in editors are outlined. The big board in Study and the editors uses `fullBoardSize()` (`src/boardSize.ts`), no frame around Plan/Reactions cards in Study.
- Draw icons as `react-native-svg` paths, not Unicode glyphs (they don't center reliably): `src/components/Icons.tsx` (`Icon name=…`).
- Boards inside a `ScrollView` use `PanResponder`, not `Pressable` (see `measureGrid`/`squareFromPage`/`arrowStartRef`).
- `useLayoutEffect` for anything that must apply before paint. Never call a hook after a conditional early return.
- Color language: `colors.primary` green = correct/yours; `colors.danger` red = wrong/destructive (`colors.dangerText` for red text); `colors.gold` = retry/warning. Opponent turn text is neutral grey.
- Touch targets are at least 48dp (`touchTarget`). Deleting is done without a dialog: a snackbar with **Undo** (6 s). Leaving an editor with changes asks "Discard your changes?". Every overlay handles the Android back button via `useOverlayBack`. Full-screen editors open without a fade.
- Numbered arrows: same-color arrows are numbered in the editor. Where a recorded Reactions line branches, the editor draws purple (`variationColor`) numbered arrows (1 = main line, which › plays; tap or play a move to follow it). In Study the variant arrows are numbered in walking order (main line last).
- Any new board-rendering code takes `flipped` and applies `flipIndex` to squares and every arrow/circle. Drawing: drag = arrow, tap = circle; the same arrow again in the same color removes it.
- How a feature works is explained behind an (i) `HelpButton` next to the screen's title (`src/components/HelpButton.tsx`, texts in `src/helpContent.ts`): a help window with a **Simple** / **Technical** switch at the top, remembered for every help window (AsyncStorage `help.level`, default Simple). Used in the Plan panel (Generate plan + Your move), Variations / Add variations (Variations + Your move) and the Opening map (Opening map + Your move). When the logic changes, update the technical texts too. The (i) icon is `src/components/InfoIcon.tsx`.
- When asked for UX feedback, cite the specific law from lawsofux.com and present findings as discussion points, not silent fixes.

## Verification workflow (Claude has no device access)

```bash
npx tsc --noEmit
npx expo export --platform android
rm -rf dist
```

Both must be clean. They only catch type and bundling errors: never claim a UI change "works", only that it compiles and bundles. Jonas verifies on the phone.

**Web test build (Claude only, cloud session).** The same app runs in a browser, so Claude can click through screens with Playwright/Chromium and look at screenshots: `bash scripts/webtest/build.sh` (web export into the gitignored `web-build/site`, served on http://localhost:8765), then `node scripts/webtest/run.js <steps.js> [--fresh]` (phone-sized browser; usage in the file; data kept in `web-build/profile`). What differs on the web, all web-only and absent from the Android bundle: the store is in localStorage (`src/storeFile.web.ts`; Android uses `src/storeFile.ts`, the file + RKStorage code), `metro.config.js` swaps `react-native-webview` for `src/web/WebViewShim.tsx` (the same Stockfish file in a Web Worker), Google sign-in and App updates don't work. The Lichess explorer works (any token text; the proxy supplies the real one). Jonas's own data: `node scripts/webtest/share.js pull <code>` (the code from his Settings → Developer → Share my data with Claude), then `run.js <steps.js> --data web-build/share/store.json`; to hand back changes, `h.saveStore(file)` and `share.js push <code> <file> "<note>"`. **App preview for Jonas** (artifact "Chess Playbook preview", see CLAUDE.md, Werkwijze): `bash scripts/webtest/preview.sh` turns the web build into `web-build/preview` (relative paths, the bundle as `app.js` because names starting with `_` are reserved, demo data `scripts/webtest/demo-store.json` loaded on the first visit and whenever it changes; remake it with `scripts/webtest/make-demo-store.js`); publish every file of that folder with `publish_files`. In the artifact the Lichess explorer, Google sign-in and backups don't work (it may only reach its own files). It is Chromium with a mouse, not the phone: touch feel, Android back, keyboard and performance still need Jonas. Packages for it: `react-dom`, `react-native-web`, `@expo/metro-runtime` (JavaScript only).
