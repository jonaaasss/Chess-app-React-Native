import React, { useEffect, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from '../components/AppText';
import { Icon } from '../components/Icons';
import { MoveText } from '../components/MoveText';
import { PieceGlyph, ArrowsSvg } from '../components/ChessBoard';
import { RuleThreatsSvg } from '../components/BoardRules';
import { allSquares, faceAnnotations } from '../chess';
import { getCards } from '../storage';
import { levelKey } from '../levels';
import { PlanStudy } from './PlanStudy';
import type { Card, ReactionBoard } from '../types';
import { boardStyles, colors, radius, spacing, touchTarget, type, variationColor } from '../theme';

// The summary at the end of a level (Card.summaryOf; Jonas, 2027-01-02):
// first every rule board of the level on one screen (each on its own
// position: yellow = their move, red = what it threatens, green = your
// move), then one test of all of them mixed (each branch of a C reaction its
// own question, no hint, no condition in words), then the result, with
// "Again" for the ones you missed.

interface Item {
  board: ReactionBoard;
  cardName: string;
}

const MINI = 96;
const LAST_LIGHT = '#F2E58A';
const LAST_DARK = '#C9C05A';

function shuffle<T>(xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// The rule boards of the level's other cards, in their order; the card's own
// boards (a copy made by the generator) when the level has none left.
async function levelItems(card: Card): Promise<Item[]> {
  const level = card.summaryOf ? levelKey(card.summaryOf) : null;
  const siblings = level
    ? (await getCards(card.openingId)).filter((c) => c.id !== card.id && !c.summaryOf && c.mode === 'plan' && c.level && levelKey(c.level) === level)
    : [];
  const items = siblings.flatMap((c) => [...c.boards].sort((a, b) => a.order - b.order).filter((b) => b.rule).map((b) => ({ board: b, cardName: c.name })));
  if (items.length > 0) return items;
  return [...card.boards].sort((a, b) => a.order - b.order).filter((b) => b.rule).map((b) => ({ board: b, cardName: card.name }));
}

// "!e5 => d5" (a reaction), "Bg4" (a piece).
function ruleLine(b: ReactionBoard): string {
  const r = b.rule!;
  return r.kind === 'piece' ? r.answer : `!${r.trigger} => ${r.answer}`;
}

function MiniBoard({ board, flipped, boardStyle, yourColor }: { board: ReactionBoard; flipped: boolean; boardStyle: number; yourColor: 'w' | 'b' }) {
  const cell = MINI / 8;
  const styleSet = boardStyles[boardStyle] ?? boardStyles[0];
  const squares = flipped ? [...allSquares()].reverse() : allSquares();
  return (
    <View style={[styles.mini, { width: MINI, height: MINI }]}>
      <View style={{ width: MINI, height: MINI, flexDirection: 'row', flexWrap: 'wrap' }}>
        {squares.map((sq, i) => {
          const isLight = (i % 8 + Math.floor(i / 8)) % 2 === 0;
          const last = board.rule?.last?.includes(sq);
          const piece = board.back.pieces[sq];
          return (
            <View key={sq} style={{ width: cell, height: cell, backgroundColor: last ? (isLight ? LAST_LIGHT : LAST_DARK) : isLight ? styleSet.light : styleSet.dark, alignItems: 'center', justifyContent: 'center' }}>
              {piece && <PieceGlyph code={piece} cell={cell} />}
            </View>
          );
        })}
      </View>
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {board.rule?.threats?.length ? <RuleThreatsSvg threats={board.rule.threats.filter((t) => !t.after)} done={false} size={MINI} flipped={flipped} /> : null}
        <ArrowsSvg arrows={faceAnnotations(board.back).arrows} size={MINI} flipped={flipped} pieces={board.back.pieces} yourColor={yourColor} />
      </View>
    </View>
  );
}

// One reaction (or piece) in the overview and the result.
function Row({ item, flipped, boardStyle, yourColor, mark, showWhen = true }: { item: Item; flipped: boolean; boardStyle: number; yourColor: 'w' | 'b'; mark?: boolean; showWhen?: boolean }) {
  const r = item.board.rule!;
  return (
    <View style={styles.row}>
      <MiniBoard board={item.board} flipped={flipped} boardStyle={boardStyle} yourColor={yourColor} />
      <View style={styles.rowText}>
        <View style={styles.rowHead}>
          {mark !== undefined ? <Icon name={mark ? 'check' : 'close'} size={18} color={mark ? colors.primary : colors.danger} /> : null}
          <MoveText text={ruleLine(item.board)} style={styles.rowRule} />
        </View>
        {showWhen && r.when ? <Text style={styles.rowWhen}>{r.when === 'else' ? 'in the other variants' : r.when}</Text> : null}
        {r.why ? <Text style={styles.rowWhy} numberOfLines={4}>{r.why}</Text> : null}
      </View>
    </View>
  );
}

export function LevelSummaryStudy({
  card,
  yourColor,
  boardStyle,
  onResult,
  onScrollTop
}: {
  card: Card;
  yourColor: 'w' | 'b';
  boardStyle: number;
  onResult: (correct: boolean) => void;
  onScrollTop?: () => void;
}) {
  const flipped = yourColor === 'b';
  const [items, setItems] = useState<Item[] | null>(null);
  const [phase, setPhase] = useState<'overview' | 'test' | 'result'>('overview');
  const [queue, setQueue] = useState<number[]>([]);
  const [pos, setPos] = useState(0);
  // Right first time, per item (the first test only); the latest try per item.
  const [first, setFirst] = useState<Record<number, boolean>>({});
  const [latest, setLatest] = useState<Record<number, boolean>>({});
  const [round, setRound] = useState(1);

  useEffect(() => {
    let alive = true;
    void levelItems(card).then((xs) => alive && setItems(xs));
    return () => {
      alive = false;
    };
  }, [card]);

  // The groups of the overview: one per card (a C reaction: its branches together).
  const groups = useMemo(() => {
    const out: { name: string; idx: number[] }[] = [];
    (items ?? []).forEach((it, i) => {
      const g = out[out.length - 1];
      if (g && g.name === it.cardName) g.idx.push(i);
      else out.push({ name: it.cardName, idx: [i] });
    });
    return out;
  }, [items]);

  if (!items) return <View style={{ minHeight: 260 }} />;
  if (items.length === 0) {
    return (
      <View style={styles.wrap}>
        <Text style={styles.lead}>This level has no reactions to sum up yet.</Text>
        <Pressable onPress={() => onResult(true)} style={styles.primaryBtn}>
          <Text style={styles.primaryText}>Continue</Text>
        </Pressable>
      </View>
    );
  }

  const levelNo = card.summaryOf ? levelKey(card.summaryOf) : '';
  const startTest = (idx: number[]) => {
    setQueue(shuffle(idx));
    setPos(0);
    setPhase('test');
    onScrollTop?.();
  };

  if (phase === 'overview') {
    return (
      <View style={styles.wrap}>
        <Text style={styles.lead}>{`Everything of level ${levelNo} on one screen. Then one test of all ${items.length}, mixed.`}</Text>
        {/* The main action on top, like Continue everywhere (Jonas, 2027-01-02). */}
        <Pressable onPress={() => startTest(items.map((_, i) => i))} style={styles.primaryBtn} accessibilityRole="button">
          <Icon name="play" size={18} color={colors.onPrimary} />
          <Text style={styles.primaryText}>{`Start the test (${items.length})`}</Text>
        </Pressable>
        <Text style={styles.legend}>Yellow: their move · red: what it threatens · green: your move</Text>
        {groups.map((g) =>
          g.idx.length > 1 ? (
            <View key={g.name} style={styles.group}>
              <Text style={styles.groupTitle}>{`${g.name.replace(/^Reaction:\s*/, '')}: depends on the position`}</Text>
              {g.idx.map((i) => (
                <Row key={i} item={items[i]} flipped={flipped} boardStyle={boardStyle} yourColor={yourColor} />
              ))}
            </View>
          ) : (
            <Row key={g.name} item={items[g.idx[0]]} flipped={flipped} boardStyle={boardStyle} yourColor={yourColor} />
          )
        )}
      </View>
    );
  }

  if (phase === 'test') {
    const i = queue[pos];
    const it = items[i];
    const testCard: Card = { ...card, mode: 'plan', boards: [{ ...it.board, order: 0 }] };
    return (
      <View>
        <View style={styles.qRow}>
          <Text style={styles.qLabel}>{`${round > 1 ? 'Again · ' : ''}Question ${pos + 1} of ${queue.length}`}</Text>
          <View style={styles.qTrack}>
            <View style={[styles.qFill, { width: `${((pos + 1) / queue.length) * 100}%` }]} />
          </View>
        </View>
        <PlanStudy
          key={`${round}-${pos}`}
          card={testCard}
          yourColor={yourColor}
          boardStyle={boardStyle}
          onResult={(correct) => {
            if (round === 1) setFirst((f) => ({ ...f, [i]: correct }));
            setLatest((l) => ({ ...l, [i]: correct }));
            if (pos + 1 < queue.length) {
              setPos(pos + 1);
              onScrollTop?.();
            } else {
              setPhase('result');
              onScrollTop?.();
            }
          }}
          onScrollTop={onScrollTop}
        />
      </View>
    );
  }

  // The result: per question right or wrong; the ones missed in the last try can be done again.
  const missed = items.map((_, idx) => idx).filter((idx) => latest[idx] === false);
  const rightFirst = items.filter((_, idx) => first[idx]).length;
  return (
    <View style={styles.wrap}>
      <Text style={styles.score}>{`${rightFirst} of ${items.length} right the first time`}</Text>
      {missed.length > 0 ? (
        <Pressable
          onPress={() => {
            setRound((r) => r + 1);
            startTest(missed);
          }}
          style={styles.goldBtn}
          accessibilityRole="button"
        >
          <Text style={styles.goldText}>{`Again: the ${missed.length === 1 ? '1' : missed.length} you missed`}</Text>
        </Pressable>
      ) : null}
      <Pressable onPress={() => onResult(rightFirst === items.length)} style={missed.length ? styles.secondaryBtn : styles.primaryBtn} accessibilityRole="button">
        <Text style={missed.length ? styles.secondaryText : styles.primaryText}>Continue</Text>
      </Pressable>
      {items.map((it, idx) => (
        <Row key={idx} item={it} flipped={flipped} boardStyle={boardStyle} yourColor={yourColor} mark={latest[idx] !== false} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  lead: { color: colors.textSecondary, ...type.body },
  legend: { color: colors.textSecondary, ...type.caption, marginTop: spacing.xs },
  primaryBtn: { flexDirection: 'row', gap: 8, minHeight: touchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: colors.primary, paddingHorizontal: 20 },
  primaryText: { color: colors.onPrimary, ...type.bodyStrong },
  goldBtn: { minHeight: touchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: colors.gold, paddingHorizontal: 20 },
  goldText: { color: colors.onGold, ...type.bodyStrong },
  secondaryBtn: { minHeight: touchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: colors.control, paddingHorizontal: 20 },
  secondaryText: { color: colors.textPrimary, ...type.bodyStrong },
  row: { flexDirection: 'row', gap: 12, padding: 10, borderRadius: radius.md, backgroundColor: colors.surface },
  rowText: { flex: 1, gap: 2 },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowRule: { color: colors.textPrimary, ...type.h2 },
  rowWhen: { color: variationColor, ...type.caption },
  rowWhy: { color: colors.textSecondary, ...type.caption },
  mini: { borderRadius: 4, overflow: 'hidden' },
  group: { gap: spacing.sm, paddingLeft: 10, borderLeftWidth: 3, borderLeftColor: variationColor },
  groupTitle: { color: variationColor, ...type.label },
  score: { color: colors.textPrimary, ...type.h1, textAlign: 'center', marginVertical: spacing.sm },
  qRow: { gap: 6, marginBottom: spacing.sm },
  qLabel: { color: colors.gold, ...type.label },
  qTrack: { height: 4, borderRadius: 2, backgroundColor: colors.control, overflow: 'hidden' },
  qFill: { height: 4, backgroundColor: colors.gold }
});
