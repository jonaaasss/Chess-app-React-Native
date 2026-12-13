import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from './AppText';
import { colors, type } from '../theme';

// The whole row is the switch: tapping the label or its description toggles
// too, not just the small switch itself.
export function ToggleRow({
  label,
  value,
  onToggle,
  description
}: {
  label: string;
  value: boolean;
  onToggle: () => void;
  description?: string;
}) {
  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={label}
      style={({ pressed }) => [styles.toggleRow, pressed && styles.toggleRowPressed]}
    >
      <View style={{ flex: 1 }}>
        <Text style={styles.label}>{label}</Text>
        {description ? <Text style={styles.description}>{description}</Text> : null}
      </View>
      <View style={[styles.toggle, value && styles.toggleOn]}>
        <View style={[styles.toggleThumb, value && styles.toggleThumbOn]} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingVertical: 10,
    borderRadius: 10
  },
  toggleRowPressed: { opacity: 0.7 },
  label: { color: colors.textPrimary, ...type.bodyStrong },
  description: { color: colors.textSecondary, ...type.caption, marginTop: 2 },
  // Off: a visible track with a grey thumb; on: brand green with a white one.
  toggle: { width: 48, height: 28, borderRadius: 14, backgroundColor: colors.control, borderWidth: 1, borderColor: colors.borderStrong, justifyContent: 'center' },
  toggleOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  toggleThumb: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.textSecondary, marginLeft: 3 },
  toggleThumbOn: { marginLeft: 23, backgroundColor: '#ffffff' }
});
