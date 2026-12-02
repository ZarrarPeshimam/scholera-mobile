import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MIN_TOUCH, cardSurface, colors, radius, shadow, spacing, tones, type } from '../constants/theme';
import { formatPercent, pluralize } from '../utils/format';
import { getRollNumber, gradeTone, isAtRisk, summarizeResults } from '../utils/students';
import AssessmentRow from './AssessmentRow';
import Badge from './Badge';

// Compact gradebook card: name, roll number, overall grade and status badges.
// Tapping the card opens the student; the "scores" button expands the nine assessments in place.
function StudentRow({ student, assessmentsById, expanded, onToggle, onOpen, stacked }) {
  const counts = summarizeResults(student.results);
  const grade = student.currentGrade;
  const atRisk = isAtRisk(grade);
  const gradeColor = gradeTone(grade) === 'neutral' ? colors.text : tones[gradeTone(grade)].fg;
  const roll = getRollNumber(student);
  const partial = student.countedWeight < 100;

  const outstanding = [
    counts.missing ? pluralize(counts.missing, 'missing item') : null,
    counts.late ? `${counts.late} late` : null,
    counts.pending ? `${counts.pending} pending` : null,
  ].filter(Boolean);

  const summaryLabel = [
    `${student.name}, roll number ${roll}`,
    grade === null ? 'no grade yet' : `overall grade ${formatPercent(grade)}${atRisk ? ', at risk' : ''}`,
    outstanding.length ? outstanding.join(', ') : 'all work submitted',
  ].join('. ');

  return (
    <View style={styles.card}>
      <Pressable
        onPress={() => onOpen(student)}
        accessibilityRole="button"
        accessibilityLabel={summaryLabel}
        accessibilityHint="Opens full student details"
        style={({ pressed }) => [styles.main, pressed && styles.pressed]}
      >
        <View style={[styles.top, stacked && styles.topStacked]}>
          <View style={styles.identity}>
            <Text style={styles.name}>{student.name}</Text>
            <Text style={styles.roll}>{roll}</Text>
          </View>
          <View style={[styles.gradeBox, stacked && styles.gradeBoxStacked]}>
            <Text style={[styles.grade, { color: gradeColor }]}>{grade === null ? 'No grade' : formatPercent(grade)}</Text>
            <Text style={styles.gradeCaption}>{grade === null ? 'nothing graded yet' : 'current grade'}</Text>
          </View>
        </View>

        <View style={styles.badges}>
          {atRisk ? <Badge label="At risk" tone="danger" /> : null}
          {counts.missing ? <Badge label={`${counts.missing} missing`} tone="danger" /> : null}
          {counts.late ? <Badge label={`${counts.late} late`} tone="warning" /> : null}
          {counts.pending ? <Badge label={`${counts.pending} pending`} tone="warning" /> : null}
          {!atRisk && outstanding.length === 0 ? <Badge label="All work submitted" tone="success" /> : null}
        </View>

        {partial ? (
          <Text style={styles.partial}>Grade based on {formatPercent(student.countedWeight, 0)} of coursework so far</Text>
        ) : null}
      </Pressable>

      <Pressable
        onPress={() => onToggle(student.id)}
        accessibilityRole="button"
        accessibilityLabel={expanded ? 'Hide assessment scores' : 'Show assessment scores'}
        accessibilityState={{ expanded }}
        style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}
      >
        <Text style={styles.toggleText}>{expanded ? 'Hide assessment scores' : `Show all ${student.results.length} assessment scores`}</Text>
      </Pressable>

      {expanded ? (
        <View style={styles.expanded}>
          {student.results.map((result, index) => (
            <AssessmentRow
              key={result.assessmentId}
              result={result}
              assessment={assessmentsById[result.assessmentId]}
              isLast={index === student.results.length - 1}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

export default memo(StudentRow);

const styles = StyleSheet.create({
  card: {
    ...cardSurface,
    ...shadow.card,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm + 2,
    overflow: 'hidden',
  },
  main: { padding: spacing.md },
  pressed: { backgroundColor: colors.accentSoft },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  topStacked: { flexDirection: 'column' },
  identity: { flex: 1, paddingRight: spacing.md },
  name: { ...type.heading, fontSize: 16, lineHeight: 22 },
  roll: { ...type.caption, color: colors.textSubtle, marginTop: 1 },
  gradeBox: { alignItems: 'flex-end', maxWidth: '45%', backgroundColor: colors.backgroundAlt, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.xs + 2 },
  gradeBoxStacked: { alignItems: 'flex-start', maxWidth: '100%', marginTop: spacing.sm, alignSelf: 'stretch' },
  grade: { fontSize: 21, lineHeight: 27, fontWeight: '700', fontVariant: ['tabular-nums'] },
  gradeCaption: { fontSize: 12, lineHeight: 16, color: colors.textMuted },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: spacing.sm + 2 },
  partial: { ...type.caption, color: colors.textSubtle, marginTop: spacing.sm },
  toggle: {
    minHeight: MIN_TOUCH,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  toggleText: { ...type.captionStrong, color: colors.accent, flexShrink: 1 },
  expanded: { paddingHorizontal: spacing.md, paddingBottom: spacing.xs, backgroundColor: colors.backgroundAlt },
});
