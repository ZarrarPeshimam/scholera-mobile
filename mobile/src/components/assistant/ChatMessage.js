import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Button from '../Button';
import { colors, radius, shadow, spacing, tones, type } from '../../constants/theme';
import ActionCard from './ActionCard';
import { showsActionStudent } from '../../utils/resultCards';
import { StatsResultCard, StudentResultsCard } from './ResultCards';

// One turn. User messages are right-aligned accent bubbles; assistant messages are white
// bubbles followed by structured result cards and (optionally) an action card.
export default function ChatMessage({ message, disabled, onRetry, onOpenStudent, onConfirmAction }) {
  if (message.role === 'user') {
    return (
      <View style={styles.userWrap}>
        <Text style={styles.sender} importantForAccessibility="no">You</Text>
        <View style={styles.userBubble} accessible accessibilityLabel={`You: ${message.text}`}>
          <Text style={styles.userText}>{message.text}</Text>
        </View>
        {message.failed ? (
          <View style={styles.error} accessibilityRole="alert">
            <Text style={styles.errorText}>{message.error?.message}</Text>
            {message.error?.retryable ? (
              <Button label="Retry" variant="secondary" onPress={() => onRetry(message.id)} disabled={disabled} style={styles.retry} />
            ) : (
              <Text style={styles.errorHint}>Retrying won&apos;t help. You can edit the question and send it again.</Text>
            )}
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.assistantWrap}>
      <Text style={styles.sender} importantForAccessibility="no">Scholera Assistant</Text>
      <View style={styles.assistantBubble} accessible accessibilityLabel={`Assistant: ${message.text}`}>
        <Text style={styles.assistantText}>{message.text}</Text>
      </View>
      {message.results.map((card, index) =>
        card.kind === 'students' ? (
          <StudentResultsCard key={index} card={card} onOpenStudent={onOpenStudent} />
        ) : (
          <StatsResultCard key={index} card={card} />
        ),
      )}
      {message.action ? (
        <ActionCard action={message.action} opened={message.actionOpened} compact={showsActionStudent(message)} onConfirm={() => onConfirmAction(message)} />
      ) : null}
    </View>
  );
}

export function TypingBubble() {
  return (
    <View style={[styles.assistantWrap, styles.typingWrap]}>
      <View style={[styles.assistantBubble, styles.typing]} accessibilityLiveRegion="polite" accessible accessibilityLabel="Assistant is checking the gradebook">
        <ActivityIndicator color={colors.accent} />
        <Text style={styles.typingText}>Checking the gradebook…</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  userWrap: { alignItems: 'flex-end', gap: spacing.xs },
  sender: { ...type.eyebrow, color: colors.textMuted, marginHorizontal: spacing.xs },
  userBubble: { maxWidth: '85%', backgroundColor: colors.accent, borderRadius: radius.lg, borderTopRightRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.md - 2 },
  userText: { ...type.body, color: colors.onAccent },
  assistantWrap: { alignItems: 'stretch', gap: spacing.sm, maxWidth: '100%' },
  assistantBubble: { alignSelf: 'flex-start', maxWidth: '94%', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, borderTopLeftRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.md - 2, ...shadow.card },
  assistantText: { ...type.body },
  typingWrap: { marginTop: spacing.md },
  typing: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  typingText: { ...type.caption },
  error: { alignSelf: 'flex-end', maxWidth: '92%', backgroundColor: tones.danger.bg, borderColor: tones.danger.border, borderWidth: 1, borderRadius: radius.md, padding: spacing.md },
  errorText: { ...type.body, color: tones.danger.fg },
  errorHint: { ...type.caption, color: tones.danger.fg, marginTop: spacing.xs },
  retry: { marginTop: spacing.sm, alignSelf: 'flex-start' },
});
