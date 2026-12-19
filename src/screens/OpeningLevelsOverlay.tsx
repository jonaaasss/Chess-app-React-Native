// Cards screen → Levels: which levels of this opening you study. Either the
// global choice (Settings → Levels) or one for this opening only.
import React, { useEffect, useState } from 'react';
import { View, Pressable, ScrollView, StyleSheet } from 'react-native';
import { Text } from '../components/AppText';
import { SafeAreaView } from 'react-native-safe-area-context';
import { confirmDialog, showOverlay, useOverlayBack } from '../overlay';
import { colors, type } from '../theme';
import { ToggleRow } from '../components/ToggleRow';
import { LevelPicker } from '../components/LevelPicker';
import { cleanLevelChoice, DEFAULT_LEVELS, getGlobalLevels, levelChoiceLabel, setOpeningLevels } from '../levels';
import type { LevelChoice, Opening } from '../types';

function OpeningLevelsOverlay({ opening, close }: { opening: Opening; close: (changed: boolean) => void }) {
  const own = cleanLevelChoice(opening.levels);
  const [useGlobal, setUseGlobal] = useState(!own);
  const [global, setGlobal] = useState<LevelChoice>(DEFAULT_LEVELS);
  const [choice, setChoice] = useState<LevelChoice>(own ?? DEFAULT_LEVELS);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    getGlobalLevels().then((g) => {
      setGlobal(g);
      // Switching the global choice off starts from what it is now.
      if (!own) setChoice(g);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleCancel() {
    if (touched) {
      const ok = await confirmDialog('Discard your changes?', { confirmLabel: 'Discard', cancelLabel: 'Keep editing' });
      if (!ok) return;
    }
    close(false);
  }
  useOverlayBack(handleCancel);

  async function handleSave() {
    await setOpeningLevels(opening.id, useGlobal ? undefined : choice);
    close(true);
  }

  return (
    <SafeAreaView style={styles.overlay}>
      <View style={styles.header}>
        <Pressable onPress={handleCancel} style={styles.headerCancel}>
          <Text style={styles.headerCancelText}>Cancel</Text>
        </Pressable>
        <Text style={styles.title}>Levels</Text>
        <Pressable onPress={handleSave} style={styles.headerSave}>
          <Text style={styles.headerSaveText}>Save</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.hint}>Which levels of “{opening.name}” you study. Cards without a level are always studied.</Text>
        <ToggleRow
          label="Use the global setting"
          value={useGlobal}
          onToggle={() => {
            setUseGlobal(!useGlobal);
            setTouched(true);
          }}
          description={`${levelChoiceLabel(global)}. Change it in Settings → Levels.`}
        />
        {!useGlobal && (
          <View style={styles.picker}>
            <LevelPicker
              choice={choice}
              onChange={(next) => {
                setChoice(next);
                setTouched(true);
              }}
            />
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

// Resolves to true when something was saved.
export function openOpeningLevels(opening: Opening): Promise<boolean> {
  return showOverlay<boolean>((close) => <OpeningLevelsOverlay opening={opening} close={close} />);
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: colors.bg },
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
  hint: { color: colors.textSecondary, ...type.caption },
  picker: { marginTop: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border }
});
