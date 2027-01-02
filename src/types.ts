export type GroupId = 'white' | 'black';

// Each base colour has a dark tint, a sub-group of that colour (e.g. green =
// the general plan, dark green = "after !Nc3"). Study order follows
// ARROW_COLOR_ORDER in theme.ts.
// Purple is reserved for threats on a Summary (see ArrowNotes.threat) and is
// not part of the study order.
export type ArrowColor = 'green' | 'darkGreen' | 'orange' | 'darkOrange' | 'red' | 'darkRed' | 'blue' | 'darkBlue' | 'purple' | 'darkPurple' | 'teal' | 'darkTeal';

export type PieceCode =
  | 'wK' | 'wQ' | 'wR' | 'wB' | 'wN' | 'wP'
  | 'bK' | 'bQ' | 'bR' | 'bB' | 'bN' | 'bP';

export type PromotionPiece = 'Q' | 'R' | 'B' | 'N';

// One "if they play X, then ..." entry on an arrow's notes. `kind` says how
// it relates to the arrow's own move: 'reaction' = after you've played it
// and they answer with `trigger`; 'exception' = instead of playing it, when
// they've played `trigger` (so you do something else).
export interface ArrowResponse {
  trigger: string; // the opponent's move, free text e.g. "Nf6"
  text: string;
  kind: 'reaction' | 'exception';
}

// Plan boards only — structured notes attached to one arrow, shown as a
// popup in Study once the arrow is drawn/revealed. Every part is optional;
// a note with none of them filled in doesn't exist (see arrowNotes.ts).
export interface ArrowNotes {
  // Summary cards only: tapping the arrow's link badge in Study opens this
  // card (same opening) in the card viewer.
  linkCardId?: string;
  // With linkCardId: one board of that card (its id); the viewer then shows
  // just that board. Left out = the whole card.
  linkBoardId?: string;
  // Summary cards only: the letter of the threat this arrow belongs to (a
  // piece landing on your half, or a trade offer — it can happen at any
  // time). The opponent's move shows "!A", your answers "A1", "A2". Threat
  // arrows are purple and studied one threat at a time, outside the order.
  threat?: string;
  // Summary cards only: the letter of one of your own threats (teal). Your
  // threatening move shows "★A", your follow-up "A1", "A2"; the opponent's
  // replies in between appear by themselves in Study.
  myThreat?: string;
  reason?: string; // why this move
  next?: string; // the follow-up plan
  responses?: ArrowResponse[];
}

export interface Arrow {
  from: string; // square e.g. "e4"
  to: string;
  color: ArrowColor;
  notes?: ArrowNotes;
  // Generate plan's reactions (planMaker.ts): "from+to" of the light plan
  // arrow this dark arrow belongs to. Hidden until that arrow's badge is
  // tapped (board editor and Study); never drawn by you in Study.
  belongsTo?: string;
}

export interface Circle {
  square: string;
  color: ArrowColor;
  // Summary only: the circle belongs to an opponent threat / one of your
  // threats (its letter) and is shown only while that threat is studied.
  threat?: string;
  myThreat?: string;
}

export interface CastlingRights {
  wK: boolean;
  wQ: boolean;
  bK: boolean;
  bQ: boolean;
}

export interface BoardState {
  pieces: Partial<Record<string, PieceCode>>; // square -> piece
  style: number; // 0, 1, 2
  arrows: Arrow[];
  // "Others" mode never lets you add these (its editor stays exactly as
  // before), but switching a card from Reactions to Others keeps a board's
  // circles instead of silently dropping them, so this can be non-empty.
  circles?: Circle[];
}

// One ply in a Reactions board's recorded game tree. `children[0]` (when
// present) is the move that was actually played through during the
// original Play recording — the "main line" — any further children are
// variations created by rewinding to this node and playing a different
// move. Annotations (arrows/circles) drawn or removed while recording are
// attached to the ply they happened on, so Study mode can show exactly
// what was visible at each point without a separate solution data source.
export interface MoveNode {
  id: string;
  san: string;
  from: string;
  to: string;
  promotion?: PromotionPiece;
  piecesAfter: Partial<Record<string, PieceCode>>;
  turnAfter: 'w' | 'b';
  castlingAfter: CastlingRights;
  enPassantAfter: string | null;
  addedArrows: Arrow[];
  addedCircles: Circle[];
  removedArrows: Arrow[];
  removedCircles: Circle[];
  children: MoveNode[];
}

// One committed move in a BoardFace's persisted (linear, non-branching)
// history — lets the editor step back through how a position was built
// even after closing and reopening it, or duplicating the board. Rewinding
// and then playing a different move truncates and replaces the tail of
// this list rather than branching, unlike Reactions' MoveNode tree.
export interface BoardMove {
  from: string;
  to: string;
  promotion?: PromotionPiece;
  piecesAfter: Partial<Record<string, PieceCode>>;
  turnAfter: 'w' | 'b';
  castlingAfter: CastlingRights;
  enPassantAfter: string | null;
  // What's drawn on the position reached by this move — its own, fixed
  // annotations, never touched by playing a later move (see
  // chess.ts's faceAnnotationsAt). The face's own `arrows`/`circles` are
  // this same idea for position 0, before any move.
  arrowsAfter: Arrow[];
  circlesAfter: Circle[];
}

// One side of a board — its own position, its own annotations, its own
// study text, and (for Others/Plan) the move history that built its
// position. Board style is a single global setting (Settings screen), not
// per-board, so it isn't part of this shape. Reactions boards carry a
// front/back too (for their text) even though their position is driven by
// the top-level fields and `recording` instead — `front.moves`/`back.moves`
// stay empty for them.
export interface BoardFace {
  pieces: Partial<Record<string, PieceCode>>;
  turn: 'w' | 'b';
  castling: CastlingRights;
  enPassant: string | null;
  arrows: Arrow[];
  circles: Circle[];
  text: string;
  moves: BoardMove[];
}

// A single board on a card (up to 6 — see Card.boards). The card itself
// holds no text — every board carries its own study text instead, but
// where depends on the mode (see `descriptionFace` in CardEditorOverlay,
// which also carries text over when a mode switch would otherwise strand
// it on a face the new mode never shows):
//  - "Reactions": one continuous rules-accurate game — `pieces`/`turn`/
//    `castling`/`enPassant`/`arrows`/`circles` are the pre-Play position and
//    its annotations, `recording` holds the line played after Play. There
//    is no front/back position split for Reactions — `front.text` is its
//    single "Description", shown throughout Study; `back` is otherwise
//    unused (`.moves` stays empty on both).
//  - "Others": `front`/`back` are fully independent boards (their own
//    position, annotations, AND text) — the "Apply to Back" action in the
//    editor copies the front's position/arrows/circles/moves onto the back
//    (its own text is left alone), but nothing keeps them in sync
//    automatically. `recording` stays empty; each face's `.moves` is its
//    own persisted, linear (non-branching) history of how its position was
//    built.
//  - "Plan": there's only one position/description, not a front/back split
//    — `back` is simply where they (and the plan's arrows) live; `front`
//    mirrors `back`'s position (kept in sync on every move, same as its
//    `.moves` history) but is otherwise unused and never shown. Circles on
//    `back` are decorative context. Study hides `back`'s arrows/circles and
//    you must draw the arrows yourself; a Plan board can't be saved with
//    zero arrows on `back`. `recording` stays empty.
export interface ReactionBoard {
  id: string;
  order: number; // 0-7, for the 2-column layout (MAX_BOARDS in chess.ts)
  pieces: Partial<Record<string, PieceCode>>;
  turn: 'w' | 'b';
  castling: CastlingRights;
  enPassant: string | null;
  arrows: Arrow[];
  circles: Circle[];
  // The moves played during "setup" (before Play) to reach `pieces` from the
  // standard starting position — kept only so the notation panel can show
  // them; unlike `recording`, undoing/redoing during setup is a whole-board
  // snapshot swap (see ReactionBoardEditorOverlay's undo/redo stacks), so
  // this list rides along with those snapshots for free. Boards migrated
  // from the old freeform piece-map editor may start from a non-standard
  // position with no setup moves at all — an empty array either way.
  setupMoves: BoardMove[];
  // The recorded game tree's root-level moves — a list (not a single node)
  // so branching works the same way at the very first move as it does
  // anywhere deeper in the line: recording[0] is the move originally played
  // through, any further entries are variations starting on move 1. An
  // empty array means Play has never been used on this board yet.
  recording: MoveNode[];
  front: BoardFace;
  back: BoardFace;
  // Shields (src/shields.ts): which of your pieces takes back on an attacked
  // piece or pawn, by position (`shieldKey`: pieces + side to move). Only
  // Stockfish's choices and yours are stored; with a single recapture the
  // shield needs nothing stored. Optional: older boards have none.
  shields?: Record<string, ShieldMark[]>;
  // Rules of thumb (Jonas, 2026-12-17, "Summary design 5"): this board is one
  // rule "If !X => Y" — the position before the opponent's move, with that
  // move and your answer as arrows — and its words (src/boardRules.ts).
  // Optional: older boards have none.
  rule?: BoardRule;
  // Summary boards: per piece of yours where it goes and when (ghost pieces
  // on the board; tap the piece's badge for the list). Optional.
  pieceRoutes?: PieceRoute[];
  // Summary boards: the sheet of rules of thumb (design B2, Jonas
  // 2026-12-18; src/summarySheet.ts): per family of the opening the order of
  // your moves with its exceptions and the taking back, and per piece where
  // it goes. In Study it replaces the drawing exercise. Optional. On a
  // Reactions board (level 2, 2026-12-20): the card's preview (the Preview
  // button in Study; Hint shows the step of the move to play).
  sheet?: BoardSheet;
  // Summary boards (Jonas, 2026-12-20, option B): where your pieces go, as
  // duplicates on the opening's start position (src/ghostSummary.ts). In
  // Study it replaces the drawing exercise. Optional.
  ghosts?: BoardGhosts;
  // Reactions boards (level 2, Jonas 2026-12-25, "Naspelen vanaf de
  // splitsing"): another variation played from where it splits off, compared
  // with the most played one: your moves that are the same there play
  // themselves, after each other move Study shows where that piece went in
  // the most played variation (a small board) and why it goes elsewhere
  // here. Optional: older boards have none.
  compare?: BoardCompare;
}

// A variation compared with the most played one (`main`, its name: "Closed
// Variation"). One entry per move of yours along the board's recorded main
// line (children[0]), by its index on that line (`ply`, 0 = the first move
// from the board's position).
export interface BoardCompare {
  main: string;
  moves: CompareMove[];
}
export interface CompareMove {
  ply: number;
  // The same piece goes to the same square in the main variation: plays itself.
  same?: boolean;
  // Where that piece goes in the main variation: its moves from the board's
  // position up to and including that move (`line`, SAN), the move with its
  // number ("5.Bd3"), the position before it (FEN) and its squares. None
  // when the piece doesn't move that often there.
  mainMove?: { label: string; line: string[]; fen: string; from: string; to: string };
  // Without mainMove: that piece never moves in the main variation's line.
  stays?: boolean;
  // Why it goes elsewhere here ("attacks the queen on d5", "after !cxd4").
  why?: string;
}

// Where your pieces go, on the opening's start position (`fen`). A piece
// that is still on its square of the standard start position gets duplicates
// (`spots`): where it goes in the most played variation (`main`; the piece
// itself is then no longer drawn on its square) and where it goes instead in
// another variation. `arrows`: where it goes after that (or, for a piece that
// already left its square, from where it stands); `provoked` = right after an
// opponent's direct threat (`their`: that move's squares).
// Colours (Jonas, 2026-12-21): green = the most played variation; every other
// variation (`variations`, most played first) has its own colour (orange,
// blue, red, purple, pink: theme.ts ghostColors) for its opponent's move
// (`move`, dashed) and your pieces in it (`v` = its index; none = green).
// Without `variations` (older Summaries): red duplicates with `label` ("!Nc3",
// "!e5 after !Bd3"), red arrows after the opponent's move, orange later ones.
export interface BoardGhosts {
  fen: string;
  main: { title: string; share: number; san?: string }; // the most played variation (share 0–1)
  variations?: GhostVariation[];
  pieces: GhostPiece[];
}
export interface GhostVariation {
  title: string; // "5.Nc3", "6...Bb4"
  share: number; // of the games at the opening's start (0–1)
  move?: GhostSquares; // the opponent's move that makes it
  san?: string; // that move as shown in the legend ("Nf6", "O-O / d3"; 2026-12-24)
}
export interface GhostSquares {
  from: string;
  to: string;
}
export interface GhostPiece {
  square: string; // on `fen`
  piece: PieceCode;
  spots: GhostSpot[];
  arrows: GhostArrow[];
  stays?: GhostStay[]; // where it stays when attacked (Jonas, 2026-12-22)
}
// The piece stays on `at` when the opponent's move `their` attacks it:
// `san` is your answer there (h4 after !h3: the pawn on h5 keeps the knight
// on g4), `note` the moves that keep it ("Stays: g5, h5, then h4").
export interface GhostStay {
  at: string;
  san: string;
  label?: string;
  note?: string;
  v?: number;
  their?: GhostSquares;
}
export interface GhostSpot {
  to: string;
  san: string;
  main: boolean;
  label?: string;
  note?: string; // for the list under the board ("5.Nc3, 30% of the games")
  v?: number; // the variation (index in `variations`); none = the most played one
  their?: GhostSquares; // the opponent's threat it answers
}
export interface GhostArrow {
  from: string;
  to: string;
  san: string;
  provoked: boolean;
  label?: string;
  note?: string;
  v?: number;
  their?: GhostSquares;
}

// The Summary sheet as stored on the board. Moves are SAN; every path starts
// at `fen` (the opening's start position), so the sheet doesn't depend on
// what the board itself shows.
export interface BoardSheet {
  fen: string;
  ply: number; // half-moves from the standard start to `fen` (for move numbers)
  families: BoardSheetFamily[];
  pieces: BoardSheetPiece[];
}
export interface BoardSheetFamily {
  title: string; // "Mieses Variation", "5.Nc3"
  label: string; // the opponent's choices that make the family, "!Nxc6 !e5"
  share: number; // of all games (0–1)
  path: string[]; // to the family's position
  steps: BoardSheetStep[];
  exceptions: BoardSheetException[];
}
export interface BoardSheetStep {
  n: number;
  // 'if': your answer to the opponent's move just before it ("If !e5 → Qe7");
  // 'then': your next move whatever comes (`triggers`: their usual moves before it).
  kind: 'if' | 'then';
  answer: string;
  triggers: { san: string; share: number }[];
  path: string[]; // to the position before your move (its most played line)
  why?: string;
  recapture?: boolean; // takes back on the square the opponent just took on
  note?: string; // which piece takes back and why ("bxc6, not dxc6 (3% …): after dxc6, !Qxd8+ …")
  vsMain?: string; // another variation (level 4): what the most played one plays instead ("Bg7 in the Mieses Variation")
}
export interface BoardSheetException {
  at: number; // the step it replaces
  trigger: string; // the opponent's move
  triggers?: string[]; // all of them, when the same answer follows several
  context?: string; // an earlier move that makes the difference ("!h3", "!Ng4 Qxg4")
  rejoins?: boolean; // an extra move, then the same order again
  anyTime?: boolean; // the same answer to the same move at two or more steps
  answer: string;
  share: number; // of the family's games (0–1)
  path: string[];
  why?: string;
}
export interface BoardSheetPiece {
  square: string; // on `fen`
  piece: PieceCode;
  moves: { san: string; to: string; families: number[]; step: number; exception?: boolean; cond: string }[];
}

// One rule of thumb on a board. `kind`: 'step' = part of the usual order
// (numbered `n`), 'exception' = instead of the usual order, 'recapture' =
// which piece or pawn takes back.
export interface BoardRule {
  // 'reaction' and 'piece': levels 2 and 3 of the rules of 2027-01-02
  // (docs/begrippen.html, levelRules.ts): a reaction to an opponent's move
  // (the board shows the position after it) and where one of your pieces goes.
  kind: 'step' | 'exception' | 'recapture' | 'reaction' | 'piece';
  n?: number;
  trigger: string; // the opponent's move (SAN), e.g. "Nc3"
  answer: string; // your move (SAN), e.g. "Bb4"
  when?: string; // the condition in words, shown before you answer ("while e4 still stands")
  why?: string; // why the answer, shown once you found it ("pins the knight that defends e4")
  share?: string; // how often players choose it ("75% of the players; Nd5 15%")
  marks?: RuleMark[]; // drawn once you found the answer
  contrast?: RuleContrast; // where the condition doesn't hold
  // Several opponent moves with the same answer, merged into one rule (Jonas,
  // 2026-12-19): `trigger` is the one whose position the board shows.
  triggers?: string[];
  leaves?: RuleLeaves; // "If the queen leaves e2 and d3"
  // Levels 2 and 3 (2027-01-02, "Tekens op het bord"): the opponent's move
  // just played (yellow squares), its threats as red arrows (shown from the
  // start; `gone` = your answer takes it away, then drawn faint), the
  // conditions as dotted lines shown once you found the answer (green when
  // it holds, red when not, labelled in words), which branch of the reaction
  // this board is, the whole reaction in one line, the other ways to take
  // back (tap one to see why not) and a title ("Your dark bishop").
  last?: [string, string];
  threats?: RuleThreat[];
  conds?: RuleCond[];
  branch?: { n: number; of: number };
  full?: string; // "!e5 => Ng4 if your bishop defends g4 · else Qe7"
  takes?: RuleTake[];
  title?: string;
}

export interface RuleThreat {
  from: string;
  to: string;
  label?: string; // "exf6"
  gone?: boolean;
  after?: boolean; // your own threat, shown only after your answer (dxc4 after d5)
}

export interface RuleCond {
  from: string;
  to: string;
  label: string; // "Bishop defends", "Queen stops Ng4"
  ok: boolean;
}

// Another way to take back and why it is not the answer.
export interface RuleTake {
  san: string;
  text: string;
  conds?: RuleCond[];
}

// A rule about an opponent piece that leaves a line: wherever it goes except
// the `keep` squares (its own square first), your answer is the same. With a
// pin: your piece on `line[0]` pins theirs, the band runs to `line[1]`.
// `except`: moves of that piece players play after which Stockfish wants
// something else (SAN, "Qd1").
export interface RuleLeaves {
  piece: 'K' | 'Q' | 'R' | 'B' | 'N' | 'P';
  keep: string[];
  line?: [string, string];
  except?: string[];
}

// A pin (a line from the pinning piece to the piece behind), a threat (a
// dotted arrow: what the move attacks or threatens) or a ring around a square.
export interface RuleMark {
  kind: 'pin' | 'threat' | 'ring';
  from: string;
  to?: string; // pin and threat
  label?: string;
}

// The counterexample: another position (SAN from the standard start, before
// the opponent's move), the opponent's move there and what players play
// instead of the rule's answer, with the explanation.
export interface RuleContrast {
  moves: string;
  trigger: string;
  instead: string;
  text: string;
}

// Where one of your pieces (or pawns) goes from `square`, and when.
export interface PieceRoute {
  square: string;
  // `label`: the short condition on the board ("!Nc3"); `color`: the family
  // (the arrow colour of the line it belongs to).
  routes: { to: string; san: string; when: string; label?: string; share?: string; color?: ArrowColor }[];
  note?: string; // "Otherwise it stays on d8."
}

// One shield on a position: the attacked square and the square of your piece
// that takes back (null: no shield there). `manual`: chosen by you, never
// replaced by Stockfish.
export interface ShieldMark {
  square: string;
  from: string | null;
  manual?: boolean;
}

// 'plan': like 'others' (same board editor, same front/back split) except
// at least one arrow is required on the back before it can be saved, and
// Study hides the front's arrows/circles — you draw the back's arrows
// yourself instead of just flipping.
// 'summary': a Plan-like card (same board editor, data on `back`) that is
// shown, not studied — its arrows are already drawn in Study and can link
// to other cards. At most one per opening, always first (see getCards).
export type CardMode = 'others' | 'reactions' | 'plan' | 'summary';

// Levels of understanding an opening (src/levels.ts; Jonas, 2026-12-31):
// 1 the moves to the start, 2 single reactions and your own threats, 3 the
// main variations, 4 the middlegame plan. '3a' and '3b' are the older split
// of level 3 (cards made before 2026-12-31) and count as level 3.
export type CardLevel = '1' | '2' | '3' | '3a' | '3b' | '4';

// Which levels to study: everything up to `upTo`, minus `skip` (level 3 covers 3a and 3b).
export interface LevelChoice {
  upTo: 1 | 2 | 3 | 4;
  skip: CardLevel[];
}

export interface Repertoire {
  id: string;
  group: GroupId;
  name: string;
  order: number;
  // A seeded, non-deletable-by-normal-means demo repertoire — shown/hidden
  // as a pair (one per group) via the Home screen's Hide/Show toggle rather
  // than the usual per-row Delete, and restorable to its original content.
  isExample?: boolean;
}

// What every new board created within an opening starts from, chosen once
// when the opening itself is created (see OpeningStartPositionOverlay.tsx) —
// there's no later "change the default" option, so this never changes after
// that. Unset means the plain starting position, same as before this
// existed. `setupMoves` is kept (not just the final position) purely so a
// new Reactions board's notation panel can show how it was reached, the
// same way its own `setupMoves` already works.
export interface OpeningStartPosition {
  pieces: Partial<Record<string, PieceCode>>;
  turn: 'w' | 'b';
  castling: CastlingRights;
  enPassant: string | null;
  setupMoves: BoardMove[];
}

export interface Opening {
  id: string;
  repertoireId: string;
  name: string;
  order: number;
  startPosition?: OpeningStartPosition;
  // Optional free-text summary of the opening, written on the Cards screen.
  // Shown (blurred until "Show") as the first thing when you study the
  // opening. Unset/blank means no summary — nothing is shown.
  summary?: string;
  // This opening's own level choice; unset = the global one (Settings).
  levels?: LevelChoice;
}

export interface Card {
  id: string;
  openingId: string;
  order: number;
  name: string;
  mode: CardMode;
  // Always has at least one board — study text lives on each board's
  // front/back now, not on the card itself.
  boards: ReactionBoard[];
  // Only shown in Study once you've gone through every board (see
  // CardEditorOverlay's defaultOverviewText) — pointless with just one.
  // Unset/blank means: auto-generate "1) ...\n2) ..." from each board's own
  // description, recomputed live rather than stored, so editing a board's
  // description keeps this in sync until you actually write your own.
  overviewText?: string;
  // On: this card is part of Fast Revision (the quick daily run-through).
  fastRevision?: boolean;
  // The level this card belongs to; unset = no level, always studied.
  level?: CardLevel;
  // Set: this card is the summary at the end of that level (Jonas,
  // 2027-01-02): Study shows every rule board of the level's other cards on
  // one screen, then tests them mixed (LevelSummaryStudy). Its own boards are
  // a copy of those, used when the level has no rule boards (left).
  summaryOf?: CardLevel;
  // How the last Study session went for this card (round 1 only, so a retry
  // round never hides a mistake); unset = never studied. Drives Known /
  // Shaky / New on the Cards screen (src/cardProgress.ts).
  lastStudy?: CardStudyResult;
}

export interface CardStudyResult {
  // When it was studied (ms since 1970).
  at: number;
  // Right first time in that session.
  correct: boolean;
}
