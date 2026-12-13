import React, { useEffect, useState } from 'react';
import { View, Pressable, StyleSheet, ScrollView } from 'react-native';
import { Text } from '../components/AppText';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getOpening, getOpenings, getRepertoire, getRepertoires, moveOrDuplicateCard } from '../storage';
import { simpleMenu, showOverlay, showSnackbar, useOverlayBack } from '../overlay';
import type { Card, GroupId, Opening, PieceCode, Repertoire } from '../types';
import { colors, radius, type } from '../theme';
import { BackCircleButton, PieceBadge } from '../components/Common';
import { Icon } from '../components/Icons';

type Mode = 'move' | 'duplicate';
type Result = 'moved' | 'duplicated' | 'cancelled';

function DropdownField({
  label,
  value,
  icon,
  disabled,
  onPress
}: {
  label: string;
  value: string;
  icon?: PieceCode;
  disabled?: boolean;
  onPress?: () => void;
}) {
  return (
    <View style={{ marginBottom: 16 }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Pressable
        onPress={disabled ? undefined : onPress}
        style={[styles.dropdown, disabled && styles.dropdownDisabled]}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value}`}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
          {icon && <PieceBadge code={icon} size={26} />}
          <Text style={styles.dropdownText} numberOfLines={1}>
            {value}
          </Text>
        </View>
        {!disabled && <Icon name="chevronDown" size={22} color={colors.textSecondary} />}
      </Pressable>
    </View>
  );
}

function RadioRow({
  title,
  caption,
  selected,
  onPress
}: {
  title: string;
  caption: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={[styles.radioRow, selected && styles.radioRowActive]} accessibilityRole="radio" accessibilityState={{ selected }}>
      <View style={[styles.radioCircle, selected && styles.radioCircleActive]}>
        {selected && <View style={styles.radioDot} />}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.radioTitle}>{title}</Text>
        <Text style={styles.radioCaption}>{caption}</Text>
      </View>
    </Pressable>
  );
}

function MoveDuplicateOverlay({ card, close }: { card: Card; close: (result: Result) => void }) {
  const [currentRepertoire, setCurrentRepertoire] = useState<Repertoire | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<GroupId | null>(null);
  const [repertoires, setRepertoires] = useState<Repertoire[]>([]);
  const [selectedRepertoire, setSelectedRepertoire] = useState<Repertoire | null>(null);
  const [openings, setOpenings] = useState<Opening[]>([]);
  const [selectedOpening, setSelectedOpening] = useState<Opening | null>(null);
  const [mode, setMode] = useState<Mode>('duplicate');
  useOverlayBack(() => close('cancelled'));

  useEffect(() => {
    (async () => {
      const opening = await getOpening(card.openingId);
      if (!opening) {
        close('cancelled');
        return;
      }
      const rep = await getRepertoire(opening.repertoireId);
      if (!rep) {
        close('cancelled');
        return;
      }
      setCurrentRepertoire(rep);
      setSelectedGroup(rep.group);
      setSelectedRepertoire(rep);
      // The example repertoire isn't a valid move/duplicate destination —
      // dumping a personal card into the demo content would defeat the
      // point of being able to restore it to its original state.
      const reps = (await getRepertoires(rep.group)).filter((r) => !r.isExample);
      setRepertoires(reps);
      const ops = await getOpenings(rep.id);
      setOpenings(ops);
      setSelectedOpening(ops.find((o) => o.id === card.openingId) ?? ops[0] ?? null);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.id]);

  async function handlePickGroup() {
    const label = await simpleMenu(['White', 'Black']);
    if (!label) return;
    const group: GroupId = label === 'White' ? 'white' : 'black';
    if (group === selectedGroup) return;
    setSelectedGroup(group);
    const reps = (await getRepertoires(group)).filter((r) => !r.isExample);
    setRepertoires(reps);
    const rep = reps[0] ?? null;
    setSelectedRepertoire(rep);
    const ops = rep ? await getOpenings(rep.id) : [];
    setOpenings(ops);
    setSelectedOpening(ops[0] ?? null);
  }

  async function handlePickRepertoire() {
    const name = await simpleMenu(repertoires.map((r) => r.name));
    if (!name) return;
    const rep = repertoires.find((r) => r.name === name);
    if (!rep) return;
    setSelectedRepertoire(rep);
    const ops = await getOpenings(rep.id);
    setOpenings(ops);
    setSelectedOpening(ops[0] ?? null);
  }

  async function handlePickOpening() {
    const name = await simpleMenu(openings.map((o) => o.name));
    if (!name) return;
    const opening = openings.find((o) => o.name === name);
    if (opening) setSelectedOpening(opening);
  }

  async function handleConfirm() {
    if (!selectedOpening) {
      close('cancelled');
      return;
    }
    if (mode === 'move' && selectedOpening.id === card.openingId) {
      close('cancelled');
      return;
    }
    await moveOrDuplicateCard(card.id, selectedOpening.id, mode);
    showSnackbar({
      message: `${mode === 'move' ? 'Moved' : 'Duplicated'} to "${selectedOpening.name}"`
    });
    close(mode === 'move' ? 'moved' : 'duplicated');
  }

  if (!currentRepertoire || !selectedGroup) {
    return <SafeAreaView style={styles.overlay} />;
  }

  return (
    <SafeAreaView style={styles.overlay}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.topBar}>
          <BackCircleButton onPress={() => close('cancelled')} />
          <Text style={styles.title}>Move or duplicate</Text>
        </View>

        <Text style={styles.sectionLabel}>Choose destination</Text>

        <DropdownField
          label="Side"
          value={selectedGroup === 'white' ? 'White' : 'Black'}
          icon={selectedGroup === 'white' ? 'wK' : 'bK'}
          onPress={handlePickGroup}
        />
        <DropdownField
          label="Repertoire"
          value={selectedRepertoire?.name ?? 'No repertoires in this group'}
          onPress={handlePickRepertoire}
        />
        <DropdownField label="Opening" value={selectedOpening?.name ?? '—'} onPress={handlePickOpening} />

        <RadioRow
          title="Duplicate card"
          caption="Keep in current opening"
          selected={mode === 'duplicate'}
          onPress={() => setMode('duplicate')}
        />
        <RadioRow
          title="Move card"
          caption="Remove from current opening"
          selected={mode === 'move'}
          onPress={() => setMode('move')}
        />

        <Pressable onPress={handleConfirm} style={styles.confirmBtn}>
          <Text style={styles.confirmBtnText}>{mode === 'move' ? 'Move card' : 'Duplicate card'}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

export function openMoveDuplicateDialog(card: Card): Promise<Result> {
  return showOverlay<Result>((close) => <MoveDuplicateOverlay card={card} close={close} />);
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 32 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 20 },
  backArrow: { color: colors.textSecondary, fontSize: 22 },
  title: { color: colors.textPrimary, ...type.h1 },
  sectionLabel: { color: colors.textTertiary, ...type.micro, marginBottom: 14 },
  fieldLabel: { color: colors.textSecondary, ...type.caption, marginBottom: 6 },
  dropdown: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.control,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    minHeight: 52
  },
  dropdownDisabled: { opacity: 0.55 },
  dropdownText: { color: colors.textPrimary, fontSize: 15, fontWeight: '500' },
  radioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 10
  },
  radioRowActive: { borderColor: colors.primary, backgroundColor: colors.primarySubtle },
  radioCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.textSecondary,
    alignItems: 'center',
    justifyContent: 'center'
  },
  radioCircleActive: { borderColor: colors.primaryText },
  radioDot: { width: 11, height: 11, borderRadius: 6, backgroundColor: colors.primaryText },
  radioTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  radioCaption: { color: colors.textSecondary, fontSize: 12.5, marginTop: 2 },
  confirmBtn: {
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    minHeight: 52,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 18
  },
  confirmBtnText: { color: colors.onPrimary, ...type.bodyStrong }
});
