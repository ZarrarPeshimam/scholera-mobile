import { StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing, tones, type } from '../constants/theme';

// One headline number with a label and a short explanation. Tone colours the number only.
export default function StatCard({ label, value, caption, tone = 'neutral', stacked = false }) {
  const color = tone === 'neutral' ? colors.text : tones[tone].fg;
  return (
    <View
      style={[styles.card, stacked ? styles.full : styles.half]}
      accessible
      accessibilityLabel={`${label}: ${value}${caption ? `. ${caption}` : ''}`}
    >
      <Text style={styles.label}>{label}</Text>
      <Text style={[styles.value, { color }]}>{value}</Text>
      {caption ? <Text style={styles.caption}>{caption}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.md,
  },
  half: { flexGrow: 1, flexBasis: '45%' },
  full: { flexBasis: '100%' },
  label: { ...type.captionStrong },
  value: { fontSize: 26, lineHeight: 32, fontWeight: '700', marginTop: 2 },
  caption: { ...type.caption, color: colors.textSubtle, marginTop: 2 },
});
