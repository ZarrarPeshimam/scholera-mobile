import { StyleSheet, Text, View } from 'react-native';
import { spacing, type } from '../constants/theme';
import Button from './Button';

export default function EmptyState({ title, message, actionLabel, onAction }) {
  return (
    <View style={styles.container}>
      <Text style={[type.heading, styles.center]}>{title}</Text>
      {message ? <Text style={[type.body, styles.message, styles.center]}>{message}</Text> : null}
      {actionLabel ? <Button label={actionLabel} variant="secondary" onPress={onAction} style={styles.button} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.xl, alignItems: 'center' },
  center: { textAlign: 'center' },
  message: { marginTop: spacing.sm },
  button: { marginTop: spacing.lg },
});
