// Level 2 "Naspelen vanaf de splitsing" (Jonas, 2026-12-25): a variation
// played from where it splits off, compared with the most played one
// (ReactionBoard.compare). CompareMoves lists the moves on the board so far:
// your moves that are the same in the most played variation grey (they play
// themselves), the ones that differ green. CompareCard shows, after your
// latest move that differs, where that piece goes in the most played
// variation (a small board of that position with the move as an arrow) and
// why it goes elsewhere here.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from './AppText';
import { ChessBoardView } from './ChessBoard';
import { fromFen } from '../chess';
import { theName } from '../levelCards';
import { colors, radius, type } from '../theme';
import type { BoardCompare, MoveNode } from '../types';

const MINI = 112;

const isYours = (n: MoveNode, yourColor: 'w' | 'b') => (n.turnAfter === 'w' ? 'b' : 'w') === yourColor;

function label(ply: number, startPly: number, san: string): string {
  const abs = startPly + ply;
  return abs % 2 === 0 ? `${Math.floor(abs / 2) + 1}.${san}` : `${Math.floor(abs / 2) + 1}...${san}`;
}

export function CompareMoves({
  path,
  startPly,
  yourColor,
  compare,
  mainNodes
}: {
  path: MoveNode[];
  firstIsWhite: boolean;
  startPly: number;
  yourColor: 'w' | 'b';
  compare: BoardCompare;
  mainNodes: MoveNode[];
}) {
  if (path.length === 0) return null;
  return (
    <View style={styles.moves} accessibilityLabel="Moves so far">
      <Text style={styles.movesText}>
        {path.map((n, j) => {
          const entry = mainNodes[j]?.id === n.id ? compare.moves.find((m) => m.ply === j) : undefined;
          const mine = isYours(n, yourColor);
          const style = !mine ? styles.opp : entry?.same ? styles.same : styles.differs;
          // A move number before White's moves, and before the first move.
          const text = j === 0 || (startPly + j) % 2 === 0 ? label(j, startPly, n.san) : n.san;
          return (
            <Text key={n.id} style={style}>
              {text}
              {j < path.length - 1 ? '  ' : ''}
            </Text>
          );
        })}
      </Text>
      <Text style={styles.legend}>
        <Text style={styles.same}>grey</Text>
        {`: the same as in ${theName(compare.main)}, plays itself. `}
        <Text style={styles.differs}>green</Text>
        {': yours to find.'}
      </Text>
    </View>
  );
}

export function CompareCard({
  compare,
  path,
  mainNodes,
  yourColor,
  boardStyle
}: {
  compare: BoardCompare;
  path: MoveNode[];
  mainNodes: MoveNode[];
  yourColor: 'w' | 'b';
  boardStyle: number;
}) {
  // Your latest move on the board that differs from the most played variation.
  let found: { j: number; node: MoveNode; entry: BoardCompare['moves'][number] } | null = null;
  for (let j = path.length - 1; j >= 0; j--) {
    const n = path[j];
    if (mainNodes[j]?.id !== n.id || !isYours(n, yourColor)) continue;
    const entry = compare.moves.find((m) => m.ply === j);
    if (entry && !entry.same) {
      found = { j, node: n, entry };
      break;
    }
  }
  if (!found) return null;
  const { node, entry } = found;
  const mm = entry.mainMove;
  const pos = mm ? fromFen(mm.fen) : null;
  return (
    <View style={styles.card}>
      {mm && pos ? (
        <ChessBoardView
          board={{ pieces: pos.pieces, style: boardStyle, arrows: [{ from: mm.from, to: mm.to, color: 'green' }], circles: [] }}
          size={MINI}
          flipped={yourColor === 'b'}
        />
      ) : null}
      <View style={styles.cardText}>
        <Text style={styles.cardLabel}>{`In ${theName(compare.main)}`}</Text>
        <Text style={styles.cardTitle}>{mm ? mm.label : entry.stays ? 'That piece doesn\'t move in its line' : 'No further move of that piece in its line'}</Text>
        <Text style={styles.cardWhy}>{`Here ${node.san}${entry.why ? `: ${entry.why}` : ''}.`}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  moves: { alignSelf: 'stretch', marginTop: 10, gap: 4 },
  movesText: { ...type.caption, color: colors.textSecondary, lineHeight: 22 },
  opp: { color: colors.textSecondary },
  same: { color: colors.textTertiary },
  differs: { color: colors.primaryText, fontWeight: '700' },
  legend: { fontSize: 12, lineHeight: 16, color: colors.textTertiary },
  card: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 12,
    padding: 8,
    borderRadius: radius.md,
    backgroundColor: colors.surface
  },
  cardText: { flex: 1, minWidth: 0, gap: 3 },
  cardLabel: { ...type.caption, color: colors.primaryText },
  cardTitle: { ...type.bodyStrong, color: colors.textPrimary },
  cardWhy: { ...type.caption, color: colors.textSecondary }
});
