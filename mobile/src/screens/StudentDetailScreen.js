import { ScrollView, StyleSheet, Text, View } from 'react-native';
import AssessmentRow from '../components/AssessmentRow';
import Badge from '../components/Badge';
import Card from '../components/Card';
import ErrorState from '../components/ErrorState';
import StudentDetailLoading from '../components/StudentDetailLoading';
import { colors, radius, spacing, tones, type } from '../constants/theme';
import { useLargeText } from '../hooks/useLargeText';
import { useStudentDetail } from '../hooks/useStudentDetail';
import { formatPercent, pluralize } from '../utils/format';
import { getRollNumber, gradeTone, isAtRisk } from '../utils/students';

function SummaryTile({ label, value, tone, stacked }) {
  const color = tone === 'neutral' ? colors.text : tones[tone].fg;
  return (
    <View
      style={[styles.tile, { borderTopColor: tone === 'neutral' ? colors.border : tones[tone].border }, stacked && styles.tileFull]}
      accessible
      accessibilityLabel={`${label}: ${value}`}
    >
      <Text style={[styles.tileValue, { color }]}>{value}</Text>
      <Text style={styles.tileLabel}>{label}</Text>
    </View>
  );
}

export default function StudentDetailScreen({ route }) {
  const { student: preview } = route.params;
  const stacked = useLargeText();
  const { status, data: student, error, retryAttempt, retry } = useStudentDetail(preview.id);

  const name = student?.name ?? preview.name;
  const roll = getRollNumber(student ?? preview);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {/* Identity comes from the gradebook row, so it is visible during the 5 second request. */}
      <Card style={styles.identity}>
        <Text style={type.title} accessibilityRole="header">
          {name}
        </Text>
        <Text style={styles.roll}>Roll number {roll}</Text>
        {student?.email ? <Text style={styles.email}>{student.email}</Text> : null}
      </Card>

      {status === 'loading' ? <StudentDetailLoading retryAttempt={retryAttempt} /> : null}

      {status === 'error' ? <ErrorState title="Couldn't load student details" error={error} onRetry={retry} /> : null}

      {status === 'success' ? <Loaded student={student} stacked={stacked} /> : null}
    </ScrollView>
  );
}

function Loaded({ student, stacked }) {
  const { summary } = student;
  const grade = student.currentGrade;
  const atRisk = isAtRisk(grade);
  const gradeColor = gradeTone(grade) === 'neutral' ? colors.text : tones[gradeTone(grade)].fg;
  const hasAttention = summary.missingWork.length + summary.lateWork.length + summary.pendingWork.length > 0;

  return (
    <View style={styles.sections}>
      <Card style={styles.gradeCard}>
        <Text style={type.eyebrow}>Overall grade</Text>
        <Text style={[styles.grade, { color: gradeColor }]}>{grade === null ? 'No grade yet' : formatPercent(grade, 2)}</Text>
        {atRisk ? <Badge label="At risk (below 60%)" tone="danger" /> : null}
        <Text style={styles.counted}>
          Counted weight: {formatPercent(student.countedWeight, 2)} of the course
        </Text>
        <Text style={type.caption}>
          {student.countedWeight < 100
            ? 'Pending work is left out and the remaining weight is scaled to 100%.'
            : 'All coursework is included in this grade.'}
        </Text>
      </Card>

      <View style={styles.tiles}>
        <SummaryTile label="Graded" value={summary.gradedCount} tone="success" stacked={stacked} />
        <SummaryTile label="Late" value={summary.lateCount} tone={summary.lateCount ? 'warning' : 'neutral'} stacked={stacked} />
        <SummaryTile label="Missing" value={summary.missingCount} tone={summary.missingCount ? 'danger' : 'neutral'} stacked={stacked} />
        <SummaryTile label="Pending" value={summary.pendingCount} tone={summary.pendingCount ? 'warning' : 'neutral'} stacked={stacked} />
      </View>

      {hasAttention ? (
        <Card>
          <Text style={type.heading} accessibilityRole="header">
            Needs attention
          </Text>
          {summary.missingWork.length > 0 ? (
            <AttentionGroup tone="danger" title="Missing work" lines={summary.missingWork.map((w) => w.name)} />
          ) : null}
          {summary.lateWork.length > 0 ? (
            <AttentionGroup
              tone="warning"
              title="Late submissions"
              lines={summary.lateWork.map((w) => `${w.name}: ${pluralize(w.daysLate, 'day')} late, ${w.latePenaltyPercent}% penalty`)}
            />
          ) : null}
          {summary.pendingWork.length > 0 ? (
            <AttentionGroup tone="warning" title="Pending grading" lines={summary.pendingWork.map((w) => w.name)} />
          ) : null}
        </Card>
      ) : (
        <Card>
          <Badge label="All work submitted and graded" tone="success" />
        </Card>
      )}

      <Card style={styles.listCard}>
        <Text style={[type.heading, styles.listTitle]} accessibilityRole="header">
          All {student.results.length} assessments
        </Text>
        {student.results.map((result, index) => (
          <AssessmentRow key={result.assessmentId} result={result} detailed isLast={index === student.results.length - 1} />
        ))}
      </Card>
    </View>
  );
}

function AttentionGroup({ tone, title, lines }) {
  return (
    <View style={styles.group}>
      <Badge label={title} tone={tone} />
      {lines.map((line) => (
        <Text key={line} style={styles.groupLine}>
          {line}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  identity: { marginBottom: spacing.md },
  roll: { ...type.body, color: colors.textMuted, marginTop: 2 },
  email: { ...type.caption, color: colors.textSubtle, marginTop: 2 },
  sections: { gap: spacing.md },
  gradeCard: { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder },
  grade: { fontSize: 36, lineHeight: 44, fontWeight: '700', marginBottom: spacing.xs },
  counted: { ...type.bodyStrong, marginTop: spacing.sm },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tile: {
    flexGrow: 1,
    flexBasis: '22%',
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderTopWidth: 4,
    padding: spacing.md,
  },
  tileFull: { flexBasis: '100%' },
  tileValue: { fontSize: 22, lineHeight: 28, fontWeight: '700' },
  tileLabel: { ...type.captionStrong },
  group: { marginTop: spacing.md },
  groupLine: { ...type.body, marginTop: spacing.xs },
  listCard: { paddingVertical: spacing.md },
  listTitle: { marginBottom: spacing.xs },
});
