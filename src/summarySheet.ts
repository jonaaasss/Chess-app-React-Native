// The Summary as a sheet of rules of thumb (design 5, Jonas 2026-12-18:
// "this is not a good summary yet"): per family of the opening (the groups of
// the Opening map's splits, e.g. the Scotch's !Nc3, !Nxc6 !e5 and !Nxc6 !Bd3)
// the order in which you play your moves, each either an answer to the
// opponent's move ("If !e5 → Qe7": the move attacks, threatens, takes or pins
// something, or your answer is about the piece that just moved) or a move you
// play next whatever comes ("then g6", with the opponent's usual moves
// before it), and the exceptions: an opponent move after which players play
// something else at that step ("If !Qf2 → Nb6"). Everything comes from the
// scan's own lines (your moves = the shared rule with Stockfish as referee),
// weighted by how often they are played.
import { toFen } from './chess';
import { legalMovesFrom, makeMove, type GameState } from './chessEngine';
import type { BoardSheet, PieceCode } from './types';
import { moveForSan, type ExplorerResult } from './lichessExplorer';
import type { MapMove, MapNode, MapResult, MapSplit } from './openingMap';
import { moveIdea, threatAnswer, threatsMade } from './moveIdeas';
import { engineLinesFor, type EngineLines } from './planMaker';

export interface SheetMoveRef {
  san: string;
  from: string;
  to: string;
}

export interface SheetStep {
  n: number;
  answer: SheetMoveRef;
  // 'if': an answer to the opponent's move just before it; 'then': your next
  // move whatever comes (`triggers` are the opponent's usual moves before it).
  kind: 'if' | 'then';
  triggers: { san: string; share: number }[];
  reach: number; // share of the family's games that come to this step
  played: number; // share of those that play it here
  path: MapMove[]; // the most played line up to your move (the position before it)
  why?: string;
  recapture?: boolean; // takes back on the square the opponent just took on
  note?: string; // the taking-back note ("bxc6, not dxc6: after dxc6, !Qxd8+ …")
}

export interface SheetException {
  at: number; // the step it replaces
  trigger: string; // the opponent's move (the most played one)
  triggers?: string[]; // all of them, when the same answer comes after several
  context?: string; // an earlier opponent move that makes the difference ("!h3")
  rejoins?: boolean; // an extra move, then the same order again
  anyTime?: boolean; // the same answer to the same move at two or more steps
  answer: SheetMoveRef;
  share: number; // of the family's games
  path: MapMove[];
  why?: string;
}

export interface SheetFamily {
  decisions: MapMove[]; // the opponent's choices at the splits
  label: string; // "!Nxc6 !e5"
  name?: string; // Lichess's opening name of the family's position
  share: number; // of all games
  path: MapMove[]; // to the family's position
  steps: SheetStep[];
  exceptions: SheetException[];
}

// Per piece of yours: every square it goes to in the sheet, and when
// (`cond`: "If !e5", "then", "first"; `families`: the families it is in).
export interface SheetPiece {
  square: string;
  piece: PieceCode; // "bB"
  moves: { san: string; to: string; families: number[]; step: number; exception?: boolean; cond: string }[];
}

export interface SummarySheet {
  families: SheetFamily[];
  pieces: SheetPiece[];
}

export interface SheetOptions {
  specific: number; // one opponent move before your step in this share of its lines
  minReach: number; // a step needs this share of the family's games
  minException: number; // an exception needs this share of the family's games
  maxSteps: number;
  maxExceptions: number;
}

export const DEFAULT_SHEET_OPTIONS: SheetOptions = { specific: 0.7, minReach: 0.3, minException: 0.05, maxSteps: 7, maxExceptions: 4 };

interface LineStep {
  before: MapNode; // the node the move is played from
  move: MapMove;
}
interface Line {
  steps: LineStep[];
  weight: number;
}
interface Own {
  i: number; // index in the line
  move: MapMove;
  trigger: LineStep | null;
  k: string; // the move's identity: the kind of piece and where it goes (Qd2 from d1 or d4 is one move)
}

const keyOf = (m: { from: string; to: string }) => `${m.from}${m.to}`;
const PIECE_NAME: Record<string, string> = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' };
const strip = (t: string | null | undefined) => t?.replace(/^\S+\s/, '');
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

// Does the opponent's move call for your answer? It attacks, threatens,
// takes, pins or gives check, or your answer is about the piece that just
// moved (Bb4 pins the knight on c3).
function answers(before: GameState, trigger: MapMove, after: GameState, answer: MapMove, you: 'w' | 'b'): boolean {
  const opp = you === 'w' ? 'b' : 'w';
  const idea = moveIdea({ ...before, turn: opp }, trigger, opp) ?? '';
  if (/attacks|threatens|takes|pins|check/.test(idea.replace(/ and keeps \S+( and \S+)? out/, ''))) return true;
  if (threatsMade(before, trigger, opp).length > 0) return true;
  if (before.pieces[trigger.to]) return true;
  const ans = moveIdea(after, answer, you) ?? '';
  return ans.includes(`on ${trigger.to}`);
}

// Why your answer: what the opponent's move does (and threatens) and how your
// move meets it; the same wording as the rule boards (openingBuilder).
function whyOf(before: GameState | null, trigger: MapMove | null, after: GameState, answer: MapMove, you: 'w' | 'b'): string | undefined {
  const opp = you === 'w' ? 'b' : 'w';
  const ansIdea = moveIdea(after, answer, you);
  if (!before || !trigger) return ansIdea ? `${cap(strip(ansIdea) ?? '')}.` : undefined;
  const raw = moveIdea({ ...before, turn: opp }, trigger, opp);
  const trigIdea = raw?.replace(/ and keeps \S+( and \S+)? out/, '').replace(/keeps \S+( and \S+)? out and /, '') ?? null;
  const threat = threatsMade(before, trigger, opp)[0];
  const named = threat && trigIdea?.includes(`on ${threat.to}`);
  const threatText = threat && !named ? `threatens ${threat.san} (the ${PIECE_NAME[threat.target]} on ${threat.to})` : '';
  const trigPart = trigIdea ? `!${trigger.san} ${strip(trigIdea)}${threatText ? ` and ${threatText}` : ''}` : threatText ? `!${trigger.san} ${threatText}` : '';
  const met = threat ? threatAnswer(after, answer, threat, you) : null;
  const parts = [trigPart, met ?? (ansIdea ? `${answer.san} ${strip(ansIdea)}` : '')].filter(Boolean);
  return parts.length ? `${parts.join('; ')}.` : undefined;
}

export function buildSummarySheet(result: MapResult, yourColor: 'w' | 'b', opts: SheetOptions = DEFAULT_SHEET_OPTIONS): SummarySheet {
  // Every line of the scan with its weight (the opponent's shares).
  const lines: Line[] = [];
  const walk = (node: MapNode, steps: LineStep[], weight: number) => {
    if (node.children.length === 0) {
      if (steps.length > 0) lines.push({ steps, weight });
      return;
    }
    for (const c of node.children) walk(c.node, [...steps, { before: node, move: c.move }], node.mine ? weight : weight * c.share);
  };
  walk(result.root, [], 1);

  // The families: one per path of groups through the splits. A group that
  // splits again further on (4.c3, then 5.d4 or 5.d3) only splits under its
  // main move, so its other moves (4.O-O, 4.d3: the same plan by the
  // signature) get a family of their own. The label names every move of a
  // decision ("!O-O / !d3").
  type Check = { at: MapNode; keys: Set<string> };
  const fams: { decisions: MapMove[]; labels: string[]; checks: Check[]; share: number; node: MapNode }[] = [];
  const weightOf = (at: MapNode, keys: Set<string>) => at.children.filter((k) => keys.has(keyOf(k.move))).reduce((s, k) => s + k.node.weight, 0);
  const named = (moves: MapMove[]) => moves.map((m) => `!${m.san}`).join(' / ');
  const collect = (list: MapSplit[], decisions: MapMove[], labels: string[], checks: Check[]) => {
    for (const sp of list) {
      for (const g of sp.groups) {
        const d = [...decisions, g.moves[0].move];
        if (g.splits.length > 0) {
          const mainKey = new Set([keyOf(g.moves[0].move)]);
          collect(g.splits, d, [...labels, named([g.moves[0].move])], [...checks, { at: sp.at, keys: mainKey }]);
          const others = g.moves.slice(1).map((m) => m.move);
          const keys = new Set(others.map(keyOf));
          const node = sp.at.children.find((k) => keyOf(k.move) === keyOf(others[0] ?? g.moves[0].move))?.node;
          if (others.length > 0 && node && weightOf(sp.at, keys) > 0)
            fams.push({ decisions: [...decisions, others[0]], labels: [...labels, named(others)], checks: [...checks, { at: sp.at, keys }], share: weightOf(sp.at, keys), node });
        } else {
          const keys = new Set(g.moves.map((m) => keyOf(m.move)));
          fams.push({ decisions: d, labels: [...labels, named(g.moves.map((m) => m.move))], checks: [...checks, { at: sp.at, keys }], share: weightOf(sp.at, keys), node: g.main });
        }
      }
    }
  };
  collect(result.splits, [], [], []);
  if (fams.length === 0) fams.push({ decisions: [], labels: [], checks: [], share: 1, node: result.root });

  const families: SheetFamily[] = fams.map((f) => {
    const decisionKeys = new Set(f.decisions.map(keyOf));
    const mine = lines.filter((l) =>
      f.checks.every((c) => {
        const k = l.steps.findIndex((s) => s.before === c.at);
        return k >= 0 && c.keys.has(keyOf(l.steps[k].move));
      })
    );
    const famWeight = mine.reduce((s, l) => s + l.weight, 0);
    const ownOf = (l: Line): Own[] =>
      l.steps.flatMap((s, i) => {
        if (!s.before.mine) return [];
        const kind = s.before.state.pieces[s.move.from]?.[1] ?? '?';
        return [{ i, move: s.move, trigger: i > 0 && !l.steps[i - 1].before.mine ? l.steps[i - 1] : null, k: kind === 'P' ? `P${s.move.from[0]}${s.move.to}` : `${kind}${s.move.to}` }];
      });
    const owns = new Map(mine.map((l) => [l, ownOf(l)]));
    // Moves of a line already used: the sheet's steps, and per line an extra
    // move it plays before the same order (!h4 a5, then c4 Ba6).
    const done = new Set<string>();
    const extra = new Map<Line, Set<string>>(mine.map((l) => [l, new Set()]));
    const rest = (l: Line) => owns.get(l)!.filter((o) => !done.has(o.k) && !extra.get(l)!.has(o.k));
    const steps: SheetStep[] = [];
    const exGroups = new Map<string, { at: number; ats: Set<number>; w: number; line: Line; own: Own; rejoins: boolean; triggers: Map<string, number>; context?: string }>();
    const addException = (k: number, l: Line, o: Own, rejoins: boolean) => {
      const id = `${o.trigger?.move.san ?? ''} ${o.k}`;
      const g = exGroups.get(id) ?? { at: k + 1, ats: new Set<number>(), w: 0, line: l, own: o, rejoins, triggers: new Map() };
      g.ats.add(k + 1);
      g.rejoins = g.rejoins && rejoins;
      g.w += l.weight;
      if (l.weight > g.line.weight) Object.assign(g, { line: l, own: o });
      const ts = o.trigger?.move.san ?? '';
      g.triggers.set(ts, (g.triggers.get(ts) ?? 0) + l.weight);
      exGroups.set(id, g);
    };
    let alive = mine;
    for (let k = 0; k < opts.maxSteps; k += 1) {
      // Each line's next move not used yet; the most played one is the step.
      const reaching = alive.filter((l) => rest(l).length > 0);
      const reachW = reaching.reduce((s, l) => s + l.weight, 0);
      if (famWeight === 0 || reachW / famWeight < opts.minReach) break;
      const votes = new Map<string, number>();
      for (const l of reaching) {
        const m = rest(l)[0];
        votes.set(m.k, (votes.get(m.k) ?? 0) + l.weight);
      }
      const pick = [...votes].sort((a, b) => b[1] - a[1])[0][0];
      // Lines that play it (now or after a move of their own first) go on.
      const playing = reaching.filter((l) => rest(l).some((o) => o.k === pick));
      const at = (l: Line) => rest(l).find((o) => o.k === pick)!;
      const inOrder = playing.filter((l) => rest(l)[0].k === pick);
      const heaviest = [...(inOrder.length ? inOrder : playing)].sort((a, b) => b.weight - a.weight)[0];
      const own = at(heaviest);
      const trig = new Map<string, number>();
      for (const l of playing) {
        const t = at(l).trigger;
        const san = t ? t.move.san : '';
        trig.set(san, (trig.get(san) ?? 0) + l.weight);
      }
      const playW = playing.reduce((s, l) => s + l.weight, 0);
      const triggers = [...trig]
        .filter(([san]) => san !== '')
        .sort((a, b) => b[1] - a[1])
        .map(([san, w]) => ({ san, share: w / playW }));
      const t = own.trigger;
      const after = heaviest.steps[own.i].before.state;
      const single = !!t && triggers[0]?.share >= opts.specific && triggers[0].san === t.move.san;
      const kind: SheetStep['kind'] = single && (decisionKeys.has(keyOf(t!.move)) || answers(t!.before.state, t!.move, after, own.move, yourColor)) ? 'if' : 'then';
      const recapture = !!t && t.move.to === own.move.to && !!t.before.state.pieces[t.move.to];
      const why = recapture ? `${own.move.san} takes back.` : whyOf(kind === 'if' ? t!.before.state : null, kind === 'if' ? t!.move : null, after, own.move, yourColor);
      steps.push({
        n: k + 1,
        answer: { san: own.move.san, from: own.move.from, to: own.move.to },
        kind,
        triggers,
        reach: reachW / famWeight,
        played: playW / reachW,
        path: heaviest.steps.slice(0, own.i).map((s) => s.move),
        ...(why ? { why } : {}),
        ...(recapture ? { recapture: true } : {})
      });
      // A line that plays another move first: when that move is a step of
      // its own later (played in at least half of these lines) it is only
      // another order; otherwise an extra move before the same order.
      for (const l of playing) {
        const first = rest(l)[0];
        if (first.k === pick) continue;
        const common = reaching.filter((x) => rest(x).some((o) => o.k === first.k)).reduce((s, x) => s + x.weight, 0) / reachW;
        if (common >= 0.5) continue;
        addException(k, l, first, true);
        extra.get(l)!.add(first.k);
      }
      // Lines that never play it here: the exceptions.
      for (const l of reaching) if (!playing.includes(l)) addException(k, l, rest(l)[0], false);
      done.add(pick);
      alive = playing;
    }
    const exceptions: SheetException[] = [];
    for (const g of exGroups.values()) {
      const tt = g.own.trigger;
      if (g.w / famWeight < opts.minException || !tt) continue;
      // The same opponent move as the step's: the difference is earlier.
      const step = steps[g.at - 1];
      let context: string | undefined;
      if (step.kind === 'if' && step.triggers[0]?.san === tt.move.san) {
        const mainPath = step.path.map((m) => m.san);
        const exPath = g.line.steps.slice(0, g.own.i);
        const d = exPath.findIndex((s, i) => !s.before.mine && s.move.san !== mainPath[i]);
        if (d >= 0) context = `!${exPath[d].move.san}`;
      }
      // A move of yours earlier on its line that is no step: the exception
      // comes after that ("after !Ng4 Qxg4": then !Nxd4 → Qd1).
      if (!context) {
        const off = owns.get(g.line)!.find((o) => o.i < g.own.i && !done.has(o.k));
        if (off?.trigger) context = `!${off.trigger.move.san} ${off.move.san}`;
      }
      const why = whyOf(tt.before.state, tt.move, g.line.steps[g.own.i].before.state, g.own.move, yourColor);
      const trigs = [...g.triggers].filter(([san]) => san).sort((a, b) => b[1] - a[1]).map(([san]) => san);
      exceptions.push({
        at: g.at,
        trigger: tt.move.san,
        ...(trigs.length > 1 ? { triggers: trigs } : {}),
        ...(context ? { context } : {}),
        ...(g.rejoins ? { rejoins: true } : {}),
        ...(g.ats.size > 1 ? { anyTime: true } : {}),
        answer: { san: g.own.move.san, from: g.own.move.from, to: g.own.move.to },
        share: g.w / famWeight,
        path: g.line.steps.slice(0, g.own.i).map((s) => s.move),
        ...(why ? { why } : {})
      });
    }
    exceptions.sort((a, b) => b.share - a.share);
    return {
      decisions: f.decisions,
      label: f.labels.join(' '),
      share: f.share,
      path: f.node.path,
      steps,
      exceptions: exceptions.slice(0, opts.maxExceptions)
    };
  });
  // In the order of the tree: at each decision the most played branch first
  // (4.c3 before 4.O-O, then 5.d4 before 5.d3), so the first family is the
  // most played variation by the moves that make it, also when a family
  // that splits no further holds more games than each half of one that does.
  const rank = fams.map((f) => f.checks.map((c) => weightOf(c.at, c.keys)));
  const order = families
    .map((_, i) => i)
    .sort((a, b) => {
      for (let k = 0; k < Math.min(rank[a].length, rank[b].length); k++) if (Math.abs(rank[a][k] - rank[b][k]) > 1e-9) return rank[b][k] - rank[a][k];
      return families[b].share - families[a].share;
    });
  const sorted = order.map((i) => families[i]);
  return { families: sorted, pieces: sheetPieces(result.root.state, sorted, yourColor) };
}

// Per piece: where the sheet sends it (steps and exceptions), named by its
// square on the opening's start position (the moves before it replayed, so
// a piece that moved earlier keeps its name).
function sheetPieces(start: GameState, families: SheetFamily[], you: 'w' | 'b'): SheetPiece[] {
  const out = new Map<string, SheetPiece>();
  const originOf = (path: MapMove[], from: string): string | null => {
    const at = new Map<string, string>(); // square now → square at the start
    for (const [sq, p] of Object.entries(start.pieces)) if (p?.[0] === you) at.set(sq, sq);
    let st = start;
    for (const m of path) {
      at.delete(m.to);
      const o = at.get(m.from);
      if (o) {
        at.delete(m.from);
        at.set(m.to, o);
      }
      const rank = you === 'w' ? '1' : '8';
      if (o && st.pieces[m.from]?.[1] === 'K' && m.from === `e${rank}` && (m.to === `g${rank}` || m.to === `c${rank}`)) {
        const [rf, rt] = m.to[0] === 'g' ? [`h${rank}`, `f${rank}`] : [`a${rank}`, `d${rank}`];
        const r = at.get(rf);
        if (r) {
          at.delete(rf);
          at.set(rt, r);
        }
      }
      try {
        st = makeMove(st, m.from, m.to, m.promotion).next;
      } catch {
        return null;
      }
    }
    return at.get(from) ?? null;
  };
  const add = (path: MapMove[], ref: SheetMoveRef, family: number, step: number, cond: string, exception?: boolean) => {
    const origin = originOf(path, ref.from);
    if (!origin) return;
    const p = out.get(origin) ?? { square: origin, piece: start.pieces[origin]!, moves: [] };
    const same = p.moves.find((m) => m.san.replace(/[+#]$/, '') === ref.san.replace(/[+#]$/, '') && m.to === ref.to && !!m.exception === !!exception && m.cond === cond);
    if (same) {
      if (!same.families.includes(family)) same.families.push(family);
    } else p.moves.push({ san: ref.san, to: ref.to, families: [family], step, cond, ...(exception ? { exception: true } : {}) });
    out.set(origin, p);
  };
  families.forEach((f, fi) => {
    for (const s of f.steps) add(s.path, s.answer, fi, s.n, s.kind === 'if' && s.triggers[0] ? `If !${s.triggers[0].san}` : s.path.length > 0 ? 'then' : 'first');
    for (const e of f.exceptions) add(e.path, e.answer, fi, e.at, `If !${e.trigger}${e.context ? ` (after ${e.context})` : ''}`, true);
  });
  const order = 'NBQKRP';
  return [...out.values()].sort((a, b) => order.indexOf(a.piece[1]) - order.indexOf(b.piece[1]) || a.square.localeCompare(b.square));
}

// After the scan: Lichess's opening name per family and the taking-back note
// on each recapture with a common other recapture: what Stockfish answers to
// the other one ("bxc6, not dxc6 (3% of the players): after dxc6, !Qxd8+
// trades the queens and only your king can take back, so you can no longer
// castle.").
export async function annotateSheet(
  sheet: SummarySheet,
  start: GameState,
  yourColor: 'w' | 'b',
  fetcher: (fen: string) => Promise<ExplorerResult>,
  engineLines?: EngineLines
): Promise<void> {
  const play = (path: MapMove[]): GameState | null => {
    let st = start;
    try {
      for (const m of path) st = makeMove(st, m.from, m.to, m.promotion).next;
    } catch {
      return null;
    }
    return st;
  };
  const fenOf = (s: GameState) => toFen(s.pieces, s.turn, s.castling, s.enPassant);
  for (const f of sheet.families) {
    const st = play(f.path);
    if (st) f.name = (await fetcher(fenOf(st)).catch(() => null))?.opening ?? undefined;
    for (const s of f.steps) {
      if (!s.recapture || !engineLines) continue;
      const after = play(s.path);
      if (!after) continue;
      const note = await recaptureNote(after, s.path[s.path.length - 1], s.answer, yourColor, fetcher, engineLines);
      if (note) s.note = note;
    }
  }
}

export async function recaptureNote(
  after: GameState,
  trigger: { to: string },
  reply: SheetMoveRef,
  yourColor: 'w' | 'b',
  fetcher: (fen: string) => Promise<ExplorerResult>,
  engineLines: EngineLines
): Promise<string | null> {
  const opp = yourColor === 'w' ? 'b' : 'w';
  const res = await fetcher(toFen(after.pieces, after.turn, after.castling, after.enPassant)).catch(() => null);
  const total = res?.moves.reduce((t, m) => t + m.games, 0) ?? 0;
  const alt = (res?.moves ?? [])
    .map((m) => ({ m, mv: moveForSan(after, m.san) }))
    .filter((x) => x.mv && x.mv.to === trigger.to && x.mv.from !== reply.from && x.m.games >= 0.01 * total)
    .sort((a, b) => b.m.games - a.m.games)[0];
  if (!alt?.mv) return null;
  let st2: GameState;
  let altSan: string;
  try {
    const r2 = makeMove(after, alt.mv.from, alt.mv.to, alt.mv.promotion);
    st2 = r2.next;
    altSan = r2.san;
  } catch {
    return null;
  }
  const top = await engineLinesFor(engineLines, st2);
  if (!top || top.length === 0) return null;
  const forMover = (cp: number) => (st2.turn === 'w' ? cp : -cp);
  const best = [...top].sort((a, b) => forMover(b.cp) - forMover(a.cp))[0];
  let r3;
  try {
    r3 = makeMove(st2, best.from, best.to, best.promotion);
  } catch {
    return null;
  }
  const taken = st2.pieces[best.to];
  const backers = Object.entries(r3.next.pieces)
    .filter(([sq, p]) => p?.[0] === yourColor && legalMovesFrom(r3.next, sq).includes(best.to))
    .map(([, p]) => p![1]);
  const canCastle = yourColor === 'w' ? r3.next.castling.wK || r3.next.castling.wQ : r3.next.castling.bK || r3.next.castling.bQ;
  let what: string;
  if (taken?.[0] === yourColor && taken[1] === 'Q' && backers.length > 0)
    what = backers.every((k) => k === 'K') ? `trades the queens and only your king can take back${canCastle ? ', so you can no longer castle' : ''}` : 'trades the queens';
  else {
    const idea = moveIdea({ ...st2, turn: opp }, best, opp);
    what = idea ? idea.replace(/^\S+\s/, '') : 'is the answer Stockfish gives';
  }
  return `${reply.san}, not ${altSan} (${Math.round((alt.m.games / Math.max(1, total)) * 100)}% of the players): after ${altSan}, !${r3.san} ${what}.`;
}

// The sheet as stored on the Summary board (types.ts BoardSheet): moves as
// SAN from the opening's start (`ply` half-moves from the standard start),
// each family named by Lichess's name of its position (its last part:
// "Mieses Variation"), else by the opponent's move that makes it ("5.Nc3").
export function toBoardSheet(sheet: SummarySheet, start: GameState, ply: number): BoardSheet {
  const sans = (p: MapMove[]) => p.map((m) => m.san);
  const r3 = (x: number) => Math.round(x * 1000) / 1000;
  // The moves of a family's last decision ("!O-O / !d3" → O-O, d3).
  const lastMoves = (f: SheetFamily): string[] => (f.label.match(/!\S+(?: \/ !\S+)*/g)?.pop() ?? '').split(' / ').map((x) => x.slice(1)).filter(Boolean);
  const numbered = (f: SheetFamily): string | null => {
    const d = f.decisions[f.decisions.length - 1];
    if (!d) return null;
    const abs = ply + d.ply;
    const no = `${Math.floor(abs / 2) + 1}.${abs % 2 === 0 ? '' : '..'}`;
    const moves = lastMoves(f);
    return (moves.length > 1 ? moves : [d.san]).map((m) => `${no}${m}`).join(' / ');
  };
  const named = (f: SheetFamily): string | null => {
    // Several moves make the family: Lichess's name of one would mislead.
    if (lastMoves(f).length > 1) return null;
    if (!f.name || !f.name.includes(':')) return null;
    return f.name.split(': ').pop()!.split(', ').pop()!;
  };
  const titles = sheet.families.map((f) => named(f) ?? numbered(f) ?? f.name ?? 'All lines');
  // Two families with the same name: their own moves tell them apart.
  titles.forEach((t, i) => {
    if (titles.indexOf(t) !== i || titles.lastIndexOf(t) !== i) titles[i] = numbered(sheet.families[i]) ?? t;
  });
  return {
    fen: toFen(start.pieces, start.turn, start.castling, start.enPassant),
    ply,
    families: sheet.families.map((f, i) => ({
      title: titles[i],
      label: f.label,
      share: r3(f.share),
      path: sans(f.path),
      steps: f.steps.map((s) => ({
        n: s.n,
        kind: s.kind,
        answer: s.answer.san,
        triggers: s.triggers.slice(0, 6).map((t) => ({ san: t.san, share: r3(t.share) })),
        path: sans(s.path),
        ...(s.why ? { why: s.why } : {}),
        ...(s.recapture ? { recapture: true } : {}),
        ...(s.note ? { note: s.note } : {})
      })),
      exceptions: f.exceptions.map((e) => ({
        at: e.at,
        trigger: e.trigger,
        ...(e.triggers ? { triggers: e.triggers } : {}),
        ...(e.context ? { context: e.context } : {}),
        ...(e.rejoins ? { rejoins: true } : {}),
        ...(e.anyTime ? { anyTime: true } : {}),
        answer: e.answer.san,
        share: r3(e.share),
        path: sans(e.path),
        ...(e.why ? { why: e.why } : {})
      }))
    })),
    pieces: sheet.pieces.map((p) => ({ square: p.square, piece: p.piece, moves: p.moves.map((m) => ({ ...m, families: [...m.families] })) }))
  };
}
