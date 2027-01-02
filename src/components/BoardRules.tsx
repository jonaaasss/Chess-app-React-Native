// Rules of thumb on a board (Jonas, 2026-12-17: "Summary design 5", rules of
// thumb instead of rows of arrows). A board with `rule` is one rule "If !X =>
// Y": `RuleBox` shows the opponent's move and the condition before you answer
// and, once you found it, the answer, why and how often players choose it,
// with the pins, threats and rings of `RuleMarksSvg` on the board and a
// counterexample (`openRuleContrast`: where the condition doesn't hold and
// players play something else). A Summary board with `pieceRoutes` shows per
// piece where it goes and when: ghost pieces on the squares it goes to, and a
// small badge on the piece that opens the list (`PieceRoutesLayer`). Used in
// Study (PlanStudy) and the board editor.
import React from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Circle as SvgCircle, Defs, G, Line, Marker, Path, Rect, Text as SvgText } from 'react-native-svg';
import { Text } from './AppText';
import { flipIndex, squareIndex, startingPosition } from '../chess';
import { createGameState, makeMove, type GameState } from '../chessEngine';
import { moveForSan } from '../lichessExplorer';
import { leavesDots, ruleIf } from '../levelCards';
import { alertDialog, showOverlay, useOverlayBack } from '../overlay';
import { arrowColors, colors, radius, touchTarget, fontFamily } from '../theme';
import { ChessBoardView, NumberedArrowsSvg, arrowIsOpponent } from './ChessBoard';
import { PieceArt } from './pieceArt';
import type { Arrow, ArrowColor, BoardRule, PieceCode, PieceRoute, ReactionBoard, RuleCond, RuleContrast, RuleLeaves, RuleMark, RuleThreat } from '../types';

const PIN = '#0F172A';
const MARK = arrowColors.darkPurple;
const GREY = '#94A3B8';
const LEAVES_BAND = '#7C4FD8';
const PIECE_NAME: Record<string, string> = { K: 'King', Q: 'Queen', R: 'Rook', B: 'Bishop', N: 'Knight', P: 'Pawn' };

const KIND_TITLE: Record<BoardRule['kind'], string> = { step: 'Rule of thumb', exception: 'Exception', recapture: 'Taking back', reaction: 'Reaction', piece: 'Where it goes' };
// Levels 2 and 3 (2027-01-02): a threat is red, a condition green when it holds, red when not.
const THREAT = arrowColors.darkRed;
const COND_OK = arrowColors.darkGreen;
const COND_NO = arrowColors.darkRed;

// The rule's title: "Rule of thumb 3", "Exception", "Taking back".
export function ruleTitle(rule: BoardRule): string {
  if (rule.kind === 'piece') return rule.title ?? KIND_TITLE.piece;
  if ((rule.kind === 'reaction' || rule.kind === 'recapture') && rule.branch && rule.branch.of > 1) return `${KIND_TITLE[rule.kind]} · branch ${rule.branch.n} of ${rule.branch.of}`;
  return rule.kind === 'step' && rule.n ? `${KIND_TITLE.step} ${rule.n}` : KIND_TITLE[rule.kind];
}

// "If !Nc3 => Bb4 (while e4 still stands): pins the knight that defends e4."
export function ruleText(rule: BoardRule): string {
  if (rule.kind === 'piece') return `${rule.answer} ${rule.when ?? ''}${rule.why ? `: ${rule.why}` : ''}`;
  if (rule.full) return `${rule.full}${rule.why ? `: ${rule.why}` : ''}`;
  return `${ruleIf(rule)} => ${rule.answer}${rule.when ? ` (${rule.when})` : ''}${rule.why ? `: ${rule.why}` : ''}`;
}

// The colour of the rule: that of your answer's arrow on the board.
export function ruleColorOf(board: ReactionBoard, arrows: Arrow[], yourColor: 'w' | 'b'): string {
  const own = arrows.find((a) => !arrowIsOpponent(a, board.back.pieces, yourColor, arrows));
  return arrowColors[own?.color ?? 'darkGreen'];
}

// The rule above the board. `done`: your answer is on the board (or the
// board is only shown, as in the editor).
export function RuleBox({
  rule,
  done,
  color,
  onContrast,
  takeIdx = null,
  onTake
}: {
  rule: BoardRule;
  done: boolean;
  color: string;
  onContrast?: () => void;
  takeIdx?: number | null;
  onTake?: (i: number) => void;
}) {
  if (rule.kind === 'reaction' || rule.kind === 'piece' || (rule.kind === 'recapture' && rule.takes)) return <LevelRuleBox rule={rule} done={done} color={color} takeIdx={takeIdx} onTake={onTake} />;
  const badge =
    rule.kind === 'exception' ? (
      <View style={[styles.badge, { backgroundColor: colors.gold }]}>
        <Text style={[styles.badgeText, { color: colors.onGold }]}>!</Text>
      </View>
    ) : (
      <View style={[styles.badge, { backgroundColor: color }]}>
        <Text style={styles.badgeText}>{rule.kind === 'step' && rule.n ? String(rule.n) : '•'}</Text>
      </View>
    );
  return (
    <View style={styles.box} accessibilityLabel={done ? `${ruleTitle(rule)}. ${ruleText(rule)}` : `${ruleTitle(rule)}. ${ruleIf(rule).replace(/!/g, '')}${rule.when ? `, ${rule.when}` : ''}. Your answer?`}>
      <View style={styles.head}>
        {badge}
        <Text style={styles.title}>{ruleTitle(rule)}</Text>
      </View>
      <Text style={styles.ifLine}>
        <Text style={styles.trigger}>{ruleIf(rule)}</Text>
        {rule.when ? <Text style={styles.when}>{`  ${rule.when}`}</Text> : null}
      </Text>
      {done ? (
        <>
          <View style={styles.answerRow}>
            <View style={[styles.answerChip, { backgroundColor: color }]}>
              <Text style={styles.answerText}>{rule.answer}</Text>
            </View>
            {rule.why ? <Text style={styles.why}>{rule.why}</Text> : null}
          </View>
          {rule.share ? <Text style={styles.share}>{rule.share}</Text> : null}
          {rule.contrast && onContrast ? (
            <Pressable onPress={onContrast} style={styles.contrastBtn} accessibilityRole="button" accessibilityLabel="Show the counterexample">
              <Text style={styles.contrastText}>Counterexample</Text>
            </Pressable>
          ) : null}
        </>
      ) : (
        <Text style={styles.ask}>Your answer?</Text>
      )}
    </View>
  );
}

// A reaction or where a piece goes (levels 2 and 3, 2027-01-02): before you
// answer the opponent's move and what it threatens (a piece: the condition
// for this square); once you found it your move and why, the whole reaction
// in one line and, for taking back, the other ways (tap one: why not, drawn
// on the board).
function LevelRuleBox({ rule, done, color, takeIdx, onTake }: { rule: BoardRule; done: boolean; color: string; takeIdx: number | null; onTake?: (i: number) => void }) {
  const piece = rule.kind === 'piece';
  const threat = rule.threats?.[0]?.label;
  const question = piece
    ? rule.branch && rule.branch.of > 1
      ? `Step ${rule.branch.n} of ${rule.branch.of}: ${rule.when === 'else' ? 'in the other variants' : rule.when}`
      : 'In every main variant'
    : rule.kind === 'recapture'
      ? `!${rule.trigger}: two ways to take back`
      : threat
        ? `!${rule.trigger} threatens ${threat}`
        : `!${rule.trigger}`;
  const take = takeIdx !== null ? rule.takes?.[takeIdx] : undefined;
  return (
    <View style={styles.box} accessibilityLabel={done ? `${ruleTitle(rule)}. ${ruleText(rule)}` : `${ruleTitle(rule)}. ${question.replace(/!/g, '')}. Your move?`}>
      <View style={styles.head}>
        <View style={[styles.badge, { backgroundColor: color }]}>
          <Text style={styles.badgeText}>{rule.branch && rule.branch.of > 1 ? String(rule.branch.n) : '•'}</Text>
        </View>
        <Text style={styles.title}>{ruleTitle(rule)}</Text>
      </View>
      <Text style={styles.ifLine}>
        <Text style={styles.trigger}>{question}</Text>
      </Text>
      {done ? (
        <>
          <View style={styles.answerRow}>
            <View style={[styles.answerChip, { backgroundColor: color }]}>
              <Text style={styles.answerText}>{rule.answer}</Text>
            </View>
            {rule.why ? <Text style={styles.why}>{rule.why}</Text> : null}
          </View>
          {rule.full && rule.kind !== 'piece' ? <Text style={styles.full}>{rule.full}</Text> : null}
          {rule.share ? <Text style={styles.share}>{rule.share}</Text> : null}
          {rule.takes && rule.takes.length > 0 && onTake ? (
            <>
              <View style={styles.takeRow}>
                <Text style={styles.share}>The other way:</Text>
                {rule.takes.map((t, i) => (
                  <Pressable
                    key={t.san}
                    onPress={() => onTake(i)}
                    style={[styles.takeChip, takeIdx === i && styles.takeChipOn]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: takeIdx === i }}
                    accessibilityLabel={`Why not ${t.san}`}
                  >
                    <Text style={[styles.takeText, takeIdx === i && styles.takeTextOn]}>{`${t.san}?`}</Text>
                  </Pressable>
                ))}
              </View>
              {take ? <Text style={styles.why}>{take.text}</Text> : null}
            </>
          ) : null}
        </>
      ) : (
        <Text style={styles.ask}>Your move?</Text>
      )}
    </View>
  );
}

// A label chip in the board's own units.
function Chip({ x, y, text, fill, opacity = 1 }: { x: number; y: number; text: string; fill: string; opacity?: number }) {
  const w = Math.max(0.5, text.length * 0.118 + 0.2);
  return (
    <G opacity={opacity}>
      <Rect x={x - w / 2} y={y - 0.16} width={w} height={0.32} rx={0.16} fill={fill} stroke="#ffffff" strokeWidth={0.03} />
      <SvgText x={x} y={y + 0.075} fontSize={0.2} fontFamily={fontFamily.bold} fill="#ffffff" textAnchor="middle">
        {text}
      </SvgText>
    </G>
  );
}

// The opponent's threats: solid red arrows with the move as label ("exf6"),
// shown before you answer; a threat your answer takes away is faint after it.
// The threats as red arrows: the opponent's before you answer (faint once
// your answer meets it), your own new threat after your answer.
export function RuleThreatsSvg({ threats, done, size, flipped }: { threats: RuleThreat[]; done: boolean; size: number; flipped: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 8 8" style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <Marker id="rule-red-head" markerWidth={2.6} markerHeight={2.6} refX={1.1} refY={1.3} orient="auto">
          <Path d="M0,0 L2.6,1.3 L0,2.6 Z" fill={THREAT} />
        </Marker>
      </Defs>
      {threats.map((t, i) => {
        // Your own threat (after) appears only once you have answered.
        if (t.after && !done) return null;
        const a = center(t.from, flipped);
        const b = center(t.to, flipped);
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const x2 = b.x - ((b.x - a.x) / len) * 0.34;
        const y2 = b.y - ((b.y - a.y) / len) * 0.34;
        const op = done && t.gone ? 0.35 : 0.95;
        return (
          <G key={i} opacity={op}>
            <Line x1={a.x} y1={a.y} x2={x2} y2={y2} stroke={THREAT} strokeWidth={0.16} strokeLinecap="round" markerEnd="url(#rule-red-head)" />
            {t.label ? <Chip x={a.x + (b.x - a.x) * 0.5} y={a.y + (b.y - a.y) * 0.5 + 0.02} text={t.label} fill={THREAT} /> : null}
          </G>
        );
      })}
    </Svg>
  );
}

// The conditions: dotted lines, green when the condition holds, red when
// not, with a label in words ("Bishop defends", "Queen stops Ng4").
export function RuleCondsSvg({ conds, size, flipped }: { conds: RuleCond[]; size: number; flipped: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 8 8" style={StyleSheet.absoluteFill} pointerEvents="none">
      {conds.map((c, i) => {
        const a = center(c.from, flipped);
        const b = center(c.to, flipped);
        const col = c.ok ? COND_OK : COND_NO;
        // Labels of several lines apart along their line.
        const t = conds.length > 1 ? 0.42 + 0.16 * i : 0.5;
        return (
          <G key={i}>
            <Line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#ffffff" strokeOpacity={0.75} strokeWidth={0.13} strokeLinecap="round" strokeDasharray="0.02 0.16" />
            <Line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={col} strokeWidth={0.09} strokeLinecap="round" strokeDasharray="0.02 0.16" />
            <SvgCircle cx={b.x} cy={b.y} r={0.11} fill={col} stroke="#ffffff" strokeWidth={0.03} />
            <Chip x={a.x + (b.x - a.x) * t} y={a.y + (b.y - a.y) * t} text={c.label} fill={col} />
          </G>
        );
      })}
    </Svg>
  );
}

function center(square: string, flipped: boolean): { x: number; y: number } {
  const raw = squareIndex(square);
  return { x: flipIndex(raw.file, flipped) + 0.5, y: flipIndex(raw.rank, flipped) + 0.5 };
}

function Label({ x, y, text, fill }: { x: number; y: number; text: string; fill: string }) {
  const w = Math.max(0.42, text.length * 0.115 + 0.16);
  return (
    <G>
      <Rect x={x - w / 2} y={y - 0.15} width={w} height={0.3} rx={0.15} fill={fill} stroke="#ffffff" strokeWidth={0.03} />
      <SvgText x={x} y={y + 0.075} fontSize={0.2} fontWeight="700" fill="#ffffff" textAnchor="middle">
        {text}
      </SvgText>
    </G>
  );
}

// Pins (a dark line from the pinning piece to the piece behind it), threats
// (a dotted purple arrow) and rings (a dashed purple circle), with labels.
export function RuleMarksSvg({ marks, size, flipped }: { marks: RuleMark[]; size: number; flipped: boolean }) {
  const labels: React.ReactNode[] = [];
  return (
    <Svg width={size} height={size} viewBox="0 0 8 8" style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <Marker id="rule-threat-head" markerWidth={3} markerHeight={3} refX={1.4} refY={1.5} orient="auto">
          <Path d="M0,0 L3,1.5 L0,3 Z" fill={MARK} />
        </Marker>
      </Defs>
      {marks.map((m, i) => {
        if (m.kind === 'ring') {
          const c = center(m.from, flipped);
          if (m.label) labels.push(<Label key={`l${i}`} x={c.x} y={c.y + 0.36} text={m.label} fill={MARK} />);
          return (
            <G key={i}>
              <SvgCircle cx={c.x} cy={c.y} r={0.44} fill="none" stroke="#ffffff" strokeOpacity={0.7} strokeWidth={0.1} />
              <SvgCircle cx={c.x} cy={c.y} r={0.44} fill="none" stroke={MARK} strokeWidth={0.06} strokeDasharray="0.1 0.08" />
            </G>
          );
        }
        const a = center(m.from, flipped);
        const b = center(m.to ?? m.from, flipped);
        if (m.kind === 'pin') {
          const t = 0.66;
          if (m.label) labels.push(<Label key={`l${i}`} x={a.x + (b.x - a.x) * t} y={a.y + (b.y - a.y) * t} text={m.label} fill={PIN} />);
          return (
            <G key={i}>
              <Line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#ffffff" strokeOpacity={0.75} strokeWidth={0.13} strokeLinecap="round" />
              <Line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={PIN} strokeWidth={0.06} strokeLinecap="round" />
              <SvgCircle cx={b.x} cy={b.y} r={0.1} fill={PIN} stroke="#ffffff" strokeWidth={0.03} />
            </G>
          );
        }
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const x2 = b.x - ((b.x - a.x) / len) * 0.3;
        const y2 = b.y - ((b.y - a.y) / len) * 0.3;
        if (m.label) labels.push(<Label key={`l${i}`} x={a.x + (b.x - a.x) * 0.55} y={a.y + (b.y - a.y) * 0.55} text={m.label} fill={MARK} />);
        return (
          <G key={i}>
            <Line x1={a.x} y1={a.y} x2={x2} y2={y2} stroke="#ffffff" strokeOpacity={0.7} strokeWidth={0.14} strokeLinecap="round" />
            <Line x1={a.x} y1={a.y} x2={x2} y2={y2} stroke={MARK} strokeWidth={0.09} strokeDasharray="0.04 0.12" strokeLinecap="round" markerEnd="url(#rule-threat-head)" />
          </G>
        );
      })}
      {labels}
    </Svg>
  );
}

// A piece that leaves a line (types.ts RuleLeaves, Jonas 2026-12-19): a
// purple band along the pin, a green frame on the squares where the rule does
// not hold (the pin stays) and an orange dot on every other square the piece
// can go to in `pieces` (not after a move Stockfish makes an exception of).
export function RuleLeavesSvg({ leaves, pieces, size, flipped }: { leaves: RuleLeaves; pieces: Partial<Record<string, PieceCode>>; size: number; flipped: boolean }) {
  const dots = leavesDots(pieces, leaves);
  const corner = (sq: string) => {
    const raw = squareIndex(sq);
    return { x: flipIndex(raw.file, flipped), y: flipIndex(raw.rank, flipped) };
  };
  return (
    <Svg width={size} height={size} viewBox="0 0 8 8" style={StyleSheet.absoluteFill} pointerEvents="none">
      {leaves.line
        ? (() => {
            const a = center(leaves.line[0], flipped);
            const b = center(leaves.line[1], flipped);
            return <Line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={LEAVES_BAND} strokeOpacity={0.35} strokeWidth={0.5} strokeLinecap="round" />;
          })()
        : null}
      {leaves.keep.map((sq) => {
        const c = corner(sq);
        return <Rect key={`k${sq}`} x={c.x + 0.05} y={c.y + 0.05} width={0.9} height={0.9} rx={0.08} fill="none" stroke={colors.primary} strokeWidth={0.08} />;
      })}
      {dots.map((sq) => {
        const c = center(sq, flipped);
        return <SvgCircle key={`d${sq}`} cx={c.x} cy={c.y} r={0.14} fill={arrowColors.darkOrange} stroke="#ffffff" strokeWidth={0.03} />;
      })}
    </Svg>
  );
}

// The routes' colour: their family's arrow colour, else blue (every line).
function routeColor(c: ArrowColor | undefined): string {
  return arrowColors[c ?? 'darkBlue'];
}

// Ghost pieces where your pieces go (dashed, see-through, with the short
// condition under them) and a badge on each piece that has routes; a tap on
// the badge opens the list (`onOpen`).
export function PieceRoutesLayer({
  routes,
  pieces,
  size,
  flipped,
  ghosts = true,
  onOpen
}: {
  routes: PieceRoute[];
  pieces: Partial<Record<string, PieceCode>>;
  size: number;
  flipped: boolean;
  ghosts?: boolean;
  onOpen: (route: PieceRoute) => void;
}) {
  const cell = size / 8;
  // The ghosts by square (two routes to the same square stand side by side).
  const bySquare = new Map<string, { piece: PieceCode; color: string; label: string }[]>();
  for (const pr of routes) {
    const piece = pieces[pr.square];
    if (!piece) continue;
    for (const r of pr.routes) {
      const ghostPiece = (/^O-O/.test(r.san) ? piece : (piece[0] + (/^[KQRBN]/.test(r.san) ? r.san[0] : 'P'))) as PieceCode;
      if (ghostPiece[1] === 'P') continue; // pawns: their chip is in the list only
      const list = bySquare.get(r.to) ?? [];
      list.push({ piece: ghostPiece, color: routeColor(r.color), label: r.label ?? r.san });
      bySquare.set(r.to, list);
    }
  }
  const badge = routeBadgeSize(size);
  return (
    <>
      {ghosts && (
        <Svg width={size} height={size} style={StyleSheet.absoluteFill} pointerEvents="none">
          {[...bySquare.entries()].map(([sq, list]) => {
            const raw = squareIndex(sq);
            const x = flipIndex(raw.file, flipped) * cell;
            const y = flipIndex(raw.rank, flipped) * cell;
            const big = list.length === 1 && !pieces[sq];
            return list.map((g, j) => {
              const s = big ? cell * 0.72 : cell * 0.44;
              const gx = big ? x + (cell - s) / 2 : x + (list.length === 1 ? cell - s - 2 : 2 + j * (cell / 2));
              const gy = big ? y + cell * 0.04 : y + 2;
              // One label: under the ghost. Several: stacked at the bottom of
              // the square, each in its ghost's colour, so they never overlap.
              const fs = list.length === 1 ? Math.max(9, cell * 0.2) : Math.max(8, cell * 0.17);
              const w = Math.min(cell * 1.3, Math.max(cell * 0.42, g.label.length * fs * 0.6 + 8));
              const lx = x + cell / 2;
              const ly = y + cell - (list.length - j) * (fs + 5) - 1;
              return (
                <G key={`${sq}-${j}`}>
                  <SvgCircle cx={gx + s / 2} cy={gy + s / 2} r={s / 2 + 1} fill={g.color} fillOpacity={0.16} stroke={g.color} strokeWidth={2} strokeDasharray="4 3" />
                  {/* The piece art is drawn on 45×45. */}
                  <G transform={`translate(${gx} ${gy}) scale(${s / 45})`} opacity={0.6}>
                    <PieceArt code={g.piece} />
                  </G>
                  <Rect x={lx - w / 2} y={ly} width={w} height={fs + 4} rx={(fs + 4) / 2} fill={g.color} stroke="#ffffff" strokeWidth={1} />
                  <SvgText x={lx} y={ly + fs + 4 - (fs + 4 - fs * 0.72) / 2} fontSize={fs} fontWeight="700" fill="#ffffff" textAnchor="middle">
                    {g.label}
                  </SvgText>
                </G>
              );
            });
          })}
        </Svg>
      )}
      {routes.map((pr) => {
        if (!pieces[pr.square]) return null;
        const raw = squareIndex(pr.square);
        const left = flipIndex(raw.file, flipped) * cell + 2;
        const top = flipIndex(raw.rank, flipped) * cell + 2;
        return (
          <Pressable
            key={pr.square}
            onPress={() => onOpen(pr)}
            hitSlop={3}
            style={[styles.routeBadge, { left, top, width: badge, height: badge, borderRadius: badge / 2 }]}
            accessibilityRole="button"
            accessibilityLabel={`Where the piece on ${pr.square} goes`}
          >
            <Svg width={badge * 0.7} height={badge * 0.7} viewBox="0 0 24 24">
              <Path d="M5 19 L12 12 L12 7 M12 12 L19 5" stroke={colors.onCream} strokeWidth={2.6} fill="none" strokeLinecap="round" strokeLinejoin="round" />
              <Path d="M14 5 H19 V10" stroke={colors.onCream} strokeWidth={2.6} fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </Svg>
          </Pressable>
        );
      })}
    </>
  );
}

// The route badge on a piece: its size and centre (for the editor's touch handling).
export function routeBadgeSize(size: number): number {
  return Math.max(16, Math.round((size / 8) * 0.34));
}
export function routeBadgeCenter(square: string, size: number, flipped: boolean): { x: number; y: number } {
  const cell = size / 8;
  const raw = squareIndex(square);
  const b = routeBadgeSize(size);
  return { x: flipIndex(raw.file, flipped) * cell + 2 + b / 2, y: flipIndex(raw.rank, flipped) * cell + 2 + b / 2 };
}

// The list for one piece, in words.
export function pieceRoutesText(pr: PieceRoute, piece: PieceCode | undefined): string {
  const name = piece ? `${PIECE_NAME[piece[1]]} on ${pr.square}` : pr.square;
  const lines = pr.routes.map((r) => `${r.san}: ${r.when}${r.share ? ` (${r.share})` : ''}`);
  return [`${name}: where it goes`, '', ...lines, ...(pr.note ? ['', pr.note] : [])].join('\n');
}

export function openPieceRoutes(pr: PieceRoute, piece: PieceCode | undefined): void {
  void alertDialog(pieceRoutesText(pr, piece));
}

// The counterexample's position: its moves played from the standard start.
function contrastState(c: RuleContrast): GameState | null {
  let st = createGameState(startingPosition(), 'w');
  for (const san of c.moves.split(/\s+/).filter(Boolean)) {
    const mv = moveForSan(st, san);
    if (!mv) return null;
    st = makeMove(st, mv.from, mv.to, mv.promotion).next;
  }
  return st;
}

function ContrastWindow({ rule, flipped, boardStyle, close }: { rule: BoardRule; flipped: boolean; boardStyle: number; close: () => void }) {
  useOverlayBack(close);
  const { width } = useWindowDimensions();
  const size = Math.max(200, Math.min(width - 72, 360));
  const c = rule.contrast!;
  const st = contrastState(c);
  const trig = st ? moveForSan(st, c.trigger) : null;
  const after = st && trig ? makeMove(st, trig.from, trig.to, trig.promotion).next : null;
  const instead = after ? moveForSan(after, c.instead) : null;
  return (
    <View style={styles.backdrop}>
      <View style={styles.window}>
        <ScrollView contentContainerStyle={{ gap: 10 }}>
          <Text style={styles.winTitle}>Counterexample</Text>
          <Text style={styles.winSub}>
            {`Your rule: If !${rule.trigger} => ${rule.answer}. Here, after !${c.trigger}, players play ${c.instead} instead.`}
          </Text>
          {st ? (
            <View style={{ width: size, height: size, alignSelf: 'center' }}>
              <ChessBoardView board={{ pieces: st.pieces, style: boardStyle, arrows: [], circles: [] }} size={size} flipped={flipped} />
              <View style={StyleSheet.absoluteFill} pointerEvents="none">
                <NumberedArrowsSvg
                  arrows={[
                    ...(trig ? [{ id: 'trigger', from: trig.from, to: trig.to, color: arrowColors.darkPurple, opponent: true }] : []),
                    ...(instead ? [{ id: 'instead', from: instead.from, to: instead.to, color: GREY, opponent: false }] : [])
                  ]}
                  size={size}
                  flipped={flipped}
                />
              </View>
            </View>
          ) : null}
          {c.text ? <Text style={styles.winText}>{c.text}</Text> : null}
        </ScrollView>
        <Pressable onPress={close} style={styles.closeBtn}>
          <Text style={styles.closeText}>Close</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function openRuleContrast(rule: BoardRule, flipped: boolean, boardStyle: number): Promise<void> {
  return showOverlay<void>((close) => <ContrastWindow rule={rule} flipped={flipped} boardStyle={boardStyle} close={() => close()} />);
}

const styles = StyleSheet.create({
  box: {
    alignSelf: 'stretch',
    backgroundColor: colors.surfaceHigh,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 6
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#ffffff', fontSize: 13, fontWeight: '800' },
  title: { color: colors.textSecondary, fontSize: 13, fontWeight: '700', letterSpacing: 0.3 },
  ifLine: { color: colors.textPrimary, fontSize: 16, lineHeight: 22 },
  trigger: { color: colors.textPrimary, fontSize: 16, fontWeight: '800' },
  when: { color: colors.textPrimary, fontSize: 15 },
  ask: { color: colors.textSecondary, fontSize: 14 },
  answerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  answerChip: { borderRadius: radius.sm, paddingHorizontal: 9, paddingVertical: 3 },
  answerText: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
  why: { flex: 1, color: colors.textPrimary, fontSize: 15, lineHeight: 21 },
  share: { color: colors.textSecondary, fontSize: 13 },
  full: { color: colors.textPrimary, fontSize: 14, fontWeight: '700', backgroundColor: colors.control, borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: 6 },
  takeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  takeChip: { minHeight: touchTarget, minWidth: touchTarget, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  takeChipOn: { backgroundColor: colors.cream, borderColor: colors.cream },
  takeText: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  takeTextOn: { color: colors.bg },
  contrastBtn: {
    alignSelf: 'flex-start',
    minHeight: touchTarget - 8,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2
  },
  contrastText: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  routeBadge: {
    position: 'absolute',
    backgroundColor: colors.cream,
    borderWidth: 1.5,
    borderColor: colors.onCream,
    alignItems: 'center',
    justifyContent: 'center'
  },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 20 },
  window: { maxHeight: '94%', backgroundColor: colors.surface, borderRadius: radius.lg, padding: 16, borderWidth: 1, borderColor: colors.border, gap: 10 },
  winTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },
  winSub: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  winText: { color: colors.textPrimary, fontSize: 15, lineHeight: 21 },
  closeBtn: { minHeight: touchTarget, borderRadius: radius.pill, backgroundColor: colors.control, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' }
});
