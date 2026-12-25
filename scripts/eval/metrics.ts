// The automatic criteria of docs/DOEL_OPENINGEN.md. Every score is 0–1;
// `null` = does not apply to this opening. Thresholds are in THRESHOLDS
// (agreed with Jonas; do not lower them without asking).
import { parseOpeningImport } from '../../src/importOpening';
import { playLine } from '../../src/openingNames';
import { legalMovesFrom, makeMove, type GameState } from '../../src/chessEngine';
import { toFen } from '../../src/chess';
import { fetchExplorer, moveForSan } from '../../src/lichessExplorer';
import type { GenArrow, GenBoard, GenCard, GenOpening } from './spec';
import type { JonasRule } from './testset';
import { toImportJson } from './exporter';
import { coverage, isObvious } from './coverage';
import { checkPgn, toLichessPgn } from './pgn';
import { moveIdea } from '../../src/moveIdeas';
import { engineLinesFor, type EngineLines } from '../../src/planMaker';
import { linePaths } from './pipelines';
import { ghostChips } from '../../src/ghostSummary';
import { confronting } from '../../src/levelCards';

// Stockfish for b14/b15 (the same source as the generators: Lichess cloud,
// else Node Stockfish), set by main.ts before scoring.
let engine: EngineLines | null = null;
export function setMetricsEngine(e: EngineLines | null): void {
  engine = e;
}

export const THRESHOLDS = {
  a: { parse: 1, playable: 0.95, colourOrder: 0.9, duplicates: 1, sides: 1, pgn: 1 },
  b: 0.75,
  c: 1,
  d: 0.6,
  e: { cards: 10, boards: 24, arrowsSummary: 16, arrowsBoard: 10, boardsWithinArrows: 0.9 },
  f: 1,
  g: 0.8,
  h: 0.8
};

export interface Criterion {
  score: number | null;
  pass: boolean | null;
  parts: Record<string, number | null>;
  notes: string[];
}

export interface Scores {
  id: string;
  title: string;
  a: Criterion;
  b: Criterion;
  c: Criterion;
  d: Criterion;
  e: Criterion;
  f: Criterion;
  g: Criterion;
  h: Criterion;
  total: number;
  allPass: boolean;
}

const LIGHT = ['green', 'orange', 'red', 'blue'];
const MIN_GAMES = 30;
const GREEN_NEXT = 0.15;
const FOLLOW_NEXT = 0.5; // b13
const ALTERNATIVE = 0.15; // b13: an answer played right after the opponent's move this often is an alternative
const MARGIN = 10; // b14: centipawns from Stockfish's best
const CLOSE_SECOND = 0.5; // b15: an answer played at least this share of the most played move's games is a real choice
const NEED = 30; // b14: the plan move a reaction replaces is at least this much worse; b15: a rule's answer beats the most played move by this much

const mean = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null && !Number.isNaN(x));
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
};
const ratio = (ok: number, total: number) => (total ? ok / total : null);
const normSan = (s: string) => s.replace(/[+#!?]/g, '').replace(/0-0-0/g, 'O-O-O').replace(/0-0/g, 'O-O').trim();
const isThreat = (a: GenArrow) => typeof a.notes?.threat === 'string' || typeof a.notes?.myThreat === 'string';

function stateOf(b: GenBoard): GameState | null {
  const p = playLine(b.moves);
  return p ? p.states[p.states.length - 1] : null;
}

// Cards by role (names as the generators and Jonas's Italian use them).
// "Your threats" (level 3b) holds one move per board, like the rule cards.
const isFirstMoveStyle = (c: GenCard) => /^Reactions: first move|^Rules of thumb|^Your threats/i.test(c.name) || /^No |^Leaves your variations/.test(c.name);
const isReactionCard = (c: GenCard) => /^Reaction: /i.test(c.name);
// Level 2 "Setup: <variation>" and the level 4 boards per other variation:
// one arrow per piece from its square to where it ends (it may move twice).
const isSetupCard = (c: GenCard) => c.mode === 'plan' && (/^Setup(:|$)/.test(c.name) || c.level === '4');
const isKeyLike = (c: GenCard) => c.mode === 'plan' && !isFirstMoveStyle(c) && !isReactionCard(c);

const own = (a: GenArrow, st: GameState, color: 'w' | 'b') => st.pieces[a.from]?.[0] === color;
const isRuleCard = (c: GenCard) => /^Reactions: first move|^Rules of thumb/i.test(c.name);
const fenOf = (st: GameState) => toFen(st.pieces, st.turn, st.castling, st.enPassant);

// The opponent's move and your answer on a "Rules of thumb" / "Reactions:
// first move" board. Since the Scotch feedback (2026-12-12) the board is the
// position before the opponent's move, with that move and your answer as a
// dark pair (`drawn`); Jonas's Italian and the "No …" boards show the
// position after it with your answer only.
interface RuleView {
  before: GameState | null;
  after: GameState;
  trigger: string; // SAN
  triggerKey: string; // from+to
  answer: GenArrow | undefined;
  answerSan: string | null;
  drawn: boolean;
}
function ruleOf(b: GenBoard, color: 'w' | 'b'): RuleView | null {
  const p = playLine(b.moves);
  if (!p) return null;
  const st = p.states[p.states.length - 1];
  const opp = color === 'w' ? 'b' : 'w';
  // "If the queen leaves e2 and d3": only your answer is drawn; the rule's
  // own trigger is its example.
  if (b.rule?.leaves) {
    const mv = moveForSan({ ...st, turn: opp }, b.rule.trigger);
    if (mv) {
      try {
        const r = makeMove({ ...st, turn: opp }, mv.from, mv.to, mv.promotion);
        const answer = b.arrows.find((a) => !isThreat(a) && st.pieces[a.from]?.[0] === color);
        return { before: st, after: r.next, trigger: r.san, triggerKey: `${mv.from}${mv.to}`, answer, answerSan: answer ? sanAt(r.next, answer.from, answer.to, color) : null, drawn: true };
      } catch {
        return null;
      }
    }
  }
  const trig = b.arrows.find((a) => !isThreat(a) && st.pieces[a.from]?.[0] === opp);
  if (trig) {
    let after: GameState;
    let san: string;
    try {
      const r = makeMove({ ...st, turn: opp }, trig.from, trig.to);
      after = r.next;
      san = r.san;
    } catch {
      return null;
    }
    const answer = b.arrows.find((a) => a !== trig && !isThreat(a) && st.pieces[a.from]?.[0] === color);
    return { before: st, after, trigger: san, triggerKey: `${trig.from}${trig.to}`, answer, answerSan: answer ? sanAt(after, answer.from, answer.to, color) : null, drawn: true };
  }
  const answer = b.arrows.find((a) => own(a, st, color));
  const last = p.sans[p.sans.length - 1] ?? '';
  const before = p.states.length >= 2 ? p.states[p.states.length - 2] : null;
  const mv = before ? moveForSan(before, last) : null;
  return { before, after: st, trigger: last, triggerKey: mv ? `${mv.from}${mv.to}` : '', answer, answerSan: answer ? sanAt(st, answer.from, answer.to, color) : null, drawn: false };
}

// The games of `key` ("from+to") in the explorer answer for `st`.
function gamesOf(res: { moves: { san: string; games: number }[] }, st: GameState, key: string): number {
  return res.moves.find((m) => {
    const mv = moveForSan(st, m.san);
    return mv && `${mv.from}${mv.to}` === key;
  })?.games ?? 0;
}

function sanAt(st: GameState, from: string, to: string, color: 'w' | 'b'): string | null {
  try {
    return makeMove({ ...st, turn: color }, from, to).san;
  } catch {
    return null;
  }
}

// Dark and threat arrows tell a story in the order they are stored: the
// opponent's move first, then your answer (a threat: the trigger, then the
// answers; Generate plan's hidden reactions: opponent, yours, opponent,
// yours). The app decides whose move an arrow is from the piece on its start
// square, so each must start where its piece stands: an opponent's arrow not
// on one of your pieces (an empty square is fine for a threat: Jonas draws a
// later threat that way, and the app reads a threat's side from its kind;
// any other opponent arrow starts on an opponent piece or at the end of an
// earlier arrow of its story), yours on one of your pieces, or at the end of
// one of your light arrows or of an earlier arrow of the same story (a
// chain). Returns the arrows that start wrong.
function wrongSides(st: GameState, arrows: GenArrow[], you: 'w' | 'b'): GenArrow[] {
  const stories = new Map<string, GenArrow[]>();
  for (const a of arrows) {
    const k = typeof a.notes?.threat === 'string' ? `threat ${a.notes.threat}` : a.belongsTo ? `reveal ${a.belongsTo} ${a.color}` : a.color.startsWith('dark') ? `dark ${a.color}` : '';
    if (!k) continue;
    stories.set(k, [...(stories.get(k) ?? []), a]);
  }
  const lightEnds = new Set(arrows.filter((a) => !isThreat(a) && !a.belongsTo && LIGHT.includes(a.color)).map((a) => a.to));
  const wrong: GenArrow[] = [];
  for (const [k, story] of stories) {
    const pieces: Record<string, string | undefined> = { ...st.pieces };
    const ends = new Set<string>();
    story.forEach((a, i) => {
      const yours = k.startsWith('reveal') ? i % 2 === 1 : i > 0;
      // Two answers from the same square are alternatives: the piece stood
      // there on the board even when an earlier answer moved it.
      const p = pieces[a.from];
      const o = st.pieces[a.from];
      const threat = k.startsWith('threat');
      const ok = yours
        ? p?.[0] === you || o?.[0] === you || (!p && (lightEnds.has(a.from) || ends.has(a.from)))
        : !(p?.[0] === you && o?.[0] === you) && (threat || !!p || ends.has(a.from));
      if (!ok) wrong.push(a);
      if (p) {
        pieces[a.to] = p;
        delete pieces[a.from];
      }
      ends.add(a.to);
    });
  }
  return wrong;
}

// --- (a) technically correct -------------------------------------------
function criterionA(o: GenOpening): Criterion {
  const notes: string[] = [];
  const parsed = parseOpeningImport(toImportJson(o));
  if (!parsed.ok) notes.push(`parseOpeningImport: ${parsed.error}`);
  let playOk = 0;
  let playAll = 0;
  let orderOk = 0;
  let orderAll = 0;
  let sidesOk = 0;
  let sidesAll = 0;
  for (const c of o.cards) {
    if (c.mode === 'reactions') continue;
    for (const [bi, b] of c.boards.entries()) {
      let st = stateOf(b);
      if (!st) continue;
      if (o.pipeline !== 'gold' && !b.rule?.leaves && !isSetupCard(c)) {
        const told = b.arrows.filter((a) => typeof a.notes?.threat === 'string' || a.belongsTo || a.color.startsWith('dark'));
        const wrong = wrongSides(st, b.arrows, o.color);
        sidesAll += told.length;
        sidesOk += told.length - wrong.length;
        for (const a of wrong) if (notes.length < 12) notes.push(`starts wrong: ${c.name} board ${bi + 1} ${a.from}-${a.to} (${a.color}${typeof a.notes?.threat === 'string' ? ` threat ${a.notes.threat}` : ''})`);
      }
      // Light arrows are always yours (the opponent's are dark tints).
      const mine = b.arrows.filter((a) => !isThreat(a) && !a.belongsTo && LIGHT.includes(a.color));
      // A setup board: each arrow starts on a piece of yours, one per piece.
      if (isSetupCard(c)) {
        const froms = new Set<string>();
        // (The opponent's arrows say which variation it is: drawn for you.)
        for (const a of b.arrows.filter((x) => !isThreat(x) && !x.belongsTo && st!.pieces[x.from]?.[0] !== (o.color === 'w' ? 'b' : 'w'))) {
          playAll += 1;
          if (own(a, st, o.color) && !froms.has(a.from)) playOk += 1;
          else if (notes.length < 12) notes.push(`setup arrow without its own piece: ${c.name} board ${bi + 1} ${a.from}-${a.to}`);
          froms.add(a.from);
        }
        continue;
      }
      // They must be playable group by group in colour order (free paths, pawn
      // rules, the piece really there); the order inside a group is free.
      for (const col of LIGHT) {
        let pending = mine.filter((x) => x.color === col);
        playAll += pending.length;
        for (let progress = true; progress && pending.length; ) {
          progress = false;
          for (const a of pending) {
            if (!legalMovesFrom({ ...st, turn: o.color }, a.from).includes(a.to)) continue;
            st = { ...makeMove({ ...st, turn: o.color }, a.from, a.to).next, turn: o.color };
            pending = pending.filter((x) => x !== a);
            playOk += 1;
            progress = true;
            break;
          }
        }
        for (const a of pending) if (notes.length < 12) notes.push(`not playable: ${c.name} board ${bi + 1} ${a.from}-${a.to} (${a.color})`);
      }
      if (!isFirstMoveStyle(c)) {
        const used = LIGHT.filter((col) => mine.some((a) => a.color === col));
        if (used.length) {
          orderAll += 1;
          if (used.every((col, i) => col === LIGHT[i])) orderOk += 1;
          else if (notes.length < 12) notes.push(`colour skipped: ${c.name} board ${bi + 1} uses ${used.join(', ')}`);
        }
      }
    }
  }
  // No duplicate trigger plus answer on "Reactions: first move" or "Rules of thumb".
  let dupes = 0;
  let firstBoards = 0;
  for (const c of o.cards.filter(isRuleCard)) {
    const seen = new Set<string>();
    for (const b of c.boards) {
      firstBoards += 1;
      const r = ruleOf(b, o.color);
      const key = `${r?.trigger ?? ''}>${r?.answer ? `${r.answer.from}${r.answer.to}` : ''}`;
      if (seen.has(key)) dupes += 1;
      seen.add(key);
    }
  }
  // a6 the Lichess PGN (pgn.ts) replays, variations included.
  let pgnOk = 0;
  try {
    const chk = checkPgn(toLichessPgn(o));
    pgnOk = chk.problems.length ? 0 : 1;
    for (const p of chk.problems.slice(0, 4)) notes.push(`PGN: ${p}`);
  } catch (e) {
    notes.push(`PGN: ${e instanceof Error ? e.message : String(e)}`);
  }
  const parts = {
    parse: parsed.ok ? 1 : 0,
    playable: ratio(playOk, playAll) ?? 1,
    colourOrder: ratio(orderOk, orderAll) ?? 1,
    duplicates: firstBoards ? 1 - dupes / firstBoards : 1,
    // Hand-made openings use their own conventions: not measured.
    sides: o.pipeline === 'gold' ? null : (ratio(sidesOk, sidesAll) ?? 1),
    pgn: pgnOk
  };
  const t = THRESHOLDS.a;
  const pass =
    parts.parse >= t.parse && parts.playable >= t.playable && parts.colourOrder >= t.colourOrder && parts.duplicates >= t.duplicates && (parts.sides === null || parts.sides >= t.sides) && parts.pgn >= t.pgn;
  return { score: mean(Object.values(parts)), pass, parts, notes };
}

// --- (b) content rules of IMPORT_REGELS.md ------------------------------
const BOILERPLATE = /^(Key moves|Key reactions|Source|About \d|After |Plan \d|Also after|No plan drawn|Your plan here|Continues from|Play |It can still become|No .+ after|Leaves your variations)/i;
const SAN_TOKEN = /^(\d+\.+)?(O-O(-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?)[+#!?]*[,.;)]?$/;

function explains(text: string): boolean {
  return text.split('\n').some((raw) => {
    const line = raw.trim();
    if (!line || BOILERPLATE.test(line) || /·|\bboard \d|\bplan \d/.test(line)) return false;
    const words = line.replace(/^If !?\S+ => \S+/, '').split(/\s+/).filter(Boolean);
    const plain = words.filter((w) => !SAN_TOKEN.test(w.replace(/^[!?(]/, '')) && /[a-z]{2,}/i.test(w));
    return plain.length >= 3;
  });
}

function summaryMoves(summary: string): string[] {
  const out: string[] = [];
  let table = '';
  for (const raw of summary.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('#')) {
      table = line.slice(1).split('|')[0].trim().toLowerCase();
      continue;
    }
    if (table !== 'reply' || !line.includes('|')) continue;
    const cells = line.split('|').map((x) => x.trim());
    for (const tok of (cells[1] ?? '').split(/\s+/)) {
      if (!tok || tok.startsWith('!') || tok.startsWith('?')) continue;
      const t = tok.replace(/^\d+\.+/, '');
      if (SAN_TOKEN.test(t)) out.push(normSan(t));
    }
  }
  return [...new Set(out)];
}

// Your moves shown on the cards (arrows as SAN, "Key moves:" lines), for (b4) and (d2).
function cardMoves(o: GenOpening): Set<string> {
  const out = new Set<string>();
  for (const c of o.cards)
    for (const b of c.boards) {
      const st = stateOf(b);
      if (st)
        for (const a of b.arrows) {
          if (isThreat(a) || !own(a, st, o.color)) continue;
          const san = sanAt(st, a.from, a.to, o.color);
          if (san) out.add(normSan(san));
        }
      for (const m of b.text.matchAll(/Key moves:([^\n]*)/g)) for (const t of m[1].split(/\s+/)) if (SAN_TOKEN.test(t)) out.add(normSan(t));
      // A Reactions line (both sides' moves; the summary only names yours).
      for (const t of (b.line ?? '').replace(/[()]/g, ' ').split(/\s+/)) if (t && SAN_TOKEN.test(t)) out.add(normSan(t.replace(/^\d+\.+/, '')));
    }
  return out;
}

// Your plan moves: the summary's Reply rows, your light arrows on plan and
// summary boards (not first-move boards, threats or hidden reactions) and
// "Key moves:" lines.
function planMoves(o: GenOpening): Set<string> {
  const out = new Set(summaryMoves(o.summary ?? ''));
  for (const c of o.cards) {
    if (c.mode === 'reactions' || isFirstMoveStyle(c)) continue;
    for (const b of c.boards) {
      const st = stateOf(b);
      // A setup board's arrow runs from a piece to where it ends up (maybe
      // several moves away): named as the piece's last move (f8-a7 = Ba7,
      // the king to the g or c file = castling).
      if (st && isSetupCard(c)) {
        for (const a of b.arrows) {
          if (isThreat(a) || !own(a, st, o.color)) continue;
          const p = st.pieces[a.from]?.[1];
          if (!p) continue;
          if (p === 'K' && a.from[0] === 'e' && 'gc'.includes(a.to[0])) out.add(a.to[0] === 'g' ? 'O-O' : 'O-O-O');
          else out.add(p === 'P' ? a.to : `${p}${a.to}`);
        }
        continue;
      }
      if (st)
        for (const a of b.arrows) {
          if (isThreat(a) || a.belongsTo || !LIGHT.includes(a.color) || !own(a, st, o.color)) continue;
          const san = sanAt(st, a.from, a.to, o.color);
          if (san) out.add(normSan(san));
        }
      for (const m of b.text.matchAll(/Key moves:([^\n]*)/g)) for (const t of m[1].split(/\s+/)) if (SAN_TOKEN.test(t)) out.add(normSan(t));
    }
  }
  return out;
}

// The opponent move and your answer of single-answer boards ("Reactions:
// first move", "No …"), with the position after the opponent's move. Hidden
// reaction pairs are not checked here: their opponent move comes later in
// the game, so the board's position says nothing about how often it is played.
function answerChecks(o: GenOpening): { where: string; after: GameState; answer: string }[] {
  const out: { where: string; after: GameState; answer: string }[] = [];
  for (const c of o.cards)
    for (const [bi, b] of c.boards.entries()) {
      const st = stateOf(b);
      if (!st) continue;
      if (isFirstMoveStyle(c)) {
        const r = ruleOf(b, o.color);
        if (r?.answerSan) out.push({ where: `${c.name} board ${bi + 1}`, after: r.after, answer: r.answerSan });
      }
    }
  return out;
}

async function criterionB(o: GenOpening): Promise<Criterion> {
  const notes: string[] = [];
  // b1 consistency: on the boards of one card (similar positions) the same move
  // of yours keeps one colour group.
  let consOk = 0;
  let consAll = 0;
  for (const c of o.cards) {
    if (c.mode === 'reactions' || isFirstMoveStyle(c) || c.boards.length < 2) continue;
    const colours = new Map<string, Set<string>>();
    const boardsOf = new Map<string, number>();
    for (const b of c.boards) {
      const st = stateOf(b);
      if (!st) continue;
      const seen = new Set<string>();
      for (const a of b.arrows) {
        if (isThreat(a) || a.belongsTo || !LIGHT.includes(a.color) || !own(a, st, o.color)) continue;
        const k = normSan(sanAt(st, a.from, a.to, o.color) ?? `${a.from}${a.to}`);
        colours.set(k, new Set([...(colours.get(k) ?? []), a.color]));
        if (!seen.has(k)) boardsOf.set(k, (boardsOf.get(k) ?? 0) + 1);
        seen.add(k);
      }
    }
    for (const [k, n] of boardsOf) {
      if (n < 2) continue;
      consAll += 1;
      if (colours.get(k)!.size === 1) consOk += 1;
      else if (notes.length < 12) notes.push(`${c.name}: ${k} in ${[...colours.get(k)!].join(' and ')}`);
    }
  }
  const b1 = ratio(consOk, consAll);
  // b2 general plans: a plan board shows the plan with at least 2 arrows of yours.
  let planOk = 0;
  let planAll = 0;
  for (const c of o.cards) {
    if (c.mode !== 'plan' || isFirstMoveStyle(c)) continue;
    for (const b of c.boards) {
      const st = stateOf(b);
      if (!st) continue;
      planAll += 1;
      // A Summary sheet (level 4's "Other variations") shows the plan as its steps.
      if (b.sheet) {
        if (b.sheet.families.every((f) => f.steps.length >= 2)) planOk += 1;
        continue;
      }
      const mine = b.arrows.filter((a) => !isThreat(a) && !a.belongsTo && own(a, st, o.color));
      if (mine.length >= 2) planOk += 1;
    }
  }
  // b3 descriptions explain, they don't only list moves.
  const allBoards = o.cards.flatMap((c) => c.boards);
  const textBoards = o.cards.filter((c) => !isFirstMoveStyle(c)).flatMap((c) => c.boards);
  const b3 = ratio(textBoards.filter((b) => explains(b.text)).length, textBoards.length);
  // b4 summary = cards.
  let b4: number | null = null;
  if (o.summary) {
    const want = summaryMoves(o.summary);
    const have = cardMoves(o);
    const missing = want.filter((m) => !have.has(m));
    b4 = want.length ? (want.length - missing.length) / want.length : null;
    if (missing.length) notes.push(`summary moves not on a card: ${missing.join(' ')}`);
  }
  // b5 Key cards hold only your own plan (hidden reactions excepted, Jonas 2026-12-05).
  let keyOwn = 0;
  let keyAll = 0;
  for (const c of o.cards.filter(isKeyLike))
    for (const b of c.boards) {
      const st = stateOf(b);
      if (!st) continue;
      for (const a of b.arrows) {
        if (isThreat(a) || a.belongsTo) continue;
        // A level 4 setup board's opponent arrows say which variation it is.
        if (isSetupCard(c) && !own(a, st, o.color)) continue;
        keyAll += 1;
        if (own(a, st, o.color)) keyOwn += 1;
      }
    }
  // b6 never a rule from one game: every single answer is played in at least MIN_GAMES games.
  const checks = answerChecks(o);
  let supported = 0;
  for (const ch of checks) {
    try {
      const res = await fetchExplorer(toFen(ch.after.pieces, ch.after.turn, ch.after.castling, ch.after.enPassant), 'lichess');
      const m = res.moves.find((x) => normSan(x.san) === normSan(ch.answer));
      if (m && m.games >= MIN_GAMES) supported += 1;
      else if (notes.length < 12) notes.push(`answer with fewer than ${MIN_GAMES} games: ${ch.where} ${ch.answer} (${m?.games ?? 0})`);
    } catch {
      notes.push(`no explorer data: ${ch.where}`);
    }
  }
  // b7 Reactions lines stay small: at most 2 levels of variations.
  const reactionBoards = o.cards.filter((c) => c.mode === 'reactions').flatMap((c) => c.boards);
  const depth = (line: string) => {
    let d = 0;
    let max = 0;
    for (const ch of line) {
      if (ch === '(') max = Math.max(max, ++d);
      if (ch === ')') d -= 1;
    }
    return max;
  };
  const b7 = ratio(reactionBoards.filter((b) => depth(b.line ?? '') <= 2).length, reactionBoards.length);
  // b8 texts only contain moves you play: never "do not …".
  const b8 = ratio(allBoards.filter((b) => !/\b(do not|don't|never)\b/i.test(b.text)).length, allBoards.length);
  const more = { ...(await rulesAndColours(o, notes)), ...(await followUpsAndSoundness(o, notes)) };
  const parts = { b1, b2: ratio(planOk, planAll), b3, b4, b5: ratio(keyOwn, keyAll), b6: ratio(supported, checks.length), b7, b8, ...more };
  const score = mean(Object.values(parts));
  return { score, pass: score === null ? null : score >= THRESHOLDS.b, parts, notes };
}

// b9–b12 (Jonas's Scotch feedback, 2026-12-12).
// b9 green is your next move: on Summary and plan boards your green arrows
//    are your next move in at least GREEN_NEXT of the games from the board's
//    position (after the opponent's usual replies when it is the opponent's
//    move): a popular next move (15%, as for "your move" in ownMove.ts), not
//    necessarily the most played one (Jonas's own Bg4 on his Italian's
//    Reaction: !Bg5 is played in 21%). The Scotch's light-green d5 came after
//    ...bxc6 or ...Bb4 (0%). Not for the boards Generate plan draws (Key
//    plans, Variations and the name cards): it picks your next move with
//    Stockfish among the moves that fit most lines, also when few players
//    choose it, and its panel says so ("Not the most played move").
// b10 a rule board shows after which move it comes: the opponent's move as an
//    arrow on the position before it, with your answer.
// b11 a rule's answer comes after its move: at the board's position, of the
//    games where the answer is played right after one of the opponent's
//    usual moves, at least half come after this one, or it is played at
//    least twice as often after this move as after the others (Jonas's own
//    !Bg5 => h6); and in at least MIN_GAMES games after it (castling that
//    comes after anything is no rule).
// b12 a threat on the Summary threatens something where it comes: it takes,
//    gives check, pins, or attacks a piece or an undefended pawn ("why is Nd2
//    a threat?"). Checked in the position of the board it links to (before
//    the move), else on the Summary when it can be played there; a later
//    threat that can't be played on the Summary and links nowhere (Jonas
//    draws !Bg5 with the pawn still on d2) is not counted.
// b13–b15 (Jonas's second Scotch feedback, 2026-12-12).
// b13 a numbered dark arrow of yours on the Summary is "and then you play
//    this": your next move after the previous one in at least FOLLOW_NEXT of
//    the games (the opponent's replies in between weighted by their games),
//    or an alternative answer played right after the opponent's move in at
//    least ALTERNATIVE of the games. The Scotch's dark orange d5 after ...Bb4
//    (0%) and dark green d5 after ...bxc6 (6.Bd3 only, 21%) failed.
// b14 a hidden reaction (Arrow.belongsTo) is right on its board: with the
//    opponent's move played there, your answer is at most MARGIN from
//    Stockfish's best and the plan move it replaces is at least NEED worse
//    (or can't be played). !Ba3 => f6 on the Mieses board hung the queen.
// b15 a rule of thumb is THE move: on its board the answer is the most played
//    move, or played at least CLOSE_SECOND as often as it (the Italian's
//    !Bg5 => h6 next to d6), or Stockfish rates it at least NEED better than
//    the most played one (!Qf3 => Re8 was one of five equal moves, played in
//    3%).
async function followUpsAndSoundness(o: GenOpening, notes: string[]): Promise<Record<string, number | null>> {
  const you = o.color;
  const opp = you === 'w' ? 'b' : 'w';
  const forYou = (cp: number) => (you === 'w' ? cp : -cp);
  const read = async (st: GameState) => {
    try {
      return await fetchExplorer(fenOf(st), 'lichess');
    } catch {
      return null;
    }
  };
  const total = (r: { moves: { games: number }[] }) => r.moves.reduce((x, m) => x + m.games, 0);
  const play = (st: GameState, from: string, to: string): GameState | null => {
    try {
      return makeMove(st, from, to).next;
    } catch {
      return null;
    }
  };
  async function values(st: GameState, keys: string[]): Promise<{ best: number; v: (number | null)[] } | null> {
    if (!engine) return null;
    const top = await engineLinesFor(engine, st);
    if (!top || top.length === 0) return null;
    const best = Math.max(...top.map((l) => forYou(l.cp)));
    const v: (number | null)[] = [];
    for (const key of keys) {
      const hit = top.find((l) => `${l.from}${l.to}` === key);
      if (hit) {
        v.push(forYou(hit.cp));
        continue;
      }
      const one = await engineLinesFor(engine, st, [key]);
      const got = one?.find((l) => `${l.from}${l.to}` === key);
      v.push(got ? forYou(got.cp) : null);
    }
    return { best, v };
  }

  // b13
  let followOk = 0;
  let followAll = 0;
  for (const c of o.cards.filter((x) => x.mode === 'summary' || /^Summary/i.test(x.name)))
    for (const b of c.boards) {
      const st = stateOf(b);
      if (!st) continue;
      const families = new Map<string, GenArrow[]>();
      for (const a of b.arrows) {
        if (isThreat(a) || a.belongsTo || !a.color.startsWith('dark')) continue;
        families.set(a.color, [...(families.get(a.color) ?? []), a]);
      }
      for (const [color, arrows] of families) {
        // Whose arrow: the piece on its square, else the side of an earlier arrow ending there.
        const side = new Map<GenArrow, 'w' | 'b'>();
        for (const a of arrows) {
          const p = st.pieces[a.from];
          const prev = [...side.entries()].reverse().find(([x]) => x.to === a.from);
          const sd = p ? (p[0] as 'w' | 'b') : prev?.[1];
          if (sd) side.set(a, sd);
        }
        const oppArrow = arrows.find((a) => side.get(a) === opp);
        const owns = arrows.filter((a) => side.get(a) === you);
        if (!oppArrow || owns.length < 2) continue;
        const base: GameState = st.turn === opp ? st : { ...st, turn: opp, enPassant: null };
        const afterOpp = play(base, oppArrow.from, oppArrow.to);
        if (!afterOpp) continue;
        const resOpp = await read(afterOpp);
        let nodes: GameState[] = [];
        const first = play(afterOpp, owns[0].from, owns[0].to);
        if (first) nodes = [first];
        for (const a of owns.slice(1)) {
          const key = `${a.from}${a.to}`;
          followAll += 1;
          const direct = resOpp && total(resOpp) ? gamesOf(resOpp, afterOpp, key) / total(resOpp) : 0;
          // Your next move after the previous arrow, over the opponent's replies.
          // Checked first: a move that is both (6.e5 Nd5 is also played at once)
          // is a follow-up, so the next arrow is judged after it, not after the
          // previous one (the Summary preview of 2026-12-17 found this).
          let acc = 0;
          let wsum = 0;
          const next: GameState[] = [];
          for (const n of nodes) {
            const res = await read(n);
            if (!res) continue;
            for (const m of res.moves.filter((x) => x.games >= MIN_GAMES).slice(0, 6)) {
              const mv = moveForSan(n, m.san);
              const q = mv ? play(n, mv.from, mv.to) : null;
              if (!q) continue;
              const r2 = await read(q);
              wsum += m.games;
              if (!r2 || !total(r2)) continue;
              const share = gamesOf(r2, q, key) / total(r2);
              acc += m.games * share;
              const after = share > 0 ? play(q, a.from, a.to) : null;
              if (after) next.push(after);
            }
          }
          const share = wsum ? acc / wsum : 0;
          if (share >= FOLLOW_NEXT) {
            followOk += 1;
            nodes = next.slice(0, 3);
          } else if (direct >= ALTERNATIVE) {
            followOk += 1;
          } else {
            if (notes.length < 16) notes.push(`numbered dark ${a.from}-${a.to} (${color}) is not your next move: ${Math.round(share * 100)}% of the games`);
            nodes = next.slice(0, 3);
          }
        }
      }
    }

  // b14
  let soundOk = 0;
  let soundAll = 0;
  for (const c of o.cards)
    for (const [bi, b] of c.boards.entries()) {
      const hidden = b.arrows.filter((a) => a.belongsTo);
      if (hidden.length === 0 || !engine) continue;
      const st = stateOf(b);
      if (!st) continue;
      const base: GameState = st.turn === opp ? st : { ...st, turn: opp, enPassant: null };
      for (let i = 0; i + 1 < hidden.length; i += 2) {
        const [trig, ans] = [hidden[i], hidden[i + 1]];
        const after = play(base, trig.from, trig.to);
        if (!after) continue;
        const plan = trig.belongsTo!;
        const planLegal = after.pieces[plan.slice(0, 2)]?.[0] === you && legalMovesFrom(after, plan.slice(0, 2)).includes(plan.slice(2, 4));
        const vals = await values(after, [`${ans.from}${ans.to}`, ...(planLegal ? [plan] : [])]);
        if (!vals) continue;
        soundAll += 1;
        const [va, vp] = vals.v;
        const ok = va !== null && va >= vals.best - MARGIN && (!planLegal || vp === null || vp <= va - NEED);
        if (ok) soundOk += 1;
        else if (notes.length < 16)
          notes.push(`hidden reaction not right on its board: ${c.name} board ${bi + 1} ${trig.from}-${trig.to} => ${ans.from}-${ans.to} (answer ${va === null ? '?' : ((vals.best - va) / 100).toFixed(1)} from best${planLegal && vp !== null && va !== null ? `, plan move ${((va - vp) / 100).toFixed(1)} worse` : ''})`);
      }
    }

  // b15
  let ruleOk = 0;
  let ruleAll = 0;
  for (const c of o.cards.filter((x) => /^Rules of thumb/i.test(x.name)))
    for (const [bi, b] of c.boards.entries()) {
      const r = ruleOf(b, you);
      if (!r || !r.answer) continue;
      const res = await read(r.after);
      const most = res?.moves[0];
      const mv = most ? moveForSan(r.after, most.san) : null;
      if (!mv) continue;
      const ansKey = `${r.answer.from}${r.answer.to}`;
      const mostKey = `${mv.from}${mv.to}`;
      const ansGames = res!.moves.find((m) => {
        const am = moveForSan(r.after, m.san);
        return am && `${am.from}${am.to}` === ansKey;
      })?.games ?? 0;
      if (mostKey === ansKey || ansGames >= CLOSE_SECOND * most!.games) {
        ruleAll += 1;
        ruleOk += 1;
        continue;
      }
      const vals = await values(r.after, [ansKey, mostKey]);
      if (!vals) continue;
      ruleAll += 1;
      const [va, vm] = vals.v;
      if (va !== null && vm !== null && va >= vm + NEED) ruleOk += 1;
      else if (notes.length < 16) notes.push(`rule is one of several moves: ${c.name} board ${bi + 1} !${r.trigger} => ${r.answerSan} (most played ${most!.san}${va !== null && vm !== null ? `, ${((va - vm) / 100).toFixed(1)} pawn` : ''})`);
    }
  return { b13: ratio(followOk, followAll), b14: ratio(soundOk, soundAll), b15: ratio(ruleOk, ruleAll) };
}

async function rulesAndColours(o: GenOpening, notes: string[]): Promise<Record<string, number | null>> {
  const opp = o.color === 'w' ? 'b' : 'w';
  const read = async (st: GameState) => {
    try {
      return await fetchExplorer(fenOf(st), 'lichess');
    } catch {
      return null;
    }
  };
  // Of the games from `st`, the share where your next move is one of `keys`.
  const nextShare = async (st: GameState, keys: Set<string>): Promise<number | null> => {
    const res = await read(st);
    if (!res) return null;
    const total = (r: { moves: { games: number }[] }) => r.moves.reduce((x, m) => x + m.games, 0);
    const hits = (r: { moves: { san: string; games: number }[] }, at: GameState) =>
      r.moves.reduce((x, m) => {
        const mv = moveForSan(at, m.san);
        return x + (mv && keys.has(`${mv.from}${mv.to}`) ? m.games : 0);
      }, 0);
    if (st.turn === o.color) return total(res) ? hits(res, st) / total(res) : null;
    let acc = 0;
    let wsum = 0;
    for (const m of res.moves.filter((x) => x.games >= MIN_GAMES).slice(0, 8)) {
      const mv = moveForSan(st, m.san);
      if (!mv) continue;
      let next: GameState;
      try {
        next = makeMove(st, mv.from, mv.to, mv.promotion).next;
      } catch {
        continue;
      }
      const r2 = await read(next);
      if (!r2 || !total(r2)) continue;
      acc += m.games * (hits(r2, next) / total(r2));
      wsum += m.games;
    }
    return wsum ? acc / wsum : null;
  };
  let greenOk = 0;
  let greenAll = 0;
  const madeByGeneratePlan = (c: GenCard) => o.pipeline === 'variations' || /^Key plans$/.test(c.name);
  for (const c of o.cards) {
    if (c.mode === 'reactions' || isFirstMoveStyle(c) || madeByGeneratePlan(c) || isSetupCard(c)) continue;
    for (const [bi, b] of c.boards.entries()) {
      const st = stateOf(b);
      if (!st) continue;
      const greens = new Set(b.arrows.filter((a) => a.color === 'green' && !isThreat(a) && !a.belongsTo && own(a, st, o.color)).map((a) => `${a.from}${a.to}`));
      if (greens.size === 0) continue;
      const share = await nextShare(st, greens);
      if (share === null) continue;
      greenAll += 1;
      if (share >= GREEN_NEXT) greenOk += 1;
      else if (notes.length < 16) notes.push(`green not your next move: ${c.name} board ${bi + 1} (${Math.round(share * 100)}% of the games)`);
    }
  }
  let shownOk = 0;
  let shownAll = 0;
  let afterOk = 0;
  let afterAll = 0;
  for (const c of o.cards.filter(isRuleCard))
    for (const [bi, b] of c.boards.entries()) {
      const r = ruleOf(b, o.color);
      if (!r) continue;
      shownAll += 1;
      if (r.drawn && r.answer) shownOk += 1;
      else if (notes.length < 16) notes.push(`rule board without its opponent move drawn: ${c.name} board ${bi + 1}`);
      if (!r.before || !r.answer || !r.triggerKey) continue;
      const ansKey = `${r.answer.from}${r.answer.to}`;
      const piece = r.after.pieces[r.answer.from];
      const resB = await read(r.before);
      const resA = await read(r.after);
      if (!resB || !resA) continue;
      const here = gamesOf(resA, r.after, ansKey);
      const sum = (x: { moves: { games: number }[] }) => x.moves.reduce((t, m) => t + m.games, 0);
      const totalHere = sum(resA);
      let totalOthers = 0;
      let all = here;
      const total = resB.moves.reduce((x, m) => x + m.games, 0);
      for (const m of resB.moves.filter((x) => x.games >= MIN_GAMES && x.games >= 0.02 * total).slice(0, 6)) {
        const mv = moveForSan(r.before, m.san);
        if (!mv || `${mv.from}${mv.to}` === r.triggerKey) continue;
        let next: GameState;
        try {
          next = makeMove(r.before, mv.from, mv.to, mv.promotion).next;
        } catch {
          continue;
        }
        if (next.pieces[r.answer.from] !== piece || !legalMovesFrom(next, r.answer.from).includes(r.answer.to)) continue;
        const r2 = await read(next);
        if (r2) {
          all += gamesOf(r2, next, ansKey);
          totalOthers += sum(r2);
        }
      }
      const rateOthers = (all - here) / Math.max(1, totalOthers);
      const lift = rateOthers > 0 ? here / Math.max(1, totalHere) / rateOthers : Infinity;
      afterAll += 1;
      if (here >= MIN_GAMES && (here >= 0.5 * all || lift >= 2)) afterOk += 1;
      else if (notes.length < 16) notes.push(`not mostly after its move: ${c.name} board ${bi + 1} !${r.trigger} => ${r.answerSan} (${here} of ${all} games)`);
    }
  let threatOk = 0;
  let threatAll = 0;
  for (const c of o.cards.filter((x) => /^Summary/i.test(x.name)))
    for (const b of c.boards) {
      const st = stateOf(b);
      if (!st) continue;
      const firsts = new Map<string, GenArrow>();
      for (const a of b.arrows) if (typeof a.notes?.threat === 'string' && !firsts.has(a.notes.threat)) firsts.set(a.notes.threat, a);
      for (const [letter, a] of firsts) {
        const linked = a.link ? o.cards.find((x) => x.name === a.link)?.boards[(a.linkBoard ?? 1) - 1] : undefined;
        const where = (linked && ruleOf(linked, o.color)?.before) || st;
        const base: GameState = where.turn === opp ? where : { ...where, turn: opp, enPassant: null };
        if (where.pieces[a.from]?.[0] !== opp || !legalMovesFrom(base, a.from).includes(a.to)) continue;
        threatAll += 1;
        const idea = moveIdea(base, { from: a.from, to: a.to }, opp);
        if (idea && /takes|gives check|pins|attacks|offers a trade/.test(idea)) threatOk += 1;
        else if (notes.length < 16) notes.push(`threat ${letter} threatens nothing on the Summary: ${a.from}-${a.to}`);
      }
    }
  return { b9: ratio(greenOk, greenAll), b10: ratio(shownOk, shownAll), b11: ratio(afterOk, afterAll), b12: ratio(threatOk, threatAll) };
}

// --- (c) faithful to the sources -----------------------------------------
function criterionC(o: GenOpening): Criterion {
  if (o.pipeline === 'gold') return { score: null, pass: null, parts: {}, notes: ['made by hand: not measured'] };
  const withSource = o.cards.filter((c) => c.boards.some((b) => /Source:/.test(b.text)));
  const sources = o.cards.flatMap((c) => c.boards.flatMap((b) => [...b.text.matchAll(/Source:([^\n]*)/g)].map((m) => m[1])));
  const lichess = sources.filter((s) => /lichess/i.test(s));
  const parts = { c1: ratio(withSource.length, o.cards.length), c2: ratio(lichess.length, sources.length) };
  const notes = o.cards.filter((c) => !withSource.includes(c)).map((c) => `no source: ${c.name}`);
  const score = mean(Object.values(parts));
  return { score, pass: score === null ? null : score >= THRESHOLDS.c, parts, notes: notes.slice(0, 8) };
}

// --- (d) like Jonas's own cards (the Italian) ------------------------------
function pairsOf(o: GenOpening, firstMoveOnly: boolean): Set<string> {
  const out = new Set<string>();
  for (const c of o.cards) {
    if (firstMoveOnly && !/^Reactions: first move|^Rules of thumb/i.test(c.name)) continue;
    for (const b of c.boards)
      for (const m of b.text.matchAll(/!([^\s,=]+)\s*=>\s*([^\s,/]+)/g)) out.add(`${normSan(m[1])}>${normSan(m[2])}`);
  }
  return out;
}

// The pairs on Jonas's "Reactions: first move" boards that are obvious by
// today's rule: the board's last move is the trigger, the answer follows it.
function obviousGoldPairs(gold: GenOpening): Set<string> {
  const out = new Set<string>();
  for (const c of gold.cards) {
    if (!/^Reactions: first move/i.test(c.name)) continue;
    for (const b of c.boards) {
      const line = playLine(b.moves);
      if (!line || line.states.length < 2) continue;
      const before = line.states[line.states.length - 2];
      const after = line.states[line.states.length - 1];
      for (const m of b.text.matchAll(/!([^\s,=]+)\s*=>\s*([^\s,/]+)/g)) {
        if (normSan(line.sans[line.sans.length - 1]) !== normSan(m[1])) continue;
        const trig = moveForSan(before, line.sans[line.sans.length - 1]);
        const ans = moveForSan(after, m[2]);
        if (trig && ans && isObvious(before, trig, ans, gold.color)) out.add(`${normSan(m[1])}>${normSan(m[2])}`);
      }
    }
  }
  return out;
}

// d4 (2026-12-17): Jonas's own rules of thumb for an opening he described
// (testset.ts JONAS_RULES): the share found as asked.
function jonasRulesFound(o: GenOpening, rules: JonasRule[], notes: string[]): number {
  const texts = o.cards.flatMap((c) => c.boards.flatMap((b) => [b.text, b.rule?.why ?? '', b.rule?.contrast?.text ?? '']));
  const pairs = pairsOf(o, false);
  const ruleBoards = o.cards.filter((c) => /^Rules of thumb/i.test(c.name)).flatMap((c) => c.boards.filter((b) => b.rule));
  // Where a piece goes: the ghost pieces (design 5), or the sheet's "Per piece"
  // (design B2), on any card (with levels the other variations' sheet is level 4).
  const sheetBoards = o.cards.flatMap((c) => c.boards.filter((b) => b.sheet || b.pieceRoutes?.length));
  // The level 2 and 4 setup boards: an arrow per piece (from, to).
  const setupRoutes = o.cards.filter(isSetupCard).flatMap((c) => c.boards.flatMap((b) => {
    const st = stateOf(b);
    return b.arrows.filter((a) => !st || own(a, st, o.color)).map((a) => ({ square: a.from, to: [a.to] }));
  }));
  const routes = [...setupRoutes, ...sheetBoards.flatMap((b) => [
    ...(b.pieceRoutes ?? []).map((p) => ({ square: p.square, to: p.routes.map((x) => x.to) })),
    ...(b.sheet?.pieces ?? []).map((p) => ({ square: p.square, to: p.moves.map((x) => x.to) }))
  ])];
  const ok = rules.filter((r) => {
    if (r.pair) {
      const [t, a] = r.pair.map(normSan);
      const onRule = ruleBoards.find((b) => [b.rule!.trigger, ...(b.rule!.triggers ?? [])].some((s) => normSan(s) === t) && normSan(b.rule!.answer) === a);
      if (r.on === 'rule') return !!onRule && (!r.why || r.why.test(onRule.rule!.why ?? ''));
      return !!onRule || pairs.has(`${t}>${a}`);
    }
    if (r.route) return routes.some((p) => p.square === r.route![0] && p.to.includes(r.route![1]));
    if (r.text) return texts.some((t) => r.text!.test(t));
    return false;
  });
  const missing = rules.filter((r) => !ok.includes(r));
  notes.push(`Jonas's rules found: ${ok.length} of ${rules.length}${missing.length ? `; missing: ${missing.map((r) => r.label).join('; ')}` : ''}`);
  return ok.length / rules.length;
}

function criterionD(o: GenOpening, gold: GenOpening | null, rules: JonasRule[] | null = null): Criterion {
  if (!gold && !rules) return { score: null, pass: null, parts: {}, notes: [] };
  const notes: string[] = [];
  if (!gold) {
    const d4 = jonasRulesFound(o, rules!, notes);
    return { score: d4, pass: d4 >= THRESHOLDS.d, parts: { d4 }, notes };
  }
  const goldPairs = pairsOf(gold, true);
  // Jonas's own obvious reactions (made before shields existed) are no longer
  // asked for: a recapture the shield shows, a free piece (2026-12-07).
  const dropped = obviousGoldPairs(gold);
  for (const p of dropped) goldPairs.delete(p);
  if (dropped.size) notes.push(`not asked any more (obvious): ${[...dropped].join(', ')}`);
  const ownPairs = pairsOf(o, false);
  const hit = [...goldPairs].filter((p) => ownPairs.has(p));
  const d1 = ratio(hit.length, goldPairs.size);
  notes.push(`reactions found: ${hit.join(', ') || 'none'} of ${[...goldPairs].join(', ')}`);
  // d2: your plan moves (the summary's Reply rows, light arrows of yours on plan
  // boards, "Key moves:" lines) against Jonas's plan moves (his Reply rows);
  // precision counts a move as right when it is anywhere on his cards.
  const goldPlan = new Set(summaryMoves(gold.summary ?? ''));
  const goldAll = new Set([...goldPlan, ...cardMoves(gold)]);
  const mine = planMoves(o);
  const common = [...goldPlan].filter((m) => mine.has(m));
  const right = [...mine].filter((m) => goldAll.has(m));
  const recall = goldPlan.size ? common.length / goldPlan.size : 0;
  const precision = mine.size ? right.length / mine.size : 0;
  const d2 = recall + precision ? (2 * recall * precision) / (recall + precision) : 0;
  notes.push(`plan moves found: ${common.join(' ')} of ${[...goldPlan].join(' ')}`);
  const wrong = [...mine].filter((m) => !goldAll.has(m));
  if (wrong.length) notes.push(`plan moves not on Jonas's cards: ${wrong.join(' ')}`);
  let d3: number | null = null;
  if (o.pipeline === 'openingMap' || o.pipeline === 'combo') {
    const slots: [string, RegExp][] = [
      ['Summary', /^Summary/],
      ['Specific line !b4', /Specific line.*b4/],
      ['Specific line !d4', /Specific line.*d4/],
      ['Reactions: first move', /^Reactions: first move/],
      ['Reaction: !Bg5', /^Reaction: !Bg5/],
      ['Reaction: !Nd5', /^Reaction: !Nd5/]
    ];
    const found = slots.filter(([, re]) => o.cards.some((c) => re.test(c.name)));
    d3 = found.length / slots.length;
    notes.push(`cards like the Italian's: ${found.map(([n]) => n).join(', ') || 'none'}`);
  }
  const score = mean([d1, d2, d3]);
  return { score, pass: score === null ? null : score >= THRESHOLDS.d, parts: { d1, d2, d3 }, notes };
}

// --- (e) usable in Study ------------------------------------------------------
function criterionE(o: GenOpening): Criterion {
  const t = THRESHOLDS.e;
  const boards = o.cards.flatMap((c) => c.boards.map((b) => ({ c, b })));
  const visible = (b: GenBoard) => b.arrows.filter((a) => !isThreat(a) && !a.belongsTo).length;
  const within = boards.filter(({ c, b }) => visible(b) <= (c.mode === 'summary' ? t.arrowsSummary : t.arrowsBoard)).length;
  const parts = {
    cards: o.cards.length <= t.cards ? 1 : t.cards / o.cards.length,
    boards: boards.length <= t.boards ? 1 : t.boards / boards.length,
    arrows: ratio(within, boards.length) ?? 1
  };
  const notes = [`${o.cards.length} cards, ${boards.length} boards`];
  const pass = parts.cards === 1 && parts.boards === 1 && parts.arrows >= t.boardsWithinArrows;
  return { score: mean(Object.values(parts)), pass, parts, notes };
}

// --- (h) levels of understanding (Jonas, 2026-12-19) --------------------------
// Only for openings whose cards have levels (the Opening map and combo):
// h1 level 1 "The moves" replays exactly the opening's start moves;
// h2 level 2 is one variation: its "In order" card's preview (board.sheet)
//    has one family and its line plays every step (2026-12-19 runs: one
//    "Setup" board whose squares the lines reach; older: a Summary sheet);
//    with the Summary of duplicates (2026-12-20): its green duplicates are
//    squares the In order line reaches and its red ones carry their move;
// h3 level 3a: at each of your moves in the Specific lines one move is
//    clearly the best (Stockfish at least NEED better than every other move
//    played in 10% of the games there and its top lines), the rule the
//    lines are followed by;
// h4 level 3b: each threat move is about Stockfish's best (MARGIN) on its
//    board and the text says when it works (or that players miss it);
// h5 level 4: every opponent move with at least 10% of the games at the
//    first opponent decision has a variation on a level 2 or 4 sheet or a
//    Specific line;
// h6 every card has a level.
const LINE_SHARE = 0.1;
async function criterionH(o: GenOpening): Promise<Criterion> {
  if (!o.cards.some((c) => c.level)) return { score: null, pass: null, parts: {}, notes: [] };
  const notes: string[] = [];
  const you = o.color;
  const read = async (st: GameState) => {
    try {
      return await fetchExplorer(fenOf(st), 'lichess');
    } catch {
      return null;
    }
  };
  const tokens = (line: string) => line.replace(/[()]/g, ' ').split(/\s+/).filter(Boolean).map((t) => t.replace(/^\d+\.+/, '')).filter(Boolean);
  // h1
  let h1: number | null = null;
  if (o.startMoves.length) {
    const c = o.cards.find((x) => x.level === '1' && x.mode === 'reactions');
    const b = c?.boards[0];
    const ok = !!b && b.moves.length === 0 && tokens(b.line ?? '').map(normSan).join(' ') === o.startMoves.map(normSan).join(' ');
    h1 = ok ? 1 : 0;
    if (!ok) notes.push(c ? 'level 1: its line is not the start moves' : 'level 1: no "The moves" card');
  }
  // h2
  const parts2: number[] = [];
  const setup2 = o.cards.find((x) => x.level === '2' && x.mode === 'plan' && /^Setup(:|$)/.test(x.name));
  // (Since 2026-12-20 level 2 is one "In order" card with the sheet as its preview.)
  const preview2 = o.cards.find((x) => x.level === '2' && x.mode === 'reactions' && x.boards[0]?.sheet);
  const sum2 = setup2 ?? o.cards.find((x) => x.level === '2' && x.mode === 'summary' && !x.boards[0]?.ghosts) ?? preview2;
  const sheet2 = setup2 ? undefined : sum2?.boards[0]?.sheet;
  if (setup2) {
    parts2.push(setup2.boards.length === 1 && setup2.boards[0].arrows.length > 0 ? 1 : 0);
    if (setup2.boards.length !== 1) notes.push(`level 2: ${setup2.boards.length} setup boards`);
    const lines = o.cards.filter((x) => x.mode === 'reactions' && (x.level === '2' || (x.level === '3a' && /^Specific line/.test(x.name))));
    // Every square your moves in those lines end on (castling: the king's).
    const ends = new Set<string>();
    for (const c of lines)
      for (const b of c.boards)
        for (const path of linePaths(b.moves, b.line ?? '')) {
          const p = playLine(path);
          if (!p) continue;
          p.sans.forEach((san, i) => {
            if (p.states[i].turn !== you) return;
            const s = normSan(san);
            const to = s === 'O-O' ? (you === 'w' ? 'g1' : 'g8') : s === 'O-O-O' ? (you === 'w' ? 'c1' : 'c8') : s.match(/([a-h][1-8])(=[QRBN])?$/)?.[1];
            if (to) ends.add(to);
          });
        }
    const arrows = setup2.boards[0]?.arrows ?? [];
    const hit = arrows.filter((a) => ends.has(a.to)).length;
    parts2.push(arrows.length ? hit / arrows.length : 1);
    if (hit < arrows.length) notes.push(`level 2: the lines reach ${hit} of ${arrows.length} setup squares (${arrows.filter((a) => !ends.has(a.to)).map((a) => a.to).join(', ')} not)`);
  } else if (sheet2) {
    parts2.push(sheet2.families.length === 1 ? 1 : 0);
    if (sheet2.families.length !== 1) notes.push(`level 2: ${sheet2.families.length} variations on its sheet`);
    const drill = o.cards.find((x) => x.level === '2' && x.mode === 'reactions');
    const fam = sheet2.families[0];
    if (drill && fam) {
      const b = drill.boards[0];
      const all = [...b.moves, ...tokens(b.line ?? '')];
      const p = playLine(all);
      const mine = p ? p.sans.filter((_, i) => p.states[i].turn === you).map(normSan) : [];
      const hit = fam.steps.filter((st) => mine.includes(normSan(st.answer))).length;
      parts2.push(fam.steps.length ? hit / fam.steps.length : 1);
      if (hit < fam.steps.length) notes.push(`level 2: the In order line plays ${hit} of ${fam.steps.length} steps`);
    } else {
      parts2.push(0);
      notes.push('level 2: no In order card');
    }
  } else if (sum2) parts2.push(1);
  else notes.push('level 2: no Summary');
  // The Summary with the duplicates (2026-12-20, option B): every green
  // duplicate is a square your moves reach in the level 2 line, and every red
  // one has its variation (colour) or, older Summaries, the opponent's move under it.
  const ghosts2 = o.cards.find((x) => x.level === '2' && x.mode === 'summary' && x.boards[0]?.ghosts)?.boards[0]?.ghosts;
  if (ghosts2 && preview2) {
    const b = preview2.boards[0];
    const p = playLine([...b.moves, ...tokens(b.line ?? '')]);
    const reach = new Set<string>();
    if (p)
      p.sans.forEach((san, i) => {
        if (i < b.moves.length || p.states[i].turn !== you) return;
        const s2 = normSan(san);
        const r = you === 'w' ? '1' : '8';
        if (s2 === 'O-O') ['g', 'f'].forEach((f) => reach.add(f + r));
        else if (s2 === 'O-O-O') ['c', 'd'].forEach((f) => reach.add(f + r));
        else {
          const to = s2.match(/([a-h][1-8])(=[QRBN])?$/)?.[1];
          if (to) reach.add(to);
        }
      });
    // (A green duplicate from the explorer after the line's end, "Later: …"
    // like Rae8, lies beyond the In order line: not counted.)
    const green = ghosts2.pieces.flatMap((g) => g.spots.filter((x) => x.main && !(x.note ?? '').startsWith('Later')));
    const red = ghosts2.pieces.flatMap((g) => g.spots.filter((x) => !x.main));
    const okGreen = green.filter((x) => reach.has(x.to)).length;
    // Another variation: its colour (`v`) or, older Summaries, the move under it.
    const okRed = red.filter((x) => !!x.label || x.v !== undefined).length;
    parts2.push(green.length + red.length ? (okGreen + okRed) / (green.length + red.length) : 0);
    if (okGreen < green.length) notes.push(`level 2: Summary: ${green.length - okGreen} green duplicates the In order line never reaches (${green.filter((x) => !reach.has(x.to)).map((x) => x.san).join(', ')})`);
    if (okRed < red.length) notes.push(`level 2: Summary: ${red.length - okRed} red duplicates without the opponent's move`);
  }
  const h2 = sum2 ? mean(parts2) : 0;
  // h3
  let h3: number | null = null;
  if (engine && !o.upTo) {
    let ok = 0;
    let all = 0;
    const seen = new Set<string>();
    for (const c of o.cards.filter((x) => x.level === '3a' && x.mode === 'reactions'))
      for (const b of c.boards) {
        if (!b.line) continue;
        for (const path of linePaths(b.moves, b.line)) {
          const p = playLine(path);
          if (!p) continue;
          for (let i = b.moves.length; i < p.sans.length; i++) {
            const st = p.states[i];
            if (st.turn !== you) continue;
            const key = `${fenOf(st)} ${p.sans[i]}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const verdict = await clearlyBestHere(st, p.sans[i], you, read);
            if (verdict === null) continue;
            all += 1;
            if (verdict.ok) ok += 1;
            else if (notes.length < 16) notes.push(`level 3a: ${c.name}: ${p.sans[i]} is not clearly best (${verdict.why})`);
          }
        }
      }
    h3 = ratio(ok, all);
  }
  // h4
  let h4: number | null = null;
  if (engine && !o.upTo) {
    let ok = 0;
    let all = 0;
    for (const c of o.cards.filter((x) => x.level === '3b'))
      for (const [bi, b] of c.boards.entries()) {
        const st = stateOf(b);
        const a = b.arrows.find((x) => st && own(x, st, you));
        if (!st || !a) continue;
        const top = await engineLinesFor(engine, st);
        if (!top || top.length === 0) continue;
        const forYou = (cp: number) => (you === 'w' ? cp : -cp);
        const best = Math.max(...top.map((l) => forYou(l.cp)));
        const key = `${a.from}${a.to}`;
        let cp = top.find((l) => `${l.from}${l.to}` === key)?.cp;
        if (cp === undefined) cp = (await engineLinesFor(engine, st, [key]))?.find((l) => `${l.from}${l.to}` === key)?.cp;
        if (cp === undefined) continue;
        all += 1;
        const sound = best - forYou(cp) <= MARGIN;
        const says = /It works|It does not work|most players choose/.test(b.text);
        if (sound && says) ok += 1;
        else if (notes.length < 16) notes.push(`level 3b: ${c.name} board ${bi + 1}: ${sound ? 'no condition in the text' : `${((best - forYou(cp)) / 100).toFixed(1)} pawn from Stockfish's best`}`);
      }
    h4 = ratio(ok, all);
  }
  // h5
  // (h3–h5 judge levels 3a–4: not made by "Levels 1 and 2".)
  let h5: number | null = null;
  if (!o.upTo) {
    const start = playLine(o.startMoves);
    let st = start ? start.states[start.states.length - 1] : null;
    const pre: string[] = [];
    for (let k = 0; st && st.turn === you && k < 3; k++) {
      const res = await read(st);
      const mv = res?.moves[0] ? moveForSan(st, res.moves[0].san) : null;
      if (!mv) {
        st = null;
        break;
      }
      const r = makeMove(st, mv.from, mv.to, mv.promotion);
      pre.push(r.san);
      st = r.next;
    }
    const res = st ? await read(st) : null;
    const total = res ? res.moves.reduce((t, m) => t + m.games, 0) : 0;
    if (st && res && total > 0) {
      const wanted = res.moves.filter((m) => m.games / total >= LINE_SHARE).map((m) => normSan(m.san));
      const k = pre.length;
      const paths: string[][] = [];
      // A family made of several moves names them all in its label
      // ("!O-O / !d3"); a sheet without splits (one family, no moves in
      // front) covers every opponent move: they all share the setup.
      const labelled = new Set<string>();
      let all = false;
      for (const c of o.cards) {
        if (c.level !== '2' && c.level !== '4' && !(c.level === '3a' && c.mode === 'reactions')) continue;
        // The "In order" lines of levels 2 and 4 name their variation's moves.
        for (const b of c.boards) {
          for (const f of b.sheet?.families ?? []) {
            paths.push(f.path.map(normSan));
            for (const t of (f.label ?? '').match(/!\S+/g) ?? []) labelled.add(normSan(t.slice(1)));
          }
          if (b.sheet && b.sheet.families.length === 1 && b.sheet.families[0].path.length === 0) all = true;
          // A setup board names the moves that lead to its variation: "(after !c3 or !d3, 18% of the games)".
          if (isSetupCard(c)) for (const t of b.text.match(/\(after ([^,]*),/)?.[1].match(/!\S+/g) ?? []) labelled.add(normSan(t.slice(1)));
          if (c.mode === 'reactions' && b.line) paths.push([...b.moves.slice(o.startMoves.length), ...tokens(b.line)].map(normSan));
        }
      }
      // One variation only (a Setup board and no level 4 boards): it covers
      // every opponent move, like a sheet without splits.
      if (o.cards.some((c) => c.level === '2' && /^Setup(:|$)/.test(c.name)) && !o.cards.some((c) => c.level === '4')) all = true;
      const found = wanted.filter((m) => all || labelled.has(m) || paths.some((p) => p[k] === m));
      h5 = ratio(found.length, wanted.length);
      const missing = wanted.filter((m) => !found.includes(m));
      if (missing.length) notes.push(`level 4: no variation for ${missing.join(', ')}`);
    }
  }
  const h6 = ratio(o.cards.filter((c) => c.level).length, o.cards.length);
  // h7 (2026-12-23): the Summary shows per piece and colour one move first
  // and the rest on a tap, so each colour must hang together: every arrow
  // starts where the piece is in that colour (its square, a duplicate, a ring
  // or the end of an earlier arrow of that colour; the Evans's Bb4-a5 without
  // Bxb4 did not), and each colour's first arrow says when (the opponent's
  // move it answers or, another variation, that variation's own move).
  let h7: number | null = null;
  if (ghosts2?.variations) {
    let ok = 0;
    let all = 0;
    const vars = ghosts2.variations;
    for (const p of ghosts2.pieces) {
      const stays = p.stays ?? [];
      const cols = [...new Set([...p.spots, ...p.arrows, ...stays].map((x) => x.v ?? -1))];
      for (const c of cols) {
        const name = c < 0 ? ghosts2.main.title : vars[c]?.title ?? '?';
        const inC = <T extends { v?: number }>(xs: T[]) => xs.filter((x) => (x.v ?? -1) === c);
        const arrows = inC(p.arrows);
        const here = new Set([p.square, ...p.spots.filter((x) => x.main || (x.v ?? -1) === c).map((x) => x.to), ...inC(stays).map((x) => x.at), ...arrows.map((a) => a.to)]);
        for (const a of arrows) {
          all += 1;
          if (here.has(a.from)) ok += 1;
          else if (notes.length < 16) notes.push(`level 2: Summary: ${a.san} (${name}) starts on ${a.from}, where the ${p.piece} from ${p.square} never is`);
        }
        const first = inC(p.spots)[0] ? null : arrows.find((a) => a.from === p.square) ?? arrows[0];
        if (!first) continue;
        all += 1;
        // (Not "its colour says it": the legend names the variation, not its move; Jonas, 2026-12-24.)
        if (first.their || first.label) ok += 1;
        else if (notes.length < 16) notes.push(`level 2: Summary: ${first.san} (${name}) does not say when`);
      }
    }
    h7 = ratio(ok, all);
  }
  // h8 (Jonas, 2026-12-24: "there is no difference between the conditions
  // for Bd3 and Bc4"): on the overview, every duplicate of a piece that has
  // more than one, and every duplicate outside the most played variation,
  // shows when it is played (ghostChips, the text under it), and a piece's
  // duplicates never show the same text.
  let h8: number | null = null;
  if (ghosts2?.variations?.length) {
    let ok = 0;
    let all = 0;
    for (const p of ghosts2.pieces) {
      // The texts as the Summary shows them (ghostChips: the deciding move, "after" only where needed).
      const chips = ghostChips(p);
      const spots = p.spots.filter((x) => !(p.piece[1] === 'R' && x.san.startsWith('O-O')));
      const texts = spots.map((x) => chips[p.spots.indexOf(x)] ?? '');
      spots.forEach((x, i) => {
        if (spots.length < 2 && x.main) return;
        all += 1;
        const t = texts[i];
        if (!t) {
          if (notes.length < 20) notes.push(`level 2: Summary: ${x.san} (the ${p.piece} from ${p.square}) does not say when it is played`);
        } else if (texts.indexOf(t) !== i) {
          if (notes.length < 20) notes.push(`level 2: Summary: ${x.san} and ${spots[texts.indexOf(t)].san} (the ${p.piece} from ${p.square}) both say "${t}"`);
        } else ok += 1;
      });
    }
    h8 = ratio(ok, all);
  }
  // h9 (Jonas, 2026-12-25, "Naspelen vanaf de splitsing"): on every level 2
  // card that plays another variation from the split (board.compare), each
  // of your moves on its line is either the same as in the most played
  // variation (its SAN is one of your moves in the main In order card's line:
  // it plays itself) or says why it goes elsewhere here and, when that piece
  // moves in the most played variation, where (mainMove: its moves legal from
  // the board's position, its last move made by the same kind of piece). And
  // every other variation on the Summary's legend with 10% of the games or
  // more whose move doesn't confront you (those are reactions, level 3a) has
  // such a card.
  let h9: number | null = null;
  {
    const l2 = o.cards.filter((x) => x.level === '2' && x.mode === 'reactions');
    const mainCard = l2.find((x) => !x.boards[0]?.compare);
    const mainB = mainCard?.boards[0];
    const mainPlay = mainB ? playLine([...mainB.moves, ...tokens(mainB.line ?? '')]) : null;
    const mainOwn = new Set<string>();
    if (mainPlay && mainB) for (let i = mainB.moves.length; i < mainPlay.sans.length; i++) if (mainPlay.states[i].turn === you) mainOwn.add(mainPlay.sans[i].replace(/[+#]$/, ''));
    let ok = 0;
    let all = 0;
    const named: string[] = [];
    for (const c of l2) {
      const b = c.boards[0];
      if (!b?.compare) continue;
      named.push(c.name);
      const p = playLine([...b.moves, ...tokens(b.line ?? '')]);
      if (!p) {
        notes.push(`level 2: ${c.name}: its line can't be played`);
        continue;
      }
      for (let i = b.moves.length; i < p.sans.length; i++) {
        if (p.states[i].turn !== you) continue;
        all += 1;
        const ply = i - b.moves.length;
        const san = p.sans[i].replace(/[+#]$/, '');
        const e = b.compare.moves.find((m) => m.ply === ply);
        if (!e) {
          if (notes.length < 24) notes.push(`level 2: ${c.name}: ${san} is not compared`);
          continue;
        }
        if (e.same) {
          if (mainOwn.has(san)) ok += 1;
          else if (notes.length < 24) notes.push(`level 2: ${c.name}: ${san} plays itself but is not a move of ${b.compare.main}`);
          continue;
        }
        if (!e.why) {
          if (notes.length < 24) notes.push(`level 2: ${c.name}: ${san} doesn't say why it goes elsewhere`);
          continue;
        }
        if (e.mainMove) {
          const q = playLine([...b.moves, ...e.mainMove.line]);
          const mover = p.states[i].pieces[moveForSan(p.states[i], san)?.from ?? '']?.[1];
          const there = q ? q.states[q.states.length - 2].pieces[e.mainMove.from]?.[1] : undefined;
          if (!q || there !== mover) {
            if (notes.length < 24) notes.push(`level 2: ${c.name}: ${san}: the move there (${e.mainMove.label}) is not that piece's`);
            continue;
          }
        }
        ok += 1;
      }
    }
    const legend = ghosts2?.variations ?? [];
    const sumB = o.cards.find((x) => x.level === '2' && x.mode === 'summary' && x.boards[0]?.ghosts)?.boards[0];
    const startSt = sumB ? playLine(sumB.moves)?.states.slice(-1)[0] : undefined;
    for (const v of legend) {
      if (v.share < 0.1) continue;
      if (startSt && v.move && startSt.pieces[v.move.from] && startSt.pieces[v.move.from]![0] !== you && confronting(startSt, v.move, you)) continue;
      all += 1;
      if (named.some((n) => n === `In order: ${v.title}` || n.startsWith(`In order: ${v.title},`))) ok += 1;
      else if (l2.some((x) => x.name === `In order: ${v.title}`)) ok += 1;
      else if (notes.length < 24) notes.push(`level 2: ${v.title} (${Math.round(v.share * 100)}%) has no card played from the split`);
    }
    h9 = all ? ok / all : null;
  }
  const parts = { h1, h2, h3, h4, h5, h6, h7, h8, h9 };
  const score = mean(Object.values(parts));
  // h8 is a must: one duplicate that doesn't say when is a failed Summary.
  // h9 too: a move that plays itself wrongly or a comparison without why.
  return { score, pass: score === null ? null : score >= THRESHOLDS.h && (h8 === null || h8 === 1) && (h9 === null || h9 === 1), parts, notes };
}

// Is `san` clearly the best move here (h3)? The moves played in at least 10%
// of the games and Stockfish's top lines, judged by Stockfish.
async function clearlyBestHere(st: GameState, san: string, you: 'w' | 'b', read: (st: GameState) => Promise<{ moves: { san: string; games: number }[] } | null>): Promise<{ ok: boolean; why: string } | null> {
  if (!engine) return null;
  const mv = moveForSan(st, san);
  if (!mv) return null;
  const res = await read(st);
  const total = res ? res.moves.reduce((t, m) => t + m.games, 0) : 0;
  const forYou = (cp: number) => (you === 'w' ? cp : -cp);
  const keyOf = (m: { from: string; to: string; promotion?: string }) => `${m.from}${m.to}${m.promotion ? m.promotion.toLowerCase() : ''}`;
  const cands = new Map<string, string>(); // key → SAN
  cands.set(keyOf(mv), san);
  for (const m of res?.moves ?? []) {
    if (total <= 0 || m.games / total < LINE_SHARE) continue;
    const x = moveForSan(st, m.san);
    if (x) cands.set(keyOf(x), m.san);
  }
  const top = await engineLinesFor(engine, st);
  if (!top || top.length === 0) return null;
  const cp = new Map<string, number>();
  for (const l of top.slice(0, 3)) {
    cp.set(keyOf(l), forYou(l.cp));
    if (!cands.has(keyOf(l))) cands.set(keyOf(l), sanAt(st, l.from, l.to, you) ?? keyOf(l));
  }
  const missing = [...cands.keys()].filter((k) => !cp.has(k));
  if (missing.length) for (const l of (await engineLinesFor(engine, st, missing)) ?? []) if (!cp.has(keyOf(l))) cp.set(keyOf(l), forYou(l.cp));
  const mine = cp.get(keyOf(mv));
  if (mine === undefined) return null;
  const close = [...cands.entries()].filter(([k]) => k !== keyOf(mv) && cp.has(k) && mine - cp.get(k)! < NEED);
  return close.length === 0 ? { ok: true, why: '' } : { ok: false, why: close.map(([k, s]) => `${s} ${((cp.get(k)! - mine) / 100).toFixed(1)}`).join(', ') };
}

export async function scoreOpening(o: GenOpening, gold: GenOpening | null, repeatable: boolean | null, rules: JonasRule[] | null = null): Promise<Scores> {
  const a = criterionA(o);
  const b = await criterionB(o);
  const c = criterionC(o);
  const d = criterionD(o, gold, rules);
  const e = criterionE(o);
  const f: Criterion = { score: repeatable === null ? null : repeatable ? 1 : 0, pass: repeatable, parts: {}, notes: [] };
  // (g) covers the opponent's usual moves (scripts/eval/coverage.ts).
  const cov = await coverage(o);
  const g: Criterion = { score: cov.score, pass: cov.score === null ? null : cov.score >= THRESHOLDS.g, parts: {}, notes: [`${cov.nodes} positions with your move`, ...cov.notes] };
  const h = await criterionH(o);
  const crit = [a, b, c, d, e, f, g, h];
  const total = mean(crit.map((x) => x.score)) ?? 0;
  return { id: o.id, title: o.title, a, b, c, d, e, f, g, h, total, allPass: crit.every((x) => x.pass !== false) };
}
