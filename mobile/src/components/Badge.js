import { StyleSheet, Text, View } from 'react-native';
import { radius, spacing, tones } from '../constants/theme';

// Small text pill. Always contains text so meaning never depends on colour alone.
export default function Badge({ label, tone = 'neutral', style }) {
  const palette = tones[tone] || tones.neutral;
  return (
    <View style={[styles.badge, { backgroundColor: palette.bg, borderColor: palette.border }, style]}>
      <Text style={[styles.label, { color: palette.fg }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    borderRadius: radius.pill,
    borderWidth: 1,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 3,
    alignSelf: 'flex-start',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    maxWidth: '100%',
  },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '600', includeFontPadding: false },
});
