// The automatic criteria of docs/DOEL_OPENINGEN.md. Every score is 0–1;
// `null` = does not apply to this opening. Thresholds are in THRESHOLDS
// (agreed with Jonas; do not lower them without asking).
import { parseOpeningImport } from '../../src/importOpening';
import { playLine } from '../../src/openingNames';
import { legalMovesFrom, makeMove, type GameState } from '../../src/chessEngine';
import { toFen } from '../../src/chess';
import { fetchExplorer, moveForSan } from '../../src/lichessExplorer';
import type { GenArrow, GenBoard, GenCard, GenOpening } from './spec';
import { toImportJson } from './exporter';
import { coverage, isObvious } from './coverage';
import { checkPgn, toLichessPgn } from './pgn';

export const THRESHOLDS = {
  a: { parse: 1, playable: 0.95, colourOrder: 0.9, duplicates: 1, sides: 1, pgn: 1 },
  b: 0.75,
  c: 1,
  d: 0.6,
  e: { cards: 10, boards: 24, arrowsSummary: 16, arrowsBoard: 10, boardsWithinArrows: 0.9 },
  f: 1,
  g: 0.8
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
  total: number;
  allPass: boolean;
}

const LIGHT = ['green', 'orange', 'red', 'blue'];
const MIN_GAMES = 30;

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
const isFirstMoveStyle = (c: GenCard) => /^Reactions: first move|^Rules of thumb/i.test(c.name) || /^No |^Leaves your variations/.test(c.name);
const isReactionCard = (c: GenCard) => /^Reaction: /i.test(c.name);
const isKeyLike = (c: GenCard) => c.mode === 'plan' && !isFirstMoveStyle(c) && !isReactionCard(c);

const own = (a: GenArrow, st: GameState, color: 'w' | 'b') => st.pieces[a.from]?.[0] === color;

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
      if (o.pipeline !== 'gold') {
        const told = b.arrows.filter((a) => typeof a.notes?.threat === 'string' || a.belongsTo || a.color.startsWith('dark'));
        const wrong = wrongSides(st, b.arrows, o.color);
        sidesAll += told.length;
        sidesOk += told.length - wrong.length;
        for (const a of wrong) if (notes.length < 12) notes.push(`starts wrong: ${c.name} board ${bi + 1} ${a.from}-${a.to} (${a.color}${typeof a.notes?.threat === 'string' ? ` threat ${a.notes.threat}` : ''})`);
      }
      // Light arrows are always yours (the opponent's are dark tints).
      const mine = b.arrows.filter((a) => !isThreat(a) && !a.belongsTo && LIGHT.includes(a.color));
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
  for (const c of o.cards.filter((x) => /^Reactions: first move|^Rules of thumb/i.test(x.name))) {
    const seen = new Set<string>();
    for (const b of c.boards) {
      firstBoards += 1;
      const st = stateOf(b);
      const ans = b.arrows.find((a) => st && own(a, st, o.color));
      const key = `${b.moves[b.moves.length - 1]}>${ans ? `${ans.from}${ans.to}` : ''}`;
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
        const ans = b.arrows.find((a) => own(a, st, o.color));
        const san = ans ? sanAt(st, ans.from, ans.to, o.color) : null;
        if (san) out.push({ where: `${c.name} board ${bi + 1}`, after: st, answer: san });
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
  const parts = { b1, b2: ratio(planOk, planAll), b3, b4, b5: ratio(keyOwn, keyAll), b6: ratio(supported, checks.length), b7, b8 };
  const score = mean(Object.values(parts));
  return { score, pass: score === null ? null : score >= THRESHOLDS.b, parts, notes };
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

function criterionD(o: GenOpening, gold: GenOpening | null): Criterion {
  if (!gold) return { score: null, pass: null, parts: {}, notes: [] };
  const notes: string[] = [];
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

export async function scoreOpening(o: GenOpening, gold: GenOpening | null, repeatable: boolean | null): Promise<Scores> {
  const a = criterionA(o);
  const b = await criterionB(o);
  const c = criterionC(o);
  const d = criterionD(o, gold);
  const e = criterionE(o);
  const f: Criterion = { score: repeatable === null ? null : repeatable ? 1 : 0, pass: repeatable, parts: {}, notes: [] };
  // (g) covers the opponent's usual moves (scripts/eval/coverage.ts).
  const cov = await coverage(o);
  const g: Criterion = { score: cov.score, pass: cov.score === null ? null : cov.score >= THRESHOLDS.g, parts: {}, notes: [`${cov.nodes} positions with your move`, ...cov.notes] };
  const crit = [a, b, c, d, e, f, g];
  const total = mean(crit.map((x) => x.score)) ?? 0;
  return { id: o.id, title: o.title, a, b, c, d, e, f, g, total, allPass: crit.every((x) => x.pass !== false) };
}
