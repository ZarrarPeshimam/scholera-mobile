import { StyleSheet, Text, View } from 'react-native';
import { colors, spacing, type } from '../constants/theme';
import { capitalize, formatNumber, formatPercent, pluralize, prettifyAssessmentId } from '../utils/format';
import { getStatusMeta } from '../utils/status';
import Badge from './Badge';

// One assessment result. Wraps and grows vertically with large text; status is always written out.
//  result:     { assessmentId, status, score, maxScore, daysLate, latePenaltyPercent, percentage, ... }
//  assessment: { name, type, weight } (optional; falls back to a prettified id)
export default function AssessmentRow({ result, assessment, detailed = false, isLast = false }) {
  const meta = getStatusMeta(result.status);
  const name = result.name || assessment?.name || prettifyAssessmentId(result.assessmentId);
  const weight = result.weight ?? assessment?.weight;
  const typeLabel = result.type || assessment?.type;

  const hasScore = result.score !== null && result.score !== undefined;
  const scoreText = hasScore ? `${formatNumber(result.score)} / ${formatNumber(result.maxScore)}` : meta.label;

  let note = null;
  if (result.status === 'late') {
    const penalty = result.latePenaltyPercent ? `${result.latePenaltyPercent}% late penalty` : null;
    note = [pluralize(result.daysLate ?? 0, 'day') + ' late', penalty].filter(Boolean).join(', ');
  } else if (result.status === 'missing') {
    note = 'Not submitted, counts as 0';
  } else if (result.status === 'pending') {
    note = 'Not graded yet, contributes 0 until graded';
  }

  const a11y = [
    name,
    meta.label,
    hasScore ? `score ${formatNumber(result.score)} out of ${formatNumber(result.maxScore)}` : null,
    note,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <View style={[styles.row, !isLast && styles.divider]} accessible accessibilityLabel={a11y}>
      <View style={styles.top}>
        <Text style={styles.name}>{name}</Text>
        <Text style={[styles.score, !hasScore && styles.scoreMuted]}>{scoreText}</Text>
      </View>
      <View style={styles.meta}>
        <Badge label={meta.label} tone={meta.tone} />
        {note ? <Text style={styles.note}>{note}</Text> : null}
      </View>
      {detailed ? (
        <Text style={styles.detail}>
          {[
            typeLabel ? capitalize(typeLabel) : null,
            weight !== undefined ? `${formatNumber(weight)}% of course` : null,
            result.percentage !== null && result.percentage !== undefined
              ? `Counts as ${formatPercent(result.percentage)}`
              : 'Counts as 0% toward total',
          ]
            .filter(Boolean)
            .join(', ')}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingVertical: spacing.sm + 2 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  top: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline' },
  name: { ...type.bodyStrong, flexShrink: 1, marginRight: spacing.md },
  score: { ...type.bodyStrong, fontVariant: ['tabular-nums'] },
  scoreMuted: { color: colors.textMuted, fontWeight: '500' },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: 4 },
  note: { ...type.caption, marginLeft: spacing.sm, flexShrink: 1 },
  detail: { ...type.caption, color: colors.textSubtle, marginTop: 4 },
});
