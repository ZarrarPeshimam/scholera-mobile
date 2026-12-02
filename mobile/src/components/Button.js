import { Pressable, StyleSheet, Text } from 'react-native';
import { MIN_TOUCH, colors, radius, spacing, type } from '../constants/theme';

// variant: 'primary' (filled purple) | 'secondary' (outlined). Grows vertically with large text.
export default function Button({ label, onPress, variant = 'primary', disabled = false, style, accessibilityHint }) {
  const primary = variant === 'primary';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.base,
        primary ? styles.primary : styles.secondary,
        pressed && (primary ? styles.primaryPressed : styles.secondaryPressed),
        disabled && styles.disabled,
        style,
      ]}
    >
      <Text style={[styles.label, primary ? styles.primaryLabel : styles.secondaryLabel]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: MIN_TOUCH,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: { backgroundColor: colors.accent },
  primaryPressed: { backgroundColor: colors.accentPressed },
  secondary: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.accentBorder },
  secondaryPressed: { backgroundColor: colors.accentSoft },
  disabled: { opacity: 0.5 },
  label: { ...type.bodyStrong, textAlign: 'center' },
  primaryLabel: { color: colors.onAccent },
  secondaryLabel: { color: colors.accent },
});
