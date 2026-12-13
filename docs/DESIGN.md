# Chess Playbook — design system

Design overhaul of 2026-12-13 (review with the UI Design Review skills, all
findings fixed). The version before it is commit `d7d6678` on `opening-goal`
(tag `version-before-design` once Jonas has pushed it from his PC).

## Principles

- **The board is the product.** In Study and the editors the board takes the
  full width of the screen (`src/boardSize.ts` `fullBoardSize`: screen width −
  2 × 16dp, whole squares, at most 480; the board editor keeps 32dp for the
  eval bar). No frame or card around a Plan or Reactions card in Study.
- **One main action per screen, in green** (Von Restorff, Hick's law): Study
  this opening, Save, Continue, Back up my cards. Everything else is
  secondary (control fill) or outline. Hint and Show solution are not green:
  Hint is gold (help), Show solution is quiet (it costs a slip).
- **Remove before adding.** Duplicate and delete on a board tile are icons,
  not labelled buttons; destructive buttons in editors are outlined, never a
  solid red block; close buttons are neutral, not red.
- **Accessibility is not optional:** text ≥ 4.5:1 on its layer, touch
  targets ≥ 48dp, every icon-only button has an `accessibilityLabel`, toggles
  have `accessibilityRole="switch"`, segmented options `radio`, collapsible
  heads `expanded`.

## Colours (`src/theme.ts`)

Taken from the logo (`assets/icon.png`): its navy, its green knight, its gold
book edge and the cream of its pages.

| Token | Value | Use |
|---|---|---|
| `bg` | `#071126` | app background (logo navy) |
| `surface` | `#101B30` | cards, list rows, panels, dialogs, bottom bars |
| `surfaceHigh` | `#17243B` | a panel inside a card, the current row |
| `control` | `#1F2E4A` | secondary buttons, chips, nav buttons, segmented tracks, icon circles |
| `field` | `#0A1529` | text inputs (recessed) |
| `border` / `borderStrong` | white 8% / 16% | hairlines / outlines, dashed add tiles |
| `textPrimary` / `textSecondary` / `textTertiary` | `#F2F4F8` / `#A6B0C3` / `#7E8AA1` | |
| `primary` | `#138349` | green fills (main CTA, toggles on) |
| `primaryText` | `#2FB86A` | green as text or icon on a dark layer (never `primary` for text) |
| `gold` | `#F09A26` | help, hints, retry, the guide's coach, Getting started |
| `cream` / `onCream` | `#FDF3E6` / `#101B30` | the selected option of every segmented control |
| `danger` / `dangerText` | `#DC2626` / `#F47C7C` | fills / red text and outlines |
| `inverse` / `onInverse` / `inverseAction` | | the snackbar |

Layers get lighter the higher they sit: bg < surface < surfaceHigh < control.
Card types have their own mark (`modeColors`): Summary gold, Plan green,
Reactions blue; used for the icon tiles in the Cards list and the Summary
chip in the card editor. Arrow, engine and board colours are unchanged.

## Type

One family, **Inter**, everywhere: `src/components/AppText.tsx` is the `Text`
every file imports; it maps `fontWeight` to the matching Inter face (Android
does not synthesise weights). Scale in `type`: `display` 28, `h1` 22, `h2`
17, `body`/`bodyStrong` 15, `label` 14 semibold, `caption` 13, `micro` 11.5
uppercase (section labels such as "CHOOSE A SIDE", "DESCRIPTION",
"EXPLORER"). Chess moves in notes are Inter Bold in their colour
(`MoveText`), not monospace.

## Icons

SVG paths only (`src/components/Icons.tsx`, Material shapes): back, chevrons
(left/right/up/down), firstPage/lastPage (« »), check, close, copy, trash,
play, add, edit, settings, more, info, hint, eye, search, download, restore,
cloud, school, touch, summary, plan, reactions, skip, bolt. No Unicode glyph
icons (✓ ✕ ▶ ▾ ⋮ ⧉ ⓘ « ‹ › »): they don't centre and differ per font.

## Components (`src/components/Common.tsx` unless noted)

- `BigButton` variants: `primary` (green), `gold`, `secondary` (control),
  `outline`, `danger`, `dangerOutline`; 52dp pill, optional `icon`; a title
  starting with "+ " or "▶ " gets the add/play icon.
- `CircleIconButton` (+ `BackCircleButton`, `EditCircleButton`,
  `SettingsCircleButton`): 40dp circle on `control`, 48dp target.
- `IconTile`: an icon on a tinted square (card types, Home's guide rows).
- `Card` + `Divider`: a titled surface group (Settings).
- `SectionLabel`: the micro uppercase heading above a group.
- `EmptyState`: title + text (+ icon) for empty lists.
- `ToggleRow` (`ToggleRow.tsx`): the whole row toggles; off = grey thumb on a
  visible track, on = green.
- Segmented controls (Play myself / Auto-play, Move / Draw, Reactions /
  Plan, database chips): `control` track, the chosen option `cream`.
- Nav buttons under a board: 64 × 48, `control`, radius 12, icons.
- Collapsible heads (Description, Explorer, Plan, N lines): micro label left,
  chevron right.
- Dialogs (`overlay.tsx`): surface, radius 20, neutral close circle; menu
  options are left-aligned rows with a chevron; the snackbar is the inverse
  (light) surface.

## Screens

- **Home**: logo + name + tagline, "Choose a side" tiles (king badge, counts,
  chevron), Hide/Show example as a text button, the backup reminder card, a
  "Getting started" card (two rows with gold icon tiles) that Settings can
  hide.
- **Lists**: 44dp badges, the opening's moves under its name, card-type icon
  tiles, a secondary "Add …" button and the green Study button at the bottom.
- **Settings**: one card per topic: Account & backup, Study, Board style,
  Lichess, App updates, Developer.
- **Study**: header (opening, card name), round chip and progress bar, then
  Description, status, the full-width board and its controls; fixed bottom
  bar (pencil, mode switch, Skip). The done screen has a check, the summary
  line, Close (green) and Study again.
- **Editors**: Cancel / title / green Save in a fixed header; card editor
  with the Fast Revision toggle card, segmented card type, the boards grid
  (large previews, "Board N ✎", copy and trash icons, dashed Add tiles) and
  outlined Move/duplicate and Delete card; board editor with the wider board,
  cream Move/Draw and an icon toolbar, outlined Reset board.

## Not changed on purpose

- Board thumbnails in list rows: left out, rendering many small boards in a
  list is a performance risk on the phone.
- Arrow colours, explorer bars, shields, development marks, the guide's
  coach colours: they carry meaning and stay as they were.
- Light mode: the app is dark only.
