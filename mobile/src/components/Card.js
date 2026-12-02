import { StyleSheet, View } from 'react-native';
import { cardSurface, shadow, spacing } from '../constants/theme';

export default function Card({ children, style }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  card: {
    ...cardSurface,
    ...shadow.card,
    padding: spacing.lg,
  },
});
