import React, { useCallback, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from '../components/AppText';
import { useFocusEffect } from '@react-navigation/native';
import {
  getSetting,
  setSetting,
  getShowMultipleRepertoires,
  setShowMultipleRepertoires,
  getBoardStyle,
  setBoardStyle,
  getShowFirstOpeningGuide,
  setShowFirstOpeningGuide,
  getDevExportEnabled,
  setDevExportEnabled
} from '../storage';
import { boardStyles, colors, radius, spacing, type } from '../theme';
import { BigButton, Card, Divider, Screen, TopBar } from '../components/Common';
import { ToggleRow } from '../components/ToggleRow';
import { AccountSection } from './AccountSection';
import { UpdatesSection } from './UpdatesSection';
import { LichessSection } from './LichessSection';
import { openDevExportDialog } from './DevExportOverlay';
import { ClaudeShareSection } from './ClaudeShareSection';
import { LevelPicker } from '../components/LevelPicker';
import { DEFAULT_LEVELS, getGlobalLevels, setGlobalLevels } from '../levels';
import type { LevelChoice } from '../types';

const DEV_EXPORT_DESCRIPTION =
  'Adds an "Export repertoire..." action below that dumps a repertoire as plain text, to copy out of the app.';

const SHUFFLE_DESCRIPTION =
  'Shuffles the cards within each opening while you study. In a whole-repertoire session the openings are always shuffled.';

const MULTIPLE_REPERTOIRES_DESCRIPTION =
  'Always show the list of repertoires per side, so you can add a second one. Off: you go straight to your only repertoire.';

const FIRST_OPENING_DESCRIPTION =
  'The "Getting started" card on Home: a guided run through two example cards, and step-by-step help to make your first card.';

// One name per entry in `boardStyles`, in the same order.
const BOARD_STYLE_NAMES = ['Green', 'Brown', 'Slate'];

export function SettingsScreen({ onBack }: { onBack: () => void }) {
  const [shuffleOn, setShuffleOn] = useState(false);
  const [showMultiple, setShowMultiple] = useState(false);
  const [showGuide, setShowGuide] = useState(true);
  const [boardStyle, setBoardStyleState] = useState(0);
  const [devExportOn, setDevExportOn] = useState(false);
  const [levels, setLevels] = useState<LevelChoice>(DEFAULT_LEVELS);

  const load = useCallback(async () => {
    setShuffleOn(await getSetting<boolean>('shuffle', false));
    setShowGuide(await getShowFirstOpeningGuide());
    setShowMultiple(await getShowMultipleRepertoires());
    setBoardStyleState(await getBoardStyle());
    setDevExportOn(await getDevExportEnabled());
    setLevels(await getGlobalLevels());
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  async function toggleShuffle() {
    const next = !shuffleOn;
    setShuffleOn(next);
    await setSetting('shuffle', next);
  }

  async function toggleShowMultiple() {
    const next = !showMultiple;
    setShowMultiple(next);
    await setShowMultipleRepertoires(next);
  }

  async function toggleShowGuide() {
    const next = !showGuide;
    setShowGuide(next);
    await setShowFirstOpeningGuide(next);
  }

  async function pickBoardStyle(idx: number) {
    setBoardStyleState(idx);
    await setBoardStyle(idx);
  }

  async function changeLevels(next: LevelChoice) {
    setLevels(next);
    await setGlobalLevels(next);
  }

  async function toggleDevExport() {
    const next = !devExportOn;
    setDevExportOn(next);
    await setDevExportEnabled(next);
  }

  return (
    <Screen>
      <TopBar title="Settings" onBack={onBack} />
      <AccountSection />

      <Card title="Study">
        <ToggleRow label="Shuffle cards" value={shuffleOn} onToggle={toggleShuffle} description={SHUFFLE_DESCRIPTION} />
        <Divider />
        <ToggleRow
          label="Show multiple repertoires"
          value={showMultiple}
          onToggle={toggleShowMultiple}
          description={MULTIPLE_REPERTOIRES_DESCRIPTION}
        />
        <Divider />
        <ToggleRow
          label="Show Getting started on Home"
          value={showGuide}
          onToggle={toggleShowGuide}
          description={FIRST_OPENING_DESCRIPTION}
        />
      </Card>

      <Card title="Levels">
        <Text style={styles.boardStyleHint}>
          Which levels of an opening you study. An opening can have its own choice under Levels on its Cards screen.
        </Text>
        <LevelPicker choice={levels} onChange={changeLevels} />
      </Card>

      <Card title="Board style">
        <Text style={styles.boardStyleHint}>Applies to every chessboard in the app.</Text>
        <View style={styles.swatchRow} accessibilityRole="radiogroup">
          {boardStyles.map((s, idx) => {
            const active = boardStyle === idx;
            const name = BOARD_STYLE_NAMES[idx] ?? `Style ${idx + 1}`;
            return (
              <Pressable
                key={idx}
                onPress={() => pickBoardStyle(idx)}
                style={styles.swatchItem}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                accessibilityLabel={name}
              >
                <View style={[styles.styleSwatch, active && styles.styleSwatchActive]}>
                  {[0, 1, 2, 3].map((cell) => {
                    const isLight = cell === 0 || cell === 3;
                    return <View key={cell} style={{ width: '50%', height: '50%', backgroundColor: isLight ? s.light : s.dark }} />;
                  })}
                </View>
                <Text style={[styles.swatchName, active && styles.swatchNameActive]}>{name}</Text>
              </Pressable>
            );
          })}
        </View>
      </Card>

      <LichessSection />
      <UpdatesSection />

      <Card title="Developer">
        <ToggleRow
          label="Enable data export"
          value={devExportOn}
          onToggle={toggleDevExport}
          description={DEV_EXPORT_DESCRIPTION}
        />
        {devExportOn && (
          <View style={styles.devExportBtn}>
            <BigButton title="Export repertoire…" variant="secondary" icon="download" onPress={() => openDevExportDialog()} />
          </View>
        )}
        <Divider />
        <ClaudeShareSection />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  boardStyleHint: { color: colors.textSecondary, ...type.caption, marginBottom: spacing.md },
  swatchRow: { flexDirection: 'row', gap: spacing.lg },
  swatchItem: { alignItems: 'center', gap: 6 },
  styleSwatch: {
    width: 56,
    height: 56,
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: 'transparent',
    overflow: 'hidden',
    flexDirection: 'row',
    flexWrap: 'wrap'
  },
  styleSwatchActive: { borderColor: colors.cream },
  swatchName: { color: colors.textSecondary, ...type.caption },
  swatchNameActive: { color: colors.textPrimary, fontFamily: type.label.fontFamily },
  devExportBtn: { marginTop: spacing.xs, marginBottom: spacing.sm }
});
