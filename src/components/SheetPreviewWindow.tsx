// The preview of a card you play yourself (level 2, Jonas 2026-12-20): the
// steps of its variation one by one (the Summary sheet view on the card's
// board.sheet), in a window over Study. Looking is not a slip; "Back to
// playing" (or ✕, or Android back) returns to the same move.
import React from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from './AppText';
import { SummarySheetView } from './SummarySheetView';
import { Icon } from './Icons';
import { pct } from '../sheetText';
import { fullBoardSize } from '../boardSize';
import { CloseCircleButton, showOverlay, useOverlayBack } from '../overlay';
import { colors, radius, touchTarget, type } from '../theme';
import type { BoardSheet } from '../types';

const BOARD_SIZE = fullBoardSize();

function SheetPreviewWindow({ sheet, yourColor, boardStyle, close }: { sheet: BoardSheet; yourColor: 'w' | 'b'; boardStyle: number; close: () => void }) {
  useOverlayBack(close);
  const fam = sheet.families[0];
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.head}>
        <View style={styles.headText}>
          <Text style={styles.title}>Preview</Text>
          {fam ? <Text style={styles.sub}>{`${fam.title} · ${pct(fam.share)} of games`}</Text> : null}
        </View>
        <CloseCircleButton onPress={close} />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <SummarySheetView
          sheet={sheet}
          yourColor={yourColor}
          boardStyle={boardStyle}
          boardSize={BOARD_SIZE}
          footer={
            <Pressable onPress={close} style={styles.back} accessibilityRole="button">
              <Text style={styles.backText}>Back to playing</Text>
            </Pressable>
          }
        />
      </ScrollView>
    </SafeAreaView>
  );
}

export function openSheetPreview(sheet: BoardSheet, yourColor: 'w' | 'b', boardStyle: number): Promise<void> {
  return showOverlay<void>((close) => <SheetPreviewWindow sheet={sheet} yourColor={yourColor} boardStyle={boardStyle} close={() => close(undefined)} />, {
    animation: 'none'
  });
}

// The button at the top right of Study: an eye in a green-outlined circle
// with "Preview" under it.
export function PreviewButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.pv} accessibilityRole="button" accessibilityLabel="Preview: the steps of this variation" hitSlop={6}>
      <View style={styles.pvCircle}>
        <Icon name="eye" size={20} color={colors.primaryText} />
      </View>
      <Text style={styles.pvText}>Preview</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  headText: { flex: 1 },
  title: { color: colors.textPrimary, ...type.h2 },
  sub: { color: colors.textSecondary, ...type.caption },
  content: { padding: 16, paddingTop: 4, paddingBottom: 32, alignItems: 'center' },
  back: { marginTop: 12, alignSelf: 'stretch', minHeight: touchTarget, justifyContent: 'center', alignItems: 'center', borderRadius: radius.pill, backgroundColor: colors.primary },
  backText: { color: colors.onPrimary, ...type.bodyStrong },
  pv: { width: touchTarget, alignItems: 'center' },
  pvCircle: { width: 38, height: 38, borderRadius: 19, borderWidth: 1.5, borderColor: colors.primaryText, backgroundColor: colors.primarySubtle, alignItems: 'center', justifyContent: 'center' },
  pvText: { color: colors.primaryText, fontSize: 10, fontWeight: '700', marginTop: 1 }
});
