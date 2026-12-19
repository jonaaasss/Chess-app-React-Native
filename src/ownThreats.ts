// Level 3b (Jonas, 2026-12-19, "your threats, like ...Na5 in the Italian when
// ...d6 is played and the bishop can't escape"): a move of yours that
// threatens something (attacks a piece, wins material by force, traps a
// piece) and is about Stockfish's best in some positions of the scan but not
// in others, or that players mostly miss. For each such move: where it works,
// where it doesn't, and what tells them apart.
//
// Positions: your moves in the Opening map scan with at least `minWeight` of
// all games and `minGames` games, the heaviest `maxPositions`. A threat move
// works in a position when it is at most `margin` from Stockfish's best; it
// doesn't when it is at least `need` worse. It is kept when it works
// somewhere and (a) doesn't work somewhere else, or (b) Stockfish rates it at
// least `need` better than the move most players choose there.
import { isSquareAttacked, legalMovesFrom, makeMove, type GameState } from './chessEngine';
import type { MapMove, MapNode, MapResult } from './openingMap';
import { moveForSan, type ExplorerResult } from './lichessExplorer';
import { toFen } from './chess';
import { engineLinesFor, type EngineLines } from './planMaker';
import { moveIdea, threatsMade } from './moveIdeas';

export interface OwnThreatOptions {
  minWeight: number;
  minGames: number;
  maxPositions: number;
  margin: number; // centipawns: "about the best"
  need: number; // centipawns: clearly worse / clearly better
  maxThreats: number;
  condShare: number; // a telling move: in at least this share of one side's positions…
  condOther: number; // …and at most this share of the other side's
}

export const DEFAULT_OWN_THREAT_OPTIONS: OwnThreatOptions = {
  minWeight: 0.02,
  minGames: 30,
  maxPositions: 30,
  margin: 10,
  need: 30,
  maxThreats: 6,
  condShare: 0.8,
  condOther: 0.2
};

export interface OwnThreatSpot {
  node: MapNode;
  cp: number; // the threat move, for you
  best: number; // Stockfish's best, for you
  played?: { san: string; cp: number | null; share: number }; // the move most players choose
  games?: number; // games with the threat move here (explorer)
}

export interface OwnThreat {
  key: string; // "c6a5"
  san: string; // in its heaviest working position
  move: { from: string; to: string };
  idea: string; // "attacks the bishop on c4"
  works: OwnThreatSpot[]; // heaviest first
  fails: OwnThreatSpot[];
  condition?: string; // "when the bishop on c4 has no safe square" / "after ...d6"
  notWhen?: string; // "not after !h3"
  missed?: boolean; // players mostly play something else where it works
}

const NAME: Record<string, string> = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' };
const VALUE: Record<string, number> = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 100 };
const uci = (m: { from: string; to: string; promotion?: string }) => `${m.from}${m.to}${m.promotion ? m.promotion.toLowerCase() : ''}`;

// What the move threatens, or null when it threatens nothing (a capture or a
// quiet move is no threat).
function threatIdea(state: GameState, mv: { from: string; to: string }, you: 'w' | 'b'): string | null {
  if (state.pieces[mv.to]) return null;
  const idea = moveIdea(state, mv, you);
  const wins = threatsMade(state, mv, you).filter((t) => t.gain >= 2 && VALUE[t.target] >= 3);
  if (wins.length > 0) {
    const t = wins[0];
    return `threatens ${t.san} (the ${NAME[t.target]})`;
  }
  if (idea && /attacks the (knight|bishop|rook|queen)|pins|gives check/.test(idea)) return idea.replace(/^[^ ]+ /, '');
  return null;
}

// The opponent piece the move attacks (the most valuable new target).
function attackedSquare(state: GameState, mv: { from: string; to: string }, you: 'w' | 'b'): string | null {
  let r;
  try {
    r = makeMove({ ...state, turn: you }, mv.from, mv.to);
  } catch {
    return null;
  }
  const opp = you === 'w' ? 'b' : 'w';
  const before = new Set(legalMovesFrom({ ...state, turn: you }, mv.from));
  const targets = legalMovesFrom({ ...r.next, turn: you }, mv.to)
    .filter((s) => r.next.pieces[s]?.[0] === opp && r.next.pieces[s]?.[1] !== 'K' && r.next.pieces[s]?.[1] !== 'P' && !before.has(s))
    .sort((a, b) => VALUE[r.next.pieces[b]![1]] - VALUE[r.next.pieces[a]![1]]);
  return targets[0] ?? null;
}

// Whether the attacked piece has a square to go to that you don't attack.
function hasSafeSquare(state: GameState, mv: { from: string; to: string }, you: 'w' | 'b', target: string): boolean {
  let r;
  try {
    r = makeMove({ ...state, turn: you }, mv.from, mv.to);
  } catch {
    return true;
  }
  const next = r.next;
  return legalMovesFrom(next, target).some((to) => {
    try {
      const m = makeMove(next, target, to);
      return !isSquareAttacked(m.next.pieces, to, you);
    } catch {
      return false;
    }
  });
}

const moveName = (m: MapMove, mine: boolean) => `${mine ? '' : '!'}${m.san}`;

export async function findOwnThreats(
  result: MapResult,
  yourColor: 'w' | 'b',
  engine: EngineLines | undefined,
  opts: OwnThreatOptions = DEFAULT_OWN_THREAT_OPTIONS,
  cancelled?: () => boolean,
  fetcher?: (fen: string) => Promise<ExplorerResult> // the move most players choose there (else the scan's move)
): Promise<OwnThreat[]> {
  if (!engine) return [];
  const explorerAt = async (n: MapNode) => (fetcher ? await fetcher(toFen(n.state.pieces, n.state.turn, n.state.castling, n.state.enPassant)).catch(() => null) : null);
  // Games with a move in a position (undefined without the explorer).
  const gamesWith = async (n: MapNode, m: { from: string; to: string }): Promise<number | undefined> => {
    const res = await explorerAt(n);
    if (!res) return undefined;
    return res.moves.find((x) => {
      const mv = moveForSan(n.state, x.san);
      return mv && mv.from === m.from && mv.to === m.to;
    })?.games ?? 0;
  };
  // The most played move in a position and its share of the games there.
  const mostPlayed = async (n: MapNode): Promise<{ san: string; from: string; to: string; promotion?: string; share: number } | null> => {
    const res = await explorerAt(n);
    const total = res?.moves.reduce((t, m) => t + m.games, 0) ?? 0;
    const top = res && total > 0 ? res.moves[0] : undefined;
    const mv = top ? moveForSan(n.state, top.san) : null;
    if (top && mv) {
      try {
        return { san: makeMove(n.state, mv.from, mv.to, mv.promotion).san, ...mv, share: top.games / total };
      } catch {
        // fall back to the scan's move
      }
    }
    const c = n.children[0];
    return c ? { san: c.move.san, from: c.move.from, to: c.move.to, promotion: c.move.promotion, share: c.share } : null;
  };
  const sign = yourColor === 'w' ? 1 : -1;
  // Your positions in the scan, heaviest first.
  const nodes: MapNode[] = [];
  const walk = (n: MapNode) => {
    if (n.mine && n.weight >= opts.minWeight && n.games >= opts.minGames) nodes.push(n);
    n.children.forEach((c) => walk(c.node));
  };
  walk(result.root);
  nodes.sort((a, b) => b.weight - a.weight);
  const picked = nodes.slice(0, opts.maxPositions);

  // Pass 1: Stockfish's best moves per position; threat moves among them.
  const evals = new Map<MapNode, Map<string, number>>(); // uci → cp for you
  const bestCp = new Map<MapNode, number>();
  const found = new Map<string, { san: string; move: { from: string; to: string }; piece: string }>();
  for (const n of picked) {
    if (cancelled?.()) break;
    const lines = await engineLinesFor(engine, n.state).catch(() => null);
    if (!lines || lines.length === 0) continue;
    const m = new Map<string, number>();
    lines.forEach((l) => m.set(uci(l), l.cp * sign));
    evals.set(n, m);
    const best = Math.max(...m.values());
    bestCp.set(n, best);
    for (const l of lines) {
      if (best - l.cp * sign > opts.margin) continue;
      if (!threatIdea(n.state, l, yourColor)) continue;
      const piece = n.state.pieces[l.from];
      if (!piece) continue;
      const key = `${piece}${l.from}${l.to}`;
      if (!found.has(key)) {
        let san = `${l.from}${l.to}`;
        try {
          san = makeMove(n.state, l.from, l.to).san;
        } catch {
          continue;
        }
        found.set(key, { san, move: { from: l.from, to: l.to }, piece });
      }
    }
  }

  // Pass 2: per threat move, every judged position where it can be played.
  const out: OwnThreat[] = [];
  for (const [key, f] of found) {
    if (cancelled?.()) break;
    const works: OwnThreatSpot[] = [];
    const fails: OwnThreatSpot[] = [];
    for (const n of picked) {
      const m = evals.get(n);
      if (!m) continue;
      if (n.state.pieces[f.move.from] !== f.piece || !legalMovesFrom(n.state, f.move.from).includes(f.move.to)) continue;
      if (!threatIdea(n.state, f.move, yourColor)) continue;
      let cp = m.get(uci(f.move));
      if (cp === undefined) {
        const one = await engineLinesFor(engine, n.state, [uci(f.move)]).catch(() => null);
        if (!one || one.length === 0) continue;
        cp = one[0].cp * sign;
        m.set(uci(f.move), cp);
      }
      const best = bestCp.get(n)!;
      const top = await mostPlayed(n);
      let played: OwnThreatSpot['played'];
      if (top) {
        const pk = uci(top);
        let pcp = m.get(pk);
        if (pcp === undefined && pk !== uci(f.move)) {
          const one = await engineLinesFor(engine, n.state, [pk]).catch(() => null);
          pcp = one && one.length ? one[0].cp * sign : undefined;
          if (pcp !== undefined) m.set(pk, pcp);
        }
        played = { san: top.san, cp: pcp ?? null, share: top.share };
      }
      const games = await gamesWith(n, f.move);
      const spot = { node: n, cp, best, played, ...(games !== undefined ? { games } : {}) };
      if (best - cp <= opts.margin) works.push(spot);
      else if (best - cp >= opts.need) fails.push(spot);
    }
    if (works.length === 0) continue;
    // The board: the heaviest position where it works and players play it
    // (at least minGames games), else the heaviest where it works.
    const playedAt = works.findIndex((w) => (w.games ?? 0) >= opts.minGames);
    if (playedAt > 0) works.unshift(...works.splice(playedAt, 1));
    const head = works[0];
    const missed = works.some((w) => w.played && w.played.san !== f.san && w.played.cp !== null && w.cp - w.played.cp >= opts.need);
    if (fails.length === 0 && !missed) continue; // simply a good move wherever it can be played: your plan
    // A threat players never play (fewer than minGames games wherever it
    // works) only when Stockfish rates it clearly better: they miss it.
    if (!missed && works.every((w) => w.games !== undefined && w.games < opts.minGames)) continue;
    const target = attackedSquare(head.node.state, f.move, yourColor);
    let condition: string | undefined;
    let notWhen: string | undefined;
    // A trapped piece: no safe square where it works, one where it doesn't.
    if (target && fails.length > 0) {
      const trappedHere = works.filter((w) => !hasSafeSquare(w.node.state, f.move, yourColor, attackedSquare(w.node.state, f.move, yourColor) ?? target)).length;
      const trappedThere = fails.filter((w) => !hasSafeSquare(w.node.state, f.move, yourColor, attackedSquare(w.node.state, f.move, yourColor) ?? target)).length;
      if (trappedHere / works.length >= opts.condShare && trappedThere / fails.length <= opts.condOther) {
        const kind = head.node.state.pieces[target]?.[1] ?? 'B';
        condition = `when the ${NAME[kind]} on ${target} has no safe square`;
      }
    }
    // Else a move on the way that tells them apart.
    if (!condition && fails.length > 0) {
      const keysOf = (n: MapNode) => new Set(n.path.map((m) => `${m.from}${m.to}${m.ply % 2}`));
      const wk = works.map((w) => keysOf(w.node));
      const fk = fails.map((w) => keysOf(w.node));
      const all = new Map<string, MapMove>();
      [...works, ...fails].forEach((w) => w.node.path.forEach((m) => all.set(`${m.from}${m.to}${m.ply % 2}`, m)));
      const mineParity = result.root.mine ? 0 : 1;
      let best: { text: string; score: number } | null = null;
      for (const [k, m] of all) {
        const inW = wk.filter((s) => s.has(k)).length / wk.length;
        const inF = fk.filter((s) => s.has(k)).length / fk.length;
        const mine = m.ply % 2 === mineParity;
        const when = mine ? `once you have played ${m.san}` : `after ${moveName(m, mine)}`;
        if (inW >= opts.condShare && inF <= opts.condOther && (!best || inW - inF > best.score)) best = { text: when, score: inW - inF };
        if (inF >= opts.condShare && inW <= opts.condOther && (!best || inF - inW > best.score)) best = { text: `not ${when}`, score: inF - inW };
      }
      if (best?.text.startsWith('not ')) notWhen = best.text;
      else if (best) condition = best.text;
    }
    out.push({
      key,
      san: f.san,
      move: f.move,
      idea: threatIdea(head.node.state, f.move, yourColor) ?? '',
      works,
      fails,
      ...(condition ? { condition } : {}),
      ...(notWhen ? { notWhen } : {}),
      ...(missed ? { missed: true } : {})
    });
  }
  // The heaviest first; a threat that only works with a telling condition or
  // that players miss is worth more than one that only fails somewhere.
  return out
    .sort((a, b) => b.works.reduce((t, w) => t + w.node.weight, 0) - a.works.reduce((t, w) => t + w.node.weight, 0))
    .slice(0, opts.maxThreats);
}

const pawns = (cp: number) => `${cp >= 0 ? '+' : '−'}${(Math.abs(cp) / 100).toFixed(1)}`;

// The board's text for a threat (its heaviest working position).
export function ownThreatText(t: OwnThreat, moveLabel: (path: MapMove[]) => string): string {
  const head = t.works[0];
  const lines = [`Your threat: ${t.san} ${t.idea}.`];
  if (t.condition) lines.push(`It works ${t.condition}.`);
  if (t.notWhen) lines.push(`It does not work ${t.notWhen.replace(/^not /, '')}.`);
  if (head.played && head.played.san !== t.san) {
    const gap = head.played.cp !== null ? head.cp - head.played.cp : null;
    lines.push(
      `Here most players choose ${head.played.san} (${Math.round(head.played.share * 100)}%)${gap !== null && gap >= 10 ? `; Stockfish rates ${t.san} ${(gap / 100).toFixed(1)} pawn better` : ''}.`
    );
  } else if (head.played) lines.push(`Played by ${Math.round(head.played.share * 100)}% of the players here.`);
  if (t.works.length > 1) lines.push(`Also about Stockfish's best in ${t.works.length - 1} other position${t.works.length === 2 ? '' : 's'} of your lines.`);
  const f = t.fails[0];
  // The failing position itself, not a condition ("Not after 4.c3" read as
  // "never after 4.c3" on a board after 4.c3 Nf6 5.d3).
  if (f) lines.push(`${f.node.path.length ? `Right after ${moveLabel(f.node.path)}` : "At the opening's start"} it does not work: ${((f.best - f.cp) / 100).toFixed(1)} pawn worse than Stockfish's best (${pawns(f.cp)} vs ${pawns(f.best)}).`);
  return lines.join('\n');
}
