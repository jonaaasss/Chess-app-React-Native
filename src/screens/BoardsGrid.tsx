import type { LinkTarget } from '../linkTargets';
import React, { useEffect, useRef } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet } from 'react-native';
import { newReactionBoardFromStart, cloneReactionBoard, defaultOverviewText, faceAnnotations, isPlanLike, MAX_BOARDS, startingPosition } from '../chess';
import { uid } from '../storage';
import { ChessBoardView } from '../components/ChessBoard';
import { ModeTip } from '../components/ModeTip';
import { useTutorial, useTutorialTarget } from '../tutorial';
import { alertDialog, CloseCircleButton, dismissSnackbar, showSnackbar } from '../overlay';
import type { CardMode, OpeningStartPosition, ReactionBoard } from '../types';
import { colors, radius, spacing } from '../theme';
import { openReactionBoardEditor } from './ReactionBoardEditorOverlay';
import { Reorderable } from '../components/Reorderable';
import { BoardShare } from '../components/BoardShare';
import { getLichessToken } from '../lichessExplorer';
import { openAddVariations } from './VariationMapOverlay';

const PREVIEW_SIZE = 148;

// The card's board section for all three modes: up to MAX_BOARDS (8) boards
// in 2 columns, filled row-major (board 1,3,5,7 in column 1; 2,4,6,8 in
// column 2). Under each board: how often its position comes up (BoardShare).
// Plan cards also get "Add variations (Lichess)".
// Each tile opens the editor for that mode on tap; a mode-specific hint
// above the grid explains whatever isn't obvious from the boards alone.
export function BoardsGrid({
  mode,
  boards,
  yourColor,
  boardStyle,
  startPosition,
  openingId,
  linkTargets,
  overviewText,
  onOverviewChange,
  onChange
}: {
  mode: CardMode;
  boards: ReactionBoard[];
  yourColor: 'w' | 'b';
  boardStyle: number;
  // The opening's own starting position (see types.ts's OpeningStartPosition)
  // — a brand-new board starts here instead of the plain starting position,
  // when the opening has one set. Duplicate never uses this: it deliberately
  // carries over the source board's own position instead (see
  // handleDuplicate below).
  startPosition?: OpeningStartPosition;
  // The card's opening: for the "% of games" under each board.
  openingId?: string;
  // Summary cards: the cards an arrow's "Link to card" can point to.
  linkTargets?: LinkTarget[];
  // Card.overviewText — lives here (above the boards, below the mode tip)
  // rather than below the grid, so it's still on screen once the keyboard
  // is up and you're actually typing into it.
  overviewText?: string;
  onOverviewChange?: (text: string) => void;
  onChange: (boards: ReactionBoard[]) => void;
}) {
  const sorted = [...boards].sort((a, b) => a.order - b.order);
  const tutorial = useTutorial();
  const firstBoardRef = useTutorialTarget('cardEditor.board');
  // The latest boards, for an Undo that comes a few seconds after the delete.
  const boardsRef = useRef(boards);
  boardsRef.current = boards;
  const undoSnackbar = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (undoSnackbar.current !== null) dismissSnackbar(undoSnackbar.current);
    },
    []
  );

  function renumber(list: ReactionBoard[]): ReactionBoard[] {
    return list.map((b, i) => ({ ...b, order: i }));
  }

  // Plan cards: more variations from the Lichess explorer, as new boards.
  async function handleAddVariations() {
    if (!(await getLichessToken())) {
      await alertDialog('Variations use the Lichess explorer. Add your Lichess token first in Settings → Lichess.');
      return;
    }
    const start: OpeningStartPosition = startPosition ?? {
      pieces: startingPosition(),
      turn: 'w',
      castling: { wK: true, wQ: true, bK: true, bQ: true },
      enPassant: null,
      setupMoves: []
    };
    const added = await openAddVariations(sorted, start, yourColor);
    if (added?.length) onChange(renumber([...sorted, ...added]));
  }

  async function handleAdd() {
    if (boards.length >= MAX_BOARDS) return;
    const created = newReactionBoardFromStart(uid(), boards.length, startPosition);
    const next = [...boards, created];
    onChange(next);
    await handleOpen(created, next);
  }

  async function handleDuplicate(board: ReactionBoard) {
    if (boards.length >= MAX_BOARDS) return;
    // The setup position (and its setupMoves) carries over — that's the
    // point of duplicating — but the recorded line doesn't, since a
    // duplicate is for recording a *different* continuation from the same
    // starting point, not a second copy of the same line.
    const clone = { ...cloneReactionBoard(board, uid()), recording: [] };
    const next = renumber([...boards, clone]);
    onChange(next);
    await handleOpen(clone, next);
  }

  function handleDelete(board: ReactionBoard) {
    // A card always needs at least one board — study text and position now
    // live on the board itself, so there's nowhere left for a boardless
    // card to keep anything.
    if (boards.length <= 1) return;
    const index = sorted.findIndex((b) => b.id === board.id);
    onChange(renumber(boards.filter((b) => b.id !== board.id)));
    undoSnackbar.current = showSnackbar({
      message: 'Board deleted',
      actionLabel: 'Undo',
      onAction: () => {
        const current = [...boardsRef.current].sort((a, b) => a.order - b.order);
        if (current.length >= MAX_BOARDS || current.some((b) => b.id === board.id)) return;
        current.splice(Math.min(index, current.length), 0, board);
        onChange(renumber(current));
      }
    });
  }

  // `currentBoards` defaults to the `boards` prop, but handleAdd/
  // handleDuplicate pass the list they just built explicitly instead —
  // `boards` itself is still the pre-update array at the point they call
  // this (onChange's effect on the prop hasn't landed yet), so falling back
  // to it there would try to update a board that, as far as this closure
  // knows, doesn't exist yet.
  async function handleOpen(board: ReactionBoard, currentBoards: ReactionBoard[] = boards) {
    // All three modes share the same editor (forced move order, circles,
    // numbered arrows) — "Others"/"Plan" just never get offered the Play
    // button, so `recording` stays empty for them. `null` for Reactions
    // means: land on the recording's own start, not the end of its main
    // line — irrelevant for Others/Plan, which have no recording at all.
    tutorial.event('openBoardEditor');
    const updated = await openReactionBoardEditor(board, mode, yourColor, boardStyle, null, linkTargets, openingId);
    if (!updated) return;
    onChange(currentBoards.map((b) => (b.id === board.id ? updated : b)));
  }

  return (
    <View>
      <ModeTip mode={mode} />

      {boards.length > 1 && onOverviewChange && (
        <>
          <Text style={styles.overviewLabel}>Overview (shown once, after every board)</Text>
          <TextInput
            // While empty it shows the auto-generated overview as its
            // placeholder, which can't scroll — so no height cap until the
            // user writes their own text, or the last boards get cut off.
            style={[styles.overviewInput, overviewText ? styles.overviewInputCapped : null]}
            value={overviewText ?? ''}
            onChangeText={onOverviewChange}
            multiline
            placeholder={defaultOverviewText(mode, boards)}
            placeholderTextColor={colors.textDim}
          />
        </>
      )}

      {/* Hold a board, then drag it to reorder; "Board N" follows the new
          order (see Reorderable.tsx). */}
      <Reorderable
        items={sorted}
        keyOf={(b) => b.id}
        containerStyle={styles.grid}
        itemStyle={styles.tile}
        onReorder={(ids) => onChange(ids.map((id, order) => ({ ...sorted.find((b) => b.id === id)!, order })))}
        renderItem={(board, tileIdx, guard) => {
          // The grid preview is a management view, not Study — it always
          // shows the full position with its arrows, never hides anything:
          // Reactions' own fields, Others' front, or Plan's single face
          // (`back`, where its position/arrows actually live).
          const previewFace = isPlanLike(mode) ? board.back : board.front;
          // Others/Plan keep each position's own arrows/circles now (see
          // chess.ts's faceAnnotations) — the preview shows the face's
          // current (final) position, so it needs that position's own
          // annotations, not whatever's on position 0.
          const previewAnnotations = mode === 'reactions' ? { arrows: board.arrows, circles: board.circles } : faceAnnotations(previewFace);
          const previewBoard = {
            pieces: mode === 'reactions' ? board.pieces : previewFace.pieces,
            style: boardStyle,
            arrows: previewAnnotations.arrows,
            circles: previewAnnotations.circles
          };
          return (
          <>
            <Pressable
              ref={tileIdx === 0 ? firstBoardRef : undefined}
              collapsable={false}
              onPress={guard(() => handleOpen(board))}
            >
              <ChessBoardView board={previewBoard} size={PREVIEW_SIZE} flipped={yourColor === 'b'} />
            </Pressable>
            <Text style={styles.tileCaption}>Board {tileIdx + 1} · tap to edit</Text>
            {openingId && <BoardShare board={board} mode={mode} yourColor={yourColor} openingId={openingId} />}
            <View style={styles.tileActions}>
              <Pressable
                onPress={() => handleDuplicate(board)}
                disabled={boards.length >= MAX_BOARDS}
                style={styles.duplicateBtn}
              >
                <Text style={[styles.duplicateText, boards.length >= MAX_BOARDS && styles.duplicateTextDisabled]}>
                  ⧉ Duplicate
                </Text>
              </Pressable>
              {boards.length > 1 && (
                <View style={styles.deleteBtn}>
                  <CloseCircleButton onPress={() => handleDelete(board)} />
                </View>
              )}
            </View>
          </>
          );
        }}
      />

      {boards.length < MAX_BOARDS ? (
        <Pressable onPress={handleAdd} style={styles.addBoardBtn}>
          <Text style={styles.addBoardText}>+ Add board</Text>
        </Pressable>
      ) : (
        // The limit stays visible instead of the button silently vanishing.
        <View style={[styles.addBoardBtn, styles.addBoardBtnFull]}>
          <Text style={styles.addBoardText}>
            {MAX_BOARDS} / {MAX_BOARDS} boards
          </Text>
        </View>
      )}
      {mode === 'plan' && boards.length < MAX_BOARDS && (
        <Pressable onPress={handleAddVariations} style={styles.addBoardBtn}>
          <Text style={styles.addBoardText}>+ Add variations (Lichess)</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  overviewLabel: { color: colors.textDim, fontSize: 12.5, marginBottom: 6 },
  overviewInput: {
    backgroundColor: colors.panel2,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    color: colors.text,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    minHeight: 44,
    textAlignVertical: 'top',
    marginBottom: 12
  },
  overviewInputCapped: { maxHeight: 140 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  tile: { width: '50%', padding: spacing.xs, alignItems: 'center' },
  tileCaption: { color: colors.textDim, fontSize: 12, marginTop: 6, width: PREVIEW_SIZE },
  tileActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: PREVIEW_SIZE,
    marginTop: 6
  },
  duplicateBtn: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 6 },
  duplicateText: { color: colors.textDim, fontSize: 12.5, fontWeight: '600' },
  duplicateTextDisabled: { opacity: 0.4 },
  deleteBtn: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  addBoardBtn: {
    backgroundColor: colors.panel2,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
    borderRadius: radius.md,
    paddingVertical: 10,
    paddingHorizontal: 14,
    alignSelf: 'flex-start',
    marginTop: 8
  },
  addBoardBtnFull: { opacity: 0.6, borderStyle: 'solid' },
  addBoardText: { color: colors.textDim, fontSize: 14 },
});
