import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Badge from '../components/Badge';
import Card from '../components/Card';
import ScreenHeader from '../components/ScreenHeader';
import { colors, radius, spacing, type } from '../constants/theme';

// Placeholder for Phase 3. Intentionally has no AI/network behaviour.
const EXAMPLES = [
  'Which students are at risk of failing, and why?',
  'Who has missing work on more than one assessment?',
  'Which assessment did the class find hardest?',
  'Summarize how Ava Patel is doing this term.',
];

export default function AskClassScreen() {
  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <ScreenHeader title="Ask Class" subtitle="Class assistant" />
        <View style={styles.content}>
          <Card>
            <Badge label="Coming in the next phase" tone="info" />
            <Text style={styles.heading}>Ask questions about your class in plain language</Text>
            <Text style={styles.body}>
              The class assistant will answer questions using this course&apos;s grades, so you can find students who need attention without
              scanning the gradebook. It isn&apos;t available yet.
            </Text>
          </Card>

          <Text style={styles.sectionTitle} accessibilityRole="header">
            Examples of what you will be able to ask
          </Text>
          <Card style={styles.examples}>
            {EXAMPLES.map((example, index) => (
              <Text key={example} style={[styles.example, index < EXAMPLES.length - 1 && styles.exampleDivider]}>
                {example}
              </Text>
            ))}
          </Card>

          <View
            style={styles.disabledInput}
            accessible
            accessibilityState={{ disabled: true }}
            accessibilityLabel="Question box, not available yet"
          >
            <Text style={styles.disabledText}>Ask about this class (not available yet)</Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  scroll: { paddingBottom: spacing.xxl },
  content: { paddingHorizontal: spacing.lg, gap: spacing.md },
  heading: { ...type.heading, marginTop: spacing.md },
  body: { ...type.body, color: colors.textMuted, marginTop: spacing.sm },
  sectionTitle: { ...type.heading, marginTop: spacing.md },
  examples: { paddingVertical: spacing.xs },
  example: { ...type.body, paddingVertical: spacing.md },
  exampleDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  disabledInput: {
    minHeight: 48,
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.track,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  disabledText: { ...type.body, color: colors.textSubtle },
});
