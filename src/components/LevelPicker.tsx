import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from './AppText';
import { ToggleRow } from './ToggleRow';
import { colors, radius, touchTarget, type } from '../theme';
import { CARD_LEVELS, levelExplained, levelNumber, levelTitle } from '../levels';
import type { CardLevel, LevelChoice } from '../types';

// "Learn up to level 1 2 3 4" and a Skip switch per level (src/levels.ts).
// Used in Settings (the global choice) and on the Cards screen (one opening).
export function LevelPicker({ choice, onChange }: { choice: LevelChoice; onChange: (next: LevelChoice) => void }) {
  const toggleSkip = (l: CardLevel) =>
    onChange({ ...choice, skip: choice.skip.includes(l) ? choice.skip.filter((x) => x !== l) : [...choice.skip, l] });
  return (
    <View>
      <Text style={styles.label}>Learn up to level</Text>
      <View style={styles.segments} accessibilityRole="radiogroup">
        {([1, 2, 3, 4] as const).map((n) => {
          const on = choice.upTo === n;
          return (
            <Pressable
              key={n}
              onPress={() => onChange({ ...choice, upTo: n })}
              style={[styles.segment, on && styles.segmentOn]}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`Up to level ${n}`}
            >
              <Text style={[styles.segmentText, on && styles.segmentTextOn]}>{n}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.hint}>Level 3 has two parts, 3a and 3b. Cards without a level are always studied.</Text>
      {CARD_LEVELS.map((l) =>
        levelNumber(l) <= choice.upTo ? (
          <ToggleRow
            key={l}
            label={`Skip ${levelTitle(l)}`}
            value={choice.skip.includes(l)}
            onToggle={() => toggleSkip(l)}
            description={levelExplained(l)}
          />
        ) : (
          <View key={l} style={styles.aboveRow}>
            <Text style={styles.aboveLabel}>{levelTitle(l)}</Text>
            <Text style={styles.aboveText}>Not studied: above level {choice.upTo}.</Text>
          </View>
        )
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { color: colors.textPrimary, ...type.bodyStrong, marginBottom: 8 },
  segments: { flexDirection: 'row', gap: 6 },
  segment: {
    flex: 1,
    minHeight: touchTarget,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  segmentOn: { backgroundColor: colors.cream, borderColor: colors.cream },
  segmentText: { color: colors.textSecondary, ...type.bodyStrong },
  segmentTextOn: { color: colors.onCream },
  hint: { color: colors.textSecondary, ...type.caption, marginTop: 8, marginBottom: 4 },
  aboveRow: { minHeight: 56, paddingVertical: 10, justifyContent: 'center' },
  aboveLabel: { color: colors.textTertiary, ...type.bodyStrong },
  aboveText: { color: colors.textTertiary, ...type.caption, marginTop: 2 }
});
