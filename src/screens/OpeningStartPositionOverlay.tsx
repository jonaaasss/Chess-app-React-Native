// Shown once, right after naming a brand-new opening (see OpeningsScreen's
// handleAddOpening) — a small, deliberately bare board editor whose only job
// is picking the position every new card's board in this opening will start
// from (see types.ts's OpeningStartPosition). There's no later "change the
// default" option, so this is the only place it's ever set.
// "Choose by name" (OpeningNamePicker) plays a named opening's moves here; in
// Variations several names can be ticked: the position is then the moves they
// share, and Variations makes one card per name (`names`).
import React, { useMemo, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from '../components/AppText';
import { Icon } from '../components/Icons';
import { fullBoardSize } from '../boardSize';
import { SafeAreaView } from 'react-native-safe-area-context';
import { allSquares, flipIndex, squareFromIndex, startingPosition } from '../chess';
import { createGameState, legalMovesFrom, makeMove, isPromotionMove, type GameState } from '../chessEngine';
import { PieceGlyph } from '../components/ChessBoard';
import { BackCircleButton } from '../components/Common';
import { boardStyles, colors, radius, spacing, touchTarget, type } from '../theme';
import { confirmDialog, showOverlay, useOverlayBack } from '../overlay';
import type { BoardMove, OpeningStartPosition, PieceCode, PromotionPiece } from '../types';
import { commonPrefix, playLine, shortNames, type NamedLine } from '../openingNames';
import { openOpeningNamePicker } from './OpeningNamePicker';

export interface PickedStart {
  start: OpeningStartPosition;
  // Two or more names chosen together (Variations: one card per name).
  names: NamedLine[];
}

const BOARD_SIZE = fullBoardSize();
const CELL = BOARD_SIZE / 8;
const PROMOTION_PIECES: PromotionPiece[] = ['Q', 'R', 'B', 'N'];

function OpeningStartPositionOverlay({
  openingName,
  yourColor,
  boardStyle,
  multiNames,
  close
}: {
  openingName: string;
  yourColor: 'w' | 'b';
  boardStyle: number;
  multiNames: boolean;
  close: (result: PickedStart | null) => void;
}) {
  const flipped = yourColor === 'b';
  const [history, setHistory] = useState<BoardMove[]>([]);
  // The name(s) chosen with "Choose by name"; cleared by any move of your own.
  const [chosen, setChosen] = useState<NamedLine[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{ from: string; to: string } | null>(null);

  const engineState: GameState = useMemo(() => {
    if (history.length === 0) return createGameState(startingPosition(), 'w');
    const last = history[history.length - 1];
    return { pieces: last.piecesAfter, turn: last.turnAfter, castling: last.castlingAfter, enPassant: last.enPassantAfter };
  }, [history]);

  const legalTargets = useMemo(() => (selected ? legalMovesFrom(engineState, selected) : []), [engineState, selected]);

  function finishMove(from: string, to: string, promotion?: PromotionPiece) {
    const result = makeMove(engineState, from, to, promotion);
    const move: BoardMove = {
      from,
      to,
      promotion,
      piecesAfter: result.next.pieces,
      turnAfter: result.next.turn,
      castlingAfter: result.next.castling,
      enPassantAfter: result.next.enPassant,
      arrowsAfter: [],
      circlesAfter: []
    };
    setHistory((prev) => [...prev, move]);
    setSelected(null);
    setChosen([]);
  }

  async function chooseByName() {
    const names = await openOpeningNamePicker(multiNames);
    if (!names || names.length === 0) return;
    const sans = names.length === 1 ? names[0].sans : commonPrefix(names.map((n) => n.sans));
    const played = playLine(sans);
    if (!played) return;
    setSelected(null);
    setPendingPromotion(null);
    setHistory(played.moves);
    setChosen(names);
  }

  function handleSquareTap(sq: string) {
    if (!selected) {
      const piece = engineState.pieces[sq];
      if (piece && piece[0] === engineState.turn) setSelected(sq);
      return;
    }
    if (sq === selected) {
      setSelected(null);
      return;
    }
    if (legalTargets.includes(sq)) {
      if (isPromotionMove(engineState, selected, sq)) {
        setPendingPromotion({ from: selected, to: sq });
      } else {
        finishMove(selected, sq);
      }
      return;
    }
    const piece = engineState.pieces[sq];
    setSelected(piece && piece[0] === engineState.turn ? sq : null);
  }

  function choosePromotion(piece: PromotionPiece) {
    if (!pendingPromotion) return;
    finishMove(pendingPromotion.from, pendingPromotion.to, piece);
    setPendingPromotion(null);
  }

  function handleBack() {
    setSelected(null);
    setPendingPromotion(null);
    setHistory((prev) => prev.slice(0, -1));
    setChosen([]);
  }

  function handleReset() {
    setSelected(null);
    setPendingPromotion(null);
    setHistory([]);
    setChosen([]);
  }

  async function handleCancel() {
    if (history.length > 0) {
      const ok = await confirmDialog('Discard this starting position? The opening itself is not created either.', {
        confirmLabel: 'Discard',
        cancelLabel: 'Keep editing'
      });
      if (!ok) return;
    }
    close(null);
  }
  useOverlayBack(handleCancel);

  function handleSave() {
    close({
      start: {
        pieces: engineState.pieces,
        turn: engineState.turn,
        castling: engineState.castling,
        enPassant: engineState.enPassant,
        setupMoves: history
      },
      names: chosen.length > 1 ? chosen : []
    });
  }

  const styleSet = boardStyles[boardStyle] ?? boardStyles[0];

  return (
    <SafeAreaView style={styles.overlay}>
      <View style={styles.header}>
        <BackCircleButton onPress={handleCancel} />
        <Text style={styles.title} numberOfLines={1}>
          Starting position
        </Text>
        <View style={{ width: touchTarget }} />
      </View>
      <Text style={styles.hint}>
        Every new card you add to "{openingName}" will start from this position — play the opening's moves here first,
        or just save as-is for the normal starting position.
      </Text>

      <View style={[styles.board, { width: BOARD_SIZE, height: BOARD_SIZE }]}>
        <View style={{ width: BOARD_SIZE, height: BOARD_SIZE, flexDirection: 'row', flexWrap: 'wrap' }}>
          {(flipped ? [...allSquares()].reverse() : allSquares()).map((sq, i) => {
            const file = i % 8;
            const rank = Math.floor(i / 8);
            const isLight = (file + rank) % 2 === 0;
            const piece = engineState.pieces[sq];
            const isSelected = sq === selected;
            const isTarget = legalTargets.includes(sq);
            const selPiece = selected ? engineState.pieces[selected] : undefined;
            const isCapture = isTarget && (Boolean(piece) || (selPiece?.[1] === 'P' && sq === engineState.enPassant));
            return (
              <Pressable
                key={sq}
                onPress={() => handleSquareTap(sq)}
                style={{
                  width: CELL,
                  height: CELL,
                  backgroundColor: isLight ? styleSet.light : styleSet.dark,
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                {piece && <PieceGlyph code={piece} cell={CELL} />}
                {isSelected && <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.selectedHighlight]} />}
                {isTarget && !isCapture && <View pointerEvents="none" style={styles.moveDot} />}
                {isCapture && <View pointerEvents="none" style={styles.captureRing} />}
              </Pressable>
            );
          })}
        </View>
      </View>

      {pendingPromotion ? (
        <View style={styles.promoRow}>
          <Text style={styles.promoLabel}>Promote to:</Text>
          {PROMOTION_PIECES.map((p) => (
            <Pressable key={p} onPress={() => choosePromotion(p)} style={styles.promoBtn}>
              <PieceGlyph code={`${engineState.turn}${p}` as PieceCode} cell={36} />
            </Pressable>
          ))}
        </View>
      ) : (
        <View style={styles.controlRow}>
          <Pressable
            onPress={handleBack}
            disabled={history.length === 0}
            style={[styles.stepBtn, history.length === 0 && styles.stepBtnDisabled]}
          >
            <Icon name="chevronLeft" size={22} color={colors.textPrimary} />
            <Text style={styles.stepBtnText}>Back</Text>
          </Pressable>
          <Pressable
            onPress={handleReset}
            disabled={history.length === 0}
            style={[styles.stepBtn, history.length === 0 && styles.stepBtnDisabled]}
          >
            <Icon name="restore" size={20} color={colors.textPrimary} />
            <Text style={styles.stepBtnText}>Start over</Text>
          </Pressable>
        </View>
      )}

      <Pressable onPress={() => void chooseByName()} style={styles.nameBtn} accessibilityLabel="Choose the opening by its name">
        <Icon name="search" size={20} color={colors.textPrimary} />
        <Text style={styles.nameBtnText}>Choose by name</Text>
      </Pressable>
      {chosen.length === 1 && <Text style={styles.chosen}>{chosen[0].name}</Text>}
      {chosen.length > 1 && (
        <View style={styles.chosenBox}>
          <Text style={styles.chosen}>{`${chosen.length} names, starting from the moves they share. Variations makes one card per name:`}</Text>
          {shortNames(chosen).map((n) => (
            <Text key={n} style={styles.chosenItem}>{`• ${n}`}</Text>
          ))}
        </View>
      )}

      <View style={{ flex: 1 }} />

      <Pressable onPress={handleSave} style={styles.saveBtn}>
        <Text style={styles.saveBtnText}>{history.length === 0 ? 'Save (standard starting position)' : 'Save starting position'}</Text>
      </Pressable>
    </SafeAreaView>
  );
}

// `multiNames`: "Choose by name" may tick several names (Variations).
export function openOpeningStartPositionPicker(
  openingName: string,
  yourColor: 'w' | 'b',
  boardStyle: number,
  multiNames = false
): Promise<PickedStart | null> {
  return showOverlay<PickedStart | null>((close) => (
    <OpeningStartPositionOverlay openingName={openingName} yourColor={yourColor} boardStyle={boardStyle} multiNames={multiNames} close={close} />
  ));
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: colors.bg, padding: 16 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, marginBottom: 10 },
  title: { color: colors.textPrimary, ...type.h1, flex: 1, textAlign: 'center' },
  hint: { color: colors.textSecondary, ...type.caption, marginBottom: 14, lineHeight: 18 },
  board: { alignSelf: 'center', borderRadius: radius.xs, overflow: 'hidden' },
  selectedHighlight: { backgroundColor: 'rgba(19,131,73,0.35)' },
  moveDot: {
    position: 'absolute',
    width: CELL * 0.28,
    height: CELL * 0.28,
    borderRadius: (CELL * 0.28) / 2,
    backgroundColor: 'rgba(19,131,73,0.55)'
  },
  captureRing: {
    position: 'absolute',
    width: CELL - 6,
    height: CELL - 6,
    borderRadius: (CELL - 6) / 2,
    borderWidth: 3,
    borderColor: 'rgba(220,38,38,0.85)'
  },
  promoRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14, alignSelf: 'center' },
  promoLabel: { color: colors.textSecondary, fontSize: 13, marginRight: 4 },
  promoBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.control,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  controlRow: { flexDirection: 'row', gap: 10, marginTop: 14, alignSelf: 'center' },
  stepBtn: {
    minWidth: 110,
    minHeight: touchTarget,
    flexDirection: 'row',
    gap: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.control,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg
  },
  stepBtnDisabled: { opacity: 0.35 },
  stepBtnText: { color: colors.textPrimary, ...type.label },
  nameBtn: {
    minHeight: touchTarget,
    flexDirection: 'row',
    gap: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
    alignSelf: 'center',
    paddingHorizontal: spacing.lg
  },
  nameBtnText: { color: colors.textPrimary, ...type.label },
  chosenBox: { marginTop: 10, gap: 2 },
  chosen: { color: colors.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 8, textAlign: 'center' },
  chosenItem: { color: colors.textPrimary, fontSize: 13, lineHeight: 18 },
  saveBtn: {
    minHeight: 52,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
    marginBottom: 4
  },
  saveBtnText: { color: colors.onPrimary, ...type.bodyStrong }
});
