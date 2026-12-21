// The Summary as duplicates of your pieces (Jonas, 2026-12-20, option B;
// data: types.ts BoardGhosts, made by src/ghostSummary.ts). The opening's
// start position with, for every piece still on its square of the standard
// start, a green duplicate where it goes in the most played variation (the
// piece itself is then gone from its square) and red ones where it goes
// instead, with the opponent's move under them. A tap on a piece (or one of
// its duplicates) shows its arrows (orange: later whatever comes; red: after
// the opponent's move on it), dims the other pieces and lists every square
// under the board. Never scored.

import React, { useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import Svg, { Circle as SvgCircle, G, Line, Path, Polygon, Rect, Text as SvgText } from 'react-native-svg';
import { Text } from './AppText';
import { allSquares, flipIndex, fromFen, squareIndex, squareFromIndex } from '../chess';
import { arrowColors, boardStyles, colors, radius, touchTarget } from '../theme';
import { BoardCoords, PieceGlyph } from './ChessBoard';
import { PieceArt } from './pieceArt';
import type { BoardGhosts, GhostPiece, PieceCode } from '../types';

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
  const [sel, setSel] = useState<string | null>(null);
  const boardRef = useRef<View>(null);
  const flipped = yourColor === 'b';
  const styleSet = boardStyles[boardStyle] ?? boardStyles[0];
  const start = useMemo(() => fromFen(ghosts.fen), [ghosts.fen]);
  const cell = boardSize / 8;
  const selected = ghosts.pieces.find((p) => p.square === sel) ?? null;

  // A piece that goes elsewhere in the most played variation leaves its square.
  const gone = useMemo(() => new Set(ghosts.pieces.filter((p) => p.spots.some((s) => s.main)).map((p) => p.square)), [ghosts]);
  // The duplicates per square (two on one square stand side by side).
  const bySquare = useMemo(() => {
    const m = new Map<string, { owner: GhostPiece; piece: PieceCode; main: boolean; label?: string }[]>();
    for (const p of ghosts.pieces)
      for (const s of p.spots) {
        const list = m.get(s.to) ?? [];
        list.push({ owner: p, piece: p.piece, main: s.main, label: s.label });
        m.set(s.to, list);
      }
    return m;
  }, [ghosts]);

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
    const owns = (p: GhostPiece) => (p.square === sq && !gone.has(p.square)) || p.spots.some((s) => s.to === sq) || p.arrows.some((a) => a.to === sq || a.from === sq);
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
    const w = Math.min(cell * 2.6, text.length * labelFs * 0.58 + 10);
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

  // The arrows of the chosen piece.
  const arrowEls = (selected?.arrows ?? []).map((a, i) => {
    const f = xy(a.from);
    const t = xy(a.to);
    const sx = f.x + cell / 2;
    const sy = f.y + cell / 2;
    const ex = t.x + cell / 2;
    const ey = t.y + cell / 2;
    const dx = ex - sx;
    const dy = ey - sy;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const head = cell * 0.42;
    const hx = ex - ux * head;
    const hy = ey - uy * head;
    const px = -uy * cell * 0.24;
    const py = ux * cell * 0.24;
    const color = a.provoked ? RED : ORANGE;
    return (
      <G key={`a${i}`}>
        <Line x1={sx + ux * cell * 0.25} y1={sy + uy * cell * 0.25} x2={hx} y2={hy} stroke={color} strokeWidth={cell * 0.15} strokeLinecap="round" opacity={0.92} />
        <Polygon points={`${ex},${ey} ${hx + px},${hy + py} ${hx - px},${hy - py}`} fill={color} />
      </G>
    );
  });
  // Labels that would cover each other move up or down until they are free
  // (two short arrows from one square, Bc5: Bb6 and Bd6).
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  const arrowLabels = (selected?.arrows ?? []).flatMap((a, i) => {
    const text = a.label ?? (a.provoked ? '' : 'later');
    if (!text) return [];
    const f = xy(a.from);
    const t = xy(a.to);
    const cx = (f.x + t.x) / 2 + cell / 2;
    const w = Math.min(cell * 2.6, text.length * labelFs * 0.58 + 10);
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
    return [chip(cx, cy, text, a.provoked ? RED : ORANGE, `al${i}`)];
  });

  // A badge on every piece or duplicate that arrows leave from (the arrows
  // come with a tap): the piece itself (or, once it left its square, its green
  // duplicate) and each duplicate with an arrow of its own.
  const badges = ghosts.pieces.flatMap((p) => {
    const at = new Map<string, boolean>(); // square → a red arrow leaves it
    for (const a of p.arrows) {
      const from = a.from === p.square && gone.has(p.square) ? p.spots.find((s) => s.main)?.to : a.from;
      if (!from || (from !== p.square && !p.spots.some((s) => s.to === from))) continue;
      at.set(from, (at.get(from) ?? false) || a.provoked);
    }
    return [...at.entries()].map(([sq, red]) => ({ p, sq, red }));
  });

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
              const half = list.length > 1;
              const s = half ? cell * 0.5 : cell * 0.8;
              const cx = half ? x + cell * (j === 0 ? 0.27 : 0.73) : x + cell / 2;
              const cy = half ? y + cell * 0.36 : y + cell / 2;
              const color = g.main ? GREEN : RED;
              const op = dimOf(g.owner);
              return (
                <G key={`${sq}-${j}`} opacity={op}>
                  <SvgCircle cx={cx} cy={cy} r={s / 2 + 1} fill={color} fillOpacity={0.36} stroke={color} strokeWidth={Math.max(2, cell * 0.06)} />
                  <G transform={`translate(${cx - s * 0.42} ${cy - s * 0.42}) scale(${(s * 0.84) / 45})`} opacity={0.8}>
                    <PieceArt code={g.piece} />
                  </G>
                </G>
              );
            });
          })}
          {/* The labels of the red duplicates, under them. */}
          {[...bySquare.entries()].flatMap(([sq, list]) => {
            const { x, y } = xy(sq);
            return list.flatMap((g, j) =>
              !g.main && g.label ? [chip(list.length > 1 ? x + cell * (j === 0 ? 0.27 : 0.73) : x + cell / 2, y + cell - labelFs * 0.55 - 1, g.label, RED, `l${sq}${j}`, dimOf(g.owner))] : []
            );
          })}
          {arrowEls}
          {arrowLabels}
          {/* A small badge on each piece that has arrows. */}
          {!selected &&
            badges.map(({ p, sq, red }) => {
              const pos = xy(sq);
              // Two duplicates side by side: the badge at the corner of its half.
              const pair = bySquare.get(sq);
              const half = pair && pair.length > 1 && !(sq === p.square && !gone.has(p.square)) ? pair.findIndex((d) => d.owner === p) : -1;
              const x = half === 0 ? pos.x - cell / 2 : pos.x;
              const y = pos.y;
              const r = Math.max(7, cell * (half >= 0 ? 0.12 : 0.15));
              const color = red ? RED : ORANGE;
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

      <View style={styles.legend}>
        <Legend color={GREEN} text={`${ghosts.main.title} (${pct(ghosts.main.share)})`} />
        <Legend color={RED} text="other variation" />
        <Legend color={ORANGE} line text="later" />
        <Legend color={RED} line text="after their move" />
      </View>

      {selected ? (
        <View style={styles.list}>
          {selected.spots.map((s, i) => (
            <Row key={`s${i}`} san={s.san} tag={s.main ? ghosts.main.title : s.label ?? ''} color={s.main ? GREEN : RED} note={s.note} />
          ))}
          {selected.arrows.map((a, i) => (
            <Row key={`a${i}`} san={a.san} tag={a.label ?? (a.provoked ? '' : 'later')} color={a.provoked ? RED : ORANGE} note={a.note} />
          ))}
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

function Legend({ color, text, line }: { color: string; text: string; line?: boolean }) {
  return (
    <View style={styles.legItem}>
      <View style={line ? [styles.legLine, { backgroundColor: color }] : [styles.legDot, { backgroundColor: color }]} />
      <Text style={styles.legText}>{text}</Text>
    </View>
  );
}

function Row({ san, tag, color, note }: { san: string; tag: string; color: string; note?: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.san}>{san}</Text>
      {tag ? (
        <View style={[styles.tag, { backgroundColor: color }]}>
          <Text style={styles.tagText}>{tag}</Text>
        </View>
      ) : null}
      {note ? <Text style={styles.note}>{note}</Text> : null}
    </View>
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
  legText: { color: colors.textSecondary, fontSize: 12 },
  tip: { color: colors.textTertiary, fontSize: 13 },
  list: { alignSelf: 'stretch', gap: 2, paddingVertical: 8, paddingHorizontal: 12, borderRadius: radius.md, backgroundColor: colors.surface },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, minHeight: 34 },
  san: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', minWidth: 44 },
  tag: { borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 2 },
  tagText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  note: { flexShrink: 1, color: colors.textSecondary, fontSize: 13 },
  allBtn: { minHeight: touchTarget, alignItems: 'center', justifyContent: 'center' },
  allText: { color: colors.primaryText, fontSize: 14, fontWeight: '600' }
});
