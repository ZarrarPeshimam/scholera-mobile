import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { STUDENT_DETAIL_EXPECTED_MS } from '../constants/gradebook';
import { colors, radius, spacing, type } from '../constants/theme';
import { useElapsedMs } from '../hooks/useElapsedSeconds';
import Card from './Card';

// The detail endpoint takes ~5s on purpose. This shows that the app is working:
// a spinner, a live seconds counter, a progress bar, an honest status message and placeholder rows.
export default function StudentDetailLoading({ retryAttempt = 0 }) {
  const elapsed = useElapsedMs(true);
  const seconds = Math.floor(elapsed / 1000);
  // Fills toward ~90% over the expected time, then waits (we can't know the true progress).
  const progress = Math.min(0.9, elapsed / (STUDENT_DETAIL_EXPECTED_MS * 1.1));

  let message = 'Loading full grade breakdown. This usually takes about 5 seconds.';
  if (retryAttempt > 0) message = `The connection hiccuped. Retrying automatically (attempt ${retryAttempt + 1}).`;
  else if (elapsed > STUDENT_DETAIL_EXPECTED_MS + 2500) message = 'Still working. The server is slower than usual, please keep this screen open.';

  return (
    <View>
      <Card style={styles.card}>
        <View style={styles.titleRow}>
          <ActivityIndicator color={colors.accent} />
          <Text style={styles.title} accessibilityRole="header">
            Fetching student details
          </Text>
        </View>
        <Text style={styles.message} accessibilityLiveRegion="polite">
          {message}
        </Text>
        <View
          style={styles.track}
          accessibilityRole="progressbar"
          accessibilityLabel="Loading student details"
          accessibilityValue={{ text: `${seconds} seconds elapsed` }}
        >
          <View style={[styles.fill, { width: `${Math.round(progress * 100)}%` }]} />
        </View>
        <Text style={styles.elapsed}>{seconds}s elapsed</Text>
      </Card>

      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Card style={styles.skeletonCard}>
          {[0, 1, 2, 3, 4].map((i) => (
            <View key={i} style={styles.skeletonRow}>
              <View style={[styles.bar, { width: `${55 - i * 4}%` }]} />
              <View style={[styles.bar, styles.barShort]} />
            </View>
          ))}
        </Card>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: spacing.md },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  title: { ...type.heading, flexShrink: 1 },
  message: { ...type.body, marginTop: spacing.md },
  track: { height: 8, borderRadius: radius.pill, backgroundColor: colors.track, overflow: 'hidden', marginTop: spacing.md },
  fill: { height: 8, backgroundColor: colors.accent, borderRadius: radius.pill },
  elapsed: { ...type.caption, marginTop: spacing.sm },
  skeletonCard: { paddingVertical: spacing.sm },
  skeletonRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: spacing.md },
  bar: { height: 12, borderRadius: radius.sm, backgroundColor: colors.track },
  barShort: { width: '16%' },
});
