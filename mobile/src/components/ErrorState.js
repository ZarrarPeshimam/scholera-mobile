import { StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing, tones, type } from '../constants/theme';
import Button from './Button';

function friendlyHint(error) {
  if (!error) return null;
  if (error.code === 'SIMULATED_FAILURE') return 'This server fails some requests on purpose. Trying again usually works.';
  if (error.code === 'NETWORK_ERROR') return 'Check that the backend is running and that the app points to the right address.';
  return null;
}

// Full-area error with a retry action (used when there is nothing to show yet).
export default function ErrorState({ title = 'Something went wrong', error, onRetry, retryLabel = 'Try again' }) {
  const hint = friendlyHint(error);
  return (
    <View style={styles.container} accessibilityLiveRegion="polite">
      <View style={styles.panel}>
        <Text style={styles.title}>{title}</Text>
        {error?.message ? <Text style={styles.message}>{error.message}</Text> : null}
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
        {onRetry ? <Button label={retryLabel} onPress={onRetry} style={styles.button} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.lg },
  panel: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: tones.danger.border,
    padding: spacing.lg,
  },
  title: { ...type.heading, color: tones.danger.fg },
  message: { ...type.body, marginTop: spacing.sm },
  hint: { ...type.caption, marginTop: spacing.sm },
  button: { marginTop: spacing.lg },
});
