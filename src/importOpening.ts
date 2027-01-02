// Turns a pasted "import text" (JSON, see FORMAT below) into a whole opening
// full of Plan cards. Nothing in here trusts the text: every move is played
// through the real chess engine (so an illegal move is an error, never a
// broken board) and every arrow/note is checked before anything is saved.
//
// FORMAT (version 1) — later a language model is meant to produce this from a
// PGN, but it can just as well be written by hand:
// {
//   "format": "chess-playbook-import", "version": 1,
//   "opening": { "summary": "optional text" },
//   "cards": [
//     { "name": "Qd8", "mode": "plan", "boards": [
//       { "moves": "e4 d5 exd5 Qxd5 Nc3 Qd8",      // SAN from the standard start position
//         "text": "description",
//         "arrows": [ { "from": "d2", "to": "d4", "color": "green",
//                       "notes": { "reason": "…", "next": "…",
//                                  "responses": [ { "trigger": "Nf6", "text": "…", "kind": "reaction" } ] } } ],
//         "circles": [ { "square": "e5", "color": "red" } ] } ] } ]
// }
// A "reactions" card instead records a game per board: "moves" is the setup
// (where the board starts) and "line" the recorded moves after it, with
// variations in brackets as in PGN — "d4 exd4 cxd4 Bb4+ Bd2 (Nc3 Nxe4) Bxd2+"
// makes Nc3 Nxe4 a branch instead of Bd2 Bxd2+. Arrows are not needed there.
// A "summary" card (at most one) is a Plan-like card shown first; its arrows
// may carry "link": "<name of another card in this import>".
import { MAX_BOARDS, startingPosition, toFen } from './chess';
import { allLegalMoves, createGameState, isPromotionMove, makeMove, type GameState } from './chessEngine';
import { cleanArrowNotes } from './arrowNotes';
import { addOpening, deleteOpening, saveCard, setOpeningSummary, uid } from './storage';
import type { Arrow, ArrowColor, ArrowNotes, ArrowResponse, BoardFace, BoardMove, BoardGhosts, GhostSquares, BoardRule, BoardSheet, BoardCompare, CompareMove, BoardSheetException, BoardSheetPiece, BoardSheetStep, Card, Circle, MoveNode, Opening, OpeningStartPosition, PieceRoute, PromotionPiece, ReactionBoard, RuleMark, RuleCond, RuleTake, RuleThreat, CardLevel } from './types';
import { isCardLevel } from './levels';

const MAX_BOARDS_PER_CARD = MAX_BOARDS;
const MAX_CARDS = 60;
const MAX_ARROWS_PER_BOARD = 40;
const SQUARE = /^[a-h][1-8]$/;
const COLORS: ArrowColor[] = ['green', 'darkGreen', 'orange', 'darkOrange', 'red', 'darkRed', 'blue', 'darkBlue', 'purple', 'darkPurple', 'teal', 'darkTeal'];
const THREAT_COLORS: ArrowColor[] = ['purple', 'darkPurple', 'teal', 'darkTeal'];
const LIGHT_COLORS: ArrowColor[] = ['green', 'orange', 'red', 'blue'];
const DARK_COLORS: ArrowColor[] = ['darkGreen', 'darkOrange', 'darkRed', 'darkBlue'];

class ImportError extends Error {
  readonly isImportError = true;
}
function fail(message: string): never {
  throw new ImportError(message);
}
function isImportError(e: unknown): e is ImportError {
  return typeof e === 'object' && e !== null && 'isImportError' in e;
}

// One recorded move of a Reactions line; `children[0]` is the main line.
export interface LineMove {
  san: string;
  from: string;
  to: string;
  promotion?: PromotionPiece;
  after: GameState;
  children: LineMove[];
}
interface ParsedBoard {
  history: BoardMove[];
  final: GameState;
  text: string;
  arrows: Arrow[];
  circles: Circle[];
  line: LineMove[]; // Reactions boards only; empty for Plan boards
  rule?: BoardRule;
  pieceRoutes?: PieceRoute[];
  sheet?: BoardSheet;
  ghosts?: BoardGhosts;
  compare?: BoardCompare;
}
interface ParsedCard {
  name: string;
  mode: 'plan' | 'reactions' | 'summary';
  fastRevision?: boolean;
  level?: CardLevel;
  summaryOf?: CardLevel; // the summary card at the end of that level
  boards: ParsedBoard[];
}
export interface ParsedImport {
  summary?: string;
  // The opening's start position: "opening.start" when given, else the
  // moves every board starts with (none: the standard position).
  start?: OpeningStartPosition;
  cards: ParsedCard[];
}
export type ParseResult = { ok: true; value: ParsedImport; boardCount: number } | { ok: false; error: string };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function optStr(v: unknown, where: string): string | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') fail(`${where} must be text.`);
  return v;
}

function stripFences(text: string): string {
  return text
    .trim()
    .replace(/^```[a-zA-Z]*\s*/, '')
    .replace(/\s*```$/, '')
    .trim();
}

// SAN comparison ignores check/mate marks, !/? and 0-0 vs O-O.
function normSan(s: string): string {
  return s.replace(/[+#!?]/g, '').replace(/0/g, 'O').replace(/e\.p\./g, '');
}

function sanTokens(moves: string): string[] {
  return moves
    .split(/\s+/)
    .map((t) => t.replace(/^\d+\.+/, ''))
    .filter((t) => t.length > 0 && !/^(\d+\.*|\*|1-0|0-1|1\/2-1\/2)$/.test(t));
}

function resolveSan(state: GameState, token: string): { from: string; to: string; promotion?: PromotionPiece } | null {
  const want = normSan(token);
  const castle = want === 'OO' || want === 'O-O' ? 'k' : want === 'OOO' || want === 'O-O-O' ? 'q' : null;
  const dest = castle ? null : (/([a-h][1-8])(?:=[QRBN])?$/.exec(want)?.[1] ?? null);
  if (!castle && !dest) return null;
  for (const m of allLegalMoves(state, state.turn)) {
    const piece = state.pieces[m.from];
    if (!piece) continue;
    if (castle) {
      if (piece[1] !== 'K') continue;
      const diff = m.to.charCodeAt(0) - m.from.charCodeAt(0);
      if (castle === 'k' ? diff !== 2 : diff !== -2) continue;
    } else if (m.to !== dest) {
      continue;
    }
    const promos: (PromotionPiece | undefined)[] = isPromotionMove(state, m.from, m.to) ? ['Q', 'R', 'B', 'N'] : [undefined];
    for (const promotion of promos) {
      const result = makeMove(state, m.from, m.to, promotion);
      const got = normSan(result.san);
      if (got === want || (castle && got === (castle === 'k' ? 'OO' : 'OOO'))) return { from: m.from, to: m.to, promotion };
    }
  }
  return null;
}

function playMoves(movesText: string, where: string): { history: BoardMove[]; final: GameState } {
  let state = createGameState(startingPosition(), 'w');
  const history: BoardMove[] = [];
  const played: string[] = [];
  for (const token of sanTokens(movesText)) {
    const found = resolveSan(state, token);
    if (!found) {
      fail(`${where}: the move "${token}" is not legal here${played.length > 0 ? ` (after ${played.join(' ')})` : ''}.`);
    }
    const result = makeMove(state, found.from, found.to, found.promotion);
    history.push({
      from: found.from,
      to: found.to,
      promotion: found.promotion,
      piecesAfter: { ...result.next.pieces },
      turnAfter: result.next.turn,
      castlingAfter: { ...result.next.castling },
      enPassantAfter: result.next.enPassant,
      arrowsAfter: [],
      circlesAfter: []
    });
    played.push(token);
    state = result.next;
  }
  return { history, final: state };
}

// Parses a Reactions line like "d4 exd4 cxd4 Bb4+ Bd2 (Nc3 Nxe4) Bxd2+" from
// `start`. A bracketed variation is an alternative to the move just before it,
// as in PGN, and variations can be nested.
function parseLine(lineText: string, start: GameState, where: string): LineMove[] {
  if (lineText.includes('{')) fail(`${where}: comments in { } are not supported in "line".`);
  const tokens = lineText.replace(/\(/g, ' ( ').replace(/\)/g, ' ) ').split(/\s+/).filter((t) => t.length > 0);
  const root: LineMove[] = [];
  interface Point {
    children: LineMove[];
    state: GameState;
  }
  let attach: Point = { children: root, state: start };
  let beforeLast: Point | null = null; // where the last move was played from
  const stack: { attach: Point; beforeLast: Point | null }[] = [];
  for (const raw of tokens) {
    if (raw === '(') {
      if (!beforeLast) fail(`${where}: a variation "(" must come right after a move.`);
      stack.push({ attach, beforeLast });
      attach = beforeLast;
      beforeLast = null;
      continue;
    }
    if (raw === ')') {
      const top = stack.pop();
      if (!top) fail(`${where}: there is a ")" without a matching "(".`);
      attach = top.attach;
      beforeLast = top.beforeLast;
      continue;
    }
    const token = raw.replace(/^\d+\.+/, '');
    if (token.length === 0 || /^(\d+\.*|\*|1-0|0-1|1\/2-1\/2)$/.test(token)) continue;
    const found = resolveSan(attach.state, token);
    if (!found) fail(`${where}: the move "${token}" in "line" is not legal here.`);
    const result = makeMove(attach.state, found.from, found.to, found.promotion);
    const node: LineMove = { san: result.san, from: found.from, to: found.to, promotion: found.promotion, after: result.next, children: [] };
    attach.children.push(node);
    beforeLast = attach;
    attach = { children: node.children, state: result.next };
  }
  if (stack.length > 0) fail(`${where}: a "(" in "line" is never closed.`);
  if (root.length === 0) fail(`${where}: a Reactions board needs a "line" with at least one move.`);
  return root;
}

function parseColor(v: unknown, where: string): ArrowColor {
  if (v === undefined) return 'green';
  if (v === 'yellow') return 'orange';
  if (typeof v === 'string' && (COLORS as string[]).includes(v)) return v as ArrowColor;
  return fail(`${where}: colour must be green, orange, red or blue, or darkGreen, darkOrange, darkRed or darkBlue (purple and teal only for threats).`);
}

function parseNotes(v: unknown, where: string): ArrowNotes | undefined {
  if (v === undefined || v === null) return undefined;
  if (!isRecord(v)) fail(`${where}: "notes" must be an object.`);
  const responses: ArrowResponse[] = [];
  if (v.responses !== undefined) {
    if (!Array.isArray(v.responses)) fail(`${where}: "responses" must be a list.`);
    v.responses.forEach((r: unknown, i: number) => {
      const w = `${where}, response ${i + 1}`;
      if (!isRecord(r)) return fail(`${w} must be an object.`);
      if (typeof r.text !== 'string') return fail(`${w} needs a "text".`);
      const kind = r.kind === undefined ? 'reaction' : r.kind;
      if (kind !== 'reaction' && kind !== 'exception') return fail(`${w}: "kind" must be "reaction" or "exception".`);
      responses.push({ trigger: optStr(r.trigger, `${w} trigger`) ?? '', text: r.text, kind });
    });
  }
  return cleanArrowNotes({
    reason: optStr(v.reason, `${where} reason`),
    next: optStr(v.next, `${where} next`),
    responses
  });
}

// Summary arrows: the card name an arrow links to, resolved to an id on import.
const LINK_NAME = Symbol('linkName');
// Optional "linkBoard": the board number (1 = first) of the linked card.
const LINK_BOARD = Symbol('linkBoard');
type ParsedArrow = Arrow & { [LINK_NAME]?: string; [LINK_BOARD]?: number };

function parseArrow(v: unknown, where: string, mode: 'plan' | 'reactions' | 'summary'): Arrow {
  if (!isRecord(v)) return fail(`${where} must be an object.`);
  if (v.link !== undefined) {
    if (mode !== 'summary') return fail(`${where}: only Summary cards can have a "link".`);
    if (typeof v.link !== 'string' || !v.link.trim()) return fail(`${where}: "link" must be the name of a card.`);
  }
  if (v.linkBoard !== undefined) {
    if (v.link === undefined) return fail(`${where}: "linkBoard" needs a "link".`);
    if (typeof v.linkBoard !== 'number' || !Number.isInteger(v.linkBoard) || v.linkBoard < 1) return fail(`${where}: "linkBoard" must be a board number like 2.`);
  }
  if (typeof v.from !== 'string' || !SQUARE.test(v.from) || typeof v.to !== 'string' || !SQUARE.test(v.to)) {
    return fail(`${where} needs "from" and "to" squares like "e2" and "e4".`);
  }
  if (v.from === v.to) return fail(`${where}: "from" and "to" are the same square.`);
  // Summary threats: "threat": "A" (an opponent threat, purple) or
  // "myThreat": "A" (one of yours, teal), a capital letter.
  const tag = parseThreatTag(v, where, mode);
  const color = tag ? tag.color : parseColor(v.color, where);
  if (!tag && THREAT_COLORS.includes(color)) return fail(`${where}: purple and teal are only for threats (add "threat": "A" or "myThreat": "A").`);
  // Generate plan's hidden reactions: "belongsTo": "d1d2" (the from and to of
  // a plan arrow on the same board, checked in parseBoard), a dark tint.
  if (v.belongsTo !== undefined) {
    if (mode === 'reactions') return fail(`${where}: "belongsTo" is only for Plan and Summary boards.`);
    if (typeof v.belongsTo !== 'string' || !/^[a-h][1-8][a-h][1-8]$/.test(v.belongsTo)) return fail(`${where}: "belongsTo" must be the squares of a plan arrow, like "d1d2".`);
    if (tag || v.link !== undefined) return fail(`${where}: an arrow with "belongsTo" can't be a threat or have a "link".`);
    if (!DARK_COLORS.includes(color)) return fail(`${where}: an arrow with "belongsTo" must be darkGreen, darkOrange, darkRed or darkBlue.`);
  }
  const parsed = parseNotes(v.notes, where);
  const notes = tag ? { ...parsed, ...tag.fields } : parsed;
  const arrow: ParsedArrow = { from: v.from, to: v.to, color, ...(notes ? { notes } : {}), ...(typeof v.belongsTo === 'string' ? { belongsTo: v.belongsTo } : {}) };
  if (typeof v.link === 'string') arrow[LINK_NAME] = v.link.trim();
  if (typeof v.linkBoard === 'number') arrow[LINK_BOARD] = v.linkBoard;
  return arrow;
}

function parseThreatTag(
  v: Record<string, unknown>,
  where: string,
  mode: 'plan' | 'reactions' | 'summary'
): { color: ArrowColor; fields: { threat?: string; myThreat?: string } } | undefined {
  if (v.threat === undefined && v.myThreat === undefined) return undefined;
  if (mode !== 'summary') return fail(`${where}: only Summary cards can have a "threat" or "myThreat".`);
  if (v.threat !== undefined && v.myThreat !== undefined) return fail(`${where}: use "threat" or "myThreat", not both.`);
  const letter = v.threat ?? v.myThreat;
  if (typeof letter !== 'string' || !/^[A-Z]$/.test(letter)) return fail(`${where}: a threat must be one capital letter, like "A".`);
  return v.threat !== undefined ? { color: 'purple', fields: { threat: letter } } : { color: 'teal', fields: { myThreat: letter } };
}

function parseCircle(v: unknown, where: string, mode: 'plan' | 'reactions' | 'summary'): Circle {
  if (!isRecord(v)) return fail(`${where} must be an object.`);
  if (typeof v.square !== 'string' || !SQUARE.test(v.square)) return fail(`${where} needs a "square" like "e5".`);
  const tag = parseThreatTag(v, where, mode);
  if (tag) return { square: v.square, color: tag.color, ...tag.fields };
  const color = parseColor(v.color, where);
  if (THREAT_COLORS.includes(color)) return fail(`${where}: purple and teal are only for threats.`);
  return { square: v.square, color };
}

function parseBoard(v: unknown, where: string, mode: 'plan' | 'reactions' | 'summary'): ParsedBoard {
  if (!isRecord(v)) return fail(`${where} must be an object.`);
  const movesText = v.moves === undefined ? '' : v.moves;
  if (typeof movesText !== 'string') return fail(`${where}: "moves" must be text like "e4 e5 Nf3".`);
  const { history, final } = playMoves(movesText, where);
  const arrowsRaw = v.arrows === undefined ? [] : v.arrows;
  if (!Array.isArray(arrowsRaw)) return fail(`${where}: "arrows" must be a list.`);
  if (mode === 'plan' && arrowsRaw.length === 0 && v.sheet === undefined && v.ghosts === undefined) return fail(`${where}: a Plan board needs at least one arrow (or a "sheet" or "ghosts").`);
  if (arrowsRaw.length > MAX_ARROWS_PER_BOARD) return fail(`${where}: at most ${MAX_ARROWS_PER_BOARD} arrows per board.`);
  const arrows = arrowsRaw.map((a: unknown, i: number) => parseArrow(a, `${where}, arrow ${i + 1}`, mode));
  arrows.forEach((a, i) => {
    if (!a.belongsTo) return;
    const owner = arrows.some((p) => !p.belongsTo && !p.notes?.threat && !p.notes?.myThreat && LIGHT_COLORS.includes(p.color) && p.from + p.to === a.belongsTo);
    if (!owner) fail(`${where}, arrow ${i + 1}: "belongsTo" "${a.belongsTo}" must be a green, orange, red or blue arrow on the same board.`);
  });
  const circlesRaw = v.circles === undefined ? [] : v.circles;
  if (!Array.isArray(circlesRaw)) return fail(`${where}: "circles" must be a list.`);
  const circles = circlesRaw.map((c: unknown, i: number) => parseCircle(c, `${where}, circle ${i + 1}`, mode));
  let line: LineMove[] = [];
  if (mode === 'reactions') {
    if (typeof v.line !== 'string') return fail(`${where}: a Reactions board needs a "line" like "d4 exd4 cxd4".`);
    line = parseLine(v.line, final, where);
  }
  if (mode === 'reactions' && (v.rule !== undefined || v.pieceRoutes !== undefined || v.ghosts !== undefined)) return fail(`${where}: "rule", "pieceRoutes" and "ghosts" are for Plan and Summary boards.`);
  const rule = v.rule === undefined ? undefined : parseRule(v.rule, `${where}, rule`, final, arrows);
  const pieceRoutes = v.pieceRoutes === undefined ? undefined : parsePieceRoutes(v.pieceRoutes, `${where}, pieceRoutes`, final);
  const sheet = v.sheet === undefined ? undefined : parseSheet(v.sheet, `${where}, sheet`, final, history.length);
  const ghosts = v.ghosts === undefined ? undefined : parseGhosts(v.ghosts, `${where}, ghosts`, final);
  if (v.compare !== undefined && mode !== 'reactions') return fail(`${where}: "compare" is for Reactions boards.`);
  const compare = v.compare === undefined ? undefined : parseCompare(v.compare, `${where}, compare`, final, history.length, line);
  return { history, final, text: optStr(v.text, `${where} text`) ?? '', arrows, circles, line, ...(rule ? { rule } : {}), ...(pieceRoutes ? { pieceRoutes } : {}), ...(sheet ? { sheet } : {}), ...(ghosts ? { ghosts } : {}), ...(compare ? { compare } : {}) };
}

// "compare" (level 2, 2026-12-25): { main, moves: [{ ply, same?, mainLine?,
// why? }] }. `ply` is a move of yours on the board's line (0 = its first
// move); `mainLine` the main variation's moves from the board's position up
// to and including that piece's move there (the importer works out its
// number, position and squares).
function parseCompare(v: unknown, where: string, start: GameState, startPly: number, line: LineMove[]): BoardCompare {
  if (!isRecord(v)) return fail(`${where} must be an object.`);
  if (typeof v.main !== 'string' || !v.main.trim()) return fail(`${where} needs a "main" (the most played variation's name).`);
  if (!Array.isArray(v.moves)) return fail(`${where} needs "moves", a list.`);
  const mainLineNodes: LineMove[] = [];
  for (let n: LineMove | undefined = line[0]; n; n = n.children[0]) mainLineNodes.push(n);
  let you: 'w' | 'b' | null = null;
  const moves = v.moves.map((m: unknown, i: number): CompareMove => {
    const w = `${where}, move ${i + 1}`;
    if (!isRecord(m)) return fail(`${w} must be an object.`);
    if (typeof m.ply !== 'number' || !Number.isInteger(m.ply) || m.ply < 0 || m.ply >= mainLineNodes.length) return fail(`${w}: "ply" must be a move on the board's line (0 to ${mainLineNodes.length - 1}).`);
    const before = m.ply === 0 ? start : mainLineNodes[m.ply - 1].after;
    you ??= before.turn;
    if (before.turn !== you) return fail(`${w}: "ply" ${m.ply} is not a move of the same side as the first one; only your moves are compared.`);
    if (m.same !== undefined && m.same !== true) return fail(`${w}: "same" can only be true.`);
    if (m.stays !== undefined && m.stays !== true) return fail(`${w}: "stays" can only be true.`);
    if (m.stays && (m.same || m.mainLine !== undefined)) return fail(`${w}: "stays" goes without "same" and "mainLine".`);
    const why = optStr(m.why, `${w} why`);
    let mainMove: CompareMove['mainMove'];
    if (m.mainLine !== undefined) {
      if (m.same) return fail(`${w}: a move that is the same has no "mainLine".`);
      if (typeof m.mainLine !== 'string' || !m.mainLine.trim()) return fail(`${w}: "mainLine" must be moves like "Nf6 e5 Nfd7 Bd3".`);
      const sans = m.mainLine.trim().split(/\s+/);
      let st = start;
      let last: { from: string; to: string; san: string } | null = null;
      let fen = '';
      let lastSide: 'w' | 'b' = st.turn;
      sans.forEach((san, k) => {
        if (k === sans.length - 1) {
          fen = toFen(st.pieces, st.turn, st.castling, st.enPassant);
          lastSide = st.turn;
        }
        const r = moveOn(st, san, `${w}, mainLine move ${k + 1}`);
        last = { from: r.from, to: r.to, san: r.san };
        st = r.next;
      });
      const lastMove = last as { from: string; to: string; san: string } | null;
      if (!lastMove) return fail(`${w}: "mainLine" is empty.`);
      const abs = startPly + sans.length - 1;
      if (lastSide !== you) return fail(`${w}: the last move of "mainLine" must be yours.`);
      const label = abs % 2 === 0 ? `${Math.floor(abs / 2) + 1}.${lastMove.san}` : `${Math.floor(abs / 2) + 1}...${lastMove.san}`;
      mainMove = { label, line: sans, fen, from: lastMove.from, to: lastMove.to };
    }
    return { ply: m.ply, ...(m.same ? { same: true } : {}), ...(mainMove ? { mainMove } : {}), ...(m.stays ? { stays: true } : {}), ...(why ? { why } : {}) };
  });
  return { main: v.main.trim(), moves };
}

// A move of `state` by its SAN, or an error naming where.
function moveOn(state: GameState, san: unknown, where: string): { from: string; to: string; san: string; next: GameState } {
  if (typeof san !== 'string' || !san.trim()) return fail(`${where} must be a move like "Bb4".`);
  const found = resolveSan(state, san.trim());
  if (!found) return fail(`${where}: "${san}" is not legal there.`);
  const r = makeMove(state, found.from, found.to, found.promotion);
  return { from: found.from, to: found.to, san: r.san, next: r.next };
}
function square(v: unknown, where: string): string {
  if (typeof v !== 'string' || !SQUARE.test(v)) return fail(`${where} must be a square like "e4".`);
  return v;
}

// "rule": { kind, n, trigger, answer, when, why, share, marks, contrast,
// triggers, leaves }: the board is the position before the opponent's move
// `trigger`, and the board's arrows hold that move and your `answer` (see
// types.ts BoardRule). With `leaves` (a piece that leaves a line) only your
// answer's arrow is needed.
// Levels 2 and 3 (2027-01-02, levelRules.ts): "rule": { kind: "reaction" |
// "piece" | "recapture", trigger (the opponent's move just played, SAN),
// answer (your move on the board's position; the board needs its arrow),
// last [from, to], threats [{from, to, label, gone, after}], conds [{from, to,
// label, ok}], branch {n, of}, full, when, why, share, takes [{san, text,
// conds}], title }.
function parseLevelRule(v: Record<string, unknown>, where: string, final: GameState, arrows: Arrow[]): BoardRule {
  const kind = v.kind as 'reaction' | 'piece' | 'recapture';
  const trigger = typeof v.trigger === 'string' && v.trigger.trim() ? v.trigger.trim() : fail(`${where}: "trigger" must be the opponent's move just played (SAN).`);
  const ans = moveOn(final, v.answer, `${where} "answer"`);
  if (!arrows.some((a) => a.from === ans.from && a.to === ans.to)) return fail(`${where}: the board needs an arrow for your answer ${ans.san} (${ans.from}-${ans.to}).`);
  const str = (x: unknown, w: string) => optStr(x, `${where} "${w}"`)?.trim() || undefined;
  const cond = (c: unknown, w: string): RuleCond => {
    if (!isRecord(c)) return fail(`${w} must be an object.`);
    const label = typeof c.label === 'string' && c.label.trim() ? c.label.trim() : fail(`${w}: "label" must say in words what the piece does.`);
    return { from: square(c.from, `${w} "from"`), to: square(c.to, `${w} "to"`), label, ok: c.ok === true };
  };
  const list = <T,>(x: unknown, max: number, w: string, f: (y: unknown, w2: string) => T): T[] | undefined => {
    if (x === undefined) return undefined;
    if (!Array.isArray(x) || x.length > max) return fail(`${where}: "${w}" must be a list of at most ${max}.`);
    return x.map((y, i) => f(y, `${where}, ${w} ${i + 1}`));
  };
  let last: [string, string] | undefined;
  if (v.last !== undefined) {
    if (!Array.isArray(v.last) || v.last.length !== 2) return fail(`${where}: "last" must be two squares.`);
    last = [square(v.last[0], `${where} "last" 1`), square(v.last[1], `${where} "last" 2`)];
  }
  const threats = list(v.threats, 4, 'threats', (t, w): RuleThreat => {
    if (!isRecord(t)) return fail(`${w} must be an object.`);
    const label = optStr(t.label, `${w} "label"`)?.trim();
    return { from: square(t.from, `${w} "from"`), to: square(t.to, `${w} "to"`), ...(label ? { label } : {}), ...(t.gone === true ? { gone: true } : {}), ...(t.after === true ? { after: true } : {}) };
  });
  const conds = list(v.conds, 4, 'conds', cond);
  const takes = list(v.takes, 3, 'takes', (t, w): RuleTake => {
    if (!isRecord(t)) return fail(`${w} must be an object.`);
    const san = typeof t.san === 'string' && t.san.trim() ? t.san.trim() : fail(`${w}: "san" must be a move.`);
    const text = typeof t.text === 'string' ? t.text.trim() : fail(`${w}: "text" must say why not.`);
    const cs = t.conds === undefined ? undefined : Array.isArray(t.conds) && t.conds.length <= 4 ? t.conds.map((c, i) => cond(c, `${w}, conds ${i + 1}`)) : fail(`${w}: "conds" must be a list of at most 4.`);
    return { san, text, ...(cs?.length ? { conds: cs } : {}) };
  });
  let branch: BoardRule['branch'];
  if (v.branch !== undefined) {
    const b = v.branch;
    if (!isRecord(b) || typeof b.n !== 'number' || typeof b.of !== 'number' || b.n < 1 || b.n > b.of || b.of > 8) return fail(`${where}: "branch" must be {n, of} with 1 ≤ n ≤ of ≤ 8.`);
    branch = { n: b.n, of: b.of };
  }
  const out: BoardRule = { kind, trigger, answer: ans.san };
  const full = str(v.full, 'full');
  const when = str(v.when, 'when');
  const why = str(v.why, 'why');
  const share = str(v.share, 'share');
  const title = str(v.title, 'title');
  return {
    ...out,
    ...(last ? { last } : {}),
    ...(threats?.length ? { threats } : {}),
    ...(conds?.length ? { conds } : {}),
    ...(takes?.length ? { takes } : {}),
    ...(branch ? { branch } : {}),
    ...(full ? { full } : {}),
    ...(when ? { when } : {}),
    ...(why ? { why } : {}),
    ...(share ? { share } : {}),
    ...(title ? { title } : {})
  };
}

function parseRule(v: unknown, where: string, final: GameState, arrows: Arrow[]): BoardRule {
  if (!isRecord(v)) return fail(`${where} must be an object.`);
  if (v.kind === 'reaction' || v.kind === 'piece' || (v.kind === 'recapture' && v.takes !== undefined)) return parseLevelRule(v, where, final, arrows);
  const kind = v.kind ?? 'step';
  if (kind !== 'step' && kind !== 'exception' && kind !== 'recapture') return fail(`${where}: "kind" must be "step", "exception" or "recapture".`);
  let n: number | undefined;
  if (v.n !== undefined) {
    if (typeof v.n !== 'number' || !Number.isInteger(v.n) || v.n < 1 || v.n > 99) return fail(`${where}: "n" must be a whole number from 1.`);
    n = v.n;
  }
  const trig = moveOn(final, v.trigger, `${where} "trigger"`);
  const ans = moveOn(trig.next, v.answer, `${where} "answer"`);
  const has = (m: { from: string; to: string }) => arrows.some((a) => a.from === m.from && a.to === m.to);
  let triggers: string[] | undefined;
  if (v.triggers !== undefined) {
    if (!Array.isArray(v.triggers) || v.triggers.length < 2 || v.triggers.length > 6 || v.triggers.some((s: unknown) => typeof s !== 'string' || !/^[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?[+#]?$|^O-O(-O)?[+#]?$/.test(s.trim())))
      return fail(`${where}: "triggers" must be a list of 2 to 6 opponent moves (SAN, like "Qf2").`);
    triggers = v.triggers.map((s: string) => s.trim());
    if (!triggers.includes(trig.san)) return fail(`${where}: "triggers" must include "trigger" (${trig.san}).`);
  }
  let leaves: BoardRule['leaves'];
  if (v.leaves !== undefined) {
    const l = v.leaves;
    const w = `${where}, leaves`;
    if (!isRecord(l)) return fail(`${w} must be an object.`);
    const piece = l.piece;
    if (piece !== 'K' && piece !== 'Q' && piece !== 'R' && piece !== 'B' && piece !== 'N' && piece !== 'P') return fail(`${w}: "piece" must be K, Q, R, B, N or P.`);
    if (!Array.isArray(l.keep) || l.keep.length === 0 || l.keep.length > 8) return fail(`${w}: "keep" must be a list of 1 to 8 squares (the piece's own square first).`);
    const keep = l.keep.map((s: unknown, i: number) => square(s, `${w} "keep" ${i + 1}`));
    const own = final.pieces[keep[0]];
    if (!own || own[1] !== piece || own[0] !== final.turn) return fail(`${w}: the opponent's ${piece} must stand on ${keep[0]} (the first "keep" square).`);
    if (trig.from !== keep[0]) return fail(`${w}: "trigger" must be a move of the piece on ${keep[0]}.`);
    let line: [string, string] | undefined;
    if (l.line !== undefined) {
      if (!Array.isArray(l.line) || l.line.length !== 2) return fail(`${w}: "line" must be two squares (your pinning piece, the end of the line).`);
      line = [square(l.line[0], `${w} "line" 1`), square(l.line[1], `${w} "line" 2`)];
    }
    let except: string[] | undefined;
    if (l.except !== undefined) {
      if (!Array.isArray(l.except) || l.except.length > 8 || l.except.some((s: unknown) => typeof s !== 'string' || !s.trim())) return fail(`${w}: "except" must be a list of at most 8 moves (SAN).`);
      except = l.except.map((s: string) => s.trim());
    }
    leaves = { piece, keep, ...(line ? { line } : {}), ...(except?.length ? { except } : {}) };
  }
  if (!leaves && !has(trig)) return fail(`${where}: the board needs an arrow for the opponent's move ${trig.san} (${trig.from}-${trig.to}).`);
  if (!has(ans)) return fail(`${where}: the board needs an arrow for your answer ${ans.san} (${ans.from}-${ans.to}).`);
  const marksRaw = v.marks === undefined ? [] : v.marks;
  if (!Array.isArray(marksRaw) || marksRaw.length > 6) return fail(`${where}: "marks" must be a list of at most 6.`);
  const marks = marksRaw.map((m: unknown, i: number): RuleMark => {
    const w = `${where}, mark ${i + 1}`;
    if (!isRecord(m)) return fail(`${w} must be an object.`);
    if (m.kind !== 'pin' && m.kind !== 'threat' && m.kind !== 'ring') return fail(`${w}: "kind" must be "pin", "threat" or "ring".`);
    const from = square(m.from, `${w} "from"`);
    const to = m.kind === 'ring' ? undefined : square(m.to, `${w} "to"`);
    const label = optStr(m.label, `${w} "label"`)?.trim();
    return { kind: m.kind, from, ...(to ? { to } : {}), ...(label ? { label } : {}) };
  });
  let contrast: BoardRule['contrast'];
  if (v.contrast !== undefined) {
    const c = v.contrast;
    const w = `${where}, contrast`;
    if (!isRecord(c) || typeof c.moves !== 'string') return fail(`${w} needs "moves" (where it starts, like "e4 e5 Nf3").`);
    const { final: cf } = playMoves(c.moves, w);
    const ct = moveOn(cf, c.trigger, `${w} "trigger"`);
    const ci = moveOn(ct.next, c.instead, `${w} "instead"`);
    const text = optStr(c.text, `${w} "text"`)?.trim() ?? '';
    contrast = { moves: c.moves.trim(), trigger: ct.san, instead: ci.san, text };
  }
  const opt = (k: 'when' | 'why' | 'share') => optStr(v[k], `${where} "${k}"`)?.trim() || undefined;
  const when = opt('when');
  const why = opt('why');
  const share = opt('share');
  return {
    kind,
    ...(n !== undefined ? { n } : {}),
    trigger: trig.san,
    answer: ans.san,
    ...(when ? { when } : {}),
    ...(why ? { why } : {}),
    ...(share ? { share } : {}),
    ...(marks.length ? { marks } : {}),
    ...(contrast ? { contrast } : {}),
    ...(triggers ? { triggers } : {}),
    ...(leaves ? { leaves } : {})
  };
}

// "pieceRoutes": [{ square, routes: [{ to, san, when, label, share }], note }]
function parsePieceRoutes(v: unknown, where: string, final: GameState): PieceRoute[] {
  if (!Array.isArray(v) || v.length > 16) return fail(`${where} must be a list of at most 16.`);
  return v.map((p: unknown, i: number): PieceRoute => {
    const w = `${where} ${i + 1}`;
    if (!isRecord(p)) return fail(`${w} must be an object.`);
    const sq = square(p.square, `${w} "square"`);
    if (!final.pieces[sq]) return fail(`${w}: there is no piece on ${sq}.`);
    if (!Array.isArray(p.routes) || p.routes.length === 0 || p.routes.length > 6) return fail(`${w}: "routes" must be a list of 1 to 6.`);
    const routes = p.routes.map((r: unknown, k: number) => {
      const rw = `${w}, route ${k + 1}`;
      if (!isRecord(r)) return fail(`${rw} must be an object.`);
      const to = square(r.to, `${rw} "to"`);
      const san = optStr(r.san, `${rw} "san"`)?.trim();
      if (!san) return fail(`${rw} needs "san" (the move, like "Bb4").`);
      const when = optStr(r.when, `${rw} "when"`)?.trim() ?? '';
      const label = optStr(r.label, `${rw} "label"`)?.trim();
      const share = optStr(r.share, `${rw} "share"`)?.trim();
      const color = r.color === undefined ? undefined : parseColor(r.color, `${rw} "color"`);
      return { to, san, when, ...(label ? { label } : {}), ...(share ? { share } : {}), ...(color ? { color } : {}) };
    });
    const note = optStr(p.note, `${w} "note"`)?.trim();
    return { square: sq, routes, ...(note ? { note } : {}) };
  });
}

// "sheet": the Summary as a sheet of rules of thumb (types.ts BoardSheet):
// { families: [{ title, label, share, path, steps: [{ n, kind, answer,
// triggers: [{ san, share }], path, why, recapture, note, vsMain }], exceptions: [{
// at, trigger, triggers, context, rejoins, anyTime, answer, share, path, why
// }] }], pieces: [{ square, moves: [{ san, to, families, step, exception,
// cond }] }] }. Every path is SAN from the board's own position ("Nxc6 bxc6
// e5", or a list) and is played through; each answer must be legal after it.
function parseSheet(v: unknown, where: string, final: GameState, ply: number): BoardSheet {
  if (!isRecord(v)) return fail(`${where} must be an object.`);
  const list = (x: unknown, w: string, min: number, max: number): unknown[] => {
    if (!Array.isArray(x) || x.length < min || x.length > max) return fail(`${w} must be a list of ${min} to ${max}.`);
    return x;
  };
  const share = (x: unknown, w: string): number => {
    if (typeof x !== 'number' || !(x >= 0 && x <= 1)) return fail(`${w} must be a number from 0 to 1.`);
    return x;
  };
  const int = (x: unknown, w: string, min: number, max: number): number => {
    if (typeof x !== 'number' || !Number.isInteger(x) || x < min || x > max) return fail(`${w} must be a whole number from ${min} to ${max}.`);
    return x;
  };
  const text = (x: unknown, w: string): string | undefined => optStr(x, w)?.trim() || undefined;
  // A path: played from the board's position; returns its SANs and where it ends.
  const path = (x: unknown, w: string): { sans: string[]; at: GameState } => {
    const tokens = typeof x === 'string' ? sanTokens(x) : Array.isArray(x) ? x : x === undefined ? [] : fail(`${w} must be moves like "Nxc6 bxc6 e5".`);
    if (tokens.length > 40) return fail(`${w}: at most 40 moves.`);
    let at = final;
    const sans = tokens.map((t: unknown, i: number) => {
      const m = moveOn(at, typeof t === 'string' ? t.replace(/^!/, '') : t, `${w}, move ${i + 1}`);
      at = m.next;
      return m.san;
    });
    return { sans, at };
  };
  const answer = (x: unknown, at: GameState, w: string): string => moveOn(at, typeof x === 'string' ? x.replace(/^!/, '') : x, w).san;
  const families = list(v.families, `${where} "families"`, 1, 8).map((f: unknown, fi: number) => {
    const fw = `${where}, family ${fi + 1}`;
    if (!isRecord(f)) return fail(`${fw} must be an object.`);
    const title = text(f.title, `${fw} "title"`);
    if (!title) return fail(`${fw} needs a "title" (e.g. "Mieses Variation").`);
    const steps = list(f.steps, `${fw} "steps"`, 1, 12).map((st: unknown, si: number): BoardSheetStep => {
      const sw = `${fw}, step ${si + 1}`;
      if (!isRecord(st)) return fail(`${sw} must be an object.`);
      if (st.kind !== 'if' && st.kind !== 'then') return fail(`${sw}: "kind" must be "if" or "then".`);
      const p = path(st.path, `${sw} "path"`);
      const triggers = (st.triggers === undefined ? [] : list(st.triggers, `${sw} "triggers"`, 0, 6)).map((t: unknown, ti: number) => {
        if (!isRecord(t) || typeof t.san !== 'string' || !t.san.trim()) return fail(`${sw}, trigger ${ti + 1} needs "san".`);
        return { san: t.san.trim().replace(/^!/, ''), share: share(t.share ?? 0, `${sw}, trigger ${ti + 1} "share"`) };
      });
      if (st.kind === 'if' && triggers.length === 0) return fail(`${sw}: an "if" step needs the opponent's move in "triggers".`);
      const why = text(st.why, `${sw} "why"`);
      const note = text(st.note, `${sw} "note"`);
      const vsMain = text(st.vsMain, `${sw} "vsMain"`);
      return {
        n: si + 1,
        kind: st.kind,
        answer: answer(st.answer, p.at, `${sw} "answer"`),
        triggers,
        path: p.sans,
        ...(why ? { why } : {}),
        ...(st.recapture === true ? { recapture: true } : {}),
        ...(note ? { note } : {}),
        ...(vsMain ? { vsMain } : {})
      };
    });
    const exceptions = (f.exceptions === undefined ? [] : list(f.exceptions, `${fw} "exceptions"`, 0, 8)).map((e: unknown, ei: number): BoardSheetException => {
      const ew = `${fw}, exception ${ei + 1}`;
      if (!isRecord(e)) return fail(`${ew} must be an object.`);
      const p = path(e.path, `${ew} "path"`);
      const trigger = text(e.trigger, `${ew} "trigger"`)?.replace(/^!/, '');
      if (!trigger) return fail(`${ew} needs "trigger" (the opponent's move).`);
      const triggers = e.triggers === undefined ? undefined : list(e.triggers, `${ew} "triggers"`, 1, 6).map((t, ti) => text(t, `${ew}, trigger ${ti + 1}`)?.replace(/^!/, '') ?? fail(`${ew}, trigger ${ti + 1} must be a move.`));
      const context = text(e.context, `${ew} "context"`);
      const why = text(e.why, `${ew} "why"`);
      return {
        at: int(e.at, `${ew} "at"`, 1, steps.length),
        trigger,
        ...(triggers ? { triggers } : {}),
        ...(context ? { context } : {}),
        ...(e.rejoins === true ? { rejoins: true } : {}),
        ...(e.anyTime === true ? { anyTime: true } : {}),
        answer: answer(e.answer, p.at, `${ew} "answer"`),
        share: share(e.share, `${ew} "share"`),
        path: p.sans,
        ...(why ? { why } : {})
      };
    });
    return { title, label: text(f.label, `${fw} "label"`) ?? '', share: share(f.share, `${fw} "share"`), path: path(f.path, `${fw} "path"`).sans, steps, exceptions };
  });
  const pieces = (v.pieces === undefined ? [] : list(v.pieces, `${where} "pieces"`, 0, 16)).map((p: unknown, pi: number): BoardSheetPiece => {
    const pw = `${where}, piece ${pi + 1}`;
    if (!isRecord(p)) return fail(`${pw} must be an object.`);
    const sq = square(p.square, `${pw} "square"`);
    const piece = final.pieces[sq];
    if (!piece) return fail(`${pw}: there is no piece on ${sq}.`);
    const moves = list(p.moves, `${pw} "moves"`, 1, 12).map((m: unknown, mi: number) => {
      const mw = `${pw}, move ${mi + 1}`;
      if (!isRecord(m)) return fail(`${mw} must be an object.`);
      const san = text(m.san, `${mw} "san"`);
      if (!san) return fail(`${mw} needs "san".`);
      const fams = list(m.families, `${mw} "families"`, 1, 8).map((x, k) => int(x, `${mw}, family ${k + 1}`, 0, families.length - 1));
      return {
        san,
        to: square(m.to, `${mw} "to"`),
        families: fams,
        step: int(m.step ?? 1, `${mw} "step"`, 1, 12),
        ...(m.exception === true ? { exception: true } : {}),
        cond: text(m.cond, `${mw} "cond"`) ?? 'then'
      };
    });
    return { square: sq, piece, moves };
  });
  return { fen: toFen(final.pieces, final.turn, final.castling, final.enPassant), ply, families, pieces };
}

// "ghosts": where your pieces go, as duplicates on the board's own position
// (types.ts BoardGhosts): { main: { title, share }, pieces: [{ square,
// spots: [{ to, san, main, label, note }], arrows: [{ from, to, san,
// provoked, label, note }] }], variations: [{ title, share, move: { from,
// to } }] }; a spot or arrow may carry "v" (index in "variations", none = the
// most played one) and "their" ({ from, to }: the threat it answers). Each
// "square" must hold a piece; the piece is taken from the position, "fen"
// from the board itself.
function parseGhosts(v: unknown, where: string, final: GameState): BoardGhosts {
  if (!isRecord(v)) return fail(`${where} must be an object.`);
  if (!isRecord(v.main)) return fail(`${where}: "main" must be an object with "title" and "share".`);
  const title = optStr(v.main.title, `${where} "main.title"`)?.trim() ?? '';
  const share = v.main.share;
  if (typeof share !== 'number' || share < 0 || share > 1) return fail(`${where}: "main.share" must be a number from 0 to 1.`);
  const mainSan = optStr(v.main.san, `${where} "main.san"`)?.trim().slice(0, 40) || undefined;
  if (!Array.isArray(v.pieces) || v.pieces.length === 0 || v.pieces.length > 16) return fail(`${where}: "pieces" must be a list of 1 to 16.`);
  const label = (x: unknown, w: string) => {
    const t = optStr(x, w)?.trim();
    if (t && t.length > 40) return fail(`${w} must be at most 40 characters.`);
    return t || undefined;
  };
  const squares = (x: unknown, w: string): GhostSquares | undefined => {
    if (x === undefined) return undefined;
    if (!isRecord(x)) return fail(`${w} must be an object with "from" and "to".`);
    return { from: square(x.from, `${w} "from"`), to: square(x.to, `${w} "to"`) };
  };
  const varsRaw = v.variations === undefined ? undefined : v.variations;
  if (varsRaw !== undefined && (!Array.isArray(varsRaw) || varsRaw.length > 5)) return fail(`${where}: "variations" must be a list of at most 5.`);
  const variations = varsRaw?.map((x: unknown, k: number) => {
    const vw = `${where}, variation ${k + 1}`;
    if (!isRecord(x)) return fail(`${vw} must be an object.`);
    const t = label(x.title, `${vw} "title"`);
    if (!t) return fail(`${vw} needs "title".`);
    if (typeof x.share !== 'number' || x.share < 0 || x.share > 1) return fail(`${vw}: "share" must be a number from 0 to 1.`);
    const move = squares(x.move, `${vw} "move"`);
    const san = label(x.san, `${vw} "san"`);
    return { title: t, share: x.share, ...(move ? { move } : {}), ...(san ? { san } : {}) };
  });
  const varOf = (x: unknown, w: string): number | undefined => {
    if (x === undefined) return undefined;
    if (typeof x !== 'number' || !Number.isInteger(x) || x < 0 || x >= (variations?.length ?? 0)) return fail(`${w} must be the number of one of the "variations" (from 0).`);
    return x;
  };
  const pieces = v.pieces.map((p: unknown, i: number) => {
    const w = `${where}, piece ${i + 1}`;
    if (!isRecord(p)) return fail(`${w} must be an object.`);
    const sq = square(p.square, `${w} "square"`);
    const piece = final.pieces[sq];
    if (!piece) return fail(`${w}: there is no piece on ${sq}.`);
    const spotsRaw = p.spots === undefined ? [] : p.spots;
    const arrowsRaw = p.arrows === undefined ? [] : p.arrows;
    if (!Array.isArray(spotsRaw) || spotsRaw.length > 8) return fail(`${w}: "spots" must be a list of at most 8.`);
    if (!Array.isArray(arrowsRaw) || arrowsRaw.length > 8) return fail(`${w}: "arrows" must be a list of at most 8.`);
    const spots = spotsRaw.map((x: unknown, k: number) => {
      const sw = `${w}, spot ${k + 1}`;
      if (!isRecord(x)) return fail(`${sw} must be an object.`);
      const to = square(x.to, `${sw} "to"`);
      const san = optStr(x.san, `${sw} "san"`)?.trim();
      if (!san) return fail(`${sw} needs "san".`);
      const lab = label(x.label, `${sw} "label"`);
      const note = label(x.note, `${sw} "note"`);
      const vi = varOf(x.v, `${sw} "v"`);
      const their = squares(x.their, `${sw} "their"`);
      return { to, san, main: x.main === true, ...(lab ? { label: lab } : {}), ...(note ? { note } : {}), ...(vi !== undefined ? { v: vi } : {}), ...(their ? { their } : {}) };
    });
    const arrows = arrowsRaw.map((x: unknown, k: number) => {
      const aw = `${w}, arrow ${k + 1}`;
      if (!isRecord(x)) return fail(`${aw} must be an object.`);
      const from = square(x.from, `${aw} "from"`);
      const to = square(x.to, `${aw} "to"`);
      if (from === to) return fail(`${aw}: "from" and "to" are the same square.`);
      const san = optStr(x.san, `${aw} "san"`)?.trim();
      if (!san) return fail(`${aw} needs "san".`);
      const lab = label(x.label, `${aw} "label"`);
      const note = label(x.note, `${aw} "note"`);
      const vi = varOf(x.v, `${aw} "v"`);
      const their = squares(x.their, `${aw} "their"`);
      return { from, to, san, provoked: x.provoked === true, ...(lab ? { label: lab } : {}), ...(note ? { note } : {}), ...(vi !== undefined ? { v: vi } : {}), ...(their ? { their } : {}) };
    });
    const staysRaw = p.stays === undefined ? [] : p.stays;
    if (!Array.isArray(staysRaw) || staysRaw.length > 8) return fail(`${w}: "stays" must be a list of at most 8.`);
    const stays = staysRaw.map((x: unknown, k: number) => {
      const tw = `${w}, stay ${k + 1}`;
      if (!isRecord(x)) return fail(`${tw} must be an object.`);
      const at = square(x.at, `${tw} "at"`);
      const san = optStr(x.san, `${tw} "san"`)?.trim();
      if (!san) return fail(`${tw} needs "san".`);
      const lab = label(x.label, `${tw} "label"`);
      const note = label(x.note, `${tw} "note"`);
      const vi = varOf(x.v, `${tw} "v"`);
      const their = squares(x.their, `${tw} "their"`);
      return { at, san, ...(lab ? { label: lab } : {}), ...(note ? { note } : {}), ...(vi !== undefined ? { v: vi } : {}), ...(their ? { their } : {}) };
    });
    if (spots.length + arrows.length + stays.length === 0) return fail(`${w} needs at least one spot, arrow or stay.`);
    return { square: sq, piece, spots, arrows, ...(stays.length ? { stays } : {}) };
  });
  return { fen: toFen(final.pieces, final.turn, final.castling, final.enPassant), main: { title, share, ...(mainSan ? { san: mainSan } : {}) }, ...(variations ? { variations } : {}), pieces };
}

export function parseOpeningImport(raw: string): ParseResult {
  try {
    const text = stripFences(raw);
    if (!text) fail('Paste the import text first.');
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      return fail('This is not valid import text. Paste the whole text exactly as you received it, starting with { and ending with }.');
    }
    if (!isRecord(data)) return fail('The import text must start with { and end with }.');
    if (data.format !== undefined && data.format !== 'chess-playbook-import') return fail('This text is not in the Chess Playbook import format.');
    if (data.version !== undefined && data.version !== 1) return fail('This import text is a newer version than the app understands.');
    if (!Array.isArray(data.cards) || data.cards.length === 0) return fail('The import text has no cards.');
    if (data.cards.length > MAX_CARDS) return fail(`At most ${MAX_CARDS} cards per import.`);
    let summary: string | undefined;
    let startText: string | undefined;
    if (data.opening !== undefined) {
      if (!isRecord(data.opening)) return fail('"opening" must be an object.');
      summary = optStr(data.opening.summary, '"opening.summary"')?.trim() || undefined;
      startText = optStr(data.opening.start, '"opening.start"')?.trim() || undefined;
    }
    let boardCount = 0;
    const cards = data.cards.map((c: unknown, ci: number): ParsedCard => {
      const where = `Card ${ci + 1}`;
      if (!isRecord(c)) return fail(`${where} must be an object.`);
      const name = typeof c.name === 'string' ? c.name.trim() : '';
      if (!name) return fail(`${where} needs a "name".`);
      if (c.mode !== undefined && c.mode !== 'plan' && c.mode !== 'reactions' && c.mode !== 'summary') {
        return fail(`${where} "${name}": "mode" must be "summary", "plan" or "reactions".`);
      }
      const mode = c.mode === 'reactions' || c.mode === 'summary' ? c.mode : 'plan';
      if (!Array.isArray(c.boards) || c.boards.length === 0) return fail(`${where} "${name}" has no boards.`);
      if (c.boards.length > MAX_BOARDS_PER_CARD) return fail(`${where} "${name}" has more than ${MAX_BOARDS_PER_CARD} boards.`);
      const boards = c.boards.map((b: unknown, bi: number) => parseBoard(b, `${where} "${name}", board ${bi + 1}`, mode));
      boardCount += boards.length;
      if (c.fastRevision !== undefined && typeof c.fastRevision !== 'boolean') return fail(`${where} "${name}": "fastRevision" must be true or false.`);
      if (c.level !== undefined && !isCardLevel(c.level)) return fail(`${where} "${name}": "level" must be "1", "2", "3" or "4" (older files: "3a", "3b").`);
      if (c.summaryOf !== undefined && (!isCardLevel(c.summaryOf) || mode !== 'plan')) return fail(`${where} "${name}": "summaryOf" must be a level ("2" or "3") on a Plan card.`);
      return { name, mode, boards, fastRevision: c.fastRevision === true ? true : undefined, ...(isCardLevel(c.level) ? { level: c.level } : {}), ...(isCardLevel(c.summaryOf) ? { summaryOf: c.summaryOf } : {}) };
    });
    if (cards.filter((c) => c.mode === 'summary').length > 1) return fail('An opening can have only one Summary card.');
    // Every link must name another card of this import.
    const names = new Set(cards.map((c) => c.name));
    cards.forEach((c) =>
      c.boards.forEach((b, bi) =>
        b.arrows.forEach((a, ai) => {
          const link = (a as ParsedArrow)[LINK_NAME];
          if (link && (!names.has(link) || link === c.name)) {
            fail(`Card "${c.name}", board ${bi + 1}, arrow ${ai + 1}: "link" must be the name of another card in this import ("${link}" isn't).`);
          }
          const linkBoard = (a as ParsedArrow)[LINK_BOARD];
          const linked = cards.find((o) => o.name === link);
          if (linkBoard !== undefined && linked && linkBoard > linked.boards.length) {
            fail(`Card "${c.name}", board ${bi + 1}, arrow ${ai + 1}: "linkBoard" ${linkBoard} doesn't exist ("${link}" has ${linked.boards.length} board${linked.boards.length === 1 ? '' : 's'}).`);
          }
        })
      )
    );
    const start = openingStart(cards, startText);
    return { ok: true, value: { summary, ...(start ? { start } : {}), cards }, boardCount };
  } catch (e) {
    if (isImportError(e)) return { ok: false, error: e.message };
    return { ok: false, error: 'Something went wrong while reading the import text.' };
  }
}

// The opening's start position (what "% of games" under a board counts from,
// and where a new board starts): "opening.start" when given (every board must
// start with those moves), else the moves all boards start with.
function openingStart(cards: ParsedCard[], startText: string | undefined): OpeningStartPosition | undefined {
  // A Reactions board without moves in front starts at the standard position
  // and plays its way to the opening's start (a level 1 card "The moves"):
  // its main line must go through the start instead.
  const all = cards.flatMap((c) => c.boards.map((b) => ({ b, standard: c.mode === 'reactions' && b.history.length === 0 && b.line.length > 0 })));
  const histories = all.filter((x) => !x.standard).map((x) => x.b.history);
  const same = (a: { from: string; to: string; promotion?: PromotionPiece }, b: { from: string; to: string; promotion?: PromotionPiece }) => a.from === b.from && a.to === b.to && a.promotion === b.promotion;
  const mainLine = (line: LineMove[]) => {
    const out: LineMove[] = [];
    for (let l = line; l.length > 0; l = l[0].children) out.push(l[0]);
    return out;
  };
  let moves: BoardMove[];
  if (startText) {
    moves = playMoves(startText, '"opening.start"').history;
    all.forEach(({ b, standard }, i) => {
      const h: { from: string; to: string; promotion?: PromotionPiece }[] = standard ? mainLine(b.line) : b.history;
      if (h.length < moves.length || moves.some((m, k) => !same(m, h[k]))) fail(`"opening.start" must be where every board starts (board ${i + 1} of the import doesn't${standard ? ': its moves from the standard start don\'t go through it' : ''}).`);
    });
  } else {
    moves = histories[0] ?? [];
    for (const h of histories.slice(1)) {
      let k = 0;
      while (k < moves.length && k < h.length && same(moves[k], h[k])) k++;
      moves = moves.slice(0, k);
    }
  }
  if (moves.length === 0) return undefined;
  const last = moves[moves.length - 1];
  return {
    pieces: { ...last.piecesAfter },
    turn: last.turnAfter,
    castling: { ...last.castlingAfter },
    enPassant: last.enPassantAfter,
    setupMoves: moves.map((m) => ({ ...m, piecesAfter: { ...m.piecesAfter }, castlingAfter: { ...m.castlingAfter }, arrowsAfter: [], circlesAfter: [] }))
  };
}

function cloneArrows(arrows: Arrow[]): Arrow[] {
  return JSON.parse(JSON.stringify(arrows)) as Arrow[];
}

// Plan boards keep one position and one move history on both faces (see
// types.ts): `back` carries the plan's arrows/circles/text — drawn on the
// last move's `arrowsAfter` when there is a history, on the face itself when
// the board is still the starting position — `front` just mirrors the position.
function buildBoard(order: number, pb: ParsedBoard): ReactionBoard {
  const last = pb.history.length;
  const faceFor = (isBack: boolean): BoardFace => ({
    pieces: { ...pb.final.pieces },
    turn: pb.final.turn,
    castling: { ...pb.final.castling },
    enPassant: pb.final.enPassant,
    arrows: isBack && last === 0 ? cloneArrows(pb.arrows) : [],
    circles: isBack && last === 0 ? pb.circles.map((c) => ({ ...c })) : [],
    text: isBack ? pb.text : '',
    moves: pb.history.map((m, i) => ({
      ...m,
      piecesAfter: { ...m.piecesAfter },
      castlingAfter: { ...m.castlingAfter },
      arrowsAfter: isBack && i === last - 1 ? cloneArrows(pb.arrows) : [],
      circlesAfter: isBack && i === last - 1 ? pb.circles.map((c) => ({ ...c })) : []
    }))
  });
  return {
    id: uid(),
    order,
    pieces: { ...pb.final.pieces },
    turn: pb.final.turn,
    castling: { ...pb.final.castling },
    enPassant: pb.final.enPassant,
    arrows: [],
    circles: [],
    setupMoves: [],
    recording: [],
    front: faceFor(false),
    back: faceFor(true),
    ...(pb.rule ? { rule: JSON.parse(JSON.stringify(pb.rule)) as BoardRule } : {}),
    ...(pb.pieceRoutes ? { pieceRoutes: JSON.parse(JSON.stringify(pb.pieceRoutes)) as PieceRoute[] } : {}),
    ...(pb.sheet ? { sheet: JSON.parse(JSON.stringify(pb.sheet)) as BoardSheet } : {}),
    ...(pb.ghosts ? { ghosts: JSON.parse(JSON.stringify(pb.ghosts)) as BoardGhosts } : {})
  };
}

// A Reactions board starting at `start` (reached by `history`), with `line`
// as the recorded move tree — used by the Opening map.
export function makeReactionsBoard(order: number, history: BoardMove[], start: GameState, text: string, line: LineMove[], sheet?: BoardSheet, compare?: BoardCompare): ReactionBoard {
  return buildReactionsBoard(order, { history, final: start, text, arrows: [], circles: [], line, ...(sheet ? { sheet } : {}), ...(compare ? { compare } : {}) });
}

// A Plan board for the position reached by `history` (from the standard
// start), with these arrows and text — also used by the Opening map.
export function makePlanBoard(
  order: number,
  history: BoardMove[],
  final: GameState,
  text: string,
  arrows: Arrow[],
  circles: Circle[] = [],
  extra: { rule?: BoardRule; pieceRoutes?: PieceRoute[]; sheet?: BoardSheet; ghosts?: BoardGhosts } = {}
): ReactionBoard {
  return buildBoard(order, { history, final, text, arrows, circles, line: [], ...extra });
}

function buildMoveNode(m: LineMove): MoveNode {
  return {
    id: uid(),
    san: m.san,
    from: m.from,
    to: m.to,
    promotion: m.promotion,
    piecesAfter: { ...m.after.pieces },
    turnAfter: m.after.turn,
    castlingAfter: { ...m.after.castling },
    enPassantAfter: m.after.enPassant,
    addedArrows: [],
    addedCircles: [],
    removedArrows: [],
    removedCircles: [],
    children: m.children.map(buildMoveNode)
  };
}

// Reactions boards start at the setup position (its moves kept as
// `setupMoves`, like a board set up in the editor) with the line as the
// recorded game tree; the description lives on `front` (see descriptionFace).
function buildReactionsBoard(order: number, pb: ParsedBoard): ReactionBoard {
  const faceFor = (isFront: boolean): BoardFace => ({
    pieces: { ...pb.final.pieces },
    turn: pb.final.turn,
    castling: { ...pb.final.castling },
    enPassant: pb.final.enPassant,
    arrows: [],
    circles: [],
    text: isFront ? pb.text : '',
    moves: []
  });
  return {
    id: uid(),
    order,
    pieces: { ...pb.final.pieces },
    turn: pb.final.turn,
    castling: { ...pb.final.castling },
    enPassant: pb.final.enPassant,
    arrows: cloneArrows(pb.arrows),
    circles: pb.circles.map((c) => ({ ...c })),
    setupMoves: pb.history.map((m) => ({ ...m, piecesAfter: { ...m.piecesAfter }, castlingAfter: { ...m.castlingAfter } })),
    recording: pb.line.map(buildMoveNode),
    front: faceFor(true),
    back: faceFor(false),
    ...(pb.sheet ? { sheet: JSON.parse(JSON.stringify(pb.sheet)) as BoardSheet } : {}),
    ...(pb.ghosts ? { ghosts: JSON.parse(JSON.stringify(pb.ghosts)) as BoardGhosts } : {}),
    ...(pb.compare ? { compare: JSON.parse(JSON.stringify(pb.compare)) as BoardCompare } : {})
  };
}

function buildCard(openingId: string, order: number, pc: ParsedCard): Card {
  return {
    id: uid(),
    openingId,
    order,
    name: pc.name,
    mode: pc.mode,
    boards: pc.boards.map((b, i) => (pc.mode === 'reactions' ? buildReactionsBoard(i, b) : buildBoard(i, b))),
    ...(pc.fastRevision ? { fastRevision: true } : {}),
    ...(pc.level ? { level: pc.level } : {}),
    ...(pc.summaryOf ? { summaryOf: pc.summaryOf } : {})
  };
}

// Creates the opening and all its cards. If anything fails halfway the
// half-made opening is removed again, so an import is all-or-nothing.
export async function importOpening(repertoireId: string, name: string, spec: ParsedImport): Promise<Opening> {
  const opening = await addOpening(repertoireId, name, spec.start);
  try {
    if (spec.summary) await setOpeningSummary(opening.id, spec.summary);
    const built = spec.cards.map((pc, i) => buildCard(opening.id, i, pc));
    // Summary links point at cards by name in the import text; now that every
    // card has its id, turn each name into that id.
    const idByName = new Map(built.map((c) => [c.name, c.id]));
    spec.cards.forEach((pc, ci) =>
      pc.boards.forEach((pb, bi) =>
        pb.arrows.forEach((a, ai) => {
          const link = (a as ParsedArrow)[LINK_NAME];
          if (!link) return;
          const face = built[ci].boards[bi].back;
          const target = face.moves.length > 0 ? face.moves[face.moves.length - 1].arrowsAfter : face.arrows;
          const linkBoard = (a as ParsedArrow)[LINK_BOARD];
          const linkedCard = built.find((c) => c.name === link);
          const linkBoardId = linkBoard !== undefined && linkedCard ? [...linkedCard.boards].sort((x, y) => x.order - y.order)[linkBoard - 1]?.id : undefined;
          target[ai] = { ...target[ai], notes: { ...target[ai].notes, linkCardId: idByName.get(link), ...(linkBoardId ? { linkBoardId } : {}) } };
        })
      )
    );
    for (const card of built) {
      await saveCard(card);
    }
  } catch (e) {
    await deleteOpening(opening.id);
    throw e;
  }
  return opening;
}
