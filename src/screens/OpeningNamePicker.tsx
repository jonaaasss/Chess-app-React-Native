// "Choose by name" (Starting position screen): the named openings of Lichess
// (src/openingNames.ts), level by level — Sicilian Defense › Accelerated
// Dragon › Maróczy Bind — or by searching ("maroczy" lists every Maróczy).
// A row with "›" opens its next level; "Choose" (one name) or the checkbox
// (several names, Variations: one card per name) picks it.
import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Text } from '../components/AppText';
import { Icon } from '../components/Icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackCircleButton } from '../components/Common';
import { showOverlay, useOverlayBack } from '../overlay';
import { colors, radius, touchTarget, type } from '../theme';
import { childrenOf, movesText, nameOf, searchNames, type NamedLine, type NameNode } from '../openingNames';

function OpeningNamePicker({ multi, close }: { multi: boolean; close: (result: NamedLine[] | null) => void }) {
  const [path, setPath] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Map<string, NamedLine>>(new Map());

  const rows: NameNode[] = useMemo(() => (query.trim().length >= 2 ? searchNames(query) : childrenOf(path)), [query, path]);

  function back() {
    if (query) setQuery('');
    else if (path.length > 0) setPath((p) => p.slice(0, -1));
    else close(null);
  }
  useOverlayBack(back);

  function toggle(n: NameNode) {
    if (!n.line) return;
    const line = n.line;
    setPicked((prev) => {
      const next = new Map(prev);
      if (next.has(line.name)) next.delete(line.name);
      else next.set(line.name, line);
      return next;
    });
  }

  function open(n: NameNode) {
    setQuery('');
    setPath(n.path);
  }

  const searching = query.trim().length >= 2;
  return (
    <SafeAreaView style={styles.overlay}>
      <View style={styles.header}>
        <BackCircleButton onPress={back} />
        <Text style={styles.title} numberOfLines={1}>
          Choose by name
        </Text>
        <View style={{ width: 40 }} />
      </View>
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Search a name, e.g. Maróczy"
        placeholderTextColor={colors.textSecondary}
        style={styles.search}
        autoCorrect={false}
        autoCapitalize="none"
      />
      {!searching && (
        <View style={styles.crumbs}>
          <Pressable onPress={() => setPath([])} style={styles.crumb}>
            <Text style={[styles.crumbText, path.length === 0 && styles.crumbOn]}>All</Text>
          </Pressable>
          {path.map((p, i) => (
            <React.Fragment key={`${i}${p}`}>
              <Icon name="chevronRight" size={16} color={colors.textTertiary} />
              <Pressable onPress={() => setPath(path.slice(0, i + 1))} style={styles.crumb}>
                <Text style={[styles.crumbText, i === path.length - 1 && styles.crumbOn]} numberOfLines={1}>
                  {p}
                </Text>
              </Pressable>
            </React.Fragment>
          ))}
        </View>
      )}
      <Text style={styles.hint}>
        {multi
          ? 'Tick one name, or several (Variations makes one card per name). Tap a row with › to see the next level.'
          : 'Choose a name, or tap a row with › to see the next level.'}
      </Text>
      <FlatList
        data={rows}
        keyExtractor={(n) => n.path.join('\u0000')}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 12 }}
        ListEmptyComponent={<Text style={styles.empty}>{searching ? 'No name found.' : 'Nothing here.'}</Text>}
        renderItem={({ item: n }) => {
          const on = !!n.line && picked.has(n.line.name);
          return (
            <View style={styles.row}>
              {multi && (
                <Pressable
                  onPress={() => toggle(n)}
                  disabled={!n.line}
                  style={styles.boxHit}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on, disabled: !n.line }}
                  accessibilityLabel={`Tick ${nameOf(n.path)}`}
                >
                  <View style={[styles.box, on && styles.boxOn, !n.line && styles.disabled]}>{on && <Icon name="check" size={18} color={colors.onPrimary} />}</View>
                </Pressable>
              )}
              <Pressable onPress={() => (n.hasChildren ? open(n) : multi ? toggle(n) : n.line && close([n.line]))} style={styles.rowBody}>
                <Text style={styles.rowTitle}>{searching ? nameOf(n.path) : n.label}</Text>
                {n.line && n.line.sans.length > 0 && (
                  <Text style={styles.rowMoves} numberOfLines={2}>
                    {movesText(n.line.sans)}
                  </Text>
                )}
                {n.hasChildren && <Text style={styles.rowCount}>{`${n.count} named lines`}</Text>}
              </Pressable>
              {!multi && n.line && (
                <Pressable onPress={() => close([n.line!])} style={styles.chooseBtn} accessibilityLabel={`Choose ${nameOf(n.path)}`}>
                  <Text style={styles.chooseText}>Choose</Text>
                </Pressable>
              )}
              {n.hasChildren && (
                <Pressable onPress={() => open(n)} style={styles.nextBtn} accessibilityLabel={`Open ${n.label}`}>
                  <Icon name="chevronRight" size={24} color={colors.textPrimary} />
                </Pressable>
              )}
            </View>
          );
        }}
      />
      {multi && (
        <Pressable
          onPress={() => close([...picked.values()])}
          disabled={picked.size === 0}
          style={[styles.useBtn, picked.size === 0 && styles.disabled]}
        >
          <Text style={styles.useText}>{picked.size <= 1 ? 'Use this name' : `Use ${picked.size} names`}</Text>
        </Pressable>
      )}
    </SafeAreaView>
  );
}

// The chosen names (one, or several when `multi`), or null.
export function openOpeningNamePicker(multi: boolean): Promise<NamedLine[] | null> {
  return showOverlay<NamedLine[] | null>((close) => <OpeningNamePicker multi={multi} close={close} />, { animation: 'none' });
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: colors.bg, padding: 16 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, marginBottom: 10 },
  title: { color: colors.textPrimary, ...type.h1, flex: 1, textAlign: 'center' },
  search: {
    minHeight: touchTarget,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.field,
    color: colors.textPrimary,
    paddingHorizontal: 12,
    fontSize: 15
  },
  crumbs: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: 10 },
  crumb: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 4 },
  crumbText: { color: colors.textSecondary, fontSize: 14, fontWeight: '600' },
  crumbOn: { color: colors.textPrimary },
  crumbSep: { color: colors.textSecondary, fontSize: 14 },
  hint: { color: colors.textSecondary, fontSize: 12.5, lineHeight: 18, marginVertical: 8 },
  empty: { color: colors.textSecondary, fontSize: 14, marginTop: 20, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: 1, borderBottomColor: colors.border, minHeight: touchTarget + 8 },
  boxHit: { width: touchTarget, height: touchTarget, alignItems: 'center', justifyContent: 'center' },
  box: { width: 24, height: 24, borderRadius: radius.xs, borderWidth: 2, borderColor: colors.textSecondary, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  rowBody: { flex: 1, paddingVertical: 8, gap: 2 },
  rowTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  rowMoves: { color: colors.textSecondary, fontSize: 12.5, lineHeight: 17 },
  rowCount: { color: colors.textSecondary, fontSize: 12 },
  chooseBtn: { minHeight: 40, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.primary, justifyContent: 'center' },
  chooseText: { color: colors.primaryText, fontSize: 14, fontWeight: '700' },
  nextBtn: { width: touchTarget, height: touchTarget, alignItems: 'center', justifyContent: 'center' },
  nextText: { color: colors.textPrimary, fontSize: 24, fontWeight: '600' },
  useBtn: { minHeight: touchTarget, borderRadius: radius.pill, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  useText: { color: colors.onPrimary, fontSize: 15, fontWeight: '700' },
  disabled: { opacity: 0.4 }
});
