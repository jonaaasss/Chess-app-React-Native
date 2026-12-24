// The Summary as duplicates of your pieces (Jonas, 2026-12-20, option B;
// data: types.ts BoardGhosts, made by src/ghostSummary.ts). The opening's
// start position with, for every piece still on its square of the standard
// start, a green duplicate where it goes in the most played variation (the
// piece itself is then gone from its square) and one where it goes in each
// other variation, in that variation's colour (Jonas, 2026-12-21: orange,
// blue, red, purple, pink), with the variation's opponent's move as a dashed
// arrow in the same colour and no text on the board. A tap on a piece (or one
// of its duplicates) shows its arrows in the colour of their variation, with
// the opponent's threat it answers dashed (numbered when there are several),
// dims the other pieces and lists every square under the board. Older
// Summaries (no `variations`): red duplicates with the move under them, red
// arrows after the opponent's move, orange later ones. Never scored.

import React, { useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import Svg, { Circle as SvgCircle, G, Line, Path, Polygon, Rect, Text as SvgText } from 'react-native-svg';
import { Text } from './AppText';
import { allSquares, flipIndex, fromFen, squareIndex, squareFromIndex } from '../chess';
import { arrowColors, boardStyles, colors, ghostColors, radius, touchTarget } from '../theme';
import { BoardCoords, PieceGlyph } from './ChessBoard';
import { PieceArt } from './pieceArt';
import type { BoardGhosts, GhostArrow, GhostPiece, GhostSpot, GhostSquares, GhostStay, PieceCode } from '../types';

const GREEN = arrowColors.darkGreen;
const RED = colors.danger;
const ORANGE = arrowColors.darkOrange;
const PIECE_NAME: Record<string, string> = { K: 'King', Q: 'Queen', R: 'Rook', B: 'Bishop', N: 'Knight', P: 'Pawn' };
const pct = (x: number) => `${Math.round(x * 100)}%`;

export function GhostSummaryView({
  ghosts,
  yourColor,
  boardStyle,
  boardSize,
  footer
}: {
  ghosts: BoardGhosts;
  yourColor: 'w' | 'b';
  boardStyle: number;
  boardSize: number;
  footer?: React.ReactNode;
}) {
  const [sel, setSelRaw] = useState<string | null>(null);
  // Per colour of the chosen piece only its first move shows; a tap on it (or
  // its row) shows the rest of that colour (Jonas, 2026-12-23). -1 = the most
  // played variation.
  const [open, setOpen] = useState<Set<number>>(new Set());
  // A tap on a colour in the legend shows only that variation.
  const [only, setOnly] = useState<number | null>(null);
  const setSel = (sq: string | null) => {
    setSelRaw(sq);
    setOpen(new Set());
  };
  const boardRef = useRef<View>(null);
  const flipped = yourColor === 'b';
  const styleSet = boardStyles[boardStyle] ?? boardStyles[0];
  const start = useMemo(() => fromFen(ghosts.fen), [ghosts.fen]);
  const cell = boardSize / 8;
  const selected = ghosts.pieces.find((p) => p.square === sel) ?? null;
  // One colour per variation (newer Summaries), else red and orange.
  const vars = ghosts.variations;
  const vColor = (v?: number) => (v === undefined ? ghostColors.main : ghostColors.variations[v] ?? RED);
  const spotColor = (s: GhostSpot) => (vars ? vColor(s.v) : s.main ? GREEN : RED);
  const arrowColor = (a: GhostArrow) => (vars ? vColor(a.v) : a.provoked ? RED : ORANGE);

  // A piece with a duplicate leaves its square (Jonas, 2026-12-23: in any
  // variation; older Summaries: in the most played one).
  const gone = useMemo(() => new Set(ghosts.pieces.filter((p) => p.spots.some((s) => s.main || !!ghosts.variations)).map((p) => p.square)), [ghosts]);

  // The chosen piece's moves per colour: the first (a duplicate, else the
  // arrow from its square, else a ring) and the rest, shown on a tap.
  type Item = GhostSpot | GhostArrow | GhostStay;
  const colourOf = (x: Item) => x.v ?? -1;
  const chains = new Map<number, { first: Item; rest: Item[] }>();
  if (vars && selected) {
    const all: Item[] = [...selected.spots, ...selected.arrows, ...(selected.stays ?? [])];
    for (const c of [...new Set(all.map(colourOf))]) {
      const list = all.filter((x) => colourOf(x) === c);
      const first = list.find((x) => 'main' in x) ?? list.find((x) => 'from' in x && x.from === selected.square) ?? list.find((x) => 'at' in x) ?? list[0];
      chains.set(c, { first, rest: list.filter((x) => x !== first) });
    }
  }
  const shows = (x: Item) => {
    if (!vars || !selected) return true;
    const c = colourOf(x);
    if (only !== null) return c === only;
    const ch = chains.get(c);
    return !ch || ch.first === x || open.has(c);
  };
  const toggle = (c: number) => {
    const next = new Set(open);
    if (next.has(c)) next.delete(c);
    else next.add(c);
    setOpen(next);
  };
  const selSpots = selected ? selected.spots.filter(shows) : [];
  const selArrows = selected ? selected.arrows.filter(shows) : [];
  const selStays = selected ? (selected.stays ?? []).filter(shows) : [];
  const pieceLetter = selected && selected.piece[1] !== 'P' ? selected.piece[1] : '';
  const itemSan = (x: Item) => ('at' in x ? `${pieceLetter}${x.at} stays` : x.san);
  // The first move's note says what comes next while the rest is hidden:
  // "Then: !O-O Bxc3, !d5 Bf6 · or Bb6".
  const noteOf = (x: Item): string | undefined => {
    const c = colourOf(x);
    const ch = chains.get(c);
    if (!ch || ch.first !== x || ch.rest.length === 0 || open.has(c) || only !== null) return x.note;
    const alts = ch.rest.filter((r) => 'from' in r && 'from' in x && r.label === x.label && r.from === x.from);
    const next = ch.rest
      .filter((r) => !alts.includes(r))
      .map((r) => (r.label?.startsWith('!') ? `${r.label.split(' after ')[0]} ${itemSan(r)}` : r.label?.startsWith('after ') && !x.label?.endsWith(r.label) ? `${itemSan(r)} ${r.label}` : itemSan(r)));
    return [x.note, next.length ? `Then: ${next.join(', ')}` : '', alts.length ? `or ${alts.map(itemSan).join(', or ')}` : ''].filter(Boolean).join(' · ');
  };
  const hitsItem = (x: Item, sq: string) => ('at' in x ? x.at === sq : x.to === sq);
  // The duplicates per square (two on one square stand side by side).
  const bySquare = useMemo(() => {
    const m = new Map<string, { owner: GhostPiece; piece: PieceCode; spot: GhostSpot }[]>();
    for (const p of ghosts.pieces)
      for (const s of p.spots) {
        const list = m.get(s.to) ?? [];
        list.push({ owner: p, piece: p.piece, spot: s });
        m.set(s.to, list);
      }
    return m;
  }, [ghosts]);

  // When a duplicate is played (Jonas, 2026-12-24: "you must see the
  // conditions to play that move"): the opponent's move that brings it
  // ("!Nc6"; "after !c5": somewhere after it), the condition of a step of the
  // most played variation ("Step 3, after !cxd4" → "!cxd4"), nothing for a
  // plain step (green says: always). With the piece's square in front when
  // two pieces of that kind have duplicates ("f1 · !Nc6").
  const twins = new Set(ghosts.pieces.filter((p) => p.spots.length > 0 && ghosts.pieces.some((q) => q !== p && q.piece === p.piece && q.spots.length > 0)).map((p) => p.square));
  const whenOf = (owner: GhostPiece, sp: GhostSpot): string => {
    // The rook of a castling: the king says it.
    if (owner.piece[1] === 'R' && sp.san.startsWith('O-O')) return '';
    let cond = '';
    if (sp.label) cond = sp.label.startsWith('after ') ? sp.label : sp.label.split(' after ')[0];
    else if (sp.main && sp.note) cond = /after (!\S+)/.exec(sp.note)?.[1] ?? '';
    // The variation's own move ("!c5" in the Open System): the colour says it.
    const mv = sp.v !== undefined ? vars?.[sp.v]?.move : undefined;
    const castle = mv && /^e[18]$/.test(mv.from) && /^[gc][18]$/.test(mv.to) ? (mv.to[0] === 'g' ? 'O-O' : 'O-O-O') : null;
    const bare = cond.replace(/[+#]/g, '');
    if (mv && (castle ? bare.endsWith(`!${castle}`) : bare.endsWith(mv.to))) return '';
    return cond;
  };

  if (!start) return <Text style={styles.cap}>This Summary can't be shown: its start position is missing.</Text>;

  const xy = (sq: string) => {
    const { file, rank } = squareIndex(sq);
    return { x: flipIndex(file, flipped) * cell, y: flipIndex(rank, flipped) * cell };
  };

  // A tap: the piece on that square, else the piece with a duplicate or an
  // arrow there (the one already chosen first); the same piece again closes it.
  // (Measured on screen at the tap, as the other boards do: locationX is not
  // reliable on every platform.)
  const onTap = (e: GestureResponderEvent) => {
    const { pageX, pageY } = e.nativeEvent;
    boardRef.current?.measureInWindow((bx, by) => tapAt((pageX - bx) / cell, (pageY - by) / cell));
  };
  const tapAt = (fx: number, fy: number) => {
    const col = Math.floor(fx);
    const row = Math.floor(fy);
    if (col < 0 || col > 7 || row < 0 || row > 7) return;
    const sq = squareFromIndex(flipIndex(col, flipped), flipIndex(row, flipped));
    if (!sq) return;
    // A tap on the chosen piece's first move of a colour shows (or hides) the rest.
    if (selected && vars && only === null)
      for (const [c, ch] of chains)
        if (ch.rest.length > 0 && hitsItem(ch.first, sq)) {
          toggle(c);
          return;
        }
    const owns = (p: GhostPiece) => (p.square === sq && !gone.has(p.square)) || p.spots.some((s) => s.to === sq) || p.arrows.some((a) => !/^[a-h]/.test(a.san) && (a.to === sq || a.from === sq));
    // Two duplicates on one square: the half you tapped.
    const pair = bySquare.get(sq);
    const half = pair && pair.length > 1 ? pair[fx - col < 0.5 ? 0 : 1].owner : null;
    // A piece or duplicate on the square first, then the end of one of the
    // chosen piece's arrows, then any arrow.
    const hit = half ?? ghosts.pieces.find((p) => p.square === sq && !gone.has(p.square)) ?? ghosts.pieces.find((p) => p.spots.some((s) => s.to === sq)) ?? (selected && owns(selected) ? selected : null) ?? ghosts.pieces.find(owns) ?? null;
    setSel(hit && hit.square !== sel ? hit.square : null);
  };

  const dimOf = (owner: GhostPiece | null) => (selected && owner !== selected ? 0.22 : 1);

  const labelFs = Math.max(9, cell * 0.2);
  const chip = (cx: number, cy: number, text: string, color: string, key: string, opacity = 1) => {
    const w = Math.min(cell * 3.4, text.length * labelFs * 0.62 + 10);
    const x = Math.max(1, Math.min(boardSize - w - 1, cx - w / 2));
    const h = labelFs + 5;
    return (
      <G key={key} opacity={opacity}>
        <Rect x={x} y={cy - h / 2} width={w} height={h} rx={h / 2} fill={color} stroke="#ffffff" strokeWidth={1} />
        <SvgText x={x + w / 2} y={cy + labelFs * 0.36} fontSize={labelFs} fontWeight="700" fill="#ffffff" textAnchor="middle">
          {text}
        </SvgText>
      </G>
    );
  };

  // An arrow between two squares (dashed: the opponent's move).
  const arrow = (from: string, to: string, color: string, key: string, dashed = false) => {
    const f = xy(from);
    const t = xy(to);
    const sx = f.x + cell / 2;
    const sy = f.y + cell / 2;
    const ex = t.x + cell / 2;
    const ey = t.y + cell / 2;
    const dx = ex - sx;
    const dy = ey - sy;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const head = cell * (dashed ? 0.34 : 0.42);
    const hx = ex - ux * head;
    const hy = ey - uy * head;
    const px = -uy * cell * (dashed ? 0.19 : 0.24);
    const py = ux * cell * (dashed ? 0.19 : 0.24);
    return (
      <G key={key}>
        <Line
          x1={sx + ux * cell * 0.25}
          y1={sy + uy * cell * 0.25}
          x2={hx}
          y2={hy}
          stroke={color}
          strokeWidth={cell * (dashed ? 0.08 : 0.15)}
          strokeLinecap={dashed ? 'butt' : 'round'}
          strokeDasharray={dashed ? `${cell * 0.16} ${cell * 0.11}` : undefined}
          opacity={0.92}
        />
        <Polygon points={`${ex},${ey} ${hx + px},${hy + py} ${hx - px},${hy - py}`} fill={color} opacity={dashed ? 0.92 : 1} />
      </G>
    );
  };
  // The arrows of the chosen piece.
  const arrowEls = selArrows.map((a, i) => arrow(a.from, a.to, arrowColor(a), `a${i}`));
  // The opponent's moves (dashed): with nothing chosen, the move of every
  // other variation; with a piece chosen, the moves of its variations and
  // the threats its moves answer.
  const dashed: { m: GhostSquares; color: string }[] = [];
  const addDashed = (m: GhostSquares | undefined, color: string) => {
    if (m && !dashed.some((d) => d.m.from === m.from && d.m.to === m.to && d.color === color)) dashed.push({ m, color });
  };
  // Answers to a threat, numbered when there are several (1: their move and your answer).
  const pairs: { item: GhostSpot | GhostArrow | GhostStay; their: GhostSquares; color: string }[] = [];
  if (vars) {
    if (!selected) vars.forEach((x, i) => (only === null || only === i) && addDashed(x.move, vColor(i)));
    else {
      for (const s of selSpots) {
        if (s.their) pairs.push({ item: s, their: s.their, color: spotColor(s) });
        else if (s.v !== undefined) addDashed(vars[s.v]?.move, vColor(s.v));
      }
      for (const a of selArrows) {
        if (a.their) pairs.push({ item: a, their: a.their, color: arrowColor(a) });
        else if (a.v !== undefined && !selSpots.some((s) => s.v === a.v)) addDashed(vars[a.v]?.move, vColor(a.v));
      }
      // Where it stays when attacked (a ring): after its arrows.
      for (const t of selStays) if (t.their) pairs.push({ item: t, their: t.their, color: vColor(t.v) });
      for (const p of pairs) addDashed(p.their, p.color);
    }
  }
  // A ring on the square where the piece stays when attacked (Jonas, 2026-12-22).
  // The piece itself in the ring, see-through, with a lock (Jonas, 2026-12-22:
  // "it is not clear that the knight stays there").
  const stayEls = (vars ? selStays : []).map((t, i) => {
    const { x, y } = xy(t.at);
    const color = vColor(t.v);
    const s = cell * 0.8;
    const cx = x + cell / 2;
    const cy = y + cell / 2;
    const r = Math.max(8, cell * 0.17);
    const lx = x + cell - r - 1;
    const ly = y + r + 1;
    return (
      <G key={`st${i}`}>
        <SvgCircle cx={cx} cy={cy} r={cell * 0.43} fill={color} fillOpacity={0.22} stroke={color} strokeWidth={Math.max(3, cell * 0.08)} />
        {selected ? (
          <G transform={`translate(${cx - s * 0.42} ${cy - s * 0.42}) scale(${(s * 0.84) / 45})`} opacity={0.8}>
            <PieceArt code={selected.piece} />
          </G>
        ) : null}
        <SvgCircle cx={lx} cy={ly} r={r} fill={colors.cream} stroke={color} strokeWidth={2} />
        <LockPath x={lx} y={ly} size={r * 1.15} color={color} />
      </G>
    );
  });
  const dashedEls = dashed.map((d, i) => arrow(d.m.from, d.m.to, d.color, `d${i}`, true));
  const numR = Math.max(7, cell * 0.14);
  const numBadge = (cx: number, cy: number, n: number, color: string, key: string) => (
    <G key={key}>
      <SvgCircle cx={cx} cy={cy} r={numR} fill={color} stroke="#ffffff" strokeWidth={1.5} />
      <SvgText x={cx} y={cy + numR * 0.42} fontSize={numR * 1.25} fontWeight="700" fill="#ffffff" textAnchor="middle">
        {n}
      </SvgText>
    </G>
  );
  const mid = (m: GhostSquares) => {
    const f = xy(m.from);
    const t = xy(m.to);
    return { x: (f.x + t.x) / 2 + cell / 2, y: (f.y + t.y) / 2 + cell / 2 };
  };
  // One number per opponent's move, counted from 1 in each colour (Jonas,
  // 2026-12-22), only in a colour with two or more; two answers to one move
  // share its number and get their label on the board (!Nb3, !Nb3 after !exd5).
  const groups: { their: GhostSquares; color: string; n: number }[] = [];
  for (const p of pairs) if (!groups.some((g) => g.their.from === p.their.from && g.their.to === p.their.to && g.color === p.color)) groups.push({ their: p.their, color: p.color, n: 0 });
  for (const g of groups) {
    const same = groups.filter((x) => x.color === g.color);
    g.n = same.length >= 2 ? same.indexOf(g) + 1 : 0;
  }
  const groupOf = (p: (typeof pairs)[number]) => groups.find((g) => g.their.from === p.their.from && g.their.to === p.their.to && g.color === p.color);
  const shared = new Set(pairs.filter((p) => pairs.filter((q) => groupOf(q) === groupOf(p)).length >= 2).map((p) => p.item));
  const pairEls = [
    ...groups.flatMap((g, i) => {
      if (!g.n) return [];
      const a = mid(g.their);
      return [numBadge(a.x, a.y, g.n, g.color, `pt${i}`)];
    }),
    ...pairs.flatMap((p, i) => {
      // (Two answers to one move: their labels on the board say which.)
      const n = groupOf(p)?.n ?? 0;
      if (!n || shared.has(p.item)) return [];
      const sq = 'at' in p.item ? p.item.at : 'from' in p.item ? null : p.item.to;
      const own = 'from' in p.item ? mid(p.item) : { x: xy(sq ?? 'a1').x + numR + 2, y: xy(sq ?? 'a1').y + numR + 2 };
      return [numBadge(own.x, own.y, n, p.color, `po${i}`)];
    })
  ];
  // Labels that would cover each other move up or down until they are free
  // (two short arrows from one square, Bc5: Bb6 and Bd6).
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  // (A ring's label goes first, on the lower edge of its square, so the ring
  // stays visible; the arrows' labels move aside.)
  const labelled: { label?: string; provoked: boolean; from: string; to: string; color: string; item: unknown; ring?: boolean }[] = [
    ...selStays.map((t) => ({ label: t.label, provoked: true, from: t.at, to: t.at, color: vColor(t.v), item: t as unknown, ring: true })),
    ...selArrows.map((a) => ({ label: a.label, provoked: a.provoked, from: a.from, to: a.to, color: arrowColor(a), item: a as unknown }))
  ];
  const arrowLabels = labelled.flatMap((a, i) => {
    if (vars && !a.ring && !shared.has(a.item as GhostArrow)) return [];
    const text = a.ring && a.label ? `${a.label}: stays` : a.label ?? (a.provoked ? '' : 'later');
    if (!text) return [];
    const f = xy(a.from);
    const t = a.ring ? { x: f.x, y: f.y + cell } : xy(a.to);
    const cx = (f.x + t.x) / 2 + cell / 2;
    const w = Math.min(cell * 3.4, text.length * labelFs * 0.62 + 10);
    const h = labelFs + 5;
    const x = Math.max(1, Math.min(boardSize - w - 1, cx - w / 2));
    const hits = (y: number) => placed.some((r) => x < r.x + r.w && r.x < x + w && y - h / 2 < r.y + r.h / 2 + 1 && r.y - r.h / 2 - 1 < y + h / 2);
    const base = (f.y + t.y) / 2 + cell / 2;
    let cy = base;
    for (const k of [1, -1, 2, -2, 3, -3]) {
      if (!hits(cy)) break;
      cy = Math.max(h / 2, Math.min(boardSize - h / 2, base + k * (h + 2)));
    }
    placed.push({ x, y: cy, w, h });
    return [chip(cx, cy, text, a.color, `al${i}`)];
  });

  // A badge on every piece or duplicate that arrows leave from (the arrows
  // come with a tap): the piece itself (or, once it left its square, its green
  // duplicate) and each duplicate with an arrow of its own.
  const badges = ghosts.pieces.flatMap((p) => {
    const at = new Map<string, string>(); // square → the colour of its first arrow
    for (const a of p.arrows) {
      if (only !== null && (a.v ?? -1) !== only) continue;
      const from = a.from === p.square && gone.has(p.square) ? (p.spots.find((s) => s.main) ?? p.spots[0])?.to : a.from;
      if (!from || (from !== p.square && !p.spots.some((s) => s.to === from))) continue;
      // (Older Summaries: red when any arrow from there is red.)
      const prev = at.get(from);
      at.set(from, vars ? (prev ?? arrowColor(a)) : prev === RED || a.provoked ? RED : ORANGE);
    }
    return [...at.entries()].map(([sq, color]) => ({ p, sq, color }));
  });

  // The list's tag: the threat it answers ("!h3"), else its variation; older
  // Summaries: the label (red) or "later".
  const tagOf = (x: GhostSpot | GhostArrow | GhostStay, threat: boolean, main: boolean): string => {
    if (!vars) return main ? ghosts.main.title : x.label ?? ('provoked' in x && !x.provoked ? 'later' : '');
    // A move right after an opponent's move ("!Nc6 after !c5") says when; the colour says the variation.
    if (x.label && (threat || x.label.startsWith('!'))) return x.label;
    return x.v === undefined ? ghosts.main.title : vars[x.v]?.title ?? '';
  };
  const numOf = (x: GhostSpot | GhostArrow | GhostStay) => {
    const p = pairs.find((q) => q.item === x);
    const n = p ? groupOf(p)?.n : 0;
    return n ? n : undefined;
  };

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{selected ? `${PIECE_NAME[selected.piece[1]]} ${selected.square}` : 'Where your pieces go'}</Text>
      <View ref={boardRef} collapsable={false} style={[styles.board, { width: boardSize, height: boardSize }]} accessible accessibilityLabel="Where your pieces go">
        <View style={{ width: boardSize, height: boardSize, flexDirection: 'row', flexWrap: 'wrap' }}>
          {(flipped ? [...allSquares()].reverse() : allSquares()).map((sq, i) => {
            const isLight = (i % 8 + Math.floor(i / 8)) % 2 === 0;
            return <View key={sq} style={{ width: cell, height: cell, backgroundColor: isLight ? styleSet.light : styleSet.dark }} />;
          })}
        </View>
        <BoardCoords size={boardSize} flipped={flipped} styleSet={styleSet} />
        {Object.entries(start.pieces).map(([sq, p]) => {
          if (!p || gone.has(sq)) return null;
          const covered = (bySquare.get(sq)?.length ?? 0) === 1;
          const mine = p[0] === yourColor;
          const op = covered ? 0.3 : selected ? (mine && sq === selected.square ? 1 : mine ? 0.25 : 0.55) : 1;
          const { x, y } = xy(sq);
          return (
            <View key={sq} pointerEvents="none" style={[styles.abs, { left: x, top: y, opacity: op }]}>
              <PieceGlyph code={p} cell={cell} />
            </View>
          );
        })}
        <Svg width={boardSize} height={boardSize} style={StyleSheet.absoluteFill} pointerEvents="none">
          {[...bySquare.entries()].map(([sq, list]) => {
            const { x, y } = xy(sq);
            return list.map((g, j) => {
              if (vars && ((only !== null && (g.spot.v ?? -1) !== only) || (g.owner === selected && !shows(g.spot)))) return null;
              const half = list.length > 1;
              const s = half ? cell * 0.5 : cell * 0.8;
              const cx = half ? x + cell * (j === 0 ? 0.27 : 0.73) : x + cell / 2;
              const cy = half ? y + cell * 0.36 : y + cell / 2;
              const color = spotColor(g.spot);
              const op = dimOf(g.owner);
              return (
                <G key={`${sq}-${j}`} opacity={op}>
                  <SvgCircle cx={cx} cy={cy} r={s / 2 + 1} fill={color} fillOpacity={0.36} stroke={color} strokeWidth={Math.max(2, cell * 0.06)} />
                  <G transform={`translate(${cx - s * 0.42} ${cy - s * 0.42}) scale(${(s * 0.84) / 45})`} opacity={0.8}>
                    <PieceArt code={g.piece} />
                  </G>
                  {/* Which of two pieces of a kind ("f1"): in the top-left corner. */}
                  {vars && twins.has(g.owner.square) ? (
                    <G>
                      <Rect x={cx - s / 2 - 2} y={cy - s / 2 - 2} width={labelFs * 1.45} height={labelFs + 2} rx={3} fill={color} />
                      <SvgText x={cx - s / 2 - 2 + labelFs * 0.725} y={cy - s / 2 - 2 + labelFs * 0.86} fontSize={labelFs * 0.9} fontWeight="800" fill="#ffffff" textAnchor="middle">
                        {g.owner.square}
                      </SvgText>
                    </G>
                  ) : null}
                </G>
              );
            });
          })}
          {/* The labels of the red duplicates, under them (older Summaries). */}
          {[...bySquare.entries()].flatMap(([sq, list]) => {
            const { x, y } = xy(sq);
            return list.flatMap((g, j) =>
              !vars && !g.spot.main && g.spot.label ? [chip(list.length > 1 ? x + cell * (j === 0 ? 0.27 : 0.73) : x + cell / 2, y + cell - labelFs * 0.55 - 1, g.spot.label, RED, `l${sq}${j}`, dimOf(g.owner))] : []
            );
          })}
          {/* When each duplicate is played, under it (two on a square: the second one lower). */}
          {vars &&
            [...bySquare.entries()].flatMap(([sq, list]) => {
              const { x, y } = xy(sq);
              return list.flatMap((g, j) => {
                if ((only !== null && (g.spot.v ?? -1) !== only) || (selected && g.owner !== selected) || (g.owner === selected && !shows(g.spot))) return [];
                const text = whenOf(g.owner, g.spot);
                if (!text) return [];
                const cx = list.length > 1 ? x + cell * (j === 0 ? 0.27 : 0.73) : x + cell / 2;
                const cy = y + cell - labelFs * 0.55 - 1 + (list.length > 1 && j > 0 ? labelFs + 6 : 0);
                return [chip(cx, cy, text, spotColor(g.spot), `w${sq}${j}`)];
              });
            })}
          {dashedEls}
          {stayEls}
          {arrowEls}
          {arrowLabels}
          {pairEls}
          {/* A small badge on each piece that has arrows. */}
          {!selected &&
            badges.map(({ p, sq, color }) => {
              const pos = xy(sq);
              // Two duplicates side by side: the badge at the corner of its half.
              const pair = bySquare.get(sq);
              const half = pair && pair.length > 1 && !(sq === p.square && !gone.has(p.square)) ? pair.findIndex((d) => d.owner === p) : -1;
              const x = half === 0 ? pos.x - cell / 2 : pos.x;
              const y = pos.y;
              const r = Math.max(7, cell * (half >= 0 ? 0.12 : 0.15));
              return (
                <G key={`b${p.square}-${sq}`}>
                  <SvgCircle cx={x + cell - r - 2} cy={y + r + 2} r={r} fill={colors.cream} stroke={color} strokeWidth={2} />
                  <Path d={`M${x + cell - 2 - r * 1.55} ${y + 2 + r * 1.55} L${x + cell - 2 - r * 0.45} ${y + 2 + r * 0.45} M${x + cell - 2 - r * 1.15} ${y + 2 + r * 0.45} H${x + cell - 2 - r * 0.45} V${y + 2 + r * 1.15}`} stroke={color} strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
                </G>
              );
            })}
        </Svg>
        <Pressable onPress={onTap} style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="Tap a piece for its arrows" />
      </View>

      {vars ? (
        <View style={styles.legend}>
          {/* A tap on a variation shows only that one (again: all). */}
          <Legend color={ghostColors.main} text={`${ghosts.main.title} (${pct(ghosts.main.share)})`} active={only === -1} onPress={() => setOnly(only === -1 ? null : -1)} />
          {vars.map((x, i) => (
            <Legend key={i} color={vColor(i)} text={`${x.title} (${pct(x.share)})`} active={only === i} onPress={() => setOnly(only === i ? null : i)} />
          ))}
          <Legend color={colors.textSecondary} dashed text="their move" />
          <Legend color={colors.textSecondary} line text="your move" />
          {selected?.stays?.length ? <Legend color={colors.textSecondary} lock text="stays put" /> : null}
        </View>
      ) : (
        <View style={styles.legend}>
          <Legend color={GREEN} text={`${ghosts.main.title} (${pct(ghosts.main.share)})`} />
          <Legend color={RED} text="other variation" />
          <Legend color={ORANGE} line text="later" />
          <Legend color={RED} line text="after their move" />
        </View>
      )}

      {selected ? (
        <View style={styles.list}>
          {[...selSpots.map((x) => ({ x, tag: tagOf(x, !!x.their, x.main), color: spotColor(x) })), ...selArrows.map((x) => ({ x, tag: tagOf(x, x.provoked, false), color: arrowColor(x) })), ...(vars ? selStays : []).map((x) => ({ x, tag: tagOf(x, true, false), color: vColor(x.v) }))].map(({ x, tag, color }, i) => {
            const ch = chains.get(colourOf(x));
            const head = !!ch && ch.first === x && ch.rest.length > 0 && only === null;
            return (
              <Row
                key={`r${i}`}
                san={itemSan(x)}
                tag={tag}
                color={color}
                note={noteOf(x)}
                num={numOf(x)}
                more={head ? (open.has(colourOf(x)) ? 'open' : ch.rest.length) : undefined}
                onPress={head ? () => toggle(colourOf(x)) : undefined}
              />
            );
          })}
          <Pressable onPress={() => setSel(null)} style={styles.allBtn} accessibilityRole="button">
            <Text style={styles.allText}>Show all pieces</Text>
          </Pressable>
        </View>
      ) : (
        <Text style={styles.tip}>Tap a piece for its arrows.</Text>
      )}
      {footer}
    </View>
  );
}

// A small padlock centred on (x, y), `size` wide.
function LockPath({ x, y, size, color }: { x: number; y: number; size: number; color: string }) {
  const w = size;
  const h = size * 0.62;
  const top = y - size * 0.12;
  const sh = size * 0.3;
  return (
    <G>
      <Rect x={x - w / 2} y={top} width={w} height={h} rx={size * 0.12} fill={color} />
      <Path d={`M${x - sh} ${top} V${top - sh * 0.6} A${sh} ${sh} 0 0 1 ${x + sh} ${top - sh * 0.6} V${top}`} stroke={color} strokeWidth={Math.max(1.5, size * 0.14)} fill="none" />
    </G>
  );
}

function Legend({ color, text, line, dashed, lock, active, onPress }: { color: string; text: string; line?: boolean; dashed?: boolean; lock?: boolean; active?: boolean; onPress?: () => void }) {
  const body = (
    <View style={[styles.legItem, active ? [styles.legActive, { borderColor: color }] : null]}>
      {lock ? (
        <Svg width={14} height={14}>
          <LockPath x={7} y={8} size={11} color={color} />
        </Svg>
      ) : dashed ? (
        <View style={styles.legDash}>
          {[0, 1, 2].map((k) => (
            <View key={k} style={[styles.legDashBit, { backgroundColor: color }]} />
          ))}
        </View>
      ) : (
        <View style={line ? [styles.legLine, { backgroundColor: color }] : [styles.legDot, { backgroundColor: color }]} />
      )}
      <Text style={styles.legText}>{text}</Text>
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable onPress={onPress} hitSlop={10} accessibilityRole="button" accessibilityState={{ selected: !!active }} accessibilityLabel={active ? `Show every variation` : `Show only ${text}`}>
      {body}
    </Pressable>
  );
}

function Row({ san, tag, color, note, num, more, onPress }: { san: string; tag: string; color: string; note?: string; num?: number; more?: number | 'open'; onPress?: () => void }) {
  const body = (
    <View style={styles.row}>
      {num !== undefined ? (
        <View style={[styles.num, { backgroundColor: color }]}>
          <Text style={styles.numText}>{num}</Text>
        </View>
      ) : null}
      <Text style={styles.san}>{san}</Text>
      {tag ? (
        <View style={[styles.tag, { backgroundColor: color }]}>
          <Text style={styles.tagText}>{tag}</Text>
        </View>
      ) : null}
      {note ? <Text style={styles.note}>{note}</Text> : null}
      {more !== undefined ? <Text style={[styles.more, { color }]}>{more === 'open' ? 'Hide' : `+${more}`}</Text> : null}
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={more === 'open' ? `Hide what comes after ${san}` : `Show what comes after ${san}`}>
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch', alignItems: 'center', gap: 10 },
  title: { color: colors.textSecondary, fontSize: 15, fontWeight: '600' },
  cap: { alignSelf: 'stretch', color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  board: { borderRadius: radius.xs, overflow: 'hidden' },
  abs: { position: 'absolute' },
  legend: { alignSelf: 'stretch', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 14, rowGap: 4 },
  legItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legDot: { width: 11, height: 11, borderRadius: 6 },
  legLine: { width: 16, height: 3, borderRadius: 2 },
  legDash: { width: 16, flexDirection: 'row', justifyContent: 'space-between' },
  legDashBit: { width: 4, height: 2 },
  num: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  numText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  legText: { color: colors.textSecondary, fontSize: 12 },
  legActive: { borderWidth: 1.5, borderRadius: 10, paddingHorizontal: 6, paddingVertical: 1, backgroundColor: colors.surfaceHigh },
  more: { fontSize: 13, fontWeight: '700', marginLeft: 'auto' },
  tip: { color: colors.textTertiary, fontSize: 13 },
  list: { alignSelf: 'stretch', gap: 8, paddingVertical: 8, paddingHorizontal: 12, borderRadius: radius.md, backgroundColor: colors.surface },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 8, rowGap: 2, minHeight: 34, paddingVertical: 2 },
  san: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', minWidth: 44 },
  tag: { borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 2 },
  tagText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  note: { flexShrink: 1, color: colors.textSecondary, fontSize: 13 },
  allBtn: { minHeight: touchTarget, alignItems: 'center', justifyContent: 'center' },
  allText: { color: colors.primaryText, fontSize: 14, fontWeight: '600' }
});
