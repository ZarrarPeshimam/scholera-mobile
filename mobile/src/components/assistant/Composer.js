import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import Button from '../Button';
import { MAX_MESSAGE_LENGTH } from '../../constants/assistant';
import { MIN_TOUCH, colors, radius, spacing, type } from '../../constants/theme';

// Message box + Send. Send is disabled while a request is running or the box is empty,
// so a message can't be submitted twice.
export default function Composer({ onSend, busy }) {
  const [text, setText] = useState('');
  const canSend = text.trim().length > 0 && !busy;

  const submit = () => {
    if (!canSend) return;
    if (onSend(text)) setText('');
  };

  const handleKeyPress = (e) => {
    if (e?.nativeEvent?.key === 'Enter' && !e.nativeEvent.shiftKey) {
      e.preventDefault?.();
      submit();
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Ask about this class"
          placeholderTextColor={colors.textSubtle}
          style={styles.input}
          multiline
          maxLength={MAX_MESSAGE_LENGTH}
          accessibilityLabel="Question about this class"
          returnKeyType="send"
          submitBehavior="submit"
          onSubmitEditing={submit}
          onKeyPress={handleKeyPress}
        />
        <Button label="Send" onPress={submit} disabled={!canSend} accessibilityHint="Sends your question" style={styles.send} />
      </View>
      {text.length >= MAX_MESSAGE_LENGTH - 100 ? (
        <Text style={styles.counter} accessibilityLiveRegion="polite">
          {text.length}/{MAX_MESSAGE_LENGTH}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, backgroundColor: colors.card, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  input: { ...type.body, flex: 1, minHeight: MIN_TOUCH, maxHeight: 120, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  send: { paddingHorizontal: spacing.lg, borderRadius: radius.lg },
  counter: { ...type.caption, textAlign: 'right', marginTop: spacing.xs },
});
