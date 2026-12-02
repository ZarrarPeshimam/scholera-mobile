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
  chip: { minHeight: MIN_TOUCH, justifyContent: 'center', backgroundColor: colors.accentSoft, borderWidth: 1, borderColor: colors.accentBorder, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  pressed: { backgroundColor: colors.accentBorder },
  disabled: { opacity: 0.5 },
  text: { ...type.body, color: colors.accentPressed, fontWeight: '600' },
});
