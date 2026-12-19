import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, TextInput, Pressable, StyleSheet, useWindowDimensions } from 'react-native';
import { Text } from '../components/AppText';
import {
  deleteCard,
  getCards,
  getOpening,
  getRepertoire,
  renameCard,
  reorderCards,
  renameOpening,
  restoreCard,
  setOpeningSummary
} from '../storage';
import { promptDialog, showSnackbar } from '../overlay';
import type { Card, GroupId, Opening, PieceCode, Repertoire } from '../types';
import { Screen, TopBar, Breadcrumb, BigButton, IconTile, PieceBadge, RowMenu, type RowAction } from '../components/Common';
import { Icon, type IconName } from '../components/Icons';
import { colors, modeColors, radius, spacing, touchTarget, type } from '../theme';
import { openCardEditor, openNewCardEditor } from './CardEditorOverlay';
import { openOpeningSummaryDialog } from './OpeningSummaryOverlay';
import { MoveText } from '../components/MoveText';
import { summaryPreviewText } from '../components/SummaryText';
import { askStudyOptions, startStudySession } from './StudySessionOverlay';
import { useTutorial } from '../tutorial';
import { isPlanLike } from '../chess';
import { Reorderable } from '../components/Reorderable';
import { CARD_LEVELS, cleanLevelChoice, DEFAULT_LEVELS, effectiveLevels, levelChoiceLabel, levelIncluded, levelState, levelTitle, openingHasLevels } from '../levels';
import { openOpeningLevels } from './OpeningLevelsOverlay';
import type { CardLevel, LevelChoice } from '../types';
import { cardProgress, nextCardId, PROGRESS_LABEL, type CardProgress } from '../cardProgress';

function cardPreviewText(card: Card): string {
  const firstBoard = [...card.boards].sort((a, b) => a.order - b.order)[0];
  // Plan's single description lives on the back (see descriptionFace in
  // CardEditorOverlay) — everything else uses the front.
  const face = isPlanLike(card.mode) ? firstBoard?.back : firstBoard?.front;
  const t = face?.text.trim();
  if (t) return t.split('\n')[0].slice(0, 60);
  return '(board only)';
}

const MODE_ICONS: Record<Card['mode'], IconName> = {
  summary: 'summary',
  reactions: 'reactions',
  plan: 'plan',
  others: 'copy'
};

const MODE_LABELS: Record<Card['mode'], string> = {
  summary: 'Summary',
  reactions: 'Reactions',
  plan: 'Plan',
  others: 'Front & back'
};

function cardSubtitle(card: Card): string {
  const n = card.boards.length;
  return `${MODE_LABELS[card.mode]} · ${n} board${n === 1 ? '' : 's'}`;
}

// Same "⋮" treatment as the opening/repertoire rows: icon actions
// slide out on the same line, and "Rename" edits the name in place.
function CardRow({
  card,
  prefix,
  note,
  isNext,
  onOpen,
  onRename,
  onDelete
}: {
  card: Card;
  // The card to study next (src/cardProgress.ts): gold outline and "Next".
  isNext?: boolean;
  // Why it isn't studied ("Skipped", "Above your level"); the row is dimmed.
  note?: string;
  // Shown before the name: the card's number, or "Summary" for the summary.
  prefix: string;
  onOpen: () => void;
  onRename: (newName: string) => void;
  onDelete: () => void;
}) {
  const inputRef = useRef<TextInput>(null);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(card.name);
  // The renamed name stays on screen until the list reloads with it, so the
  // old name doesn't flash back in between.
  const [pendingName, setPendingName] = useState<string | null>(null);
  useEffect(() => setPendingName(null), [card.name]);
  const shownName = pendingName ?? card.name;
  const label = shownName || cardPreviewText(card);
  // "Summary · Summary" says it twice: a Summary card named Summary is just
  // "Summary", one named "Summary: Mieses Variation" "Summary · Mieses Variation".
  const summaryRest = prefix === 'Summary ·' ? shownName.trim().replace(/^summary\s*(:\s*|$)/i, '') : null;
  const title = summaryRest === null ? `${prefix} ${label}` : summaryRest ? `${prefix} ${summaryRest}` : 'Summary';
  const mode = modeColors[card.mode] ?? modeColors.others;
  const modeIcon = <IconTile name={MODE_ICONS[card.mode]} color={mode.fg} background={mode.bg} size={44} />;

  useEffect(() => {
    if (!editing) return;
    const t = setTimeout(() => inputRef.current?.focus(), 50);
    return () => clearTimeout(t);
  }, [editing]);

  function startEdit() {
    setValue(shownName);
    setEditing(true);
  }

  function commitEdit() {
    setEditing(false);
    const trimmed = value.trim();
    if (trimmed && trimmed !== shownName) {
      setPendingName(trimmed);
      onRename(trimmed);
    }
  }

  const actions: RowAction[] = [
    { key: 'rename', icon: 'edit', label: 'Rename', onPress: startEdit },
    { key: 'delete', icon: 'trash', label: 'Delete', onPress: onDelete }
  ];

  const subtitle = note ? `${cardSubtitle(card)} · ${note}` : cardSubtitle(card);

  return (
    <View style={[styles.row, note ? styles.rowDim : null, isNext && !note ? styles.rowNext : null]}>
      {editing ? (
        <View style={styles.main}>
          {modeIcon}
          <View style={styles.mainCol}>
            <TextInput
              ref={inputRef}
              style={[styles.mainText, styles.mainInput]}
              value={value}
              onChangeText={setValue}
              onSubmitEditing={commitEdit}
              onBlur={commitEdit}
              returnKeyType="done"
            />
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          </View>
        </View>
      ) : (
        <Pressable onPress={onOpen} style={({ pressed }) => [styles.main, pressed && { opacity: 0.75 }]} accessibilityRole="button">
          {modeIcon}
          <View style={styles.mainCol}>
            <MoveText text={title} style={styles.mainText} numberOfLines={1} />
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          </View>
        </Pressable>
      )}
      {note || editing ? null : isNext ? (
        <View style={styles.nextLabel}>
          <Text style={styles.nextLabelText}>Next</Text>
        </View>
      ) : (
        <ProgressPill progress={cardProgress(card)} />
      )}
      <RowMenu actions={actions} />
    </View>
  );
}

const PROGRESS_COLORS: Record<CardProgress, { fg: string; bg: string }> = {
  known: { fg: colors.primaryText, bg: 'rgba(47,184,106,0.16)' },
  shaky: { fg: colors.gold, bg: colors.goldSubtle },
  new: { fg: colors.textSecondary, bg: colors.control }
};

// Known / Shaky / New: how the card went the last time you studied it.
function ProgressPill({ progress }: { progress: CardProgress }) {
  const c = PROGRESS_COLORS[progress];
  return (
    <View style={[styles.pill, { backgroundColor: c.bg }]}>
      <Text style={[styles.pillText, { color: c.fg }]}>{PROGRESS_LABEL[progress]}</Text>
    </View>
  );
}

// One segment per card of a level, in its colour (grey when not studied).
function LevelBar({ cards, dim }: { cards: Card[]; dim: boolean }) {
  return (
    <View style={styles.levelBar}>
      {cards.map((c) => {
        const p = cardProgress(c);
        return <View key={c.id} style={[styles.levelBarSeg, { backgroundColor: dim || p === 'new' ? colors.control : PROGRESS_COLORS[p].fg }]} />;
      })}
    </View>
  );
}

export function CardsScreen({
  openingId,
  onBack,
  onGoHome,
  onOpenGroup,
  onOpenRepertoire
}: {
  openingId: string;
  onBack: () => void;
  onGoHome: () => void;
  onOpenGroup: (group: GroupId) => void;
  onOpenRepertoire: (repertoireId: string) => void;
}) {
  const [opening, setOpening] = useState<Opening | null>(null);
  const [rep, setRep] = useState<Repertoire | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [levels, setLevels] = useState<LevelChoice>(DEFAULT_LEVELS);
  const [ownLevels, setOwnLevels] = useState(false);
  const tutorial = useTutorial();
  const { width } = useWindowDimensions();
  const emptyPieceSize = Math.min(width * 0.3, 112);

  const load = useCallback(async () => {
    const o = await getOpening(openingId);
    if (!o) {
      onBack();
      return;
    }
    setOpening(o);
    setLevels(await effectiveLevels(o));
    setOwnLevels(!!cleanLevelChoice(o.levels));
    const r = await getRepertoire(o.repertoireId);
    if (!r) {
      onBack();
      return;
    }
    setRep(r);
    const cs = await getCards(openingId);
    setCards(cs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openingId]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleRenameOpening(name: string) {
    if (!opening) return;
    await renameOpening(opening.id, name);
    load();
  }

  async function handleEditSummary() {
    if (!opening) return;
    const result = await openOpeningSummaryDialog(opening.summary);
    if (!result) return;
    await setOpeningSummary(opening.id, result.summary);
    load();
  }

  async function handleLevels() {
    if (!opening) return;
    if (await openOpeningLevels(opening)) load();
  }

  async function handleStudy() {
    if (cards.length === 0) return;
    const options = await askStudyOptions();
    if (!options) return;
    await startStudySession([openingId], { shuffleOpenings: false, ...options });
    load();
  }

  // No confirmation: deleting a card is undone from the message that follows.
  function offerUndo(card: Card) {
    showSnackbar({
      message: `Deleted "${card.name || 'card'}"`,
      actionLabel: 'Undo',
      onAction: async () => {
        const restored = await restoreCard(card);
        if (!restored) showSnackbar({ message: "Can't undo: the opening is gone too." });
        load();
      }
    });
  }

  async function handleAddCard() {
    // While the tutorial is on this button, the name comes pre-filled.
    const prefill = tutorial.step?.target === 'cards.add' ? tutorial.step.promptPrefill : undefined;
    tutorial.event('addPressed');
    const name = await promptDialog('New card', prefill ?? '', 'e.g. Italian — main line');
    if (!name) return;
    // The card isn't created yet — openNewCardEditor shows the type picker
    // first and only calls addCard once one is actually chosen.
    const result = await openNewCardEditor(openingId, name);
    if (result.deletedCard) offerUndo(result.deletedCard);
    load();
  }

  async function handleOpenCard(card: Card) {
    const result = await openCardEditor(card.id);
    if (result.deletedCard) offerUndo(result.deletedCard);
    if (result.changed) load();
  }

  async function handleRenameCard(card: Card, name: string) {
    await renameCard(card.id, name);
    load();
  }

  async function handleDeleteCard(card: Card) {
    await deleteCard(card.id);
    load();
    offerUndo(card);
  }

  if (!opening || !rep) return <Screen>{null}</Screen>;

  const cardPiece: PieceCode = rep.group === 'white' ? 'wN' : 'bN';
  const summaryCard = cards.find((c) => c.mode === 'summary');
  const otherCards = cards.filter((c) => c.mode !== 'summary');
  const withLevels = openingHasLevels(cards);
  const nextId = nextCardId(cards, levels);
  const studied = cards.filter((c) => levelIncluded(c.level, levels));
  const knownCount = studied.filter((c) => cardProgress(c) === 'known').length;

  // One list per level (and one for the cards without a level), each with
  // its own pinned Summary and drag-to-reorder; cards outside the levels you
  // study are dimmed with the reason.
  const levelGroups: { level: CardLevel | undefined; cards: Card[] }[] = withLevels
    ? [...CARD_LEVELS, undefined]
        .map((level) => ({ level, cards: cards.filter((c) => c.level === level) }))
        .filter((g) => g.cards.length > 0)
    : [];
  const renderGroup = (group: { level: CardLevel | undefined; cards: Card[] }) => {
    const state = levelState(group.level, levels);
    const note = state === 'skipped' ? 'Skipped' : state === 'above' ? 'Above your level' : undefined;
    const pinned = group.cards.find((c) => c.mode === 'summary');
    const rest = group.cards.filter((c) => c.mode !== 'summary');
    return (
      <View key={group.level ?? 'none'} style={styles.levelGroup}>
        <View style={styles.levelHead}>
          <Text style={[styles.levelTitle, note ? styles.levelTitleDim : null]}>{group.level ? levelTitle(group.level) : 'No level'}</Text>
          <Text style={styles.levelNote}>{note ?? `${group.cards.filter((c) => cardProgress(c) === 'known').length}/${group.cards.length} known`}</Text>
        </View>
        <LevelBar cards={[...(pinned ? [pinned] : []), ...rest]} dim={!!note} />
        {pinned && (
          <CardRow
            card={pinned}
            prefix="Summary ·"
            note={note}
            isNext={pinned.id === nextId}
            onOpen={() => handleOpenCard(pinned)}
            onRename={(name) => handleRenameCard(pinned, name)}
            onDelete={() => handleDeleteCard(pinned)}
          />
        )}
        <Reorderable
          items={rest}
          keyOf={(c) => c.id}
          onReorder={async (ids) => {
            await reorderCards(openingId, ids);
            load();
          }}
          renderItem={(card, idx, guard) => (
            <CardRow
              card={card}
              prefix={`${idx + 1}.`}
              note={note}
              isNext={card.id === nextId}
              onOpen={guard(() => handleOpenCard(card))}
              onRename={(name) => handleRenameCard(card, name)}
              onDelete={() => handleDeleteCard(card)}
            />
          )}
        />
      </View>
    );
  };

  return (
    <Screen surface="cards">
      <Breadcrumb
        segments={[
          { label: 'Home', onPress: onGoHome },
          { label: rep.group === 'white' ? 'White' : 'Black', onPress: () => onOpenGroup(rep.group) },
          { label: rep.name, onPress: () => onOpenRepertoire(rep.id) },
          { label: opening.name }
        ]}
        piece={cardPiece}
      />
      <TopBar title={opening.name} onBack={onBack} onRename={handleRenameOpening} backTargetId="cards.back" />

      {opening.summary ? (
        <Pressable onPress={handleEditSummary} style={({ pressed }) => [styles.summaryBox, pressed && { backgroundColor: colors.surfaceHigh }]} accessibilityRole="button">
          <View style={styles.summaryHead}>
            <Text style={styles.summaryLabel}>Opening summary</Text>
            <Icon name="edit" size={16} color={colors.textTertiary} />
          </View>
          <MoveText markers text={summaryPreviewText(opening.summary)} style={styles.summaryText} numberOfLines={3} />
        </Pressable>
      ) : (
        <Pressable onPress={handleEditSummary} style={({ pressed }) => [styles.summaryAdd, pressed && { backgroundColor: colors.surface }]} accessibilityRole="button">
          <Icon name="add" size={18} color={colors.textSecondary} />
          <Text style={styles.summaryAddText}>Add an opening summary (optional)</Text>
        </Pressable>
      )}

      <BigButton title="+ Add card" onPress={handleAddCard} targetId="cards.add" variant="secondary" />
      <View style={{ height: spacing.lg }} />

      {cards.length === 0 ? (
        <View style={emptyStyles.wrap}>
          <PieceBadge code={cardPiece} size={emptyPieceSize} />
          <Text style={emptyStyles.title}>No cards yet</Text>
          <Text style={emptyStyles.text}>Tap Add card to make the first one: a Plan, a Reactions line or a Summary.</Text>
        </View>
      ) : withLevels ? (
        <>
          <Pressable onPress={handleLevels} style={({ pressed }) => [styles.levelsBtn, pressed && { backgroundColor: colors.surfaceHigh }]} accessibilityRole="button">
            <Icon name="layers" size={20} color={colors.textSecondary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.levelsBtnTitle}>Levels · {levelChoiceLabel(levels)}</Text>
              <Text style={styles.levelsBtnText}>{knownCount} of {studied.length} cards known · {ownLevels ? 'only this opening' : 'global setting'}</Text>
            </View>
            <Icon name="chevronRight" size={18} color={colors.textTertiary} />
          </Pressable>
          {levelGroups.map(renderGroup)}
          <View style={{ flex: 1, minHeight: 24 }} />
        </>
      ) : (
        <>
          {/* The Summary card is pinned on top and never dragged (see getCards). */}
          {summaryCard && (
            <CardRow
              card={summaryCard}
              prefix="Summary ·"
              isNext={summaryCard.id === nextId}
              onOpen={() => handleOpenCard(summaryCard)}
              onRename={(name) => handleRenameCard(summaryCard, name)}
              onDelete={() => handleDeleteCard(summaryCard)}
            />
          )}
          {/* Hold a card, then drag it to reorder; the numbers follow the
              new order (see Reorderable.tsx). */}
          <Reorderable
            items={otherCards}
            keyOf={(c) => c.id}
            onReorder={async (ids) => {
              setCards((prev) => [...prev.filter((c) => c.mode === 'summary'), ...ids.map((id) => prev.find((c) => c.id === id)!)]);
              await reorderCards(openingId, ids);
              load();
            }}
            renderItem={(card, idx, guard) => (
              <CardRow
                card={card}
                prefix={`${idx + 1}.`}
                isNext={card.id === nextId}
                onOpen={guard(() => handleOpenCard(card))}
                onRename={(name) => handleRenameCard(card, name)}
                onDelete={() => handleDeleteCard(card)}
              />
            )}
          />

          {/* Pushes the Study CTA to the bottom of the screen, matching the
              repertoire/openings screens' layout. */}
          <View style={{ flex: 1, minHeight: 24 }} />
        </>
      )}

      {cards.length > 0 && <BigButton title="▶ Study this opening" onPress={handleStudy} targetId="cards.study" />}
    </Screen>
  );
}

const emptyStyles = {
  wrap: { flex: 1, alignItems: 'center' as const, justifyContent: 'center' as const, paddingVertical: spacing.xxl, paddingHorizontal: spacing.lg },
  title: { color: colors.textPrimary, ...type.h2, textAlign: 'center' as const, marginTop: spacing.lg },
  text: { color: colors.textSecondary, ...type.body, textAlign: 'center' as const, marginTop: spacing.xs }
};

const styles = StyleSheet.create({
  row: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: spacing.xs
  },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, paddingLeft: spacing.md, minHeight: 68 },
  rowDim: { opacity: 0.55 },
  rowNext: { borderColor: colors.gold, borderWidth: 2 },
  pill: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, marginLeft: spacing.xs },
  pillText: { ...type.caption, fontWeight: '600' },
  nextLabel: { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2, marginLeft: spacing.xs, backgroundColor: colors.gold },
  nextLabelText: { ...type.caption, fontWeight: '700', color: colors.onCream },
  levelBar: { flexDirection: 'row', gap: 2, height: 6, borderRadius: 3, overflow: 'hidden', marginBottom: spacing.sm, marginHorizontal: 2 },
  levelBarSeg: { flex: 1, height: '100%' },
  levelsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 60,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginBottom: spacing.lg
  },
  levelsBtnTitle: { color: colors.textPrimary, ...type.bodyStrong },
  levelsBtnText: { color: colors.textSecondary, ...type.caption, marginTop: 2 },
  levelGroup: { marginBottom: spacing.md },
  levelHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: spacing.xs, paddingHorizontal: 2 },
  levelTitle: { color: colors.textSecondary, ...type.micro },
  levelTitleDim: { color: colors.textTertiary },
  levelNote: { color: colors.textTertiary, ...type.caption },
  mainCol: { flex: 1, minWidth: 0 },
  mainText: { color: colors.textPrimary, ...type.bodyStrong },
  subtitle: { color: colors.textSecondary, ...type.caption, marginTop: 3 },
  mainInput: { padding: 0, borderBottomWidth: 1, borderBottomColor: colors.primary },
  menuBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  summaryBox: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: 6,
    marginBottom: spacing.xs
  },
  summaryHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  summaryLabel: { color: colors.textTertiary, ...type.micro },
  summaryText: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  summaryAdd: {
    minHeight: touchTarget,
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
    marginBottom: spacing.xs
  },
  summaryAddText: { color: colors.textSecondary, ...type.label }
});
