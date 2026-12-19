// The Summary as a sheet of rules of thumb in Study (design B2, Jonas
// 2026-12-18; data from src/summarySheet.ts, words from src/sheetText.ts).
// One chip per family of the opening ("Mieses Variation · 41% of games")
// and "Per piece". A family shows the board before the chosen step (the
// opponent's last move highlighted, your answer as a numbered dark green
// arrow, an exception's in gold), the rule as a card under it, ‹ › through
// the steps, the order as a chain and every rule of thumb of the family in
// order, the exceptions in gold under the step they replace (tap a row to see
// it on the board). Per piece: one piece's squares as ghosts on the start
// position (no labels), and a list of where each piece goes and when. Only
// to read: nothing is scored.
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Circle as SvgCircle, Path } from 'react-native-svg';
import { Text } from './AppText';
import { allSquares, flipIndex, fromFen, squareIndex } from '../chess';
import { makeMove, type GameState } from '../chessEngine';
import { moveForSan } from '../lichessExplorer';
import { arrowColors, boardStyles, colors, radius, touchTarget, type } from '../theme';
import { exceptionHead, exceptionLead, pct, pieceWhen, sheetMovesLine, stepHead } from '../sheetText';
import { BoardCoords, NumberedArrowBadges, NumberedArrowsSvg, PieceGlyph, type NumberedArrow } from './ChessBoard';
import { Icon } from './Icons';
import type { BoardSheet, BoardSheetException, BoardSheetStep, PieceCode } from '../types';

const PIECE_NAME: Record<string, string> = { K: 'King', Q: 'Queen', R: 'Rook', B: 'Bishop', N: 'Knight', P: 'Pawn' };
const STEP_COLOR = arrowColors.darkGreen;
const EXCEPTION_COLOR = colors.gold;
const LAST_MOVE = 'rgba(247,211,74,0.45)';
const SHIELD = 'M12 1.5 L21 4.8 V11 C21 16.6 17.2 20.8 12 22.5 C6.8 20.8 3 16.6 3 11 V4.8 Z';

type Pieces = GameState['pieces'];

// The position after `sans` from `start`, the last move's squares and the
// next move (`answer`) played there; null when a move can't be played.
function play(start: GameState, sans: string[], answer?: string): { pieces: Pieces; last: string[]; from?: string; to?: string } | null {
  let st = start;
  let last: string[] = [];
  try {
    for (const san of sans) {
      const mv = moveForSan(st, san);
      if (!mv) return null;
      st = makeMove(st, mv.from, mv.to, mv.promotion).next;
      last = [mv.from, mv.to];
    }
  } catch {
    return null;
  }
  const ans = answer ? moveForSan(st, answer) : null;
  return { pieces: st.pieces, last, ...(ans ? { from: ans.from, to: ans.to } : {}) };
}

export function SummarySheetView({
  sheet,
  yourColor,
  boardStyle,
  boardSize,
  onScrollTop,
  footer
}: {
  sheet: BoardSheet;
  yourColor: 'w' | 'b';
  boardStyle: number;
  boardSize: number;
  // Back to the top of the screen, where the board is (after tapping a rule or a piece below it).
  onScrollTop?: () => void;
  footer?: React.ReactNode;
}) {
  const [tab, setTab] = useState<'fam' | 'piece'>('fam');
  const [fam, setFam] = useState(0);
  const [step, setStep] = useState(0);
  const [ex, setEx] = useState(-1);
  const [pieceIdx, setPieceIdx] = useState(0);
  const flipped = yourColor === 'b';
  const styleSet = boardStyles[boardStyle] ?? boardStyles[0];
  const start = useMemo((): GameState | null => fromFen(sheet.fen), [sheet.fen]);

  const family = sheet.families[Math.min(fam, sheet.families.length - 1)];
  const stepAt = Math.min(step, Math.max(0, family.steps.length - 1));
  const exception: BoardSheetException | undefined = ex >= 0 ? family.exceptions[ex] : undefined;
  const item: BoardSheetStep | BoardSheetException | undefined = exception ?? family.steps[stepAt];
  const shown = useMemo(() => (start && item ? play(start, item.path, item.answer) : null), [start, item]);

  if (!start || !item) return <Text style={styles.cap}>This Summary sheet can't be shown: its start position is missing.</Text>;

  const chooseFamily = (i: number) => {
    setTab('fam');
    setFam(i);
    setStep(0);
    setEx(-1);
  };
  const back = () => {
    if (exception) {
      setStep(exception.at - 1);
      setEx(-1);
    } else setStep((s) => Math.max(0, s - 1));
  };
  const next = () => {
    if (exception) {
      setStep(exception.at - 1);
      setEx(-1);
    } else setStep((s) => Math.min(family.steps.length - 1, s + 1));
  };

  const familyChips = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={styles.chipsScroll}>
      {sheet.families.map((f, i) => {
        const on = tab === 'fam' && fam === i;
        return (
          <Pressable key={i} onPress={() => chooseFamily(i)} style={[styles.chip, on && styles.chipOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
            <Text style={[styles.chipTitle, on && styles.chipTitleOn]}>{f.title}</Text>
            <Text style={[styles.chipSub, on && styles.chipSubOn]}>{pct(f.share)} of games</Text>
          </Pressable>
        );
      })}
      {sheet.pieces.length > 0 && (
        <Pressable onPress={() => setTab('piece')} style={[styles.chip, tab === 'piece' && styles.chipOn]} accessibilityRole="button" accessibilityState={{ selected: tab === 'piece' }}>
          <Text style={[styles.chipTitle, tab === 'piece' && styles.chipTitleOn]}>Per piece</Text>
          <Text style={[styles.chipSub, tab === 'piece' && styles.chipSubOn]}>where each goes</Text>
        </Pressable>
      )}
    </ScrollView>
  );

  if (tab === 'piece') {
    const p = sheet.pieces[Math.min(pieceIdx, sheet.pieces.length - 1)];
    return (
      <View style={styles.wrap}>
        {familyChips}
        <SheetBoard
          pieces={start.pieces}
          size={boardSize}
          flipped={flipped}
          styleSet={styleSet}
          // An exception first, so a step's ghost on the same square stays on top.
          ghosts={[...p.moves]
            .sort((a, b) => Number(!!b.exception) - Number(!!a.exception))
            .map((m) => ({ square: m.to, piece: p.piece, color: m.exception ? EXCEPTION_COLOR : STEP_COLOR }))}
          label={`Where the ${PIECE_NAME[p.piece[1]].toLowerCase()} on ${p.square} goes`}
        />
        <Text style={styles.cap}>
          <Text style={styles.capStrong}>{`${PIECE_NAME[p.piece[1]]} ${p.square}`}</Text>: its squares on the board. Gold: an exception.
        </Text>
        <View style={styles.rows}>
          {sheet.pieces.map((pc, i) => {
            const on = i === pieceIdx;
            return (
              <Pressable
                key={pc.square}
                onPress={() => {
                  setPieceIdx(i);
                  onScrollTop?.();
                }}
                style={[styles.pieceRow, on && styles.rowOn]}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
              >
                <PieceIcon code={pc.piece} />
                <View style={styles.pieceBody}>
                  <Text style={styles.pieceName}>{`${PIECE_NAME[pc.piece[1]]} ${pc.square}`}</Text>
                  <View style={styles.dests}>
                    {pc.moves.map((m, k) => (
                      <View key={k} style={[styles.dest, m.exception && styles.destEx]}>
                        <Text style={[styles.destText, m.exception && styles.destTextEx]}>
                          {m.san} <Text style={styles.destWhen}>{pieceWhen(m, sheet.families)}</Text>
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
        {footer}
      </View>
    );
  }

  const arrow: NumberedArrow[] =
    shown?.from && shown.to
      ? [{ id: 'sheet', from: shown.from, to: shown.to, color: exception ? EXCEPTION_COLOR : STEP_COLOR, ...(exception ? { label: '!' } : { number: (item as BoardSheetStep).n }) }]
      : [];
  const total = family.steps.length;

  return (
    <View style={styles.wrap}>
      {familyChips}
      <SheetBoard
        pieces={shown?.pieces ?? start.pieces}
        size={boardSize}
        flipped={flipped}
        styleSet={styleSet}
        last={shown?.last}
        arrows={arrow}
        yourColor={yourColor}
        label={`Position before ${item.answer}`}
      />
      {exception ? <ExceptionRow e={exception} card /> : <StepRow s={item as BoardSheetStep} card />}
      <View style={styles.nav}>
        <Pressable onPress={back} disabled={!exception && stepAt === 0} style={[styles.navBtn, !exception && stepAt === 0 && styles.navOff]} accessibilityLabel="Previous step">
          <Icon name="chevronLeft" size={26} color={colors.textPrimary} />
        </Pressable>
        <Text style={styles.navText}>
          {exception ? (
            <>
              <Text style={styles.navStrong}>Exception</Text> to step {exception.at}
            </>
          ) : (
            <>
              <Text style={styles.navStrong}>Step {stepAt + 1}</Text> of {total}
            </>
          )}
        </Text>
        <Pressable onPress={next} disabled={!exception && stepAt >= total - 1} style={[styles.navBtn, !exception && stepAt >= total - 1 && styles.navOff]} accessibilityLabel="Next step">
          <Icon name="chevronRight" size={26} color={colors.textPrimary} />
        </Pressable>
      </View>
      <Text style={styles.famLine}>
        <Text style={styles.famTitle}>{family.title}</Text>
        {family.path.length ? ` · ${sheetMovesLine(family.path, sheet.ply, yourColor)}` : ''}
      </Text>
      <View style={styles.chain} accessibilityLabel={`Order: ${family.steps.map((s) => s.answer).join(', ')}`}>
        {family.steps.map((s, i) => (
          <React.Fragment key={i}>
            {i > 0 && <Text style={styles.chainSep}>›</Text>}
            <View style={[styles.chainItem, !exception && i === stepAt && styles.chainOn]}>
              <Text style={styles.chainText}>{s.answer}</Text>
            </View>
          </React.Fragment>
        ))}
      </View>
      <Text style={styles.section}>All rules of thumb, in order</Text>
      <View style={styles.rows}>
        {family.steps.map((s, i) => (
          <React.Fragment key={i}>
            <StepRow
              s={s}
              selected={!exception && i === stepAt}
              onPress={() => {
                setStep(i);
                setEx(-1);
                onScrollTop?.();
              }}
            />
            {family.exceptions.map((e, j) =>
              e.at === s.n ? (
                <ExceptionRow
                  key={j}
                  e={e}
                  selected={ex === j}
                  onPress={() => {
                    setEx(j);
                    onScrollTop?.();
                  }}
                />
              ) : null
            )}
          </React.Fragment>
        ))}
      </View>
      {footer}
    </View>
  );
}

function StepRow({ s, card, selected, onPress }: { s: BoardSheetStep; card?: boolean; selected?: boolean; onPress?: () => void }) {
  const h = stepHead(s);
  const body = (
    <>
      <View style={[styles.nb, s.kind === 'then' && styles.nbThen]}>
        <Text style={[styles.nbText, s.kind === 'then' && styles.nbTextThen]}>{s.n}</Text>
      </View>
      <View style={styles.rowBody}>
        <Text style={styles.head}>
          {h.head}
          {h.usual ? <Text style={styles.dim}>{` (${h.usual})`}</Text> : null}
        </Text>
        {s.vsMain ? <Text style={styles.vsMain}>{`Instead of ${s.vsMain}`}</Text> : null}
        {s.why ? <Text style={styles.why}>{s.why}</Text> : null}
        {s.note ? (
          <View style={styles.note}>
            <Svg width={16} height={16} viewBox="0 0 24 24" style={styles.noteIcon}>
              <Path d={SHIELD} fill="none" stroke={colors.textSecondary} strokeWidth={2} />
            </Svg>
            <Text style={styles.noteText}>
              <Text style={styles.noteStrong}>Taking back: </Text>
              {s.note}
            </Text>
          </View>
        ) : null}
      </View>
      <View style={styles.ans}>
        <Text style={styles.ansText}>{s.answer}</Text>
      </View>
    </>
  );
  if (card || !onPress) return <View style={[styles.row, card && styles.rowCard]}>{body}</View>;
  return (
    <Pressable onPress={onPress} style={[styles.row, selected && styles.rowOn]} accessibilityRole="button" accessibilityState={{ selected: !!selected }}>
      {body}
    </Pressable>
  );
}

function ExceptionRow({ e, card, selected, onPress }: { e: BoardSheetException; card?: boolean; selected?: boolean; onPress?: () => void }) {
  const h = exceptionHead(e);
  const body = (
    <>
      <View style={[styles.nb, styles.nbEx]}>
        <Text style={[styles.nbText, styles.nbTextEx]}>!</Text>
      </View>
      <View style={styles.rowBody}>
        <Text style={styles.head}>
          {h.head}
          {h.context ? <Text style={styles.dim}>{` ${h.context}`}</Text> : null}
        </Text>
        <Text style={styles.why}>
          {exceptionLead(e)}
          {e.why ? ` ${e.why}` : ''}
        </Text>
      </View>
      <View style={[styles.ans, styles.ansEx]}>
        <Text style={[styles.ansText, styles.ansTextEx]}>{e.answer}</Text>
      </View>
    </>
  );
  if (card || !onPress) return <View style={[styles.row, styles.rowEx, card && styles.rowCard, card && styles.rowExCard]}>{body}</View>;
  return (
    <Pressable onPress={onPress} style={[styles.row, styles.rowEx, selected && styles.rowOn]} accessibilityRole="button" accessibilityState={{ selected: !!selected }}>
      {body}
    </Pressable>
  );
}

function PieceIcon({ code }: { code: PieceCode }) {
  return (
    <View style={styles.pieceIcon}>
      <PieceGlyph code={code} cell={40} />
    </View>
  );
}

// A board to look at: the position, the last move highlighted, arrows and
// ghost pieces (a piece's squares, see-through in a dashed circle).
function SheetBoard({
  pieces,
  size,
  flipped,
  styleSet,
  last,
  arrows,
  ghosts,
  yourColor,
  label
}: {
  pieces: Pieces;
  size: number;
  flipped: boolean;
  styleSet: { light: string; dark: string };
  last?: string[];
  arrows?: NumberedArrow[];
  ghosts?: { square: string; piece: PieceCode; color: string }[];
  yourColor?: 'w' | 'b';
  label: string;
}) {
  const cell = size / 8;
  const at = (sq: string) => {
    const { file, rank } = squareIndex(sq);
    return { left: flipIndex(file, flipped) * cell, top: flipIndex(rank, flipped) * cell };
  };
  return (
    <View style={[styles.board, { width: size, height: size }]} accessible accessibilityLabel={label}>
      <View style={{ width: size, height: size, flexDirection: 'row', flexWrap: 'wrap' }}>
        {(flipped ? [...allSquares()].reverse() : allSquares()).map((sq, i) => {
          const isLight = (i % 8 + Math.floor(i / 8)) % 2 === 0;
          return <View key={sq} style={{ width: cell, height: cell, backgroundColor: isLight ? styleSet.light : styleSet.dark }} />;
        })}
      </View>
      {(last ?? []).map((sq) => (
        <View key={`l${sq}`} pointerEvents="none" style={[styles.abs, at(sq), { width: cell, height: cell, backgroundColor: LAST_MOVE }]} />
      ))}
      <BoardCoords size={size} flipped={flipped} styleSet={styleSet} />
      {Object.entries(pieces).map(([sq, p]) =>
        p ? (
          <View key={sq} pointerEvents="none" style={[styles.abs, at(sq)]}>
            <PieceGlyph code={p} cell={cell} />
          </View>
        ) : null
      )}
      {(ghosts ?? []).map((g, i) => (
        <View key={`g${i}`} pointerEvents="none" style={[styles.abs, at(g.square), { width: cell, height: cell }]}>
          <Svg width={cell} height={cell} viewBox="0 0 100 100" style={StyleSheet.absoluteFill}>
            <SvgCircle cx={50} cy={50} r={44} fill={g.color} fillOpacity={0.18} stroke={g.color} strokeWidth={5} strokeDasharray="10 7" />
          </Svg>
          <View style={{ opacity: 0.55, width: cell, height: cell, alignItems: 'center', justifyContent: 'center' }}>
            <PieceGlyph code={g.piece} cell={cell * 0.84} />
          </View>
        </View>
      ))}
      {arrows && arrows.length > 0 && (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <NumberedArrowsSvg arrows={arrows} size={size} flipped={flipped} pieces={pieces} yourColor={yourColor} />
          <NumberedArrowBadges arrows={arrows} size={size} flipped={flipped} pieces={pieces} yourColor={yourColor} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch', alignItems: 'center', gap: 10 },
  chipsScroll: { alignSelf: 'stretch', flexGrow: 0 },
  chips: { gap: 8, paddingBottom: 2 },
  chip: { minHeight: touchTarget, paddingHorizontal: 14, paddingVertical: 6, borderRadius: 24, backgroundColor: colors.control, justifyContent: 'center' },
  chipOn: { backgroundColor: colors.cream },
  chipTitle: { color: colors.textPrimary, fontSize: 14, lineHeight: 18, fontWeight: '600' },
  chipTitleOn: { color: colors.onCream },
  chipSub: { color: colors.textSecondary, fontSize: 12, lineHeight: 16, fontWeight: '500' },
  chipSubOn: { color: '#4a5568' },
  board: { borderRadius: radius.xs, overflow: 'hidden' },
  abs: { position: 'absolute' },
  cap: { alignSelf: 'stretch', color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  capStrong: { color: colors.textPrimary, fontWeight: '600' },
  nav: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 10 },
  navBtn: { width: 64, height: touchTarget, borderRadius: radius.md, backgroundColor: colors.control, alignItems: 'center', justifyContent: 'center' },
  navOff: { opacity: 0.35 },
  navText: { flex: 1, textAlign: 'center', color: colors.textSecondary, fontSize: 14 },
  navStrong: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  famLine: { alignSelf: 'stretch', color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  famTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },
  chain: { alignSelf: 'stretch', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  chainItem: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: radius.sm, backgroundColor: colors.control },
  chainOn: { backgroundColor: colors.primary },
  chainText: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  chainSep: { color: colors.textTertiary, fontSize: 14 },
  section: { alignSelf: 'stretch', color: colors.textTertiary, ...type.micro, fontSize: 12, lineHeight: 16, marginTop: 8 },
  rows: { alignSelf: 'stretch', gap: 6 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, minHeight: 52, paddingVertical: 10, paddingHorizontal: 12, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1.5, borderColor: 'transparent' },
  rowCard: { alignSelf: 'stretch' },
  rowOn: { backgroundColor: colors.surfaceHigh, borderColor: colors.borderStrong },
  rowEx: { marginLeft: 22, backgroundColor: 'rgba(240,154,38,0.07)' },
  rowExCard: { marginLeft: 0 },
  nb: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, marginTop: 1 },
  nbThen: { backgroundColor: 'transparent', borderWidth: 2, borderColor: colors.primaryText },
  nbEx: { backgroundColor: colors.gold },
  nbText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  nbTextThen: { color: colors.primaryText },
  nbTextEx: { color: colors.onGold },
  rowBody: { flex: 1, gap: 3 },
  head: { color: colors.textPrimary, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  dim: { color: colors.textSecondary, fontWeight: '500' },
  why: { color: colors.textSecondary, fontSize: 13, lineHeight: 18 },
  vsMain: { color: colors.cream, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  note: { flexDirection: 'row', gap: 8, marginTop: 4, paddingVertical: 8, paddingHorizontal: 10, borderRadius: radius.sm, backgroundColor: colors.field },
  noteIcon: { marginTop: 1 },
  noteText: { flex: 1, color: colors.textSecondary, fontSize: 13, lineHeight: 18 },
  noteStrong: { color: colors.textPrimary, fontWeight: '600' },
  ans: { borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: colors.primary, marginTop: 1 },
  ansEx: { backgroundColor: colors.gold },
  ansText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  ansTextEx: { color: colors.onGold },
  pieceRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingVertical: 6, paddingHorizontal: 12, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1.5, borderColor: 'transparent' },
  pieceIcon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  pieceBody: { flex: 1, gap: 4 },
  pieceName: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  dests: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  dest: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.sm, backgroundColor: colors.control },
  destEx: { backgroundColor: colors.goldSubtle },
  destText: { color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
  destTextEx: { color: colors.logoGold },
  destWhen: { color: colors.textSecondary, fontWeight: '500' }
});
