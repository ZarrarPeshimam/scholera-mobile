import { StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing, tones, type } from '../constants/theme';
import { formatPercent } from '../utils/format';

// Horizontal bars, one per grade band. Counts and percentages are printed, so the bars are decoration.
export default function DistributionChart({ bands, maxCount, threshold, stacked }) {
  return (
    <View>
      {bands.map((band) => {
        const atRiskBand = band.label.startsWith('0-');
        const widthPercent = (band.count / maxCount) * 100;
        return (
          <View
            key={band.label}
            style={[styles.row, stacked && styles.rowStacked]}
            accessible
            accessibilityLabel={`Grades ${band.label}: ${band.count} students, ${formatPercent(band.share, 0)} of the class${
              atRiskBand ? `, below ${threshold}` : ''
            }`}
          >
            <Text style={[styles.label, stacked && styles.labelStacked]}>{band.label}%</Text>
            <View style={styles.barArea}>
              <View style={styles.track}>
                <View
                  style={[
                    styles.fill,
                    { width: `${widthPercent}%`, backgroundColor: atRiskBand ? tones.danger.fg : colors.accent },
                    band.count === 0 && styles.fillEmpty,
                  ]}
                />
              </View>
              <Text style={styles.count}>
                {band.count} <Text style={styles.share}>({formatPercent(band.share, 0)})</Text>
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.xs + 2 },
  rowStacked: { flexDirection: 'column', alignItems: 'stretch' },
  label: { ...type.captionStrong, color: colors.text, width: 64 },
  labelStacked: { width: 'auto', marginBottom: 2 },
  barArea: { flex: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  track: { flex: 1, minWidth: 80, height: 10, borderRadius: radius.pill, backgroundColor: colors.track, overflow: 'hidden' },
  fill: { height: 10, borderRadius: radius.pill },
  fillEmpty: { width: 0 },
  count: { ...type.captionStrong, color: colors.text, marginLeft: spacing.sm, minWidth: 56 },
  share: { fontWeight: '400', color: colors.textMuted },
});
