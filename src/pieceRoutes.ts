// Where each of your pieces goes (design 5, the Summary board's
// `pieceRoutes`), read from an Opening map scan: from the scan's start
// position every line is followed, and per piece its first move counts,
// weighted by the games of the line (a piece still on its square at the end
// of a line "stays"; one taken first counts for nothing). Per destination:
// - its share of the piece's lines (only from `minShare`, at most `maxRoutes`);
// - when: the opponent move that tells this destination apart (it is in
//   most of these lines and much less in the piece's other lines: !e5 for
//   ...Qe7, !Nc3 for ...Bb4), else the opponent move right before it when
//   one mostly comes there, else the Summary's opponent choice (a family)
//   the lines belong to; plus what the move does (moveIdeas.ts). The colour
//   is that family's dark tint on the Summary;
// - a short label for the chip under the ghost piece ("!Nc3", "castle").
// Pawns only when they move in many lines (their routes go in the list only).
// Plain data, testable on its own.
import { moveIdea } from './moveIdeas';
import type { GameState } from './chessEngine';
import type { MapMove, MapNode } from './openingMap';
import type { ArrowColor, PieceRoute } from './types';

export interface RouteFamily {
  moves: { from: string; to: string; san: string }[]; // the opponent's moves of this choice
  color: ArrowColor; // its dark tint on the Summary
}

export interface RouteOptions {
  minShare: number; // a destination from this share of the piece's lines
  maxRoutes: number;
  familyShare: number; // a destination belongs to a family from this share of its weight
  triggerShare: number; // ... to an opponent move right before it from this share
  keyIn: number; // the move that tells a destination apart: in this share of its lines
  keyGap: number; // ... and in at least this much less of the piece's other lines
  pawnMoved: number; // a pawn only when it moves in this share of its lines
  pawnShare: number; // ... and only its destinations from this share
  maxPawns: number;
  staysNote: number; // "Stays on f8 in 25% of the lines" from this share
}

export const DEFAULT_ROUTE_OPTIONS: RouteOptions = { minShare: 0.1, maxRoutes: 4, familyShare: 0.7, triggerShare: 0.5, keyIn: 0.6, keyGap: 0.3, pawnMoved: 0.3, pawnShare: 0.25, maxPawns: 3, staysNote: 0.2 };

interface Event {
  to: string;
  san: string;
  from: string;
  weight: number;
  trigger?: MapMove;
  before: GameState;
  path: MapMove[];
}

const keyOf = (m: { from: string; to: string }) => `${m.from}${m.to}`;
const pct = (x: number) => `${Math.round(x * 100)}%`;

export function findPieceRoutes(root: MapNode, yourColor: 'w' | 'b', families: RouteFamily[], opts: RouteOptions = DEFAULT_ROUTE_OPTIONS): PieceRoute[] {
  // Your pieces (no rooks: they move with castling or late) and pawns, by
  // the square they stand on at the start.
  const tracked = Object.entries(root.state.pieces).filter(([, p]) => p && p[0] === yourColor && p[1] !== 'R').map(([sq]) => sq);
  const events = new Map<string, Event[]>(tracked.map((s) => [s, []]));
  const stays = new Map<string, number>(tracked.map((s) => [s, 0]));
  const stayLines = new Map<string, { path: MapMove[]; weight: number }[]>(tracked.map((s) => [s, []]));

  const walk = (node: MapNode, pos: Map<string, string>) => {
    if (node.children.length === 0) {
      for (const home of pos.keys()) {
        stays.set(home, (stays.get(home) ?? 0) + node.weight);
        stayLines.get(home)!.push({ path: node.path, weight: node.weight });
      }
      return;
    }
    for (const c of node.children) {
      const next = new Map(pos);
      if (node.mine) {
        const home = [...pos.entries()].find(([, at]) => at === c.move.from)?.[0];
        if (home) {
          const trigger = node.path.length > 0 ? node.path[node.path.length - 1] : undefined;
          events.get(home)!.push({ to: c.move.to, san: c.move.san, from: c.move.from, weight: c.node.weight, trigger, before: node.state, path: node.path });
          next.delete(home);
        }
      } else {
        // Taken before it moved: that line says nothing about the piece.
        const home = [...pos.entries()].find(([, at]) => at === c.move.to)?.[0];
        if (home) next.delete(home);
      }
      walk(c.node, next);
    }
  };
  walk(root, new Map(tracked.map((s) => [s, s])));

  // The opponent's moves of a line (the side to move at the start alternates).
  const oppMoves = (path: MapMove[]) => path.filter((_, i) => (i % 2 === 0 ? root.state.turn : root.state.turn === 'w' ? 'b' : 'w') !== yourColor);
  const mkey = (m: MapMove) => `${keyOf(m)}${m.san}`;
  const familyOf = (path: MapMove[]): number => families.findIndex((f) => f.moves.some((m) => path.some((p) => keyOf(p) === keyOf(m))));
  const out: (PieceRoute & { moved: number; pawn: boolean })[] = [];
  for (const home of tracked) {
    const piece = root.state.pieces[home]!;
    const pawn = piece[1] === 'P';
    const list = events.get(home)!;
    const moved = list.reduce((t, e) => t + e.weight, 0);
    const total = moved + (stays.get(home) ?? 0);
    if (moved <= 0 || total <= 0) continue;
    if (pawn && moved / total < opts.pawnMoved) continue;
    const byTo = new Map<string, Event[]>();
    for (const e of list) byTo.set(e.to, [...(byTo.get(e.to) ?? []), e]);
    const dests = [...byTo.entries()]
      .map(([to, evs]) => ({ to, evs, w: evs.reduce((t, e) => t + e.weight, 0) }))
      .filter((d) => d.w / total >= (pawn ? opts.pawnShare : opts.minShare))
      .sort((a, b) => b.w - a.w)
      .slice(0, pawn ? 2 : opts.maxRoutes);
    if (dests.length === 0) continue;
    const routes = dests.map((d) => {
      const heaviest = [...d.evs].sort((a, b) => b.weight - a.weight)[0];
      const san = heaviest.san.replace(/[+#]$/, '');
      // The family these lines mostly belong to.
      const famW = new Map<number, number>();
      for (const e of d.evs) {
        const f = familyOf(e.path);
        if (f >= 0) famW.set(f, (famW.get(f) ?? 0) + e.weight);
      }
      const [fam, fw] = [...famW.entries()].sort((a, b) => b[1] - a[1])[0] ?? [-1, 0];
      const family = fw / d.w >= opts.familyShare ? families[fam] : undefined;
      // The opponent move right before it, when one mostly comes there.
      const trigW = new Map<string, { m: MapMove; w: number }>();
      for (const e of d.evs) {
        if (!e.trigger) continue;
        const k = `${keyOf(e.trigger)}${e.trigger.san}`;
        const had = trigW.get(k);
        trigW.set(k, { m: e.trigger, w: (had?.w ?? 0) + e.weight });
      }
      const top = [...trigW.values()].sort((a, b) => b.w - a.w)[0];
      const trigger = top && top.w / d.w >= opts.triggerShare ? top.m : undefined;
      // The opponent move that tells this destination apart from the
      // piece's other lines (where it goes elsewhere or stays).
      const others = [...list.filter((e) => e.to !== d.to).map((e) => ({ path: e.path, weight: e.weight })), ...stayLines.get(home)!];
      const otherW = others.reduce((t, o) => t + o.weight, 0);
      const cand = new Map<string, MapMove>();
      d.evs.forEach((e) => oppMoves(e.path).forEach((m) => cand.set(mkey(m), m)));
      let key: { m: MapMove; score: number } | undefined;
      for (const [k, m] of cand) {
        const pin = d.evs.filter((e) => oppMoves(e.path).some((x) => mkey(x) === k)).reduce((t, e) => t + e.weight, 0) / d.w;
        const pout = otherW > 0 ? others.filter((o) => oppMoves(o.path).some((x) => mkey(x) === k)).reduce((t, o) => t + o.weight, 0) / otherW : 0;
        const score = pin - pout;
        if (pin < opts.keyIn || score < opts.keyGap || otherW <= 0) continue;
        if (!key || score > key.score + 1e-9 || (Math.abs(score - key.score) <= 1e-9 && m.ply > key.m.ply)) key = { m, score };
      }
      const famSan = key ? undefined : family?.moves[0]?.san;
      const idea = moveIdea(heaviest.before, { from: heaviest.from, to: d.to }, yourColor)?.replace(/^\S+\s/, '');
      const share = d.w / total;
      const lead = key?.m ?? trigger;
      const condition = lead
        ? `after !${lead.san}${trigger && key && trigger.san !== key.m.san ? `, then !${trigger.san}` : ''}`
        : famSan
          ? `after !${famSan}`
          : share >= 0.5
            ? 'in most lines'
            : 'in some lines';
      const label = /^O-O/.test(san) ? 'castle' : lead ? `!${lead.san}` : famSan ? `!${famSan}` : share >= 0.5 ? 'usually' : 'sometimes';
      return { to: d.to, san, label, when: idea ? `${condition}: ${idea}` : condition, share: `${pct(share)} of the lines`, color: family?.color ?? ('darkBlue' as ArrowColor) };
    });
    const stayShare = (stays.get(home) ?? 0) / total;
    out.push({
      square: home,
      routes,
      ...(stayShare >= opts.staysNote ? { note: `Stays on ${home} in ${pct(stayShare)} of the lines.` } : {}),
      moved,
      pawn
    });
  }
  const pieces = out.filter((p) => !p.pawn);
  const pawns = out.filter((p) => p.pawn).sort((a, b) => b.moved - a.moved).slice(0, opts.maxPawns);
  return [...pieces, ...pawns].slice(0, 16).map(({ moved: _m, pawn: _p, ...r }) => r);
}
