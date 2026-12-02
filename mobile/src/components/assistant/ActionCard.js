import { StyleSheet, Text, View } from 'react-native';
import Button from '../Button';
import { colors, radius, spacing, type } from '../../constants/theme';

// An app action the assistant offered. Nothing happens until the teacher taps the button.
// `compact` hides the summary line when the same student is already shown in a result card above.
export default function ActionCard({ action, opened, onConfirm, compact = false }) {
  const buttonLabel = action.type === 'OPEN_STUDENT' ? 'Open profile' : 'Open Gradebook';
  return (
    <View style={styles.card}>
      <Text style={styles.label}>{action.label}</Text>
      {action.summary && !compact ? <Text style={styles.summary}>{action.summary}</Text> : null}
      <Button
        label={opened ? `${buttonLabel} again` : buttonLabel}
        onPress={onConfirm}
        accessibilityHint="Leaves this chat and opens the screen"
        style={styles.button}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.accentSoft, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.accentBorder, padding: spacing.md },
  label: { ...type.bodyStrong, color: colors.accentPressed },
  summary: { ...type.caption, color: colors.textMuted, marginTop: 2 },
  button: { marginTop: spacing.md, alignSelf: 'flex-start' },
});
