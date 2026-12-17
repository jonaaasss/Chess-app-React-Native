// Data for the Summary-board mockups (not app code): walks the Scotch with
// 4...Nf6 from its start with the app's own rules (White: every move that
// keeps >= 3% of all games and >= 30 games, else the most played; Black: the
// shared rule pickOwnMove with Stockfish as referee) and writes, per line,
// Black's moves with the White move before each, plus every position where
// Black has two or more recaptures on a square White just took on.
import * as fs from 'fs';
import * as path from 'path';
import { Snapshot, installFetch } from './snapshot';
import { NodeStockfish } from './engine';
import { startingPosition, toFen } from '../../src/chess';
import { createGameState, legalMovesFrom, makeMove, type GameState } from '../../src/chessEngine';
import { fetchExplorer, moveForSan, type ExplorerResult } from '../../src/lichessExplorer';
import { engineEvaluator, engineEvalsFor, pickOwnMove, scoreFor } from '../../src/ownMove';
import { fetchCloudEval } from '../../src/lichessCloudEval';
import { findTensions } from '../../src/shields';

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const START = 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6'.split(' ');
const MIN_SHARE = 0.01;
const MIN_GAMES = 30;
const BLACK_MOVES = 7;
const MAX_REQ = 700;

type Step = { side: 'w' | 'b'; san: string; from: string; to: string; ply: number; share: number; games: number; id?: string; captured?: string };
type Leaf = { weight: number; steps: Step[]; why: string };
type Recap = {
  path: string[];
  weight: number;
  square: string;
  taken: string;
  options: { san: string; from: string; piece: string; share: number; games: number; score: number | null; cp: number | null }[];
  chosen: string;
};

function play(sans: string[]): GameState {
  let st: GameState = createGameState(startingPosition(), 'w');
  for (const san of sans) {
    const mv = moveForSan(st, san)!;
    st = makeMove(st, mv.from, mv.to, mv.promotion).next;
  }
  return st;
}

async function main() {
  const snap = new Snapshot(path.join(ROOT, 'web-build', 'eval-snapshot'));
  installFetch(snap, false);
  const eng = new NodeStockfish(snap, false);
  const referee = engineEvaluator((f, turn, o) => eng.analyzeOnce(f, turn, o));
  const fetcher = (fen: string) => fetchExplorer(fen, 'lichess');
  const start = play(START);
  // Black's pieces by their square at the start (ids follow them).
  const ids0: Record<string, string> = {};
  for (const [sq, p] of Object.entries(start.pieces)) if (p && p[0] === 'b') ids0[sq] = `${p[1]}${sq}`;

  type Task = { st: GameState; weight: number; black: number; steps: Step[]; ids: Record<string, string> };
  const queue: Task[] = [{ st: start, weight: 1, black: 0, steps: [], ids: ids0 }];
  const leaves: Leaf[] = [];
  const recaps: Recap[] = [];
  let req = 0;
  const cache = new Map<string, ExplorerResult>();
  const get = async (st: GameState) => {
    const fen = toFen(st.pieces, st.turn, st.castling, st.enPassant);
    if (!cache.has(fen)) {
      req += 1;
      cache.set(fen, await fetcher(fen));
    }
    return cache.get(fen)!;
  };
  while (queue.length) {
    queue.sort((a, b) => b.weight - a.weight);
    const t = queue.shift()!;
    if (t.black >= BLACK_MOVES) {
      leaves.push({ weight: t.weight, steps: t.steps, why: 'depth' });
      continue;
    }
    if (req >= MAX_REQ) {
      leaves.push({ weight: t.weight, steps: t.steps, why: 'budget' });
      continue;
    }
    const res = await get(t.st);
    if (res.games < MIN_GAMES || res.moves.length === 0) {
      leaves.push({ weight: t.weight, steps: t.steps, why: 'games' });
      continue;
    }
    const ply = t.steps.length;
    if (t.st.turn === 'w') {
      let follow = res.moves.filter((m) => m.games >= MIN_GAMES && (t.weight * m.games) / res.games >= MIN_SHARE);
      if (follow.length === 0 && res.moves[0].games >= MIN_GAMES) follow = [res.moves[0]];
      if (follow.length === 0) {
        leaves.push({ weight: t.weight, steps: t.steps, why: 'games' });
        continue;
      }
      for (const m of follow) {
        const mv = moveForSan(t.st, m.san);
        if (!mv) continue;
        const r = makeMove(t.st, mv.from, mv.to, mv.promotion);
        const ids = { ...t.ids };
        const captured = ids[mv.to];
        delete ids[mv.to];
        const w = (t.weight * m.games) / res.games;
        const step: Step = { side: 'w', san: r.san, from: mv.from, to: mv.to, ply, share: m.games / res.games, games: m.games, ...(captured ? { captured } : {}) };
        queue.push({ st: r.next, weight: w, black: t.black, steps: [...t.steps, step], ids });
      }
    } else {
      // Recaptures: White just took on a square and Black has two or more pieces that can take back.
      const last = t.steps[t.steps.length - 1];
      if (last && last.captured) {
        const sq = last.to;
        const options = Object.entries(t.st.pieces)
          .filter(([from, p]) => p && p[0] === 'b' && legalMovesFrom(t.st, from).includes(sq))
          .map(([from, p]) => ({ from, piece: p as string }));
        if (options.length >= 2) {
          const sans = options.map((o) => makeMove(t.st, o.from, sq).san);
          const evals = await engineEvalsFor(t.st, sans, referee).catch(() => null);
          const pick = await pickOwnMove(res, t.st, 'b', MIN_GAMES, { engine: referee });
          recaps.push({
            path: t.steps.map((s) => (s.side === 'w' ? `!${s.san}` : s.san)),
            weight: t.weight,
            square: sq,
            taken: last.captured,
            options: options.map((o, i) => {
              const em = res.moves.find((m) => m.san.replace(/[+#]/g, '') === sans[i].replace(/[+#]/g, ''));
              const cp = evals?.get(sans[i]);
              return { san: sans[i], from: o.from, piece: o.piece, share: em ? em.games / res.games : 0, games: em?.games ?? 0, score: em ? scoreFor(em, 'b') : null, cp: cp === undefined ? null : -cp };
            }),
            chosen: pick?.move.san ?? '?'
          });
        }
      }
      const pick = await pickOwnMove(res, t.st, 'b', MIN_GAMES, { engine: referee });
      if (!pick) {
        leaves.push({ weight: t.weight, steps: t.steps, why: 'no-move' });
        continue;
      }
      const m = pick.move;
      const mv = moveForSan(t.st, m.san)!;
      const r = makeMove(t.st, mv.from, mv.to, mv.promotion);
      const ids = { ...t.ids };
      const id = ids[mv.from];
      delete ids[mv.from];
      ids[mv.to] = id;
      if (r.san.startsWith('O-O-O')) {
        ids.d8 = ids.a8;
        delete ids.a8;
      } else if (r.san.startsWith('O-O')) {
        ids.f8 = ids.h8;
        delete ids.h8;
      }
      const step: Step = { side: 'b', san: r.san, from: mv.from, to: mv.to, ply, share: m.games / res.games, games: m.games, id };
      queue.push({ st: r.next, weight: t.weight, black: t.black + 1, steps: [...t.steps, step], ids });
    }
  }
  // Tensions on the start position itself (Black's pieces White can take now).
  const tensions = [];
  for (const tn of findTensions(start, 'b')) {
    const evals = tn.recaptures.length >= 2 ? await engineEvalsFor(tn.after, tn.recaptures.map((r) => r.san), referee).catch(() => null) : null;
    const res = await get(tn.after);
    tensions.push({
      square: tn.square,
      piece: tn.piece,
      capture: tn.capture,
      recaptures: tn.recaptures.map((r) => {
        const em = res.moves.find((m) => m.san.replace(/[+#]/g, '') === r.san.replace(/[+#]/g, ''));
        const cp = evals?.get(r.san);
        return { san: r.san, from: r.from, piece: r.piece, share: em ? em.games / res.games : 0, cp: cp === undefined ? null : -cp };
      })
    });
  }
  const cloudStart = await fetchCloudEval(toFen(start.pieces, start.turn, start.castling, start.enPassant));
  snap.save();
  eng.stop();
  const out = { start: START, leaves, recaps, tensions, cloudStart, requests: req };
  fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
  console.log(`leaves ${leaves.length}, weight ${leaves.reduce((s, l) => s + l.weight, 0).toFixed(3)}, recaps ${recaps.length}, requests ${req}`);
}
void main();
