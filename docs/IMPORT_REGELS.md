# Import rules: opening import JSON and card-making rules

Read this before creating, importing or reviewing opening cards. The app checks every move and arrow itself (`src/importOpening.ts`), so a separate legality script isn't needed to guard against broken boards; the rules below are about content quality.

## Format `chess-playbook-import`, version 1

```json
{
  "format": "chess-playbook-import", "version": 1,
  "opening": { "name": "...", "start": "e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6 c4", "summary": "..." },
  "cards": [
    { "name": "...", "mode": "plan", "fastRevision": true,
      "boards": [
        { "moves": "e4 d5 exd5", "text": "...",
          "arrows": [ { "from": "d2", "to": "d4", "color": "green",
                        "notes": { "reason": "...", "next": "...",
                                   "responses": [ { "trigger": "!Nf6", "text": "...", "kind": "reaction" } ] } } ],
          "circles": [ { "square": "e5", "color": "red" } ] } ] } ]
}
```

- **Summary card** (`"mode": "summary"`, at most one per import): a Plan-like card shown first in Study with every arrow already drawn (nothing to reproduce, no score). An arrow may carry `"link": "<name of another card in this import>"`; in Study a link badge on the arrow opens that card in a look-only viewer. Add `"linkBoard": 2` to open only that board of the card (1 = first board); without it the viewer steps through all boards.
- **Reactions cards** (`"mode": "reactions"`, needs the app build with Reactions import): per board `moves` = the setup (where the board starts) and `line` = the recorded game after it, with variations in brackets as in PGN (a bracket is an alternative to the move just before it, nesting allowed), e.g. `"line": "d4 exd4 cxd4 Bb4+ Bd2 (Nc3 Nxe4 O-O Bxc3) Bxd2+ Nbxd2 d5"`. The first move is the main line. `arrows`/`circles` are optional; `text` is the board's description. The opponent's moves are played automatically in Study. Keep a line small: **at most 2 levels of variations** — one branching point with 2 opponent moves, and inside each of those at most one more branching point, never deeper. Keep each branch short (until the idea is clear); other options go in the text.
- `opening.start` (optional): the opening's start position as SAN from the standard start. "% of games" under each board counts from there, and a new board made in the app starts there. Every board must start with these moves. Without it the app takes the moves all boards start with.
- `moves`: SAN from the standard start position, space-separated. Check marks, `!`/`?` and `0-0` vs `O-O` are tolerated; every move must be legal.
- `color`: `green`, `orange`, `red`, `blue`, or a dark tint `darkGreen`, `darkOrange`, `darkRed`, `darkBlue` (a sub-group of its base colour, e.g. green = general plan, dark green = "after !Nc3"; study order green → dark green → orange → …). Arrows from an opponent piece are drawn dashed and appear by themselves in Study when their colour comes up. On a Summary, `"threat": "A"` (a capital letter, next to `from`/`to`) makes the arrow part of threat A: it is purple (no `color` needed), the opponent's move shows "!A" and the answers "A1", "A2" in the order given. Threats sit outside the colour order: in Study they are chips under the board ("!A Bg5") that you tap to draw the answers. `"myThreat": "A"` does the same for one of Jonas's own threats (teal): his threatening move shows "★A", opponent replies (dashed) appear by themselves in Study, his follow-up shows "A1", "A2"; arrows are studied in the order given. A circle can carry `"threat"` or `"myThreat"` too (no `color`): it takes the threat's colour and is shown only while that threat is studied (e.g. the conditions of a threat). `notes` are optional (`reason`, `next`, `responses`; `kind` is `reaction` or `exception`). `"belongsTo": "d1d2"` (Plan and Summary boards) makes a dark-tint arrow one of Generate plan's hidden reactions of the plan arrow with those squares on the same board (green, orange, red or blue): hidden until that arrow's badge is tapped; give them in pairs, the opponent's move first, then the answer.
- Limits: at most 60 cards, 8 boards per card, 40 arrows per board.

## Opening summary syntax (`opening.summary`)

- Tables use pipes. The header row starts with `#`. Put a blank line between tables. A new line inside a cell is `\n` (in JSON: `\\n`).
- Move colors: a plain move = green (always played), `?Move` = orange (depends on the opponent: played only after a certain opponent move; Jonas, 2026-12-05), `!Move` = red (the opponent plays it).
- Table kinds:
  - **Start**
  - **Reply**: `# Reply | Moves | Except`
  - **Piece**: `# Piece | Move | If`, with the pieces NQ (queenside knight), NK (kingside knight), BB (dark-squared bishop), BW (light-squared bishop), Q, R, K, P, and the suffix "later" for a piece's second move or later.

## Card styles (as in "Anti Scandinavian")

- **"Reactions: first move"** (`fastRevision`): one board per trigger, a red circle on the triggering piece, one green arrow, text "If !X => Y". Only for real threats: positions where one exact move is needed and anything else leaves Jonas clearly worse (e.g. a gambit pawn, a centre break, a pin). Quiet developing moves are not reactions. Always include: a move that attacks a piece (e.g. !d4 or !b4 against a bishop), a piece that lands on Jonas's half of the board (e.g. !Bg5), and a trade offer (e.g. !Be3).
- **"Rules of thumb"** (Jonas, 2026-12-08; `fastRevision`): a card of its own, separate from "Reactions: first move", with all of the opening's rules: an opponent move after which one answer is about the best move (at most 0.1 pawn from Stockfish's best) wherever the move comes (checked in at least two positions; one exception among four is allowed and named), however often players find it (after !a5 the knight on d4 jumps to b5). Not a move you play anyway (also about best when the opponent does nothing, e.g. Be3 after !Bg7) and not a move that is also about best after the opponent's other main moves there. A rule never contradicts a line of the opening: where a Specific line answers !X with another move, there is no rule "If !X => Y" (Scotch: no !c4 => Nb6 when the line plays 8...Ba6), unless that position is the one exception the rule names ("in 3 of the 4 positions checked"). A rule must come after that one move (Jonas, 2026-12-12: "after which move? When there is no one move after which it mostly happens, it is no rule of thumb"): castling or a pawn move that you play after anything is no rule; ...h6 is a rule after !Bg5 because it is played far more often right after !Bg5 than after the opponent's other moves. One board per rule: the position before the opponent's move, with that move and your answer as a pair in one dark tint, so the board shows after which move you play it; when the answer needs a piece on its square, the rule says so ("If !a5 => Ndb5 (when your knight is on d4)"). "Reactions: first move" then keeps only the plans' own reactions, never one for an opponent move a rule already answers.
- **No obvious reactions** (Jonas, 2026-12-07), on any card, as a threat or as a hidden reaction pair: no answer that only takes back where a shield already shows who takes back (If !Nxd4 => Bxd4, If !Bxc3 => Qxc3), and no answer that takes a free piece or wins material outright (If !Ng4 => Qxg4). The generators skip them (`obviousAnswer` in `src/planGenerator.ts`).
- **"Any time" reactions** (Jonas, 2026-12-08): a reaction in the dark tint of a plan move means "at this moment of the plan". When the answer is about the best move (at most 0.1 pawn from Stockfish's best) whenever the opponent plays that move, it is not tied to one plan move: put it on the Summary as an opponent threat (purple, a letter) and on "Rules of thumb" ("If !X => Y"), not as a dark arrow; a Plan board names it in its Description ("Any time: !X => Y"). Reactions that come up in fewer than 10% of the lines at their moment are left out.
- **A light colour is a turn** (Jonas, 2026-12-12): green is your next move, orange the one after it, and so on. On a Summary with opponent choices a move is light only when it is your next move (or the one after the light moves before it) in every branch; a general move that comes after a different first move per branch (the Scotch's ...d5 after ...bxc6 or ...Bb4) goes after each branch's answer in that branch's dark tint, numbered (dark green: !Nxc6, bxc6 1, d5 2).
- **A threat on the Summary threatens something** (Jonas, 2026-12-12: "why is Nd2 a threat?"): the opponent's move takes, gives check, pins, or attacks one of your pieces (a trade offer too) or an undefended pawn where it comes. A quiet developing move is never a threat.
- **Plan boards only for lines in at least 10% of the games** (Jonas, 2026-12-08): a "Key plans" / Variations board is for a plan whose position comes up in at least 10% of the games from the opening's start; rarer plans are not given a board (the most played plan always is). Rules of thumb are independent of this: they cover the whole opening. A plan whose position lies inside a Specific line starts at the end of that line (after its last opponent move) and says so ("the end of the card Specific line: 5.Nxc6, the plan goes on from there"), so the plan board never contradicts the line's move order.
- A move Jonas plays against (almost) everything (e.g. ...Nf6 in the Italian) is already on the board of every Key position; the Key board starts after it.
- **"Key: !..."** (`fastRevision`): board 1 holds the plan. The opponent's reactions are `responses` on the arrow.
- **Arrow colors group moves that belong together** (e.g. a6 + Ba7 green, d6 + Be6 orange, h6 + O-O red, Re8 + d5 blue). Use a new color for each group, so a plan with several groups uses all 4 colors; green is the group to play first. Never put unrelated moves in one color.
- **Critical lines with many variations** (gambits, forcing centre lines like c3 + d4, the Evans) get a real Reactions card (`"mode": "reactions"`, one recorded line with its variations), not a Plan card.
- The summary must match the cards: same moves in the same order.
- **Consistency first**: similar cards use the same move order and the same colour groups, unless the source gives a reason to differ. Without an engine, check the difference with the explorer: if both orders are played by masters and the scores differ by less than about 5 percentage points, pick the consistent order. A bigger gap, or a source that warns against it, is a real difference: keep it and explain it on the card.
- **Similar cards**: when a Key card differs from another card by one White move that is not a direct threat (e.g. !Nc3 instead of !c3), its text starts with "Same idea as '<other card>', but ..." and then lists every difference (another move order, a missing move, an extra move) with the reason why it is different here.
- **Key cards hold only Jonas's own plan**: no answers to White's moves or threats on the board, in `responses` or in the text (e.g. no Ba7 "after !Na4", no "If !Bxe6 => fxe6"). Those answers go on "Reactions: first move" or a "Reaction: !X" card. Exception (Jonas, 2026-12-05): Generate plan's hidden reaction pairs (dark arrows with `belongsTo`, shown only after tapping the plan arrow's badge) may stay on a plan board.
- **Own threats** (a move of Jonas that attacks something) get a "My threats" card of type Reactions: one board per threat, setup = a position from the source with Jonas to move, `line` = that one move. Conditions are circles on the board: green = something Jonas must have (e.g. a pawn that must already be played), red = an opponent pawn or piece that must still be there (e.g. a pawn that would give the attacked piece an escape square); explain them in the text.
- **Never turn one game into a rule.** A rule of thumb or a threat card needs the explorer to show that masters really play the move in such positions (walk the masters tree, e.g. `na5`-style search, at least a few dozen games). One source game is a reason for a branch at most, not a rule.
- **Rules of thumb** that hold in many positions (e.g. !Be3 => Bxe3; !Bg5 => h6, g5) go in the summary's Piece table, not as arrows on every board. "Reactions: first move" gets one board per trigger, never two boards with the same answer; the matching "Reaction: !X" card shows the plan that follows on one board. When there are few variations, that plan may run until all pieces are developed.
- Check every planned move against the source and the explorer, also moves Jonas suggests. If the source only plays a move after a preparing move (e.g. ...h5 only after ...Nh7, otherwise g5 hangs), say so instead of adding it.
- A move that is played by default (e.g. ...Nf6 when no pawn attacks the bishop) is never an arrow: it is already on the board.
- Cards describe **general plans**, not every White option at move 4 and every option at move 5. One plan card can cover several White moves that lead to the same kind of position.
- A Key board shows the whole plan with several arrows. A board with a single arrow is a rare exception and never true for all boards of a card. Don't fuss over the exact move order inside a plan.
- **Descriptions explain, they don't repeat the arrows** (Jonas, 2026-11-11): a board text, overview or summary line that only lists the moves already drawn (an arrow for Re8 and the text "Re8") adds nothing. Write what the moves are for, which order matters and why, what to watch for, and when the plan changes; name the moves only as part of that explanation.
- An arrow's `reason` says **why** the move is played (e.g. a6: "Room for Ba7, so the bishop survives !Na4"). Never write counters like "Plan (3/5)", and leave out obvious conditions (e.g. "after !cxd4" for ...Bb4+). Not every arrow needs a reason: skip it for obvious moves (e.g. ...d6 in a quiet setup, castling, plain development).
- Every `responses` trigger that refers to a piece or square needs the matching arrow on the board (e.g. "!Bxe6" only on the arrow that puts a piece on e6).
- **"Reaction: !X"** (not fast): the boards are the position right after the trigger in different situations; no follow-up boards. Continuations go in the text or in `responses`.

## Arrow rules

- Arrows must be playable in the order shown: free paths, pawn rules, never landing on your own piece.
- Castling only when the squares between king and rook are empty (so Nf3 comes before O-O).
- Color order: green, orange, red, blue. Don't skip a color.
- No duplicate trigger plus answer on "Reactions: first move".
- Texts only contain moves Jonas plays: never "do not ...", and no obvious resumptions (not "Qxf3" after Bxf3).
- On "Reactions: first move" use the same circles as on the matching board in the "Reaction" card.

## Lichess PGN

Arrows are `[%cal Gd2d4,Yg1f3,...]` (G/Y/R/B; orange is written Y) and circles are `[%csl Rg4]`.

The generator's export (`scripts/eval/pgn.ts`) makes one chapter per board with the moves from the standard start and the board's text as a comment: the board's own arrows by colour family (green and dark green G, orange and dark orange Y, red R, blue B; whose move an arrow is shows from the piece on its start square), a Reactions board followed by its line with variations. Each threat and the board's hidden reactions (`belongsTo`) get a chapter of their own on the same position: the opponent's move red, the answer green (the plan move a reaction belongs to orange), with the rule in words. An overview chapter at the opening's start holds the summary tables.
