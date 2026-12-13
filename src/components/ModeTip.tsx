import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from './AppText';
import { Icon } from './Icons';
import type { CardMode } from '../types';
import { colors, radius } from '../theme';

// The step-by-step "how does this mode work" text, shared by the card editor
// (always shown) and the board editor (closable) so the two can't drift.
export const MODE_TIPS: Record<CardMode, string> = {
  reactions:
    '1) Set up your starting position.\n2) Press "Play" and play out the moves you want to study (you can practice multiple variations by going back to a move and playing a different move; where the line branches, numbered arrows show the options: tap one or play that move to follow it).\n3) While studying, the opponent\'s moves will be played automatically and you have to find the move you recorded.',
  summary:
    '1) Set up a position that sums up the opening.\n2) Draw the arrows of the main plans. In an arrow\'s notes, "Link to card" links it to a card of this opening.\n3) While studying, the Summary comes first with every arrow already drawn: tap the link badge to look at the linked card, the orange badge for the notes.',
  plan:
    '1) Set up your position.\n2) Draw arrows which is the general plan in the position.\n3) While studying, you will find the exact position but without arrows which you will have to draw yourself.',
  others:
    '1) Set up your position on the front side.\n2) Flip to back and make some moves and/or draw arrows.\n3) While studying, you will see the front side. Once you tap the card, it will flip to the back and you mark whether you were correct or not.'
};

// Pass `onClose` to get the ✕ that hides it; without it the tip is
// permanent (the card editor's).
export function ModeTip({ mode, onClose }: { mode: CardMode; onClose?: () => void }) {
  return (
    <View style={styles.tip}>
      <Icon name="info" size={18} color={colors.primaryText} />
      <Text style={styles.text}>{MODE_TIPS[mode]}</Text>
      {onClose && (
        <Pressable onPress={onClose} hitSlop={12} style={styles.close} accessibilityRole="button" accessibilityLabel="Hide this tip">
          <Icon name="close" size={18} color={colors.textSecondary} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tip: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: colors.surfaceHigh,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: 12,
    paddingHorizontal: 12,
    marginBottom: 12
  },
  text: { color: colors.textSecondary, fontSize: 13.5, flex: 1, lineHeight: 19 },
  close: { paddingTop: 1 }
});
