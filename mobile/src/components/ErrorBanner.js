import { StyleSheet, Text, View } from 'react-native';
import { radius, spacing, tones, type } from '../constants/theme';
import Button from './Button';

// Inline notice shown above existing content when a refresh/next-page request fails.
// The data already on screen is kept.
export default function ErrorBanner({ message, onRetry, retryLabel = 'Retry', style }) {
  return (
    <View style={[styles.banner, style]} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Text style={styles.message}>{message}</Text>
      {onRetry ? <Button label={retryLabel} variant="secondary" onPress={onRetry} style={styles.button} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: tones.danger.bg,
    borderColor: tones.danger.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  message: { ...type.body, color: tones.danger.fg },
  button: { marginTop: spacing.sm, alignSelf: 'flex-start' },
});
