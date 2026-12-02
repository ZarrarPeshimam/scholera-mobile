import { StyleSheet, Text, View } from 'react-native';
import { cardSurface, colors, spacing, tones, type } from '../constants/theme';

// One headline number with a label and a short explanation. Tone colours the number only.
export default function StatCard({ label, value, caption, tone = 'neutral', stacked = false }) {
  const color = tone === 'neutral' ? colors.text : tones[tone].fg;
  // The tone also tints a left accent bar; the figure and caption carry the meaning in text.
  const bar = tone === 'neutral' ? colors.accentBorder : tones[tone].border;
  return (
    <View
      style={[styles.card, { borderLeftColor: bar }, stacked ? styles.full : styles.half]}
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
    ...cardSurface,
    padding: spacing.md,
    borderLeftWidth: 4,
  },
  half: { flexGrow: 1, flexBasis: '45%' },
  full: { flexBasis: '100%' },
  label: { ...type.captionStrong },
  value: { fontSize: 26, lineHeight: 32, fontWeight: '700', marginTop: 2 },
  caption: { ...type.caption, color: colors.textSubtle, marginTop: 2 },
});
