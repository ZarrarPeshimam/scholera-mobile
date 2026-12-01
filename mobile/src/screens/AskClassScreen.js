import { useCallback, useRef } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import ChatMessage, { TypingBubble } from '../components/assistant/ChatMessage';
import Composer from '../components/assistant/Composer';
import SuggestedPrompts from '../components/assistant/SuggestedPrompts';
import Card from '../components/Card';
import ScreenHeader from '../components/ScreenHeader';
import { SUGGESTED_PROMPTS } from '../constants/assistant';
import { MIN_TOUCH, colors, spacing, type } from '../constants/theme';
import { useCourse } from '../hooks/CourseProvider';
import { useAssistantChat } from '../hooks/useAssistantChat';

export default function AskClassScreen({ navigation }) {
  const { course, assessmentsById } = useCourse();
  const listRef = useRef(null);
  const { messages, isSending, send, retry, clear, markActionOpened } = useAssistantChat({
    knownAssessmentIds: course ? Object.keys(assessmentsById) : undefined,
  });

  const subtitle = course ? `${course.code} · ${course.name}` : 'Class assistant';

  // Student rows in result cards go straight to that student's detail screen (a tap is the confirmation).
  const openStudent = useCallback(
    (student) => navigation.navigate('StudentDetail', { student: { id: student.id, name: student.name, rollNumber: student.rollNumber } }),
    [navigation],
  );

  // Actions were validated when the reply arrived; the navigation call is built from known screen names only.
  const confirmAction = useCallback(
    (message) => {
      const { name, params } = message.action.navigation;
      markActionOpened(message.id);
      if (name === 'Gradebook') navigation.navigate('Gradebook', { ...params, nonce: Date.now() });
      else if (name === 'StudentDetail') navigation.navigate('StudentDetail', params);
    },
    [navigation, markActionOpened],
  );

  const renderItem = useCallback(
    ({ item }) => (
      <ChatMessage message={item} disabled={isSending} onRetry={retry} onOpenStudent={openStudent} onConfirmAction={confirmAction} />
    ),
    [isSending, retry, openStudent, confirmAction],
  );

  const empty = (
    <View style={styles.empty}>
      <Card>
        <Text style={styles.emptyTitle} accessibilityRole="header">
          Ask about {course?.code ?? 'your class'}
        </Text>
        <Text style={styles.emptyBody}>
          I can look up grades, missing, pending and late work, and individual students. I can&apos;t change any grades.
        </Text>
      </Card>
      <Text style={styles.sectionLabel}>Try asking</Text>
      <SuggestedPrompts prompts={SUGGESTED_PROMPTS} onPick={send} disabled={isSending} />
    </View>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.headerRow}>
          <View style={styles.flex}>
            <ScreenHeader title="Ask Class" subtitle={subtitle} />
          </View>
          {messages.length > 0 ? (
            <Pressable onPress={clear} accessibilityRole="button" accessibilityLabel="Clear chat" style={styles.clear}>
              <Text style={styles.clearText}>Clear</Text>
            </Pressable>
          ) : null}
        </View>

        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(m) => m.id}
          renderItem={renderItem}
          ListEmptyComponent={empty}
          ListFooterComponent={isSending ? <TypingBubble /> : null}
          ItemSeparatorComponent={Separator}
          contentContainerStyle={styles.listContent}
          onContentSizeChange={() => messages.length > 0 && listRef.current?.scrollToEnd({ animated: true })}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        />

        <Composer onSend={send} busy={isSending} />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const Separator = () => <View style={styles.separator} />;

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  headerRow: { flexDirection: 'row', alignItems: 'center' },
  clear: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH, justifyContent: 'center', paddingHorizontal: spacing.lg },
  clearText: { ...type.bodyStrong, color: colors.accent },
  listContent: { flexGrow: 1, paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  separator: { height: spacing.md },
  empty: { gap: spacing.md },
  emptyTitle: { ...type.heading },
  emptyBody: { ...type.body, color: colors.textMuted, marginTop: spacing.sm },
  sectionLabel: { ...type.captionStrong, marginTop: spacing.sm },
});
