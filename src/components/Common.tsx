import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, TextInput, Pressable, StyleSheet, ScrollView, Animated, Easing } from 'react-native';
import { Text } from './AppText';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon, type IconName } from './Icons';
import { colors, fontFamily, radius, spacing, type, touchTarget } from '../theme';
import { PieceGlyph } from './ChessBoard';
import { MoveText } from './MoveText';
import type { PieceCode } from '../types';
import { useFocusEffect } from '@react-navigation/native';
import { TutorialLayer, useTutorial, useTutorialTarget } from '../tutorial';
import { ScrollHostContext, useScrollHost } from './Reorderable';
import type { TutorialSurface } from '../tutorialContent';

// A round icon button on the `control` layer: the back arrow, the pencil,
// the gear. Every one of them looks the same and is 48dp to tap.
export function CircleIconButton({ icon, onPress, label, size = 20 }: { icon: IconName; onPress: () => void; label: string; size?: number }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.iconBtn, pressed && styles.pressedDim]}
    >
      {({ pressed }) => (
        <View style={[styles.circle, pressed && { backgroundColor: colors.controlPressed }]}>
          <Icon name={icon} size={size} color={colors.textPrimary} />
        </View>
      )}
    </Pressable>
  );
}

// Shared circular back button — used by TopBar, and by the full-screen
// overlays (Study session, Move/Duplicate) that draw their own header
// instead of using TopBar, so every back arrow in the app looks the same.
export function BackCircleButton({ onPress }: { onPress: () => void }) {
  return <CircleIconButton icon="back" label="Back" onPress={onPress} />;
}

// Same treatment for the edit pencil — used by TopBar's onEdit/onRename, and
// anywhere else (e.g. the Study session footer) that needs the identical
// circular pencil button rather than a plain glyph.
export function EditCircleButton({ onPress }: { onPress: () => void }) {
  return <CircleIconButton icon="edit" label="Edit" size={19} onPress={onPress} />;
}

// Same treatment for the settings gear — used on the Home screen to reach
// the Settings screen.
export function SettingsCircleButton({ onPress }: { onPress: () => void }) {
  return <CircleIconButton icon="settings" label="Settings" onPress={onPress} />;
}

// `surface` opts a screen into the make-your-own-cards tutorial: it reports
// itself whenever it comes into view and hosts the tutorial's popup layer.
export function Screen({
  children,
  scroll = true,
  surface
}: {
  children: React.ReactNode;
  scroll?: boolean;
  surface?: TutorialSurface;
}) {
  const { reportSurface } = useTutorial();
  // Lets a dragged list item lock and auto-scroll this view (see Reorderable.tsx).
  const scrollHost = useScrollHost();
  useFocusEffect(
    useCallback(() => {
      if (surface) reportSurface(surface);
    }, [surface, reportSurface])
  );
  return (
    <SafeAreaView style={styles.safe}>
      <ScrollHostContext.Provider value={scrollHost.host}>
        {scroll ? (
          <ScrollView style={styles.screen} contentContainerStyle={styles.screenContent} {...scrollHost.props}>
            {children}
          </ScrollView>
        ) : (
          <View style={styles.screen}>{children}</View>
        )}
      </ScrollHostContext.Provider>
      {surface && <TutorialLayer surface={surface} />}
    </SafeAreaView>
  );
}

// Every icon-only control renders at least 48x48, even when the glyph itself
// is visually smaller — hitSlop compensates so tiny glyphs never shrink the
// tappable area.
export function IconButton({
  label,
  onPress,
  size = 20,
  rotateDeg,
  icon
}: {
  label?: string;
  onPress: () => void;
  size?: number;
  rotateDeg?: number;
  icon?: React.ReactNode;
}) {
  return (
    <Pressable onPress={onPress} hitSlop={8} style={({ pressed }) => [styles.iconBtn, pressed && styles.pressedDim]}>
      {icon ?? (
        <Text
          style={{
            color: colors.textSecondary,
            fontSize: size,
            transform: rotateDeg ? [{ rotate: `${rotateDeg}deg` }] : undefined
          }}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export function TopBar({
  title,
  onBack,
  onEdit,
  onRename,
  onAdd,
  backTargetId
}: {
  title: string;
  onBack?: () => void;
  // Registers the back arrow as a tutorial spotlight target.
  backTargetId?: string;
  onEdit?: () => void;
  // When set, the pencil edits the title in place (a cursor appears right
  // in the title text) instead of opening a Rename/Delete menu — used where
  // there's nothing to delete from this button, just a name to change.
  onRename?: (newName: string) => void;
  onAdd?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(title);
  const inputRef = useRef<TextInput>(null);
  const backRef = useTutorialTarget(backTargetId);

  useEffect(() => {
    if (!editing) return;
    const t = setTimeout(() => inputRef.current?.focus(), 50);
    return () => clearTimeout(t);
  }, [editing]);

  function startEdit() {
    setValue(title);
    setEditing(true);
  }

  function commitEdit() {
    setEditing(false);
    const trimmed = value.trim();
    if (trimmed && trimmed !== title) onRename?.(trimmed);
  }

  return (
    <View style={styles.topBar}>
      {onBack && (
        <View ref={backRef} collapsable={false}>
          <BackCircleButton onPress={onBack} />
        </View>
      )}
      {editing ? (
        <TextInput
          ref={inputRef}
          style={[styles.title, styles.titleInput]}
          value={value}
          onChangeText={setValue}
          onSubmitEditing={commitEdit}
          onBlur={commitEdit}
          returnKeyType="done"
        />
      ) : (
        <MoveText text={title} style={styles.title} numberOfLines={1} />
      )}
      {onRename && !editing && <EditCircleButton onPress={startEdit} />}
      {onEdit && <EditCircleButton onPress={onEdit} />}
      {onAdd && <CircleIconButton icon="add" label="Add" onPress={onAdd} />}
    </View>
  );
}

// A piece on the same mid-tone circle the home screen's side tiles use — the
// cburnett art outlines in black (white pieces) or is black-filled with thin
// white detail (black pieces), so a near-black background makes black
// pieces vanish; this mid-tone reads both colors clearly. Use it anywhere a
// piece stands in for a side/level outside the board.
export function PieceBadge({ code, size }: { code: PieceCode; size: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: colors.pieceBadgeBg,
        alignItems: 'center',
        justifyContent: 'center'
      }}
    >
      <PieceGlyph code={code} cell={size * 0.85} />
    </View>
  );
}

// An icon on a rounded tile, the leading mark of a list row (a card's type).
export function IconTile({ name, color = colors.textPrimary, background = colors.control, size = 40 }: { name: IconName; color?: string; background?: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: radius.md, backgroundColor: background, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={name} size={Math.round(size * 0.55)} color={color} />
    </View>
  );
}

// `piece` shows which level's list this path leads into (Queen for
// repertoires, Rook for openings, Knight for cards).
export interface BreadcrumbSegment {
  label: string;
  // Set on every segment but the last: tapping it goes straight to that level.
  onPress?: () => void;
}

export function Breadcrumb({ segments, piece }: { segments: BreadcrumbSegment[]; piece?: PieceCode }) {
  return (
    <View style={styles.breadcrumbRow}>
      {piece && <PieceBadge code={piece} size={22} />}
      <View style={styles.breadcrumbSegments}>
        {segments.map((segment, i) => (
          <View key={i} style={styles.breadcrumbSegment}>
            {i > 0 && <Text style={styles.breadcrumbSep}> / </Text>}
            {segment.onPress ? (
              // hitSlop brings the 18px-tall text up to a 48dp touch target.
              <Pressable onPress={segment.onPress} hitSlop={{ top: 15, bottom: 15, left: 6, right: 6 }} style={{ flexShrink: 1 }}>
                <MoveText text={segment.label} style={[styles.breadcrumb, styles.breadcrumbLink]} numberOfLines={1} />
              </Pressable>
            ) : (
              <MoveText text={segment.label} style={[styles.breadcrumb, { flexShrink: 1 }]} numberOfLines={1} />
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

// An empty list: what goes here and, through the button above or below it,
// how to fill it.
export function EmptyState({ text, title, icon }: { text: string; title?: string; icon?: IconName }) {
  return (
    <View style={styles.emptyState}>
      {icon && <IconTile name={icon} size={52} color={colors.textSecondary} />}
      {title ? <Text style={styles.emptyStateTitle}>{title}</Text> : null}
      <Text style={styles.emptyStateText}>{text}</Text>
    </View>
  );
}

export type ButtonVariant = 'primary' | 'gold' | 'secondary' | 'outline' | 'danger' | 'dangerOutline';

// A title starting with "+ " or "▶ " gets the drawn add / play icon instead
// of the glyph.
function splitIcon(title: string): { icon?: IconName; label: string } {
  if (title.startsWith('+ ')) return { icon: 'add', label: title.slice(2) };
  if (title.startsWith('▶ ')) return { icon: 'play', label: title.slice(2) };
  return { label: title };
}

const BUTTON_TEXT: Record<ButtonVariant, string> = {
  primary: colors.onPrimary,
  gold: colors.onGold,
  secondary: colors.textPrimary,
  outline: colors.textPrimary,
  danger: colors.onDanger,
  dangerOutline: colors.dangerText
};

export function BigButton({
  title,
  onPress,
  variant = 'primary',
  targetId,
  icon,
  disabled
}: {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  // Registers the button as a spotlight target for the tutorial.
  targetId?: string;
  icon?: IconName;
  disabled?: boolean;
}) {
  const targetRef = useTutorialTarget(targetId);
  const split = splitIcon(title);
  const iconName = icon ?? split.icon;
  const textColor = BUTTON_TEXT[variant];
  // On a secondary button the add icon is green: it marks the constructive action.
  const iconColor = variant === 'secondary' && iconName === 'add' ? colors.primaryText : textColor;
  return (
    <Pressable
      ref={targetRef}
      collapsable={false}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [bigStyles.base, bigStyles[variant], pressed && bigStyles.pressed, pressed && PRESSED_FILL[variant], disabled && bigStyles.disabled]}
    >
      {iconName && <Icon name={iconName} size={iconName === 'play' ? 20 : 22} color={iconColor} />}
      <Text style={[bigStyles.text, { color: textColor }]}>{split.label}</Text>
    </Pressable>
  );
}

const PRESSED_FILL: Record<ButtonVariant, object> = {
  primary: { backgroundColor: colors.primaryPressed },
  gold: { backgroundColor: colors.goldPressed },
  secondary: { backgroundColor: colors.controlPressed },
  outline: { backgroundColor: colors.control },
  danger: { backgroundColor: colors.dangerPressed },
  dangerOutline: { backgroundColor: colors.dangerSubtle }
};

export interface RowAction {
  key: string;
  icon: 'edit' | 'trash' | 'restore';
  label: string;
  onPress: () => void;
}

// Only one row's actions are open at a time: opening one closes the last.
let closeOpenRowMenu: (() => void) | null = null;

// The "⋮" on a list row: tapping it slides the row's actions out as icons on
// the same line (instead of a dropdown); the ⋮ turns into a ✕ to fold them
// away again. Choosing an action folds it away too.
export function RowMenu({ actions }: { actions: RowAction[] }) {
  const [open, setOpen] = useState(false);
  const anim = useRef(new Animated.Value(0)).current;
  const closeRef = useRef<() => void>(() => {});

  const run = useCallback(
    (toOpen: boolean) => {
      setOpen(toOpen);
      Animated.timing(anim, {
        toValue: toOpen ? 1 : 0,
        duration: 180,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false
      }).start();
    },
    [anim]
  );
  closeRef.current = () => run(false);

  useEffect(
    () => () => {
      if (closeOpenRowMenu === closeRef.current) closeOpenRowMenu = null;
    },
    []
  );

  function toggle() {
    if (open) {
      run(false);
      if (closeOpenRowMenu === closeRef.current) closeOpenRowMenu = null;
      return;
    }
    closeOpenRowMenu?.();
    closeOpenRowMenu = closeRef.current;
    run(true);
  }

  function choose(action: RowAction) {
    run(false);
    if (closeOpenRowMenu === closeRef.current) closeOpenRowMenu = null;
    action.onPress();
  }

  const fullWidth = actions.length * touchTarget;
  return (
    <View style={rowMenuStyles.wrap}>
      <Animated.View
        pointerEvents={open ? 'auto' : 'none'}
        style={[
          rowMenuStyles.actions,
          {
            width: anim.interpolate({ inputRange: [0, 1], outputRange: [0, fullWidth] }),
            opacity: anim
          }
        ]}
      >
        {actions.map((a) => (
          <Pressable
            key={a.key}
            onPress={() => choose(a)}
            accessibilityLabel={a.label}
            style={({ pressed }) => [rowMenuStyles.btn, pressed && { opacity: 0.6 }]}
          >
            <Icon name={a.icon} size={22} color={a.icon === 'trash' ? colors.dangerText : colors.textSecondary} />
          </Pressable>
        ))}
      </Animated.View>
      <Pressable
        onPress={toggle}
        hitSlop={4}
        accessibilityLabel={open ? 'Close actions' : 'Show actions'}
        style={({ pressed }) => [rowMenuStyles.btn, pressed && { opacity: 0.7 }]}
      >
        <Icon name={open ? 'close' : 'more'} size={open ? 20 : 22} color={colors.textSecondary} />
      </Pressable>
    </View>
  );
}

const rowMenuStyles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center' },
  actions: { flexDirection: 'row', overflow: 'hidden' },
  btn: { width: touchTarget, height: touchTarget, alignItems: 'center', justifyContent: 'center' }
});

// A small uppercase heading over a group (Settings, Home).
export function SectionLabel({ children }: { children: string }) {
  return <Text style={styles.sectionLabel}>{children}</Text>;
}

// A titled group on a settings-like screen: one surface card per topic, so
// every group looks the same (Settings: Account, Study, Boards, Lichess …).
export function Card({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <View style={cardStyles.card}>
      {title ? <Text style={cardStyles.heading} accessibilityRole="header">{title}</Text> : null}
      {children}
    </View>
  );
}

// A thin line between rows inside a Card.
export function Divider() {
  return <View style={cardStyles.divider} />;
}

export const cardStyles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.lg
  },
  heading: { color: colors.textPrimary, ...type.h2, marginBottom: spacing.sm },
  body: { color: colors.textSecondary, ...type.caption, marginBottom: spacing.md },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.borderStrong, marginVertical: spacing.xs }
});

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  screen: { flex: 1 },
  screenContent: { padding: spacing.lg, paddingBottom: spacing.xl, flexGrow: 1 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.lg, marginLeft: -spacing.xs, minHeight: touchTarget },
  title: { color: colors.textPrimary, ...type.h1, flex: 1 },
  titleInput: {
    padding: 0,
    borderBottomWidth: 2,
    borderBottomColor: colors.primary
  },
  breadcrumbRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: spacing.sm, minHeight: 24 },
  breadcrumb: { color: colors.textTertiary, ...type.caption },
  breadcrumbSep: { color: colors.textTertiary, ...type.caption, opacity: 0.6 },
  breadcrumbLink: { color: colors.textSecondary },
  breadcrumbSegments: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  breadcrumbSegment: { flexDirection: 'row', alignItems: 'center', maxWidth: '100%', flexShrink: 1 },
  iconBtn: {
    minWidth: touchTarget,
    minHeight: touchTarget,
    alignItems: 'center',
    justifyContent: 'center'
  },
  circle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.control,
    alignItems: 'center',
    justifyContent: 'center'
  },
  pressedDim: { opacity: 0.85 },
  emptyState: { paddingVertical: spacing.xxxl, paddingHorizontal: spacing.lg, alignItems: 'center', gap: spacing.sm },
  emptyStateTitle: { color: colors.textPrimary, ...type.h2, textAlign: 'center', marginTop: spacing.sm },
  emptyStateText: { color: colors.textSecondary, ...type.body, textAlign: 'center' },
  sectionLabel: { color: colors.textTertiary, ...type.micro, marginTop: spacing.xl, marginBottom: spacing.sm, marginLeft: spacing.xs }
});

const bigStyles = StyleSheet.create({
  // Pill-shaped CTAs.
  base: {
    width: '100%',
    flexDirection: 'row',
    gap: spacing.sm,
    borderRadius: radius.pill,
    paddingVertical: 14,
    paddingHorizontal: spacing.xl,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.md
  },
  primary: { backgroundColor: colors.primary },
  gold: { backgroundColor: colors.gold },
  secondary: { backgroundColor: colors.control },
  outline: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.borderStrong },
  danger: { backgroundColor: colors.danger },
  dangerOutline: { backgroundColor: 'transparent', borderWidth: 1, borderColor: 'rgba(244,124,124,0.45)' },
  pressed: { transform: [{ scale: 0.985 }] },
  disabled: { opacity: 0.4 },
  text: { ...type.bodyStrong, fontFamily: fontFamily.semibold }
});

export const rowStyles = StyleSheet.create({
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
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, paddingLeft: spacing.md, paddingRight: spacing.sm, minHeight: 68 },
  title: { color: colors.textPrimary, ...type.bodyStrong },
  subtitle: { color: colors.textSecondary, ...type.caption, marginTop: 2 },
  menuBtn: { width: touchTarget, height: touchTarget, alignItems: 'center', justifyContent: 'center' }
});
