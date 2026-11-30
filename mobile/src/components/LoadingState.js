import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { colors, spacing, type } from '../constants/theme';

export default function LoadingState({ message = 'Loading…', detail }) {
  return (
    <View style={styles.container} accessibilityLiveRegion="polite" accessible accessibilityLabel={message}>
      <ActivityIndicator size="large" color={colors.accent} />
      <Text style={styles.message}>{message}</Text>
      {detail ? <Text style={styles.detail}>{detail}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', justifyContent: 'center', padding: spacing.xxl },
  message: { ...type.bodyStrong, marginTop: spacing.md, textAlign: 'center' },
  detail: { ...type.caption, marginTop: spacing.xs, textAlign: 'center' },
});
