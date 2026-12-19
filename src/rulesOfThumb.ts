// Rules of thumb for "Reactions: first move" (the Opening map), as in
// Jonas's Italian: "If !Be3 => Bxe3", "If !Bg5 => h6", "If !d4 => Bxd4".
// A rule is an opponent move that threatens something (it takes, gives
// check, attacks a piece — a trade offer too —, puts a piece on your half of
// the board) and that you answer the same way wherever it comes, not only at
// one point of one line (docs/IMPORT_REGELS.md: "Never turn one game into a
// rule"; rules of thumb hold in many positions).
//
// 1. Every opponent decision of the scanned tree is read again (from the
//    explorer cache): each of its side moves (played in less than 40% of
//    the games there, so 5.d4 after 4.c3 Nf6 is the main line, not a side move) with at least `minGames` games that threatens
//    something is an occurrence, weighted by how often it is reached; taking
//    back in an exchange you started is no threat.
// 2. Per move (by its SAN; the moves that come in the most positions first),
//    its heaviest occurrences get one explorer request each for your reply
//    (at most `maxRequests` in all).
// 3. The move is a rule when one reply (by SAN) is played in at least
//    `minAnswerShare` of those games, in at least `minGames` games in the
//    position shown on the board, and it
//    answers the move (takes back or takes the piece, moves the attacked
//    piece, answers the check, chases the piece).
import { toFen } from './chess';
import { isInCheck, legalMovesFrom, makeMove, type GameState } from './chessEngine';
import { moveForSan, type ExplorerResult } from './lichessExplorer';
import type { MapMove, MapNode } from './openingMap';
import { answers, obviousAnswer, threatReason } from './planGenerator';
import { engineLinesFor, type EngineLines } from './planMaker';

type SeqLike = Parameters<typeof threatReason>[0] & {};

export interface RuleOfThumb {
  trigger: MapMove;
  answer: MapMove;
  path: MapMove[]; // from the opening's start up to and including the trigger (its heaviest occurrence)
  after: GameState; // the position after the trigger there
  reason: string; // what the trigger threatens ("attacks the bishop on c5")
  weight: number; // how often the trigger comes, summed over its occurrences
  answerShare: number; // share of the games with the answer, over the positions read
  games: number; // games read after the trigger
  positions: number; // positions read
}

export interface RuleOptions {
  minGames: number;
  minAnswerShare: number;
  perTrigger: number; // occurrences read per trigger
  maxLocalShare: number; // a move played more often than this where it comes is a main move, not a side move
  maxRequests: number;
  max: number;
}

export const DEFAULT_RULE_OPTIONS: RuleOptions = { minGames: 30, minAnswerShare: 0.6, perTrigger: 2, maxLocalShare: 0.4, maxRequests: 40, max: 6 };

interface Occurrence {
  node: MapNode;
  move: MapMove;
  after: GameState;
  reason: string;
  weight: number;
}

const fenOf = (s: GameState) => toFen(s.pieces, s.turn, s.castling, s.enPassant);
const plainSan = (san: string) => san.replace(/[+#!?]/g, '');

export async function findRulesOfThumb(
  root: MapNode,
  yourColor: 'w' | 'b',
  fetcher: (fen: string) => Promise<ExplorerResult>,
  opts: RuleOptions = DEFAULT_RULE_OPTIONS,
  cancelled?: () => boolean
): Promise<RuleOfThumb[]> {
  // 1. Occurrences: threatening opponent moves at every decision of the tree.
  const nodes: MapNode[] = [];
  const walk = (n: MapNode) => {
    if (!n.mine && n.games >= opts.minGames) nodes.push(n);
    n.children.forEach((c) => walk(c.node));
  };
  walk(root);
  const byTrigger = new Map<string, Occurrence[]>();
  for (const node of nodes) {
    if (cancelled?.()) return [];
    const res = await fetcher(fenOf(node.state));
    const last = node.path[node.path.length - 1];
    for (const m of res.moves) {
      // A side move (the main moves are the plan's business), not taking back
      // in an exchange you started.
      if (m.games < opts.minGames || m.games / Math.max(1, res.games) >= opts.maxLocalShare) continue;
      const mv = moveForSan(node.state, m.san);
      if (last && mv && mv.to === last.to) continue;
      if (!mv) continue;
      let r;
      try {
        r = makeMove(node.state, mv.from, mv.to, mv.promotion);
      } catch {
        continue;
      }
      const move: MapMove = { ...mv, san: r.san, ply: node.path.length };
      const item: SeqLike = { occ: { ...move, key: `${mv.from}${mv.to}`, idx: 0 }, own: false, before: node.state, after: r.next };
      const reason = threatReason(item, yourColor);
      if (!reason) continue;
      const list = byTrigger.get(plainSan(r.san)) ?? [];
      list.push({ node, move, after: r.next, reason, weight: node.weight * (m.games / Math.max(1, res.games)) });
      byTrigger.set(plainSan(r.san), list);
    }
  }

  // 2. Your replies at the heaviest occurrences of the most frequent triggers.
  const ranked = [...byTrigger.entries()]
    .map(([san, occ]) => ({ san, occ: occ.sort((a, b) => b.weight - a.weight), weight: occ.reduce((s, o) => s + o.weight, 0) }))
    // Threats that don't take anything first (an attacked piece, a piece on
    // your half, a trade offer: the kinds Jonas always includes), then
    // captures; within each, a rule of thumb comes back in many positions.
    .sort((a, b) => Number(a.san.includes('x')) - Number(b.san.includes('x')) || b.occ.length - a.occ.length || b.weight - a.weight);
  let requests = 0;
  const rules: RuleOfThumb[] = [];
  for (const t of ranked) {
    if (cancelled?.() || requests >= opts.maxRequests || rules.length >= opts.max) break;
    const replies = new Map<string, { weight: number; games: number; move: MapMove; occ: Occurrence | null; best: number }>();
    let games = 0;
    let weight = 0;
    let positions = 0;
    for (const o of t.occ.slice(0, opts.perTrigger)) {
      if (requests >= opts.maxRequests) break;
      requests += 1;
      const res = await fetcher(fenOf(o.after));
      if (res.games < opts.minGames) continue;
      positions += 1;
      games += res.games;
      weight += o.weight;
      for (const m of res.moves) {
        const mv = moveForSan(o.after, m.san);
        if (!mv) continue;
        let san = m.san;
        try {
          san = makeMove(o.after, mv.from, mv.to, mv.promotion).san;
        } catch {
          continue;
        }
        const key = plainSan(san);
        const r = replies.get(key) ?? { weight: 0, games: 0, move: { ...mv, san, ply: o.move.ply + 1 }, occ: null, best: 0 };
        r.weight += o.weight * (m.games / res.games);
        r.games += m.games;
        // The board shows the heaviest occurrence where the answer itself has
        // enough games (a rule needs a few dozen games in its own position).
        if (m.games >= opts.minGames && o.weight > r.best) {
          r.occ = o;
          r.move = { ...mv, san, ply: o.move.ply + 1 };
          r.best = o.weight;
        }
        replies.set(key, r);
      }
    }
    if (positions === 0 || weight === 0) continue;
    const top = [...replies.values()].sort((a, b) => b.weight - a.weight)[0];
    if (!top || !top.occ || top.weight / weight < opts.minAnswerShare) continue;
    const o = top.occ;
    const prev: SeqLike = { occ: { ...o.move, key: `${o.move.from}${o.move.to}`, idx: 0 }, own: false, before: o.node.state, after: o.after };
    let next: GameState;
    try {
      next = makeMove(o.after, top.move.from, top.move.to, top.move.promotion).next;
    } catch {
      continue;
    }
    const cur: SeqLike = { occ: { ...top.move, key: `${top.move.from}${top.move.to}`, idx: 0 }, own: true, before: o.after, after: next };
    if (!answers(prev!, cur!, yourColor)) continue;
    // Too obvious for a rule: a recapture the shield shows, a free piece.
    if (obviousAnswer(prev!, cur!, yourColor)) continue;
    if (rules.some((r) => plainSan(r.answer.san) === plainSan(top.move.san) && r.answer.from === top.move.from)) continue;
    rules.push({
      trigger: o.move,
      answer: top.move,
      path: [...o.node.path, o.move],
      after: o.after,
      reason: o.reason,
      weight: t.weight,
      answerShare: top.weight / weight,
      games: top.games,
      positions
    });
  }
  return rules;
}

// ---------- Rules of thumb with Stockfish (Jonas, 2026-12-08) ----------
// A rule of thumb is an opponent move after which one answer of yours is
// about the best move (at most `margin` worse than Stockfish's best)
// wherever that move comes in the opening, however often players find it
// (after ...a5 the knight on d4 jumps to b5: Stockfish's best, played in
// 11% of the games). For the "Rules of thumb" card.
//
// 1. Occurrences: at every opponent decision of the scanned tree, every move
//    with at least `minGames` games and `minLocalShare` of the games there
//    (main moves too), except taking back in an exchange you started; one
//    trigger = the same piece from the same square to the same square.
//    A trigger needs at least two different positions.
// 2. Candidates: Stockfish's best moves (at most `margin` from its best) in
//    the trigger's `perTrigger` most played positions, most played first.
// 3. A candidate is the rule when it is about best in each of the trigger's
//    `perTrigger` most played positions where it can be played (at least
//    two; one exception allowed among four), is not obvious (a recapture the shield shows, a free piece), and
//    is an answer to THIS move: NOT about best when the opponent passes
//    instead (the position before the move with you to move again: then it
//    is simply a good move of your plan, 5...Bg7 6.Be3) nor after the
//    opponent's `siblings` most played other moves there. Positions where
//    your piece is not on its square don't count; the rule then says so
//    ("when your knight is on d4"). The board is the most played position
//    where the answer holds. A rule never contradicts a line on the
//    opening's cards (`shown`: a Specific line): where that line answers the
//    move, the rule is that answer, except in the one position the rule
//    names as its exception. The scan's own answers are tried first.
// 5. It comes after this one move (Jonas, Scotch feedback: "after which
//    move? When there is no one move after which it mostly happens, it is
//    no rule of thumb"): at the positions where it holds, compared with the
//    opponent's `afterOthers` most played other moves there, either at
//    least `minAfterShare` of the games where the answer is played right
//    after one of those moves come after this one, or the answer is played
//    at least `minLift` times as often after this move as after the others
//    (Jonas's own !Bg5 => h6: ...h6 also comes early to keep the bishop
//    out, but far more often right after !Bg5); and in at least `minGames`
//    games after this move.
// 6. It is THE move, not one of several (Jonas, Scotch feedback: "what does
//    Re8 do against !Bxf6?" — h6, Re8, Be6 and Rb8 were all 0.00 there and
//    players chose Be7, Bd6 or h6): on the board the answer is the most
//    played move, or played at least `closeSecond` as often as it (two
//    moves players really choose between: the Italian's !Bg5 => h6 next to
//    d6), or at least `distinct` better than it by Stockfish.
export interface StockfishRuleOptions {
  minGames: number;
  minLocalShare: number;
  perTrigger: number;
  siblings: number;
  margin: number; // centipawns
  maxTriggers: number;
  max: number;
  afterOthers: number; // the opponent's other moves compared with (step 5)
  minAfterShare: number;
  minLift: number;
  distinct: number; // centipawns (step 6)
  closeSecond: number; // share of the most played move's games (step 6)
}

export const DEFAULT_STOCKFISH_RULE_OPTIONS: StockfishRuleOptions = { minGames: 30, minLocalShare: 0.02, perTrigger: 4, siblings: 2, margin: 10, maxTriggers: 24, max: 8, afterOthers: 5, minAfterShare: 0.5, minLift: 2, distinct: 30, closeSecond: 0.5 };

export interface StockfishRule extends RuleOfThumb {
  condition?: string; // "when your knight is on d4"
  checked: number; // positions where Stockfish checked the answer
  held: number; // of those, the positions where it is about best (all, or all but one of four)
  notAfter?: string; // "Bd7": the answer is not about best after this other opponent move
  played: number; // share of the games with the answer, over the positions checked
  afterShare: number; // of the games with the answer right after an opponent move there, the share after this one
  lift: number; // how many times as often the answer is played after this move as after the others (Infinity: never after them)
  // On the board, when the answer is not the most played move: that move,
  // and either how much better Stockfish rates the answer (cp) or how often
  // each is played there (shares, when the answer is played about as often).
  mostPlayed?: { san: string; cp?: number; share?: number; answerShare?: number };
}

const PIECE_NAME: Record<string, string> = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' };

interface SfOccurrence {
  node: MapNode;
  move: MapMove;
  after: GameState;
  weight: number;
  others: { san: string; games: number }[]; // the opponent's other moves there, most played first
  own: string[]; // your answers ("from+to") where the scanned tree follows this move (the opening's own line)
}

export async function findStockfishRules(
  root: MapNode,
  yourColor: 'w' | 'b',
  fetcher: (fen: string) => Promise<ExplorerResult>,
  engine: EngineLines,
  opts: StockfishRuleOptions = DEFAULT_STOCKFISH_RULE_OPTIONS,
  onProgress?: (text: string) => void,
  cancelled?: () => boolean,
  // Your answers ("from+to") a card shows in a position, by FEN without the
  // move counters; undefined where no card shows one.
  shown?: (fen: string) => string[] | undefined
): Promise<StockfishRule[]> {
  const forYou = (cp: number) => (yourColor === 'w' ? cp : -cp);
  // A failed explorer request (network) skips that position, it doesn't end the search.
  const read = async (fen: string): Promise<ExplorerResult | null> => {
    try {
      return await fetcher(fen);
    } catch {
      return null;
    }
  };
  // 1. Occurrences.
  const nodes: MapNode[] = [];
  const walk = (n: MapNode) => {
    if (!n.mine && n.games >= opts.minGames) nodes.push(n);
    n.children.forEach((c) => walk(c.node));
  };
  walk(root);
  const byTrigger = new Map<string, SfOccurrence[]>();
  for (const node of nodes) {
    if (cancelled?.()) return [];
    const res = await read(fenOf(node.state));
    if (!res) continue;
    const last = node.path[node.path.length - 1];
    const listed = res.moves.filter((m) => m.games >= opts.minGames && m.games / Math.max(1, res.games) >= opts.minLocalShare);
    for (const m of listed) {
      const mv = moveForSan(node.state, m.san);
      if (!mv || (last && mv.to === last.to)) continue;
      let r;
      try {
        r = makeMove(node.state, mv.from, mv.to, mv.promotion);
      } catch {
        continue;
      }
      const key = `${node.state.pieces[mv.from]}${mv.from}${mv.to}${mv.promotion ?? ''}`;
      const list = byTrigger.get(key) ?? [];
      const fen = fenOf(r.next);
      const same = list.find((o) => fenOf(o.after) === fen);
      const weight = node.weight * (m.games / Math.max(1, res.games));
      const followed = node.children.find((c) => c.move.from === mv.from && c.move.to === mv.to);
      const own = (followed?.node.children ?? []).map((c) => `${c.move.from}${c.move.to}`);
      if (same) {
        same.weight += weight;
        own.forEach((k) => same.own.includes(k) || same.own.push(k));
        continue;
      }
      list.push({
        node,
        move: { ...mv, san: r.san, ply: node.path.length },
        after: r.next,
        weight,
        others: listed.filter((x) => x.san !== m.san).map((x) => ({ san: x.san, games: x.games })),
        own
      });
      byTrigger.set(key, list);
    }
  }
  const triggers = [...byTrigger.values()]
    .filter((occ) => occ.length >= 2)
    .map((occ) => ({ occ: occ.sort((a, b) => b.weight - a.weight), weight: occ.reduce((s, o) => s + o.weight, 0) }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, opts.maxTriggers);

  const aboutBest = (st: GameState, key: string, promotion?: string) => isAboutBest(engine, st, key, promotion, forYou, opts.margin);
  // The value of a move for you, from the top lines or one search.
  async function valueOf(st: GameState, key: string, promotion?: string): Promise<number | null> {
    const top = await engineLinesFor(engine, st);
    const hit = top?.find((l) => `${l.from}${l.to}` === key);
    if (hit) return forYou(hit.cp);
    const one = await engineLinesFor(engine, st, [`${key}${promotion ? promotion.toLowerCase() : ''}`]);
    const got = one?.find((l) => `${l.from}${l.to}` === key);
    return got ? forYou(got.cp) : null;
  }
  const canPlay = (st: GameState, from: string, to: string, piece: string | undefined) =>
    !!piece && st.pieces[from] === piece && legalMovesFrom(st, from).includes(to);
  const item = (move: { from: string; to: string; promotion?: MapMove['promotion']; san: string }, own: boolean, before: GameState, after: GameState): SeqLike =>
    ({ occ: { ...move, key: `${move.from}${move.to}`, idx: 0 }, own, before, after }) as SeqLike;

  // The position before `o`'s move with you to move again (the opponent
  // passes); none when the opponent's king is in check there.
  const passed = (o: SfOccurrence): GameState | null =>
    isInCheck(o.node.state, o.node.state.turn) ? null : { ...o.node.state, turn: yourColor, enPassant: null };

  // 2–3. Per trigger, the candidates in order.
  const rules: StockfishRule[] = [];
  for (const [ti, t] of triggers.entries()) {
    if (cancelled?.() || rules.length >= opts.max) break;
    onProgress?.(`checking !${t.occ[0].move.san} (${ti + 1} of ${triggers.length})…`);
    // Candidates from the most played positions (your piece may stand
    // elsewhere in the heaviest one: !a5 after an early ...Nxd4 Qxd4).
    const cands = new Map<string, { from: string; to: string; promotion?: MapMove['promotion']; piece: string; key: string; games: number }>();
    for (const o of t.occ.slice(0, opts.perTrigger)) {
      const top = await engineLinesFor(engine, o.after);
      if (!top) continue;
      const best = Math.max(...top.map((l) => forYou(l.cp)));
      const res = (await read(fenOf(o.after))) ?? { games: 0, moves: [] };
      for (const l of top) {
        if (forYou(l.cp) < best - opts.margin) continue;
        const piece = o.after.pieces[l.from];
        if (!piece) continue;
        const key = `${l.from}${l.to}`;
        const games = res.moves.find((m) => {
          const mv = moveForSan(o.after, m.san);
          return mv && `${mv.from}${mv.to}` === key;
        })?.games ?? 0;
        const id = `${piece}${key}${l.promotion ?? ''}`;
        const had = cands.get(id);
        if (had) had.games += games;
        else cands.set(id, { from: l.from, to: l.to, ...(l.promotion ? { promotion: l.promotion } : {}), piece, key, games });
      }
    }
    // The opening's own answers are candidates too, and first.
    const ownKeys = new Set(t.occ.flatMap((o) => o.own));
    for (const o of t.occ) {
      for (const key of o.own) {
        const piece = o.after.pieces[key.slice(0, 2)];
        if (!piece || [...cands.values()].some((c) => c.key === key && c.piece === piece)) continue;
        cands.set(`${piece}${key}`, { from: key.slice(0, 2), to: key.slice(2, 4), piece, key, games: 0 });
      }
    }
    const ordered = [...cands.values()].sort((a, b) => Number(ownKeys.has(b.key)) - Number(ownKeys.has(a.key)) || b.games - a.games);
    for (const c of ordered) {
      if (cancelled?.()) break;
      // Never against a line on the opening's cards: where it answers this
      // move (and the answer can be played), it must be this answer, except
      // in the one position the rule names as its exception (below).
      const conflicts = t.occ.filter((o) => {
        const ans = shown?.(fenOf(o.after));
        return !!ans && ans.length > 0 && !ans.includes(c.key) && canPlay(o.after, c.from, c.to, c.piece);
      });
      if (conflicts.length > 1) continue;
      // The most played positions where the answer can be played.
      const where = t.occ.filter((o) => canPlay(o.after, c.from, c.to, c.piece)).slice(0, opts.perTrigger);
      if (where.length < 2) continue;
      // Obvious in the most played position (a recapture the shield shows, a free piece): no rule.
      {
        const o = where[0];
        let r0;
        try {
          r0 = makeMove(o.after, c.from, c.to, c.promotion);
        } catch {
          continue;
        }
        const a0: MapMove = { from: c.from, to: c.to, ...(c.promotion ? { promotion: c.promotion } : {}), san: r0.san, ply: o.move.ply + 1 };
        if (obviousAnswer(item(o.move, false, o.node.state, o.after), item(a0, true, o.after, r0.next), yourColor)) continue;
      }
      // About best wherever it can be played (at least two positions; one
      // exception allowed among four, the rule then says so).
      const allowed = where.length >= 4 ? 1 : 0;
      const held: SfOccurrence[] = [];
      let fails = 0;
      for (const o of where) {
        if (await aboutBest(o.after, c.key, c.promotion)) held.push(o);
        else if (++fails > allowed) break;
      }
      if (fails > allowed || held.length < 2) continue;
      // The Scotch's Specific line 5.Nxc6 plays 8.c4 Ba6, where Nb6 is also
      // about best: no If !c4 => Nb6 next to it.
      if (conflicts.length === 1 && (held.includes(conflicts[0]) || !where.includes(conflicts[0]))) continue;
      // The board: the most played position where it holds.
      const head = held[0];
      let r;
      try {
        r = makeMove(head.after, c.from, c.to, c.promotion);
      } catch {
        continue;
      }
      const answer: MapMove = { from: c.from, to: c.to, ...(c.promotion ? { promotion: c.promotion } : {}), san: r.san, ply: head.move.ply + 1 };
      const prev = item(head.move, false, head.node.state, head.after);
      // An answer to THIS move: not about best when the opponent passes …
      const pass = passed(head);
      if (pass && canPlay(pass, c.from, c.to, c.piece) && (await aboutBest(pass, c.key, c.promotion))) continue;
      // … nor after the opponent's other moves there.
      let specific = true;
      let notAfter: string | undefined;
      for (const other of head.others.slice(0, opts.siblings)) {
        const mv = moveForSan(head.node.state, other.san);
        if (!mv) continue;
        let st2: GameState;
        try {
          st2 = makeMove(head.node.state, mv.from, mv.to, mv.promotion).next;
        } catch {
          continue;
        }
        if (!canPlay(st2, c.from, c.to, c.piece)) continue;
        if (await aboutBest(st2, c.key, c.promotion)) {
          specific = false;
          break;
        }
        notAfter ??= other.san;
      }
      if (!specific) continue;
      // Mostly after this move (step 5).
      let afterThis = 0;
      let afterAny = 0;
      let totalThis = 0;
      let totalOthers = 0;
      for (const o of held) {
        const resThis = await read(fenOf(o.after));
        const here = gamesWith(resThis, o.after, c.key);
        totalThis += gamesIn(resThis);
        afterThis += here;
        afterAny += here;
        for (const other of o.others.slice(0, opts.afterOthers)) {
          const mv = moveForSan(o.node.state, other.san);
          if (!mv) continue;
          let st2: GameState;
          try {
            st2 = makeMove(o.node.state, mv.from, mv.to, mv.promotion).next;
          } catch {
            continue;
          }
          if (!canPlay(st2, c.from, c.to, c.piece)) continue;
          const res2 = await read(fenOf(st2));
          afterAny += gamesWith(res2, st2, c.key);
          totalOthers += gamesIn(res2);
        }
      }
      const rateThis = afterThis / Math.max(1, totalThis);
      const rateOthers = (afterAny - afterThis) / Math.max(1, totalOthers);
      const lift = rateOthers > 0 ? rateThis / rateOthers : totalOthers > 0 ? Infinity : 0;
      if (afterThis < opts.minGames || (afterThis < opts.minAfterShare * afterAny && lift < opts.minLift)) continue;
      // The move to play, not one of several (step 6).
      let mostPlayed: StockfishRule['mostPlayed'];
      const resHead = await read(fenOf(head.after));
      const mostMv = resHead?.moves[0] ? moveForSan(head.after, resHead.moves[0].san) : null;
      if (mostMv && `${mostMv.from}${mostMv.to}` !== c.key) {
        const gMost = resHead!.moves[0].games;
        const gAns = gamesWith(resHead, head.after, c.key);
        const gAll = Math.max(1, gamesIn(resHead));
        if (gAns >= opts.closeSecond * gMost) {
          mostPlayed = { san: resHead!.moves[0].san, share: gMost / gAll, answerShare: gAns / gAll };
        } else {
          const vAns = await valueOf(head.after, c.key, c.promotion);
          const vMost = await valueOf(head.after, `${mostMv.from}${mostMv.to}`, mostMv.promotion);
          if (vAns === null || vMost === null || vAns < vMost + opts.distinct) continue;
          mostPlayed = { san: resHead!.moves[0].san, cp: vAns - vMost };
        }
      }
      const castles = c.piece[1] === 'K' && Math.abs(c.to.charCodeAt(0) - c.from.charCodeAt(0)) === 2;
      const condition = t.occ.some((o) => o.after.pieces[c.from] !== c.piece)
        ? castles
          ? 'when you can still castle'
          : `when your ${PIECE_NAME[c.piece[1]] ?? 'piece'} is on ${c.from}`
        : undefined;
      // How often players find it, over the positions checked.
      let games = 0;
      let total = 0;
      for (const o of where) {
        const res = await read(fenOf(o.after));
        if (!res) continue;
        total += res.games;
        games += gamesWith(res, o.after, c.key);
      }
      rules.push({
        trigger: head.move,
        answer,
        path: [...head.node.path, head.move],
        after: head.after,
        reason: threatReason(prev, yourColor) ?? '',
        weight: t.weight,
        answerShare: games / Math.max(1, total),
        games,
        positions: where.length,
        held: held.length,
        ...(condition ? { condition } : {}),
        checked: where.length,
        ...(notAfter ? { notAfter } : {}),
        played: games / Math.max(1, total),
        afterShare: afterThis / Math.max(1, afterAny),
        lift,
        ...(mostPlayed ? { mostPlayed } : {})
      });
      break;
    }
  }
  return rules;
}

// Whether `key` ("from+to") is at most `margin` worse than Stockfish's best.
export async function isAboutBest(engine: EngineLines, st: GameState, key: string, promotion: string | undefined, forYou: (cp: number) => number, margin: number): Promise<boolean> {
  const top = await engineLinesFor(engine, st);
  if (!top) return false;
  const best = Math.max(...top.map((l) => forYou(l.cp)));
  const hit = top.find((l) => `${l.from}${l.to}` === key);
  if (hit) return forYou(hit.cp) >= best - margin;
  if (top.length < 3 || Math.min(...top.map((l) => forYou(l.cp))) < best - margin) return false;
  const one = await engineLinesFor(engine, st, [`${key}${promotion ? promotion.toLowerCase() : ''}`]);
  const got = one?.find((l) => `${l.from}${l.to}` === key);
  return !!got && forYou(got.cp) >= best - margin;
}

// Rules of thumb along the opening's own lines (Jonas, 2026-12-17: "!e5 =>
// Qe7, and when exf6 becomes a threat Nd5, and when it is attacked again
// Ba6"): a step of the scanned tree, the opponent's move !X and your move Y
// right after it, is a rule when
// 1. the position after !X comes up in at least `minWeight` of all games,
//    with at least `minGames` games;
// 2. most players play Y there (at least `minShare` of the games) and
//    Stockfish has it about its best (at most `margin` worse);
// 3. it is an answer to !X: after the opponent's other moves at that point
//    (its `others` most played with at least `minGames` games each, where Y
//    can be played; together at least `minGames` games) Y is played at least
//    `minGap` less often and at most half as often (`minLift`);
// 4. it is no recapture on the square !X took on and nothing obvious (a
//    free piece: planGenerator.ts `obviousAnswer`).
// The same pair in several lines (!Bd3 => d5 after ...bxc6 with or without
// Nc3 Bb4) is one rule, on the board of its most played position. The
// counterexample: of the other moves compared, the most played one after
// which Y is played at most half as often and something else is the most
// played move.
export interface LineRuleOptions {
  minWeight: number;
  minGames: number;
  minShare: number;
  others: number;
  minGap: number;
  minLift: number;
  margin: number; // centipawns
  max: number;
}

export const DEFAULT_LINE_RULE_OPTIONS: LineRuleOptions = { minWeight: 0.02, minGames: 30, minShare: 0.5, others: 5, minGap: 0.3, minLift: 2, margin: 10, max: 8 };

export interface LineRule extends RuleOfThumb {
  line: true;
  played: number; // share of the games with the answer at the board's position
  otherShare: number; // share of the answer after the opponent's other moves there
  othersNamed: { san: string; share: number }[]; // those moves with the answer's share there
  alsoAfter: MapMove[][]; // the other lines with this pair, up to the trigger (5.Nc3 Bb4 6.Nxc6 bxc6 7.Bd3)
  contrast?: { san: string; instead: string; insteadShare: number; answerShare: number };
}

export async function findLineRules(
  root: MapNode,
  yourColor: 'w' | 'b',
  fetcher: (fen: string) => Promise<ExplorerResult>,
  engine: EngineLines,
  opts: LineRuleOptions = DEFAULT_LINE_RULE_OPTIONS,
  cancelled?: () => boolean
): Promise<LineRule[]> {
  const forYou = (cp: number) => (yourColor === 'w' ? cp : -cp);
  const read = async (fen: string): Promise<ExplorerResult | null> => {
    try {
      return await fetcher(fen);
    } catch {
      return null;
    }
  };
  const canPlay = (st: GameState, from: string, to: string, piece: string | undefined) => !!piece && st.pieces[from] === piece && legalMovesFrom(st, from).includes(to);
  const item = (move: MapMove, own: boolean, before: GameState, after: GameState): SeqLike => ({ occ: { ...move, key: `${move.from}${move.to}`, idx: 0 }, own, before, after }) as SeqLike;
  type Cand = Omit<LineRule, 'alsoAfter' | 'weight'> & { weight: number; key: string; also: MapMove[][] };
  const found = new Map<string, Cand>();
  const steps: { node: MapNode; trig: MapMove; after: MapNode; ans: MapMove }[] = [];
  const walk = (n: MapNode) => {
    if (!n.mine && n.games >= opts.minGames)
      for (const c of n.children) {
        const a = c.node.children[0];
        if (a && c.node.weight >= opts.minWeight) steps.push({ node: n, trig: c.move, after: c.node, ans: a.move });
      }
    n.children.forEach((c) => walk(c.node));
  };
  walk(root);
  steps.sort((a, b) => b.after.weight - a.after.weight);
  for (const s of steps) {
    if (cancelled?.()) return [];
    const { node, trig, ans } = s;
    const after = s.after.state;
    const piece = after.pieces[ans.from];
    const key = `${node.state.pieces[trig.from]}${trig.from}${trig.to}>${piece}${ans.from}${ans.to}`;
    const ansKey = `${ans.from}${ans.to}`;
    const had = found.get(key);
    if (had) {
      had.weight += s.after.weight;
      had.also.push(s.after.path);
      continue;
    }
    // 4. No recapture, nothing obvious.
    const took = node.state.pieces[trig.to];
    if (took?.[0] === yourColor && ans.to === trig.to) continue;
    let next;
    try {
      next = makeMove(after, ans.from, ans.to, ans.promotion).next;
    } catch {
      continue;
    }
    if (obviousAnswer(item(trig, false, node.state, after), item(ans, true, after, next), yourColor)) continue;
    // 2. Most players play it.
    const resHere = await read(fenOf(after));
    const totalHere = gamesIn(resHere);
    const gHere = gamesWith(resHere, after, ansKey);
    if (totalHere < opts.minGames || gHere < opts.minShare * totalHere) continue;
    const played = gHere / totalHere;
    // 3. An answer to this move.
    const resNode = await read(fenOf(node.state));
    let og = 0;
    let ot = 0;
    const named: { san: string; share: number; games: number; top?: { san: string; share: number } }[] = [];
    for (const m of (resNode?.moves ?? []).filter((x) => x.games >= opts.minGames).slice(0, opts.others + 1)) {
      const mv = moveForSan(node.state, m.san);
      if (!mv || (mv.from === trig.from && mv.to === trig.to)) continue;
      let st2: GameState;
      try {
        st2 = makeMove(node.state, mv.from, mv.to, mv.promotion).next;
      } catch {
        continue;
      }
      if (!canPlay(st2, ans.from, ans.to, piece)) continue;
      const res2 = await read(fenOf(st2));
      const t2 = gamesIn(res2);
      if (!res2 || t2 === 0) continue;
      const g2 = gamesWith(res2, st2, ansKey);
      og += g2;
      ot += t2;
      const topMove = res2.moves[0];
      named.push({ san: m.san, share: g2 / t2, games: m.games, ...(topMove ? { top: { san: topMove.san, share: topMove.games / t2 } } : {}) });
    }
    if (ot < opts.minGames) continue;
    const otherShare = og / ot;
    if (played - otherShare < opts.minGap || (otherShare > 0 && played / otherShare < opts.minLift)) continue;
    // 2. Stockfish agrees.
    if (!(await isAboutBest(engine, after, ansKey, ans.promotion, forYou, opts.margin))) continue;
    // The counterexample: a quiet move (taking or giving check says little)
    // after which most players play something else, the most played first.
    const answerSan = (san: string) => san.replace(/[+#]$/, '');
    const quiet = (san: string) => !/[x+#]/.test(san);
    const c = named
      .filter((x) => x.share <= played / 2 && x.top && answerSan(x.top.san) !== answerSan(ans.san))
      .sort((a, b) => Number(quiet(b.san)) - Number(quiet(a.san)) || Number((b.top?.share ?? 0) >= 0.4) - Number((a.top?.share ?? 0) >= 0.4) || b.games - a.games)[0];
    found.set(key, {
      line: true,
      key,
      trigger: trig,
      answer: { ...ans, ply: trig.ply + 1 },
      path: [...node.path, trig],
      after,
      reason: threatReason(item(trig, false, node.state, after), yourColor) ?? '',
      weight: s.after.weight,
      answerShare: played,
      games: gHere,
      positions: 1,
      played,
      otherShare,
      othersNamed: named.slice(0, 3).map((x) => ({ san: x.san, share: x.share })),
      also: [],
      ...(c && c.top ? { contrast: { san: c.san, instead: c.top.san, insteadShare: c.top.share, answerShare: c.share } } : {})
    });
  }
  return [...found.values()]
    .sort((a, b) => b.weight - a.weight)
    .slice(0, opts.max)
    .map(({ key: _k, also, ...r }) => ({ ...r, positions: 1 + also.length, alsoAfter: also }));
}

// The board text of a rule along a line; `startPly` = the moves before the
// opening's start (for the move numbers).
export function lineRuleText(r: LineRule, source: string, startPly: number): string {
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const numbered = (path: MapMove[]) =>
    path
      .map((m, i) => {
        const ply = startPly + i;
        const n = Math.floor(ply / 2) + 1;
        return ply % 2 === 0 ? `${n}.${m.san}` : i === 0 ? `${n}...${m.san}` : m.san;
      })
      .join(' ');
  return [
    `If !${r.trigger.san} => ${r.answer.san}`,
    `After !${r.trigger.san} most players play ${r.answer.san} (${pct(r.played)}); after the opponent's other moves here ${pct(r.otherShare)}${
      r.othersNamed.length ? ` (${r.othersNamed.map((o) => `!${o.san} ${pct(o.share)}`).join(', ')})` : ''
    }.`,
    r.alsoAfter.length ? `The same after ${r.alsoAfter.slice(0, 2).map(numbered).join(' and after ')}.` : '',
    `Stockfish has ${r.answer.san} about its best here.`,
    `Source: ${source} and Stockfish`
  ]
    .filter(Boolean)
    .join('\n');
}

// All games in an explorer answer.
function gamesIn(res: ExplorerResult | null): number {
  return res?.moves.reduce((s, m) => s + m.games, 0) ?? 0;
}

// The games in which `key` ("from+to") is played in the explorer answer `res` for `st`.
function gamesWith(res: ExplorerResult | null, st: GameState, key: string): number {
  return (
    res?.moves.find((m) => {
      const mv = moveForSan(st, m.san);
      return mv && `${mv.from}${mv.to}` === key;
    })?.games ?? 0
  );
}

// The board text of a rule found with Stockfish.
export function stockfishRuleText(r: StockfishRule, source: string): string {
  return [
    `If !${r.trigger.san} => ${r.answer.san}${r.condition ? ` (${r.condition})` : ''}`,
    `${r.answer.san} is about Stockfish's best ${r.held < r.checked ? `after !${r.trigger.san} in ${r.held} of the ${r.checked} positions checked` : `wherever !${r.trigger.san} comes (${r.checked} positions checked)`}${r.notAfter ? `, but not after !${r.notAfter} instead` : ''}.`,
    `Played in ${Math.max(1, Math.round(r.played * 100))}% of the games there; ${
      r.afterShare >= 0.5 || !Number.isFinite(r.lift)
        ? `where ${r.answer.san} comes at that point, it comes right after !${r.trigger.san} in ${Math.round(r.afterShare * 100)}% of the games.`
        : `right after !${r.trigger.san} it is played ${Math.round(r.lift)} times as often as after the opponent's other moves there.`
    }`,
    r.mostPlayed?.cp !== undefined
      ? `Most players choose ${r.mostPlayed.san} here; Stockfish rates ${r.answer.san} ${(r.mostPlayed.cp / 100).toFixed(1)} pawn better.`
      : r.mostPlayed?.share !== undefined
        ? `Players choose between ${r.mostPlayed.san} (${Math.round(r.mostPlayed.share * 100)}%) and ${r.answer.san} (${Math.round((r.mostPlayed.answerShare ?? 0) * 100)}%) here.`
        : '',
    `Source: ${source} and Stockfish`
  ]
    .filter(Boolean)
    .join('\n');
}
