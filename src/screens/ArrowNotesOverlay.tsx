// The form behind a Plan arrow's "+"/note badge — a few optional, labelled
// fields instead of one free-text box (see types.ts's ArrowNotes). Save with
// everything empty removes the note; Cancel (and the back button) leave it
// untouched, same rules the old single text dialog had.
import React, { useState } from 'react';
import { View, TextInput, Pressable, ScrollView, StyleSheet } from 'react-native';
import { Text } from '../components/AppText';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { cleanArrowNotes } from '../arrowNotes';
import { confirmDialog, showOverlay, useOverlayBack, CloseCircleButton } from '../overlay';
import { colors, radius, touchTarget, type } from '../theme';
import type { ArrowNotes, ArrowResponse } from '../types';
import { MoveText } from '../components/MoveText';
import type { LinkTarget } from '../linkTargets';

// Which arrow the notes are for: its colour (hex), its name ("Green",
// "Threat", …) and its badge ("2", "A1", "★A"), shown as the screen's title.
export interface ArrowNotesSubject {
  color: string;
  name: string;
  badge?: string;
}

function ArrowNotesOverlay({
  initial,
  linkTargets,
  subject,
  close
}: {
  initial: ArrowNotes | undefined;
  // Summary cards only: the cards of this opening an arrow can link to.
  linkTargets?: LinkTarget[];
  subject?: ArrowNotesSubject;
  close: (result: { notes: ArrowNotes | undefined } | null) => void;
}) {
  const [linkCardId, setLinkCardId] = useState<string | undefined>(initial?.linkCardId);
  // A link to one board of the card ("Whole card" = undefined).
  const [linkBoardId, setLinkBoardId] = useState<string | undefined>(initial?.linkBoardId);
  const [boardOpen, setBoardOpen] = useState(false);
  const linkedCard = linkTargets?.find((t) => t.id === linkCardId);
  const linkedBoards = linkedCard && linkedCard.boards.length > 1 ? linkedCard.boards : [];
  // A board that no longer exists falls back to the whole card.
  const boardId = linkedBoards.some((b) => b.id === linkBoardId) ? linkBoardId : undefined;
  // The threat letter is set by drawing with a threat in the board editor; kept as is here.
  const threat = initial?.threat;
  const myThreat = initial?.myThreat;
  const [linkOpen, setLinkOpen] = useState(false);
  const [reason, setReason] = useState(initial?.reason ?? '');
  const [next, setNext] = useState(initial?.next ?? '');
  const [responses, setResponses] = useState<ArrowResponse[]>(initial?.responses ?? []);

  const current = () => cleanArrowNotes({ linkCardId, linkBoardId: boardId, threat, myThreat, reason, next, responses });
  const initialCleaned = JSON.stringify(cleanArrowNotes(initial) ?? null);

  async function handleCancel() {
    if (JSON.stringify(current() ?? null) !== initialCleaned) {
      const ok = await confirmDialog('Discard your changes?', { confirmLabel: 'Discard', cancelLabel: 'Keep editing' });
      if (!ok) return;
    }
    close(null);
  }
  useOverlayBack(handleCancel);

  function updateResponse(i: number, patch: Partial<ArrowResponse>) {
    setResponses((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }

  return (
    <SafeAreaView style={styles.overlay}>
      <View style={styles.header}>
        <Pressable onPress={handleCancel} style={styles.headerCancel}>
          <Text style={styles.headerCancelText}>Cancel</Text>
        </Pressable>
        <Text style={styles.title}>Notes</Text>
        <Pressable onPress={() => close({ notes: current() })} style={styles.headerSave}>
          <Text style={styles.headerSaveText}>Save</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {subject && (
          // Which arrow this is about: its colour and badge.
          <View style={styles.subjectRow}>
            <Svg width={40} height={20} viewBox="0 0 40 20">
              <Path d="M4 10h24" stroke={subject.color} strokeWidth={5} strokeLinecap="round" />
              <Path d="M26 3l11 7-11 7z" fill={subject.color} />
            </Svg>
            <Text style={styles.subjectText}>
              {subject.name} arrow{subject.badge ? ` ${subject.badge}` : ''}
            </Text>
          </View>
        )}
        {linkTargets && (
          <>
            <Text style={styles.label}>Link</Text>
            <Pressable onPress={() => setLinkOpen((o) => !o)} style={styles.select} accessibilityLabel="Choose the linked card">
              <MoveText
                text={linkCardId ? linkTargets.find((t) => t.id === linkCardId)?.name ?? 'Missing card (no longer exists)' : 'None'}
                style={styles.selectText}
                numberOfLines={1}
              />
              <Svg width={16} height={16} viewBox="0 0 24 24">
                <Path d={linkOpen ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} stroke={colors.textSecondary} strokeWidth={2.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
            </Pressable>
            {linkOpen && (
              <View style={styles.linkList}>
                {[{ id: '', name: 'None' }, ...linkTargets].map((t) => {
                  const active = (linkCardId ?? '') === t.id;
                  return (
                    <Pressable
                      key={t.id || 'none'}
                      onPress={() => {
                        if ((t.id || undefined) !== linkCardId) setLinkBoardId(undefined);
                        setLinkCardId(t.id || undefined);
                        setLinkOpen(false);
                      }}
                      style={[styles.linkOption, active && styles.linkOptionActive]}
                    >
                      <MoveText text={t.name} style={[styles.linkOptionText, active && styles.linkOptionTextActive]} numberOfLines={1} />
                    </Pressable>
                  );
                })}
              </View>
            )}
            {linkedBoards.length > 0 && (
              <>
                <Text style={styles.label}>Board</Text>
                <Pressable onPress={() => setBoardOpen((o) => !o)} style={styles.select} accessibilityLabel="Choose the linked board">
                  <Text style={styles.selectText} numberOfLines={1}>
                    {linkedBoards.find((b) => b.id === boardId)?.label ?? 'Whole card'}
                  </Text>
                  <Svg width={16} height={16} viewBox="0 0 24 24">
                    <Path d={boardOpen ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} stroke={colors.textSecondary} strokeWidth={2.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
                  </Svg>
                </Pressable>
                {boardOpen && (
                  <View style={styles.linkList}>
                    {[{ id: '', label: 'Whole card' }, ...linkedBoards].map((b) => {
                      const active = (boardId ?? '') === b.id;
                      return (
                        <Pressable
                          key={b.id || 'whole'}
                          onPress={() => {
                            setLinkBoardId(b.id || undefined);
                            setBoardOpen(false);
                          }}
                          style={[styles.linkOption, active && styles.linkOptionActive]}
                        >
                          <Text style={[styles.linkOptionText, active && styles.linkOptionTextActive]} numberOfLines={1}>
                            {b.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </>
            )}
          </>
        )}

        <Text style={styles.label}>Reason</Text>
        <TextInput
          style={styles.input}
          value={reason}
          onChangeText={setReason}
          multiline
          placeholder="Why this move? Why not another? When not to play it?"
          placeholderTextColor={colors.textSecondary}
        />

        <Text style={styles.label}>Follow-up plan</Text>
        <TextInput
          style={styles.input}
          value={next}
          onChangeText={setNext}
          multiline
          placeholder="What's the follow-up plan?"
          placeholderTextColor={colors.textSecondary}
        />

        <Text style={styles.label}>If…</Text>
        {responses.map((r, i) => (
          <View key={i} style={styles.responseCard}>
            <View style={styles.responseTop}>
              <TextInput
                style={[styles.input, styles.triggerInput]}
                value={r.trigger}
                onChangeText={(trigger) => updateResponse(i, { trigger })}
                placeholder="Nf6, or a condition, e.g. bishop sees h3"
                placeholderTextColor={colors.textSecondary}
                autoCapitalize="none"
              />
              <CloseCircleButton onPress={() => setResponses((prev) => prev.filter((_, idx) => idx !== i))} />
            </View>
            <TextInput
              style={styles.input}
              value={r.text}
              onChangeText={(text) => updateResponse(i, { text })}
              multiline
              placeholder="What do you do?"
              placeholderTextColor={colors.textSecondary}
            />
            <View style={styles.kindToggle}>
              {(['reaction', 'exception'] as const).map((kind) => (
                <Pressable
                  key={kind}
                  onPress={() => updateResponse(i, { kind })}
                  style={[styles.kindBtn, r.kind === kind && styles.kindBtnActive]}
                >
                  <Text style={[styles.kindBtnText, r.kind === kind && styles.kindBtnTextActive]}>
                    {kind === 'reaction' ? 'After this move' : 'Instead of this move'}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        ))}
        <Pressable
          onPress={() => setResponses((prev) => [...prev, { trigger: '', text: '', kind: 'reaction' }])}
          style={styles.addBtn}
        >
          <Text style={styles.addBtnText}>+ Add</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

// Resolves to the new notes (`undefined` inside means "none — remove it"),
// or null when cancelled.
export function openArrowNotesDialog(
  initial: ArrowNotes | undefined,
  linkTargets?: LinkTarget[],
  subject?: ArrowNotesSubject
): Promise<{ notes: ArrowNotes | undefined } | null> {
  return showOverlay<{ notes: ArrowNotes | undefined } | null>((close) => (
    <ArrowNotesOverlay initial={initial} linkTargets={linkTargets} subject={subject} close={close} />
  ));
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: colors.bg },
  subjectRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 4 },
  subjectText: { color: colors.textPrimary, ...type.h2 },
  linkList: { gap: 6, marginTop: 6 },
  linkOption: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.control
  },
  linkOptionActive: { borderColor: colors.primary, backgroundColor: colors.surface },
  linkOptionText: { color: colors.textSecondary, fontSize: 14 },
  linkOptionTextActive: { color: colors.textPrimary, fontWeight: '700' },
  threatRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, marginTop: 4 },
  threatTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  select: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.control
  },
  selectText: { flex: 1, color: colors.textPrimary, fontSize: 15 },
  threatHint: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  headerCancel: { minHeight: 48, minWidth: 64, justifyContent: 'center' },
  headerCancelText: { color: colors.textSecondary, ...type.body },
  title: { color: colors.textPrimary, ...type.h2 },
  headerSave: {
    minHeight: 48,
    minWidth: 84,
    paddingHorizontal: 22,
    borderRadius: 999,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center'
  },
  headerSaveText: { color: colors.onPrimary, ...type.bodyStrong },
  content: { padding: 16, paddingBottom: 48, gap: 8 },
  label: { color: colors.textSecondary, fontSize: 12.5, marginTop: 10 },
  input: {
    backgroundColor: colors.field,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    color: colors.textPrimary,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    minHeight: 44,
    maxHeight: 140,
    textAlignVertical: 'top'
  },
  responseCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: 12,
    gap: 10
  },
  responseTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  triggerInput: { flex: 1 },
  kindToggle: { flexDirection: 'row', gap: 8 },
  kindBtn: {
    flex: 1,
    minHeight: touchTarget,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.control,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8
  },
  kindBtnActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  kindBtnText: { color: colors.textSecondary, fontSize: 12.5, fontWeight: '600', textAlign: 'center' },
  kindBtnTextActive: { color: colors.onPrimary },
  addBtn: {
    alignSelf: 'flex-start',
    minHeight: touchTarget,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border
  },
  addBtnText: { color: colors.textSecondary, fontSize: 14 }
});
