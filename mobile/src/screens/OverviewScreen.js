import { useNavigation } from '@react-navigation/native';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Button from '../components/Button';
import Card from '../components/Card';
import DistributionChart from '../components/DistributionChart';
import ErrorBanner from '../components/ErrorBanner';
import ErrorState from '../components/ErrorState';
import LoadingState from '../components/LoadingState';
import ScreenHeader from '../components/ScreenHeader';
import StatCard from '../components/StatCard';
import { colors, spacing, tones, type } from '../constants/theme';
import { useCourse } from '../hooks/CourseProvider';
import { useLargeText } from '../hooks/useLargeText';
import { formatPercent, pluralize } from '../utils/format';

function SectionTitle({ children }) {
  return (
    <Text style={styles.sectionTitle} accessibilityRole="header">
      {children}
    </Text>
  );
}

export default function OverviewScreen() {
  const navigation = useNavigation();
  const { status, course, summary, error, refreshError, isRefreshing, retryAttempt, retry, refresh } = useCourse();
  const stacked = useLargeText();

  const openGradebook = (filter = 'all') => navigation.navigate('Gradebook', { filter, nonce: Date.now() });

  let body;
  if (status === 'loading') {
    body = (
      <LoadingState
        message="Loading course overview…"
        detail={retryAttempt > 0 ? `Retrying (attempt ${retryAttempt + 1})` : undefined}
      />
    );
  } else if (status === 'error') {
    body = <ErrorState title="Couldn't load the course" error={error} onRetry={retry} />;
  } else {
    const s = summary;
    body = (
      <View style={styles.content}>
        {refreshError ? (
          <ErrorBanner message="Couldn't refresh. Showing the last data we loaded." onRetry={refresh} />
        ) : null}

        <Card style={styles.hero}>
          <Text style={styles.code}>{course.code}</Text>
          <Text style={type.title}>{course.name}</Text>
          <Text style={styles.meta}>{course.term}</Text>
          <Text style={styles.meta}>Instructor: {course.instructor}</Text>
          <Text style={styles.meta}>
            {pluralize(s.totalStudents, 'student')} enrolled, {pluralize(s.assessmentCount, 'assessment')}
          </Text>
        </Card>

        <SectionTitle>Class snapshot</SectionTitle>
        <View style={styles.grid}>
          <StatCard label="Total students" value={String(s.totalStudents)} caption={`${s.assessmentCount} assessments each`} stacked={stacked} />
          <StatCard
            label="Class average"
            value={formatPercent(s.average)}
            caption={`Median ${formatPercent(s.median)}`}
            stacked={stacked}
          />
          <StatCard
            label={`Below ${s.threshold}%`}
            value={String(s.belowCount)}
            caption={`${formatPercent(s.belowShare, 0)} of the class is at risk`}
            tone={s.belowCount > 0 ? 'danger' : 'success'}
            stacked={stacked}
          />
          <StatCard
            label="Missing assessments"
            value={String(s.missingCount)}
            caption={`of ${s.totalResults} expected submissions`}
            tone={s.missingCount > 0 ? 'danger' : 'success'}
            stacked={stacked}
          />
          <StatCard
            label="Pending grading"
            value={String(s.pendingCount)}
            caption="submissions not graded yet"
            tone={s.pendingCount > 0 ? 'warning' : 'success'}
            stacked={stacked}
          />
          <StatCard
            label="Late submissions"
            value={String(s.lateCount)}
            caption="penalty applied to each"
            tone={s.lateCount > 0 ? 'warning' : 'neutral'}
            stacked={stacked}
          />
        </View>

        <View style={styles.actions}>
          <Button label="Open gradebook" onPress={() => openGradebook('all')} accessibilityHint="Shows all students and their grades" />
          {s.belowCount > 0 ? (
            <Button
              label={`Review ${pluralize(s.belowCount, 'student')} below ${s.threshold}%`}
              variant="secondary"
              onPress={() => openGradebook('below60')}
            />
          ) : null}
        </View>

        <SectionTitle>Grade distribution</SectionTitle>
        <Card>
          <DistributionChart bands={s.distribution} maxCount={s.maxBand} threshold={s.threshold} stacked={stacked} />
          <Text style={styles.footnote}>Based on each student&apos;s total grade out of 100% (missing and pending work count as 0 until graded).</Text>
        </Card>

        {s.insights.length > 0 ? (
          <>
            <SectionTitle>Insights</SectionTitle>
            <Card style={styles.insights}>
              {s.insights.map((insight, index) => (
                <View key={insight.id} style={[styles.insight, index < s.insights.length - 1 && styles.insightDivider]}>
                  <Text style={[styles.insightTitle, insight.tone && { color: tones[insight.tone].fg }]}>{insight.title}</Text>
                  <Text style={type.body}>{insight.body}</Text>
                </View>
              ))}
            </Card>
          </>
        ) : null}

        <SectionTitle>Assessment breakdown</SectionTitle>
        <Card style={styles.insights}>
          {s.assessmentStats.map((a, index) => {
            const counts = a.statusCounts;
            const parts = [
              counts.missing ? `${counts.missing} missing` : null,
              counts.late ? `${counts.late} late` : null,
              counts.pending ? `${counts.pending} pending` : null,
            ].filter(Boolean);
            return (
              <View
                key={a.assessmentId}
                style={[styles.insight, index < s.assessmentStats.length - 1 && styles.insightDivider]}
                accessible
                accessibilityLabel={`${a.name}: average ${formatPercent(a.averagePercentage)}. ${parts.length ? parts.join(', ') : 'No outstanding work'}`}
              >
                <View style={styles.assessmentTop}>
                  <Text style={styles.assessmentName}>{a.name}</Text>
                  <Text style={styles.assessmentAvg}>{formatPercent(a.averagePercentage)} avg</Text>
                </View>
                <Text style={type.caption}>{parts.length ? parts.join(', ') : 'No outstanding work'}</Text>
              </View>
            );
          })}
        </Card>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={refresh} tintColor={colors.accent} colors={[colors.accent]} />}
      >
        <ScreenHeader title="Overview" subtitle="Course performance at a glance" />
        {body}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  scroll: { paddingBottom: spacing.xxl, flexGrow: 1 },
  content: { paddingHorizontal: spacing.lg, gap: spacing.sm },
  hero: { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder },
  code: { ...type.eyebrow, marginBottom: 2 },
  meta: { ...type.body, color: colors.textMuted, marginTop: 2 },
  sectionTitle: { ...type.heading, marginTop: spacing.xl - spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  actions: { gap: spacing.sm, marginTop: spacing.sm },
  footnote: { ...type.caption, color: colors.textSubtle, marginTop: spacing.sm },
  insights: { paddingVertical: spacing.xs },
  insight: { paddingVertical: spacing.md },
  insightDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  insightTitle: { ...type.captionStrong, color: colors.textMuted, marginBottom: 2 },
  assessmentTop: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  assessmentName: { ...type.bodyStrong, flexShrink: 1, marginRight: spacing.sm },
  assessmentAvg: { ...type.bodyStrong, fontVariant: ['tabular-nums'] },
});
