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
    "Scans the Lichess database from the opening's start and proposes cards in the style of your Italian: a Summary with your plan and the opponent's main replies, a Specific line for each forcing try (captures and checks), a Reaction card when a quiet reply changes three or more of your moves, Rules of thumb (an opponent move after which one answer is about Stockfish's best wherever it comes, like !a5 => Ndb5) and Reactions: first move. Tick the cards you want; nothing is saved before Create.",
  technical: [
    "Scan from the opening's start, 6 of your moves deep. Your move: the shared rule (or the one you pick under Your moves); opponent moves with at least 15% of the games, a gambit (a move that leaves its piece or pawn en prise, like 4.b4 in the Italian) from 10%.",
    'At each opponent decision the followed moves get a plan signature (your moves common in the next 3 of yours); similar ones are merged. A decision with two or more groups, each at least 15% of all games (a gambit\'s group 10%), is a split (at most two levels deep).',
    "Summary at the opening's start: Generate plan from there for the light plan (green, orange, red, blue in order, no colour skipped); for each group of the first split the opponent's move and your answer in one dark tint, linked to its card (a quiet group that splits again later gives way to the groups of that later split); rules of thumb and then single-move reactions as threats A, B, … (at most 6); an answer is only drawn there when its piece stands on the square it starts from (or gets there by one of your light arrows), otherwise it stays on Reactions: first move",
    'Specific line (Reactions card) for a forcing group: two or more captures or checks in the first six moves, or a gambit (its line leaves the Summary\'s general plan alone); your moves and the opponent moves reached in at least 10% of all games, 4 of your moves deep.',
    'Reaction: !X (Plan card, its plan 5 of your moves deep) for a quiet group that changes 3 or more of your moves; otherwise only its dark pair on the Summary.',
    "Rules of thumb (Stockfish: the Lichess cloud analysis, else your phone): an opponent move (the same piece from the same square to the same square) that comes in at least two positions of the scan, with at least 30 games and 2% there. Your answer is a rule when it is at most 0.1 pawn from Stockfish's best in each of its 4 most played positions where it can be played (at least two; one of four may differ), is not obvious, never goes against a Specific line of the opening (where one answers that move, it plays the rule's answer, except in the one position the rule names as its exception), and is NOT about best when the opponent passes instead (then it is simply your plan, like Be3 after !Bg7) nor after the opponent's 2 most played other moves there. It must also come after this move: compared with the opponent's 5 most played other moves there, at least half of the games where it is played right after one of them come after this one, or it is played at least twice as often right after this move (!Bg5 => h6), in at least 30 games. And it must be THE move: the move most players choose there, a move they choose at least half as often, or at least 0.3 pawn better than the most played move by Stockfish (the board then says so). A rule the Summary already shows as a pair from the same position is left out. The board shows the position before the opponent's move, with that move and your answer in dark green. The board is the most played position where it holds; \"when your knight is on d4\" when the piece isn't there everywhere. At most 8 rules; without Stockfish, the older rule: a side move answered by the same move in at least 60% of the games.",
    'Where each piece goes (design 5, on the Summary): from the scan\'s start every line is followed and per piece its first move counts, weighted by its games (a piece still on its square at the end "stays"). Per destination its share of the piece\'s lines (from 10%, at most 4), the opponent move that tells it apart from the piece\'s other lines (in at least 60% of these lines and at least 0.3 less in the others: !e5 for ...Qe7), else the opponent move right before it, and what the move does; pawns only when they move in at least 30% of their lines. A Rules of thumb board asks the rule first and then shows why (what the opponent\'s move does, what your answer does), how often it is played, a pin or threat on the board and a counterexample: the opponent\'s other move after which the answer is not about Stockfish\'s best, with what players play there instead. A rule is an exception when its answer sends a piece where its routes never go.',
    'Reactions: first move: one board per single-move reaction of the plans (at most 6), drawn the same way, never for an opponent move a rule of thumb answers. Obvious answers never get a board or a threat: taking back where the shield already shows who takes back, or taking a free piece. A rule or reaction becomes a threat on the Summary only when the opponent\'s move really threatens something there (takes, gives check, pins, attacks a piece or an undefended pawn).',
    'Summary colours: a light colour is a turn (green = your next move). With opponent choices only the moves you play next in every branch stay light; a later general move goes after each branch\'s answer in that branch\'s dark tint, numbered, but only when it is your next move there in at least half of the games (a number means "and then you play this").',
    'The opening summary tables: Start, Reply and Piece.'
  ]
};

export const HELP_YOUR_MOVE: HelpTopic = {
  title: 'Your move',
  simple:
    'Your move is the one most players choose, unless another popular move scores clearly better or Stockfish finds it clearly stronger. Variations and the Opening map use this rule; Generate plan uses it only when Stockfish is not ready.',
  technical: [
    'Candidates: your moves with at least 15% of the games.',
    'The most played one, unless a move played at least half as often scores at least 4 percentage points better for you.',
    'Stockfish as referee: among the moves played at least half as often as the most played, its best (depth 12, only those moves) wins when it is at least 0.5 pawn better.',
    'A move on your boards (Add variations) always wins.',
    'Database: one setting for the Explorer panel, Generate plan, Variations and the Opening map.'
  ]
};
