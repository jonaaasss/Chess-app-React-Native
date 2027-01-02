// Settings → "Lichess": the personal API token the opening explorer needs.
// Kept on this phone only (not in the backup).
import React, { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Text } from '../components/AppText';
import { Icon } from '../components/Icons';
import { colors, radius, touchTarget, type } from '../theme';
import { bandsFor, fetchExplorer, getAccountRating, getLichessToken, getYourRating, refreshAccountRating, setLichessToken, setYourRating, TOKEN_PAGE, type AccountRating } from '../lichessExplorer';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export function LichessSection() {
  const [token, setToken] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Your rating (lichessExplorer.ts): saved when you leave the field.
  const [rating, setRating] = useState('');
  const [savedRating, setSavedRating] = useState<number | null>(null);
  // From the token's account (lichessExplorer.ts): the most played format and its rating.
  const [account, setAccount] = useState<AccountRating | null>(null);

  useEffect(() => {
    getLichessToken().then((t) => {
      setSaved(t);
      setToken(t ?? '');
    });
    getYourRating().then((r) => {
      setSavedRating(r);
      setRating(r ? String(r) : '');
    });
    getAccountRating().then(setAccount);
  }, []);

  async function saveRating() {
    const n = Number(rating.trim());
    const r = rating.trim() && Number.isFinite(n) && n >= 400 && n <= 3500 ? Math.round(n) : null;
    await setYourRating(r);
    setSavedRating(r);
    setRating(r ? String(r) : '');
  }
  const shownBands = bandsFor(account?.rating ?? savedRating);

  async function save() {
    await setLichessToken(token);
    const t = token.trim() || null;
    setSaved(t);
    setResult(t ? 'Saved.' : 'Token removed.');
    if (t) refreshAccountRating().then((a) => a && setAccount(a));
  }

  async function test() {
    setBusy(true);
    setResult('Testing…');
    try {
      if (token.trim() !== (saved ?? '')) await save();
      const r = await fetchExplorer(START_FEN, 'lichess');
      setResult(`Works: ${r.games.toLocaleString()} games in the start position.`);
    } catch (e) {
      setResult(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const dirty = token.trim() !== (saved ?? '');
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Lichess</Text>
      <Text style={styles.body}>The opening explorer in the board editor needs a personal Lichess token (no permissions needed). It stays on this phone.</Text>
      <Pressable onPress={() => Linking.openURL(TOKEN_PAGE)} style={styles.linkBtn}>
        <Text style={styles.linkText}>Create a token on lichess.org</Text>
      </Pressable>
      <TextInput
        style={styles.input}
        value={token}
        onChangeText={setToken}
        placeholder="lip_…"
        placeholderTextColor={colors.textSecondary}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
      />
      <View style={styles.actionRow}>
        {/* Saved: a quiet status with a green check instead of a faded button. */}
        <Pressable
          onPress={save}
          disabled={!dirty}
          style={[styles.actionBtn, !dirty && saved ? styles.actionSaved : styles.actionPrimary, !dirty && !saved && styles.disabled]}
        >
          {/* Test saves too, so after a test the token is already stored. */}
          <View style={styles.btnInner}>
            {!dirty && saved ? <Icon name="check" size={18} color={colors.primaryText} /> : null}
            <Text style={!dirty && saved ? styles.actionSavedText : styles.actionPrimaryText}>{!dirty && saved ? 'Saved' : 'Save'}</Text>
          </View>
        </Pressable>
        <Pressable onPress={test} disabled={busy || !token.trim()} style={[styles.actionBtn, styles.actionSecondary, (busy || !token.trim()) && styles.disabled]}>
          <Text style={styles.actionSecondaryText}>Test</Text>
        </Pressable>
      </View>
      {result && <Text style={styles.result}>{result}</Text>}

      <Text style={styles.subheading}>Your rating</Text>
      {account ? (
        <Text style={styles.body}>
          {`From your Lichess account: ${account.speed} ${account.rating} (${account.games.toLocaleString()} games, your most played format). The explorer and the generators use only ${account.speed} games of Lichess ${shownBands[0]}–${shownBands[1]}, and pick your moves by how they score there; a position with fewer than 100 games there also counts the next band.`}
        </Text>
      ) : (
        <>
          <Text style={styles.body}>
            With a token, your rating and most played format come from your Lichess account. Without one, type your rating: the explorer and the generators then use the games of players at your level.
          </Text>
          <TextInput
            style={styles.input}
            value={rating}
            onChangeText={(t) => setRating(t.replace(/[^0-9]/g, ''))}
            onEndEditing={saveRating}
            onBlur={saveRating}
            placeholder="e.g. 1700"
            placeholderTextColor={colors.textSecondary}
            keyboardType="number-pad"
            maxLength={4}
            accessibilityLabel="Your rating"
          />
          <Text style={styles.body}>
            {savedRating ? `Games of Lichess ${shownBands[0]}–${shownBands[1]}.` : `Not set: games of Lichess ${shownBands[0]}–${shownBands[1]}.`}
          </Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 16, marginBottom: 16 },
  heading: { color: colors.textPrimary, ...type.h2, marginBottom: 8 },
  subheading: { color: colors.textPrimary, ...type.bodyStrong, marginTop: 18, marginBottom: 4 },
  body: { color: colors.textSecondary, ...type.caption, marginBottom: 6 },
  linkBtn: { minHeight: touchTarget, justifyContent: 'center' },
  linkText: { color: colors.primaryText, fontSize: 14, fontWeight: '600', textDecorationLine: 'underline' },
  input: { backgroundColor: colors.field, borderWidth: 1, borderColor: colors.border, borderRadius: 10, color: colors.textPrimary, paddingHorizontal: 12, minHeight: touchTarget, fontSize: 15, marginBottom: 10 },
  actionRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  actionBtn: { minHeight: touchTarget, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  actionPrimary: { backgroundColor: colors.primary },
  actionPrimaryText: { color: colors.onPrimary, fontSize: 15, fontWeight: '600' },
  actionSecondary: { backgroundColor: colors.control },
  actionSecondaryText: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  btnInner: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  actionSaved: { borderWidth: 1, borderColor: colors.borderStrong },
  actionSavedText: { color: colors.textSecondary, fontSize: 15, fontWeight: '600' },
  disabled: { opacity: 0.4 },
  result: { color: colors.textPrimary, ...type.caption, marginTop: 12 }
});
