// "Moves from the start" under a board (board editor and Study): plays the
// moves from the opening's start position to the board's position on a board
// of its own, one by one with the pieces sliding (Jonas, Scotch feedback: "I
// don't see how we got to this position"). Pause, step back and forward, or
// tap a move to jump there. Hidden when the board's moves don't lead to its
// position (a board set up by hand) or when it is the start position itself.
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Text } from './AppText';
import Svg, { Path, Rect } from 'react-native-svg';
import { startingPosition } from '../chess';
import { makeMove, type GameState } from '../chessEngine';
import { boardMovesFromStart } from '../boardShare';
import { showOverlay, useOverlayBack } from '../overlay';
import { getOpening } from '../storage';
import { colors, radius, touchTarget } from '../theme';
import { ChessBoardView } from './ChessBoard';
import { PieceAnimationGhosts, usePieceAnimation } from './PieceAnimation';
import type { CardMode, OpeningStartPosition, ReactionBoard } from '../types';

const STEP_MS = 900;

interface Replay {
  states: GameState[]; // the start, then the position after each move
  sans: string[];
  startPly: number; // plies from the standard start to where the replay begins
  fromOpening: boolean; // begins at the opening's start position
}

// The moves to the board's position, from the opening's start position when
// the board starts there (else from the standard start); null when they
// don't lead to the board's position or there are none.
export function replayOf(board: ReactionBoard, mode: CardMode, opening: OpeningStartPosition | undefined): Replay | null {
  const moves = boardMovesFromStart(board, mode);
  const prefix = opening?.setupMoves ?? [];
  const fromOpening = !!opening && prefix.length > 0 && moves.length >= prefix.length && prefix.every((m, i) => moves[i].from === m.from && moves[i].to === m.to);
  const begin: GameState =
    fromOpening && opening
      ? { pieces: opening.pieces, turn: opening.turn, castling: opening.castling, enPassant: opening.enPassant }
      : { pieces: startingPosition(), turn: 'w', castling: { wK: true, wQ: true, bK: true, bQ: true }, enPassant: null };
  const rest = fromOpening ? moves.slice(prefix.length) : moves;
  if (rest.length === 0) return null;
  const states: GameState[] = [begin];
  const sans: string[] = [];
  try {
    for (const m of rest) {
      const r = makeMove(states[states.length - 1], m.from, m.to, m.promotion);
      states.push(r.next);
      sans.push(r.san);
    }
  } catch {
    return null;
  }
  const end = states[states.length - 1].pieces;
  const target = mode === 'reactions' ? board.pieces : board.back.pieces;
  const squares = new Set([...Object.keys(end), ...Object.keys(target)]);
  if ([...squares].some((sq) => end[sq] !== target[sq])) return null;
  return { states, sans, startPly: fromOpening ? prefix.length : 0, fromOpening };
}

function PlayIcon({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M8 5v14l11-7z" fill={color} />
    </Svg>
  );
}

function PauseIcon({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={6} y={5} width={4} height={14} fill={color} />
      <Rect x={14} y={5} width={4} height={14} fill={color} />
    </Svg>
  );
}

function StepIcon({ size, color, back }: { size: number; color: string; back?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={back ? 'M15.4 7.4 14 6l-6 6 6 6 1.4-1.4-4.6-4.6z' : 'M8.6 16.6 10 18l6-6-6-6-1.4 1.4 4.6 4.6z'} fill={color} />
    </Svg>
  );
}

// "5." before White's move, "5..." when the list starts with Black's.
function moveLabel(ply: number, san: string, first: boolean): string {
  const n = Math.floor(ply / 2) + 1;
  if (ply % 2 === 0) return `${n}.${san}`;
  return first ? `${n}...${san}` : san;
}

function ReplayWindow({ replay, flipped, boardStyle, close }: { replay: Replay; flipped: boolean; boardStyle: number; close: () => void }) {
  useOverlayBack(close);
  const { width } = useWindowDimensions();
  const size = Math.max(200, Math.min(width - 72, 360));
  const cell = size / 8;
  const n = replay.sans.length;
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    if (!playing) return;
    if (idx >= n) {
      setPlaying(false);
      return;
    }
    const t = setTimeout(() => setIdx((i) => Math.min(n, i + 1)), idx === 0 ? 600 : STEP_MS);
    return () => clearTimeout(t);
  }, [playing, idx, n]);

  const pieces = replay.states[idx].pieces;
  const { hiddenSquares, ghosts } = usePieceAnimation(pieces, cell, flipped);
  const shown = useMemo(() => {
    const out = { ...pieces };
    hiddenSquares.forEach((sq) => delete out[sq]);
    return out;
  }, [pieces, hiddenSquares]);

  function togglePlay() {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (idx >= n) setIdx(0);
    setPlaying(true);
  }
  function step(d: number) {
    setPlaying(false);
    setIdx((i) => Math.max(0, Math.min(n, i + d)));
  }

  return (
    <View style={styles.backdrop}>
      <View style={styles.box}>
        <Text style={styles.title}>How this position comes up</Text>
        <Text style={styles.sub}>{replay.fromOpening ? "From the opening's start position" : 'From the starting position'}</Text>
        <View style={{ width: size, height: size, alignSelf: 'center' }}>
          <ChessBoardView board={{ pieces: shown, style: boardStyle, arrows: [], circles: [] }} size={size} flipped={flipped} />
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <PieceAnimationGhosts ghosts={ghosts} cell={cell} />
          </View>
        </View>
        <ScrollView style={styles.movesScroll} contentContainerStyle={styles.moves}>
          {replay.sans.map((san, i) => {
            const current = i === idx - 1;
            return (
              <Pressable
                key={`${i}-${san}`}
                onPress={() => {
                  setPlaying(false);
                  setIdx(i + 1);
                }}
                hitSlop={4}
                style={[styles.move, current && styles.moveCurrent]}
                accessibilityLabel={`Go to ${san}`}
              >
                <Text style={[styles.moveText, current && styles.moveTextCurrent, i >= idx && styles.moveTextLater]}>{moveLabel(replay.startPly + i, san, i === 0)}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
        <View style={styles.controls}>
          <Pressable onPress={() => step(-1)} disabled={idx === 0} style={[styles.ctrl, idx === 0 && styles.ctrlOff]} accessibilityLabel="Previous move">
            <StepIcon size={26} color={colors.textPrimary} back />
          </Pressable>
          <Pressable onPress={togglePlay} style={[styles.ctrl, styles.ctrlMain]} accessibilityLabel={playing ? 'Pause' : 'Play'}>
            {playing ? <PauseIcon size={24} color={colors.textPrimary} /> : <PlayIcon size={26} color={colors.textPrimary} />}
          </Pressable>
          <Pressable onPress={() => step(1)} disabled={idx >= n} style={[styles.ctrl, idx >= n && styles.ctrlOff]} accessibilityLabel="Next move">
            <StepIcon size={26} color={colors.textPrimary} />
          </Pressable>
        </View>
        <Pressable onPress={close} style={styles.closeBtn}>
          <Text style={styles.closeText}>Close</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function openMovesReplay(replay: Replay, flipped: boolean, boardStyle: number): Promise<void> {
  return showOverlay<void>((close) => <ReplayWindow replay={replay} flipped={flipped} boardStyle={boardStyle} close={() => close()} />);
}

// The button; it looks up the opening's start position itself.
export function MovesReplayButton({ board, mode, openingId, flipped, boardStyle }: { board: ReactionBoard; mode: CardMode; openingId?: string; flipped: boolean; boardStyle: number }) {
  const [replay, setReplay] = useState<Replay | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const opening = openingId ? await getOpening(openingId) : undefined;
      if (!cancelled) setReplay(replayOf(board, mode, opening?.startPosition));
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [board, mode, openingId]);
  if (!replay) return null;
  return (
    <Pressable onPress={() => openMovesReplay(replay, flipped, boardStyle)} hitSlop={8} style={styles.button} accessibilityRole="button" accessibilityLabel="Play the moves from the start to this position">
      <PlayIcon size={16} color={colors.textSecondary} />
      <Text style={styles.buttonText}>Moves from the start</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: touchTarget - 16, alignSelf: 'center', paddingHorizontal: 6 },
  buttonText: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 20 },
  box: { maxHeight: '94%', backgroundColor: colors.surface, borderRadius: radius.lg, padding: 16, borderWidth: 1, borderColor: colors.border, gap: 10 },
  title: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },
  sub: { color: colors.textSecondary, fontSize: 13, marginTop: -6 },
  movesScroll: { maxHeight: 96, flexGrow: 0 },
  moves: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  move: { paddingHorizontal: 6, paddingVertical: 3, borderRadius: radius.sm },
  moveCurrent: { backgroundColor: colors.primary },
  moveText: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  moveTextCurrent: { color: '#fff' },
  moveTextLater: { color: colors.textSecondary, fontWeight: '400' },
  controls: { flexDirection: 'row', justifyContent: 'center', gap: 12 },
  ctrl: { width: touchTarget, height: touchTarget, borderRadius: touchTarget / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.control },
  ctrlMain: { width: touchTarget + 16 },
  ctrlOff: { opacity: 0.35 },
  closeBtn: { minHeight: touchTarget, borderRadius: radius.pill, backgroundColor: colors.control, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' }
});
