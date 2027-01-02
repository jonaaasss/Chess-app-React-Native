// The explanations behind the (i) buttons (`HelpButton`): each topic in a
// simple and a technical version; the help window has a switch between them.
// Keep the technical texts in step with the code (planGenerator.ts,
// variationMap.ts, openingMap.ts / openingBuilder.ts, ownMove.ts).

export interface HelpTopic {
  title: string;
  simple: string;
  technical: string[];
}

export const HELP_GENERATE_PLAN: HelpTopic = {
  title: 'How Generate plan works',
  simple:
    'Looks in the Lichess database at what strong players play from this position, and asks Stockfish which of your moves are good (first Lichess\'s own cloud analysis, which is deep and instant; Stockfish on your phone only for positions Lichess doesn\'t have): every move at most 0.1 pawn worse than its best counts as acceptable. Per turn the acceptable move that comes back most often is the plan: one light arrow, coloured by when it comes (green, orange, red, blue). An opponent move after which you play something else gets a dark pair in the same colour: their move and your reaction. When that reaction is about the best move whenever they play that move, it is not tied to the plan move: it is listed as "Any time" (a threat on a Summary) instead. The dark pairs are hidden: tap the small badge on a plan arrow to see them, in the board editor and in Study (in Study you never draw them yourself).',
  technical: [
    "Walks the explorer from the board's position, heaviest lines first, up to Depth of your moves (at most 220 positions per pass; a position with fewer than 30 games stops the line). Every line weighs how often it is reached.",
    'Opponent: every move that comes in at least 5% of the lines (captures too); when none does, the most played one.',
    "Your move: the acceptable moves are Stockfish's best moves and your moves with at least 5% of the games, at most 0.1 pawn worse than Stockfish's best. Stockfish: first the Lichess cloud analysis (up to 5 best moves, usually depth 30 or more, kept on the phone); only for a position Lichess doesn't have, Stockfish on the phone (top 3, depth 12). The panel says how many positions came from where. Without either: the database rule (Your move).",
    'Two passes: the first notes in how many lines each move is acceptable; the second plays everywhere the acceptable move that is acceptable in the most lines, so one plan move is used wherever it fits.',
    'The plan per turn: of the moves played at that turn (at least a quarter as often as the most played one) and not yet in the plan, the one acceptable in the most lines that can still be played on the board after the plan\'s earlier moves. Colours follow the plan\'s order: green, orange, red, blue.',
    'Reaction: an opponent move just before that turn, in at least 10% of the lines at that turn where the plan move can still be played, after which you play a plan move in less than half of the lines. Your most played move there is the reaction, but only when Stockfish agrees, both in the most played position where it comes and on this board (its move order can differ): with the opponent\'s move played, your answer is at most 0.1 pawn from the best and the plan move is at least 0.3 pawn worse (otherwise the plan move does just as well); without Stockfish no reaction is drawn. Key reactions says what the opponent\'s move does on this board ("!Ba3 => Qh4 (Ba3 attacks the queen on e7)"); both are drawn in the dark tint of the plan move and belong to it (hidden until its badge is tapped): one opponent move and one answer each, numbered in pairs (their 1 goes with your 1). Only drawn when both pieces stand on their start squares on this board and the pair can be played there (their move legal on this board, your answer right after it), and per plan move each opponent move and each answer only once. Never an obvious one: taking back where the shield already shows who takes back, or taking a free piece (or winning material outright); the panel lists those as not drawn.',
    "Any time: a reaction whose answer is at most 0.1 pawn worse than Stockfish's best both at its own moment and at up to three other moments (your next move number) where the opponent plays the same move in the lines (at least two moments, the most played position of each) gets no dark arrows: the Description lists it as \"Any time: !X => Y\", and on a Summary it becomes an opponent threat with the next free letter (when both pieces stand on their squares and the pair can be played there, and no threat starts with that opponent move yet). Only with Stockfish.",
    'Move by move: for your 1st, 2nd, … move (up to Depth), which move you play as a share of the lines that get that far, and after which opponent moves.',
    'Description: Key moves, Key reactions, Any time and Ideas: what each plan move is for, worked out from the board (castles, takes, check, a pin, attacks a piece or offers a trade, keeps the opponent\'s knights and bishops off squares, claims the centre, opens a diagonal, makes room, develops), with the plan\'s moves played one after the other.'
  ]
};

export const HELP_VARIATIONS: HelpTopic = {
  title: 'How variations are found',
  simple:
    'Finds the moments where an opponent move sends your pieces (knights, bishops, queen, castling side) to other squares. Each such moment is a plan and gets its own board on the position where it starts, with all the moves from the opening\'s start. Create (and Add) also draws the plan on each board right away, as Generate plan does; that takes a while per board. "Next:" is a move still to come in that plan, "Played:" one already on the board.',
  technical: [
    "Scan from the opening's start, 8 of your moves deep (at most 800 positions). Opponent moves with at least 15% there and 2% of all games, otherwise the main move.",
    'Setup of a line: where your pieces stand after your first 6 moves. A move fixes a square when at least 40% choose it, when it was chosen for its score or by Stockfish, or when it is on your board; otherwise the piece is open. Recaptures and not-yet-castled don\'t count; a piece taken within those 6 moves doesn\'t count.',
    "Lines are merged bottom-up when no piece is fixed on two different squares (fixed against open counts half); a plan's square is the one fixed in at least 60% of its games.",
    'A plan whose position comes up in fewer than 2% of the games (real share from the start) joins the most similar plan.',
    'Ticked at the start: the plans in at least 10% of the games (the most played one always); the rarer ones are listed so you can tick them yourself.',
    'Board position: after the opponent move where the plan leaves the closest other line, plus the moves at least 70% play.',
    'Add variations: a board\'s own plan is the most played plan through its position; a new plan through a board\'s position "Continues from board N".',
    'By name: tick several names under Choose by name (e.g. every Maróczy Bind). Each name is scanned from its own position and gets its own card; then a "No …" card lists each opponent move (at least 2% of the games) that leaves your names, with the move you play there (most played, Stockfish as referee). Other move orders that reach a name\'s position count as that name.',
    'Create / Add: each new board gets its plan from Generate plan (at the Plan panel\'s depth): plan arrows, hidden reactions and "Key moves / Key reactions / Ideas" in its Description; when no plan can be made, the Description says why.'
  ]
};

export const HELP_OPENING_MAP: HelpTopic = {
  title: 'How the Opening map works',
  simple:
    "Scans the Lichess database from the opening's start (at your rating, Settings → Lichess) and proposes cards per level. Level 1: the moves to the opening's start. Level 2: single moves: your answer to one opponent move (rules of thumb, reactions) and your own threats. Level 3: every first opponent move after the opening's moves with at least 10% of the games. When your pieces almost always go to the same squares, a Plan card shows your setup in order until you castle or all your minor pieces but one are developed, with the opponent moves that change a step (3b). Otherwise a Reactions card: you play the line until your move no longer matters much, with the opponent's popular moves as branches. Level 4: from where level 3 ends, the middlegame plan: where your pieces still go and which opponent moves change it. Tick the cards you want; nothing is saved before Create. Levels 1 and 2 (Lichess) makes only the level 1 and 2 cards, a bit faster.",
  technical: [
    "Scan from the opening's start, 7 of your moves deep. Your move: the shared rule (or the one you pick under Your moves); opponent moves with at least 10% of the games there (and 30 games). The rules of thumb are found from this scan.",
    "Levels 2 and 3 follow fixed rules (the same as the Begrippen page). Main variants: from the opening's start every opponent move with at least 10% of the games; your move by the shared rule, and the same move everywhere it is sound (a move you already play in a heavier main variant wins); the opponent's most played move, and another one where it has 10% there and the position still has 1% of the start's games; a variant stops once you have castled and your knights and bishops are out, or after move 15.",
    "Level 2 \"Reaction: !X\": an opponent move (the same piece from the same square to the same square) in the positions of the main variants where it comes. A main variant is the opponent's first move after the opening's moves, plus every later split whose branch still has at least 10% of the games. Only what is common: the move comes in at least 5% of the games after the opening's moves, each answer too (a rarer answer is left out), and the answers together in at least 2 main variants (a move in one main variant only is part of that variant; taking back is the exception). Two tests first: your answer has to do with the move (it takes the piece that moved, moves or defends a piece it attacks, attacks that piece, or meets its threat; or players choose it at least twice as often, and 20 points more, after this move as after the opponent's other usual moves there), A: it takes a piece of yours and you can take back in two ways Stockfish finds at most 0.3 pawn apart: the board asks which, the chips say why not the other. B: one answer is left: one board. C: at most 3 answers (each at least 10%), each with a condition from a fixed list that holds in all its positions and none of the others: the square of your move is safe, a queen trade after the other move, a pin, an opponent move already played, castling, a piece of yours attacked (each only when it has to do with your move); only the most played may be \"else\". One answer without a condition: no card.",
    "On these boards the opponent's last move is yellow and what it threatens (or a piece of yours it attacks) is a red arrow before you answer (only what this move threatens, not an older threat); after your answer your own new threat appears as a red arrow too (dxc4 after d5), and the reason as a dotted line: a piece that defends, stops, pins or trades, green when it holds, red when not. A move already played or castling is said in words, not drawn.",
    "Level 2 ends with \"Level 2 summary\": every reaction on one screen, then one test of all of them mixed (each branch of a reaction that depends on the position is its own question), and Again for the ones you missed.",
    "Level 3 \"Your dark bishop\" and so on: per knight, bishop and the queen that the opening's moves have not developed yet, the first square it goes to in each main variant (later moves are level 4) (a piece that moves in less than 10% of the games gets no card). One square: one board. Several: one board per square with its condition, the most played square is \"else\", then a board with all squares.",
    "Level 4 \"Middlegame plan\": Generate plan (depth 3) from every position where a level 3 card ends (at most 8, most played first): your next moves by turn and the opponent moves (at least 10%) after which you play something else, hidden behind the plan arrow they belong to. End positions with the same key moves share one board.",
    "Levels: Settings → Study → Levels, or the Cards screen's Levels button. Cards made before 2026-12-31 with level 3a or 3b count as level 3."
  ]
};

export const HELP_YOUR_MOVE: HelpTopic = {
  title: 'Your move',
  simple:
    'Your move is the move that scores best for players at your rating (Settings → Lichess → Your rating), among the moves Stockfish finds sound. Variations and the Opening map use this rule; Generate plan uses it only when Stockfish is not ready.',
  technical: [
    'With Stockfish: your moves with at least 30 games and 10% of the games there; Stockfish (depth 12, only those moves) drops the ones more than 0.3 pawn worse than the best of them; of the rest the one with the best score for you wins (on a tie the most played). No move with 30 games: the main variations take Stockfish\'s best.',
    'Without Stockfish: candidates are your moves with at least 15% of the games.',
    'The most played one, unless a move played at least half as often scores at least 4 percentage points better for you.',
    'Stockfish ready but not answering: among the moves played at least half as often as the most played, its best wins when it is at least 0.5 pawn better.',
    'A move on your boards (Add variations) always wins.',
    'Database: one setting for the Explorer panel, Generate plan, Variations and the Opening map. Lichess: the games of your rating band and the band above (Lichess bands 1000, 1200, … 2200, 2500; not set: 2200–2500).'
  ]
};
