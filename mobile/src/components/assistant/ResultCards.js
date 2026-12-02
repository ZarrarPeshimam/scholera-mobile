import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Badge from '../Badge';
import { MIN_TOUCH, cardSurface, colors, radius, shadow, spacing, tones, type } from '../../constants/theme';
import { useLargeText } from '../../hooks/useLargeText';
import { formatPercent, pluralize } from '../../utils/format';
import { describeShown, visibleRows } from '../../utils/resultCards';
import { gradeTone } from '../../utils/students';

// Compact list of matching students. Each row opens that student's detail screen.
//   header: title + badge with the total   ·   rows: name, roll number, relevant work, grade
export function StudentResultsCard({ card, onOpenStudent }) {
  const [expanded, setExpanded] = useState(false);
  const stacked = useLargeText();
  const rows = visibleRows(card, expanded);
  const hiddenInCard = card.students.length - rows.length;
  const shownLine = describeShown(rows.length, card.total);

  return (
    <View style={styles.card}>
      <View style={styles.titleRow}>
        <Text style={styles.title} accessibilityRole="header">
          {card.title}
        </Text>
        <Badge label={pluralize(card.total, 'student')} tone="neutral" />
      </View>
      {shownLine ? (
        <Text style={styles.shown} accessibilityLiveRegion="polite">
          {shownLine}
        </Text>
      ) : null}
      {card.students.length === 0 ? <Text style={styles.empty}>No students match.</Text> : null}
      {rows.map((student, index) => {
        const tone = gradeTone(student.currentGrade);
        const gradeColor = tone === 'neutral' ? colors.text : tones[tone].fg;
        const atRisk = tone === 'danger';
        return (
          <Pressable
            key={student.id}
            onPress={() => onOpenStudent(student)}
            accessibilityRole="button"
            accessibilityLabel={`${student.name}, ${student.rollNumber}${student.currentGrade === null ? '' : `, grade ${formatPercent(student.currentGrade)}${atRisk ? ', below 60 percent' : ''}`}${student.note ? `. ${student.note}` : ''}`}
            accessibilityHint="Opens student details"
            style={({ pressed }) => [styles.row, stacked && styles.rowStacked, index > 0 && styles.rowDivider, pressed && styles.pressed]}
          >
            <View style={styles.rowText}>
              <Text style={styles.name}>{student.name}</Text>
              <Text style={styles.meta}>{student.rollNumber}</Text>
              {student.note ? <Text style={styles.note}>{student.note}</Text> : null}
            </View>
            <View style={[styles.gradeBox, stacked && styles.gradeBoxStacked]}>
              <Text style={[styles.grade, { color: gradeColor }]}>{formatPercent(student.currentGrade)}</Text>
              {atRisk ? <Text style={[styles.gradeCaption, { color: tones.danger.fg }]}>Below 60%</Text> : null}
            </View>
          </Pressable>
        );
      })}
      {hiddenInCard > 0 ? (
        <Pressable onPress={() => setExpanded(true)} accessibilityRole="button" style={styles.link}>
          <Text style={styles.linkText}>Show {hiddenInCard} more</Text>
        </Pressable>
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
  card: { ...cardSurface, ...shadow.card, padding: spacing.md },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.sm },
  title: { ...type.bodyStrong, flexShrink: 1 },
  shown: { ...type.caption, marginTop: spacing.xs },
  empty: { ...type.caption, paddingVertical: spacing.sm },
  row: { minHeight: MIN_TOUCH, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, paddingHorizontal: spacing.xs },
  rowStacked: { flexDirection: 'column', alignItems: 'stretch', gap: spacing.xs },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.accentSoft, borderRadius: radius.sm },
  rowText: { flex: 1, flexShrink: 1 },
  name: { ...type.bodyStrong },
  meta: { ...type.caption },
  note: { ...type.caption, color: colors.textSubtle },
  gradeBox: { alignItems: 'flex-end', minWidth: 64 },
  gradeBoxStacked: { alignItems: 'flex-start' },
  grade: { ...type.bodyStrong, fontVariant: ['tabular-nums'] },
  gradeCaption: { ...type.captionStrong },
  link: { minHeight: MIN_TOUCH, justifyContent: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  linkText: { ...type.bodyStrong, color: colors.accent },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  stat: { minWidth: 96, flexGrow: 1, flexBasis: '30%', backgroundColor: colors.backgroundAlt, borderRadius: radius.md, padding: spacing.sm },
  statValue: { ...type.heading },
});
