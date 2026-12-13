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
  onOpen,
  onRename,
  onDelete
}: {
  card: Card;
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
  // "Summary · Summary" says it twice: a Summary card named Summary is just "Summary".
  const title = prefix === 'Summary ·' && (!shownName || shownName.trim().toLowerCase() === 'summary') ? 'Summary' : `${prefix} ${label}`;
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

  return (
    <View style={styles.row}>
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
              {cardSubtitle(card)}
            </Text>
          </View>
        </View>
      ) : (
        <Pressable onPress={onOpen} style={({ pressed }) => [styles.main, pressed && { opacity: 0.75 }]} accessibilityRole="button">
          {modeIcon}
          <View style={styles.mainCol}>
            <MoveText text={title} style={styles.mainText} numberOfLines={1} />
            <Text style={styles.subtitle} numberOfLines={1}>
              {cardSubtitle(card)}
            </Text>
          </View>
        </Pressable>
      )}
      <RowMenu actions={actions} />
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
      ) : (
        <>
          {/* The Summary card is pinned on top and never dragged (see getCards). */}
          {summaryCard && (
            <CardRow
              card={summaryCard}
              prefix="Summary ·"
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
