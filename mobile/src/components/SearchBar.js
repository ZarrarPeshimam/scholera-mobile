import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { MIN_TOUCH, colors, radius, spacing, type } from '../constants/theme';

export default function SearchBar({ value, onChangeText, placeholder = 'Search students by name' }) {
  return (
    <View style={styles.wrapper}>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textSubtle}
        style={styles.input}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        clearButtonMode="never"
        accessibilityLabel="Search students by name"
        // Let large system text show fully instead of clipping inside the field.
        multiline={false}
      />
      {value ? (
        <Pressable onPress={() => onChangeText('')} accessibilityRole="button" accessibilityLabel="Clear search" style={styles.clear}>
          <Text style={styles.clearText}>Clear</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    minHeight: MIN_TOUCH + 4,
    paddingLeft: spacing.lg,
  },
  input: { flex: 1, ...type.body, paddingVertical: spacing.sm },
  clear: { minHeight: MIN_TOUCH, justifyContent: 'center', paddingHorizontal: spacing.md },
  clearText: { ...type.captionStrong, color: colors.accent },
});
