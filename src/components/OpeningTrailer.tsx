// The opening trailer (Jonas, 2026-12-26, from the Ideeenstapel: "Opening-
// trailer"): before you study an opening's level 2 "In order" card for the
// first time, its line plays itself from the standard start, with one short
// sentence per move. The moves up to the opening's start go quickly; after
// that one move every few seconds. The sentences come from the card's
// preview (board.sheet: each step's `why`, split into the opponent's move and
// your answer), else from moveIdeas.ts. Pause, step back and forward, Skip;
// at the end the variation's steps as "your plan".
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path, Rect } from 'react-native-svg';
import { Text } from './AppText';
import { Icon } from './Icons';
import { ChessBoardView } from './ChessBoard';
import { PieceAnimationGhosts, usePieceAnimation } from './PieceAnimation';
import { startingPosition } from '../chess';
import { makeMove, type GameState } from '../chessEngine';
import { moveIdea } from '../moveIdeas';
import { pct } from '../sheetText';
import { fullBoardSize } from '../boardSize';
import { showOverlay, useOverlayBack } from '../overlay';
import { colors, radius, touchTarget, type } from '../theme';
import type { Arrow, Card, MoveNode } from '../types';

const BOARD_SIZE = fullBoardSize();
const FAST_MS = 650; // a move up to the opening's start
const STEP_MS = 2600; // a move of the line itself (time to read its sentence)

export interface Trailer {
  title: string; // the variation's name
  share: number; // of all games (0–1)
  states: GameState[]; // the standard start, then the position after each move
  moves: { from: string; to: string; san: string }[];
  captions: (string | null)[]; // per move
  lineStart: number; // moves before the opening's start position
  plan: string[]; // your moves of the variation's steps, in order
}

const bare = (san: string) => san.replace(/[+#!?]+$/, '');

// "!Nf6 develops the knight" / "e5 moves the pawn away" → "Develops the knight."
function clean(text: string, san: string): string | null {
  let t = text.trim();
  const s = bare(san);
  for (const head of [`!${s} `, `!${san} `, `${s} `, `${san} `]) {
    if (t.startsWith(head)) {
      t = t.slice(head.length);
      break;
    }
  }
  t = t.trim();
  if (!t) return null;
  t = t[0].toUpperCase() + t.slice(1);
  return /[.!?)]$/.test(t) ? t : `${t}.`;
}

// The trailer of a level 2 "In order" card of the most played variation (a
// Reactions board with a preview and no comparison); null for any other card
// or when its moves can't be replayed.
export function trailerOf(card: Card): Trailer | null {
  if (card.mode !== 'reactions' || card.level !== '2') return null;
  const board = card.boards.find((b) => b.sheet && !b.compare && b.recording.length > 0);
  const fam = board?.sheet?.families[0];
  if (!board || !fam) return null;
  const line: MoveNode[] = [];
  for (let n: MoveNode | undefined = board.recording[0]; n; n = n.children[0]) line.push(n);
  const all = [...board.setupMoves.map((m) => ({ from: m.from, to: m.to, promotion: m.promotion })), ...line.map((m) => ({ from: m.from, to: m.to, promotion: m.promotion }))];
  const states: GameState[] = [{ pieces: startingPosition(), turn: 'w', castling: { wK: true, wQ: true, bK: true, bQ: true }, enPassant: null }];
  const moves: Trailer['moves'] = [];
  try {
    for (const m of all) {
      const r = makeMove(states[states.length - 1], m.from, m.to, m.promotion);
      states.push(r.next);
      moves.push({ from: m.from, to: m.to, san: r.san });
    }
  } catch {
    return null;
  }
  const lineStart = board.setupMoves.length;
  const captions: (string | null)[] = moves.map(() => null);
  const sanAt = (i: number) => (moves[i] ? bare(moves[i].san) : '');
  // The steps' sentences, where their path is the card's line.
  for (const step of fam.steps) {
    const at = lineStart + step.path.length;
    if (sanAt(at) !== bare(step.answer) || !step.path.every((s, k) => bare(s) === sanAt(lineStart + k)) || !step.why) continue;
    const cut = step.why.indexOf('; ');
    if (cut > 0 && step.why.startsWith('!') && step.path.length > 0) {
      captions[at - 1] = clean(step.why.slice(0, cut), moves[at - 1].san);
      captions[at] = clean(step.why.slice(cut + 2), moves[at].san);
    } else captions[at] = clean(step.why, moves[at].san);
  }
  // Else what the move does.
  for (let i = lineStart; i < moves.length; i++) {
    if (captions[i]) continue;
    const before = states[i];
    const idea = moveIdea(before, moves[i], before.turn);
    if (idea) captions[i] = clean(idea, moves[i].san);
  }
  return { title: fam.title, share: fam.share, states, moves, captions, lineStart, plan: fam.steps.map((s) => s.answer) };
}

function moveLabel(ply: number, san: string): string {
  const n = Math.floor(ply / 2) + 1;
  return ply % 2 === 0 ? `${n}.${san}` : `${n}...${san}`;
}

function PauseIcon({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={6} y={5} width={4} height={14} fill={color} />
      <Rect x={14} y={5} width={4} height={14} fill={color} />
    </Svg>
  );
}

function ReplayIcon({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 5V1L7 6l5 5V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z" fill={color} />
    </Svg>
  );
}

function TrailerWindow({ trailer, yourColor, boardStyle, close }: { trailer: Trailer; yourColor: 'w' | 'b'; boardStyle: number; close: () => void }) {
  useOverlayBack(close);
  const n = trailer.moves.length;
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(true);
  const flipped = yourColor === 'b';
  const cell = BOARD_SIZE / 8;

  useEffect(() => {
    if (!playing || idx >= n) {
      if (idx >= n) setPlaying(false);
      return;
    }
    const wait = idx === 0 ? 700 : idx <= trailer.lineStart ? FAST_MS : STEP_MS;
    const t = setTimeout(() => setIdx((i) => Math.min(n, i + 1)), wait);
    return () => clearTimeout(t);
  }, [playing, idx, n, trailer.lineStart]);

  const pieces = trailer.states[idx].pieces;
  const { hiddenSquares, ghosts } = usePieceAnimation(pieces, cell, flipped);
  const shown = useMemo(() => {
    const out = { ...pieces };
    hiddenSquares.forEach((sq) => delete out[sq]);
    return out;
  }, [pieces, hiddenSquares]);

  const last = idx > 0 ? trailer.moves[idx - 1] : null;
  const lastYours = idx > 0 && trailer.states[idx - 1].turn === yourColor;
  const arrows: Arrow[] = last ? [{ from: last.from, to: last.to, color: lastYours ? 'green' : 'blue' }] : [];
  const caption =
    idx === 0
      ? "The line of this variation, from the start. Tap Pause to stop."
      : idx <= trailer.lineStart
        ? "The moves to the opening's start position."
        : trailer.captions[idx - 1];
  const ended = idx >= n;

  function step(d: number) {
    setPlaying(false);
    setIdx((i) => Math.max(0, Math.min(n, i + d)));
  }

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.head}>
        <View style={styles.headText}>
          <Text style={styles.title}>Trailer</Text>
          <Text style={styles.sub} numberOfLines={1}>{`${trailer.title} · ${pct(trailer.share)} of games`}</Text>
        </View>
        <Pressable onPress={close} style={styles.skip} accessibilityRole="button" accessibilityLabel="Skip the trailer" hitSlop={6}>
          <Text style={styles.skipText}>{ended ? 'Close' : 'Skip'}</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable onPress={() => (ended ? undefined : setPlaying((p) => !p))} accessibilityLabel={playing ? 'Pause' : 'Play'}>
          <View style={{ width: BOARD_SIZE, height: BOARD_SIZE }}>
            <ChessBoardView board={{ pieces: shown, style: boardStyle, arrows, circles: [] }} size={BOARD_SIZE} flipped={flipped} />
            <View style={StyleSheet.absoluteFill} pointerEvents="none">
              <PieceAnimationGhosts ghosts={ghosts} cell={cell} />
            </View>
          </View>
        </Pressable>
        <View style={[styles.text, { width: BOARD_SIZE }]}>
          <View style={styles.moveRow}>
            <Text style={styles.move}>{last ? moveLabel(idx - 1, last.san) : ' '}</Text>
            {last ? <Text style={styles.who}>{lastYours ? 'your move' : 'opponent'}</Text> : null}
          </View>
          <Text style={[styles.caption, lastYours && idx > trailer.lineStart && styles.captionYours, (idx === 0 || idx <= trailer.lineStart) && styles.captionSoft]}>{caption ?? ' '}</Text>
          <View style={styles.bar}>
            <View style={[styles.barFill, { width: `${(idx / n) * 100}%` }]} />
          </View>
          {ended ? (
            <View style={styles.end}>
              <Text style={styles.endTitle}>Your plan in this variation</Text>
              <Text style={styles.endPlan}>{trailer.plan.join('  ·  ')}</Text>
              <View style={styles.controls}>
                <Pressable
                  onPress={() => {
                    setIdx(0);
                    setPlaying(true);
                  }}
                  style={styles.ctrl}
                  accessibilityLabel="Watch again"
                >
                  <ReplayIcon size={24} color={colors.textPrimary} />
                </Pressable>
                <Pressable onPress={close} style={styles.go} accessibilityRole="button">
                  <Text style={styles.goText}>Play it yourself</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.controls}>
              <Pressable onPress={() => step(-1)} disabled={idx === 0} style={[styles.ctrl, idx === 0 && styles.off]} accessibilityLabel="Previous move">
                <Icon name="chevronLeft" size={26} color={colors.textPrimary} />
              </Pressable>
              <Pressable onPress={() => setPlaying((p) => !p)} style={[styles.ctrl, styles.ctrlMain]} accessibilityLabel={playing ? 'Pause' : 'Play'}>
                {playing ? <PauseIcon size={24} color={colors.onPrimary} /> : <Icon name="play" size={26} color={colors.onPrimary} />}
              </Pressable>
              <Pressable onPress={() => step(1)} style={styles.ctrl} accessibilityLabel="Next move">
                <Icon name="chevronRight" size={26} color={colors.textPrimary} />
              </Pressable>
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

export function openTrailer(trailer: Trailer, yourColor: 'w' | 'b', boardStyle: number): Promise<void> {
  return showOverlay<void>((close) => <TrailerWindow trailer={trailer} yourColor={yourColor} boardStyle={boardStyle} close={() => close(undefined)} />, {
    animation: 'none'
  });
}

// The button at the top right of Study, next to Preview: a play icon in a
// circle with "Trailer" under it.
export function TrailerButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.tb} accessibilityRole="button" accessibilityLabel="Trailer: watch the line play itself" hitSlop={6}>
      <View style={styles.tbCircle}>
        <Icon name="play" size={20} color={colors.textSecondary} />
      </View>
      <Text style={styles.tbText}>Trailer</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  headText: { flex: 1 },
  title: { color: colors.textPrimary, ...type.h2 },
  sub: { color: colors.textSecondary, ...type.caption },
  skip: { minHeight: touchTarget, minWidth: touchTarget, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  skipText: { color: colors.textSecondary, ...type.label },
  content: { padding: 16, paddingTop: 4, paddingBottom: 32, alignItems: 'center' },
  text: { marginTop: 12, gap: 8 },
  moveRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, minHeight: 26 },
  move: { color: colors.textPrimary, ...type.h1 },
  who: { color: colors.textTertiary, ...type.caption },
  caption: { color: colors.textPrimary, fontSize: 17, lineHeight: 24, fontWeight: '600', minHeight: 72 },
  captionYours: { color: colors.primaryText },
  captionSoft: { color: colors.textSecondary, fontWeight: '400' },
  bar: { height: 6, borderRadius: 3, backgroundColor: colors.surfaceHigh, overflow: 'hidden' },
  barFill: { height: 6, backgroundColor: colors.primary },
  controls: { flexDirection: 'row', justifyContent: 'center', gap: 12, marginTop: 6 },
  ctrl: { width: touchTarget + 8, height: touchTarget, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.control },
  ctrlMain: { width: touchTarget + 48, backgroundColor: colors.primary },
  off: { opacity: 0.35 },
  end: { gap: 8, marginTop: 4 },
  endTitle: { color: colors.textPrimary, ...type.h2 },
  endPlan: { color: colors.primaryText, ...type.bodyStrong },
  go: { flex: 1, minHeight: touchTarget, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  goText: { color: colors.onPrimary, ...type.bodyStrong },
  tb: { width: touchTarget, alignItems: 'center' },
  tbCircle: { width: 38, height: 38, borderRadius: 19, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.control, alignItems: 'center', justifyContent: 'center' },
  tbText: { color: colors.textSecondary, fontSize: 10, fontWeight: '700', marginTop: 1 }
});
