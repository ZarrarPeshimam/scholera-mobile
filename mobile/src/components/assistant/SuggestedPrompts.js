import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MIN_TOUCH, colors, radius, spacing, type } from '../../constants/theme';

export default function SuggestedPrompts({ prompts, onPick, disabled }) {
  return (
    <View style={styles.list}>
      {prompts.map((prompt) => (
        <Pressable
          key={prompt}
          onPress={() => onPick(prompt)}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={`Ask: ${prompt}`}
          style={({ pressed }) => [styles.chip, pressed && styles.pressed, disabled && styles.disabled]}
        >
          <Text style={styles.text}>{prompt}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.sm },
  chip: { minHeight: MIN_TOUCH, justifyContent: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  pressed: { backgroundColor: colors.accentSoft },
  disabled: { opacity: 0.5 },
  text: { ...type.body, color: colors.accent, fontWeight: '600' },
});
