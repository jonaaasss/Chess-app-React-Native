import React, { useCallback, useState } from 'react';
import { View, Pressable, StyleSheet, Image } from 'react-native';
import { Text } from '../components/AppText';
import { useFocusEffect } from '@react-navigation/native';
import {
  getExampleRepertoireHidden,
  getGroupStats,
  getSetting,
  getShowFirstOpeningGuide,
  getUserDataSummary,
  setExampleRepertoireHidden,
  setSetting,
  setShowFirstOpeningGuide
} from '../storage';
import { useAccount } from '../account';
import type { GroupId, PieceCode } from '../types';
import { colors, radius, spacing, touchTarget, type } from '../theme';
import { IconTile, Screen, SectionLabel, SettingsCircleButton } from '../components/Common';
import { Icon, type IconName } from '../components/Icons';
import { PieceGlyph } from '../components/ChessBoard';
import { startGuideSession } from './StudySessionOverlay';
import { useTutorial, useTutorialTarget } from '../tutorial';

const BADGE_SIZE = 64;
const LOGO = require('../../assets/brand/logo-192.png');

const GROUPS: { id: GroupId; label: string; piece: PieceCode }[] = [
  { id: 'white', label: 'White', piece: 'wK' },
  { id: 'black', label: 'Black', piece: 'bK' }
];

export function HomeScreen({
  onOpenGroup,
  onOpenSettings
}: {
  onOpenGroup: (group: GroupId) => void;
  onOpenSettings: () => void;
}) {
  const tutorial = useTutorial();
  const { user, ready: accountReady } = useAccount();
  // A nudge to sign in and back up, once there's something worth backing up.
  const [ownCards, setOwnCards] = useState(0);
  const [reminderDismissed, setReminderDismissed] = useState(true);
  const whiteTileRef = useTutorialTarget('home.white');
  const [exampleHidden, setExampleHiddenState] = useState(false);
  const [showGuide, setShowGuide] = useState(true);
  const [stats, setStats] = useState<Record<GroupId, { repertoires: number; openings: number; cards: number }>>({
    white: { repertoires: 0, openings: 0, cards: 0 },
    black: { repertoires: 0, openings: 0, cards: 0 }
  });

  const load = useCallback(async () => {
    setExampleHiddenState(await getExampleRepertoireHidden());
    // Reloaded on focus too, so turning the button back on in Settings shows
    // it as soon as you return here.
    setShowGuide(await getShowFirstOpeningGuide());
    const white = await getGroupStats('white');
    const black = await getGroupStats('black');
    setStats({ white, black });
    setOwnCards((await getUserDataSummary()).cards);
    setReminderDismissed(await getSetting<boolean>('backupReminderDismissed', false));
  }, []);

  // The native stack keeps this screen mounted while a repertoire/opening/
  // card gets added deeper in the stack, so a mount-only load would leave
  // these counts stale after navigating back — reload on every focus.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  async function toggleExampleHidden() {
    const next = !exampleHidden;
    setExampleHiddenState(next);
    await setExampleRepertoireHidden(next);
    // The example counts toward each side's totals when shown, so the
    // tile subtitles need to reflect the new state right away.
    const white = await getGroupStats('white');
    const black = await getGroupStats('black');
    setStats({ white, black });
  }

  async function dismissReminder() {
    setReminderDismissed(true);
    await setSetting('backupReminderDismissed', true);
  }

  async function hideGuide() {
    setShowGuide(false);
    await setShowFirstOpeningGuide(false);
  }

  return (
    <Screen surface="home">
      <View style={styles.header}>
        <Image source={LOGO} style={styles.logo} accessibilityIgnoresInvertColors />
        <View style={{ flex: 1 }}>
          <Text style={styles.appName}>Chess Playbook</Text>
          <Text style={styles.appTagline}>Your openings as flashcards</Text>
        </View>
        <SettingsCircleButton onPress={onOpenSettings} />
      </View>

      <SectionLabel>Choose a side</SectionLabel>
      {GROUPS.map((g) => {
        const s = stats[g.id];
        const extra = [s.repertoires > 1 ? `${s.repertoires} repertoires` : '', exampleHidden ? '' : 'incl. example'].filter(Boolean).join(' · ');
        return (
          <Pressable
            key={g.id}
            ref={g.id === 'white' ? whiteTileRef : undefined}
            collapsable={false}
            accessibilityRole="button"
            accessibilityLabel={`${g.label}: ${s.openings} openings, ${s.cards} cards`}
            onPress={() => {
              tutorial.event('openGroup');
              onOpenGroup(g.id);
            }}
            style={({ pressed }) => [styles.tile, pressed && styles.tilePressed]}
          >
            <View style={styles.badge}>
              <PieceGlyph code={g.piece} cell={BADGE_SIZE * 0.92} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.tileTitle}>{g.label}</Text>
              <Text style={styles.tileSub}>
                {s.openings} opening{s.openings === 1 ? '' : 's'} · {s.cards} card{s.cards === 1 ? '' : 's'}
              </Text>
              {extra ? <Text style={styles.tileExtra}>{extra}</Text> : null}
            </View>
            <Icon name="chevronRight" size={26} color={colors.textSecondary} />
          </Pressable>
        );
      })}

      <Pressable onPress={toggleExampleHidden} style={({ pressed }) => [styles.textBtn, pressed && { opacity: 0.6 }]} accessibilityRole="button">
        <Icon name="eye" size={18} color={colors.textSecondary} />
        <Text style={styles.textBtnText}>{exampleHidden ? 'Show Example Repertoire' : 'Hide Example Repertoire'}</Text>
      </Pressable>

      {accountReady && !user && ownCards >= 3 && !reminderDismissed && (
        <View style={styles.reminder}>
          <View style={styles.reminderTop}>
            <IconTile name="cloud" color={colors.gold} background={colors.goldSubtle} />
            <Text style={styles.reminderText}>Your cards are only on this phone. Sign in to back them up.</Text>
          </View>
          <View style={styles.reminderActions}>
            <Pressable onPress={dismissReminder} style={({ pressed }) => [styles.reminderDismiss, pressed && { opacity: 0.6 }]}>
              <Text style={styles.reminderDismissText}>Not now</Text>
            </Pressable>
            <Pressable onPress={onOpenSettings} style={({ pressed }) => [styles.reminderBtn, pressed && { backgroundColor: colors.primaryPressed }]}>
              <Text style={styles.reminderBtnText}>Back up my cards</Text>
            </Pressable>
          </View>
        </View>
      )}

      {showGuide && (
        <>
          <SectionLabel>Getting started</SectionLabel>
          <View style={styles.guideCard}>
            <GuideRow icon="school" title="Study your first opening" sub="A guided run through two example cards" onPress={startGuideSession} />
            <View style={styles.divider} />
            <GuideRow icon="touch" title="Make your first card" sub="Step by step, from an empty opening" onPress={() => tutorial.start()} />
          </View>
          <Pressable onPress={hideGuide} style={({ pressed }) => [styles.textBtn, pressed && { opacity: 0.6 }]} accessibilityRole="button">
            <Text style={styles.textBtnText}>Hide these (Settings brings them back)</Text>
          </Pressable>
        </>
      )}
    </Screen>
  );
}

// One row of the Getting started card.
function GuideRow({ icon, title, sub, onPress }: { icon: IconName; title: string; sub: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.guideRow, pressed && { backgroundColor: colors.surfaceHigh }]}>
      <IconTile name={icon} color={colors.gold} background={colors.goldSubtle} />
      <View style={{ flex: 1 }}>
        <Text style={styles.guideTitle}>{title}</Text>
        <Text style={styles.guideSub}>{sub}</Text>
      </View>
      <Icon name="play" size={20} color={colors.gold} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.sm, marginTop: spacing.xs },
  logo: { width: 52, height: 52, borderRadius: radius.md },
  appName: { color: colors.textPrimary, ...type.h1 },
  appTagline: { color: colors.textSecondary, ...type.caption, marginTop: 1 },
  tile: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.lg,
    paddingLeft: spacing.lg,
    paddingRight: spacing.md,
    minHeight: 104,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    marginBottom: spacing.md
  },
  tilePressed: { backgroundColor: colors.surfaceHigh, transform: [{ scale: 0.99 }] },
  badge: {
    width: BADGE_SIZE,
    height: BADGE_SIZE,
    borderRadius: BADGE_SIZE / 2,
    backgroundColor: colors.pieceBadgeBg,
    alignItems: 'center',
    justifyContent: 'center'
  },
  tileTitle: { color: colors.textPrimary, ...type.h1 },
  tileSub: { color: colors.textSecondary, ...type.body, marginTop: 2 },
  tileExtra: { color: colors.textTertiary, ...type.caption, marginTop: 1 },
  reminder: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginTop: spacing.lg
  },
  reminderTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  reminderText: { flex: 1, color: colors.textPrimary, ...type.body },
  reminderActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.md },
  reminderBtn: {
    minHeight: touchTarget,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.xl,
    alignItems: 'center',
    justifyContent: 'center'
  },
  reminderBtnText: { color: colors.onPrimary, fontSize: 15, fontWeight: '600' },
  reminderDismiss: { minHeight: touchTarget, paddingHorizontal: spacing.lg, justifyContent: 'center' },
  reminderDismissText: { color: colors.textSecondary, fontSize: 15, fontWeight: '600' },
  guideCard: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  guideRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, paddingHorizontal: spacing.lg, minHeight: 72 },
  guideTitle: { color: colors.textPrimary, ...type.bodyStrong },
  guideSub: { color: colors.textSecondary, ...type.caption, marginTop: 1 },
  divider: { height: 1, backgroundColor: colors.border, marginLeft: 72 },
  textBtn: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center', justifyContent: 'center', minHeight: touchTarget, marginTop: spacing.xs },
  textBtnText: { color: colors.textSecondary, ...type.label }
});
