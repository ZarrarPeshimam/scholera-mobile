import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Badge from '../Badge';
import { MIN_TOUCH, colors, radius, spacing, tones, type } from '../../constants/theme';
import { formatPercent, pluralize } from '../../utils/format';
import { gradeTone } from '../../utils/students';

const COLLAPSED_ROWS = 5;

// Compact list of matching students. Each row opens that student's detail screen.
export function StudentResultsCard({ card, onOpenStudent }) {
  const [expanded, setExpanded] = useState(false);
  const rows = expanded ? card.students : card.students.slice(0, COLLAPSED_ROWS);
  const hiddenInCard = card.students.length - rows.length;
  const notShown = card.total - card.students.length;

  return (
    <View style={styles.card}>
      <View style={styles.titleRow}>
        <Text style={styles.title} accessibilityRole="header">
          {card.title}
        </Text>
        <Badge label={pluralize(card.total, 'student')} tone="neutral" />
      </View>
      {card.students.length === 0 ? <Text style={styles.empty}>No students match.</Text> : null}
      {rows.map((student, index) => {
        const tone = gradeTone(student.currentGrade);
        const gradeColor = tone === 'neutral' ? colors.text : tones[tone].fg;
        return (
          <Pressable
            key={student.id}
            onPress={() => onOpenStudent(student)}
            accessibilityRole="button"
            accessibilityLabel={`${student.name}, ${student.rollNumber}${student.currentGrade === null ? '' : `, grade ${formatPercent(student.currentGrade)}`}${student.note ? `. ${student.note}` : ''}`}
            accessibilityHint="Opens student details"
            style={({ pressed }) => [styles.row, index > 0 && styles.rowDivider, pressed && styles.pressed]}
          >
            <View style={styles.rowText}>
              <Text style={styles.name}>{student.name}</Text>
              <Text style={styles.meta}>{student.rollNumber}</Text>
              {student.note ? <Text style={styles.meta}>{student.note}</Text> : null}
            </View>
            <Text style={[styles.grade, { color: gradeColor }]}>{formatPercent(student.currentGrade)}</Text>
          </Pressable>
        );
      })}
      {hiddenInCard > 0 ? (
        <Pressable onPress={() => setExpanded(true)} accessibilityRole="button" style={styles.link}>
          <Text style={styles.linkText}>Show {hiddenInCard} more</Text>
        </Pressable>
      ) : null}
      {notShown > 0 && (expanded || hiddenInCard === 0) ? (
        <Text style={styles.footnote}>Showing {card.students.length} of {card.total}. Use the Gradebook button to see everyone.</Text>
      ) : null}
    </View>
  );
}

// Key figures (class summary / assessment summary).
export function StatsResultCard({ card }) {
  return (
    <View style={styles.card}>
      <Text style={styles.title} accessibilityRole="header">
        {card.title}
      </Text>
      <View style={styles.stats}>
        {card.items.map((item) => (
          <View key={item.label} style={styles.stat} accessible accessibilityLabel={`${item.label}: ${item.value}`}>
            <Text style={styles.statValue}>{item.value}</Text>
            <Text style={styles.meta}>{item.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.xs },
  title: { ...type.bodyStrong, flexShrink: 1 },
  empty: { ...type.caption, paddingVertical: spacing.sm },
  row: { minHeight: MIN_TOUCH, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.accentSoft },
  rowText: { flex: 1 },
  name: { ...type.bodyStrong },
  meta: { ...type.caption },
  grade: { ...type.bodyStrong, fontVariant: ['tabular-nums'] },
  link: { minHeight: MIN_TOUCH, justifyContent: 'center' },
  linkText: { ...type.bodyStrong, color: colors.accent },
  footnote: { ...type.caption, color: colors.textSubtle, paddingTop: spacing.xs },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  stat: { minWidth: 96, flexGrow: 1, flexBasis: '30%', backgroundColor: colors.background, borderRadius: radius.md, padding: spacing.sm },
  statValue: { ...type.heading },
});
