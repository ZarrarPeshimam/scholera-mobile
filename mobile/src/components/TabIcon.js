import { StyleSheet, Text, View } from 'react-native';

// Tiny shape-based tab icons (no icon-font dependency).
export default function TabIcon({ name, color }) {
  if (name === 'overview') {
    return (
      <View style={styles.box}>
        <View style={styles.grid}>
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={[styles.cell, { backgroundColor: color }]} />
          ))}
        </View>
      </View>
    );
  }
  if (name === 'gradebook') {
    return (
      <View style={styles.box}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={[styles.line, { backgroundColor: color, width: i === 1 ? 14 : 20 }]} />
        ))}
      </View>
    );
  }
  return (
    <View style={styles.box}>
      <View style={[styles.bubble, { borderColor: color }]}>
        <Text allowFontScaling={false} style={[styles.q, { color }]}>
          ?
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  grid: { width: 20, height: 20, flexDirection: 'row', flexWrap: 'wrap', gap: 2 },
  cell: { width: 9, height: 9, borderRadius: 2 },
  line: { height: 3, borderRadius: 2, marginVertical: 2, alignSelf: 'center' },
  bubble: { width: 22, height: 20, borderWidth: 2, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  q: { fontSize: 12, lineHeight: 14, fontWeight: '700' },
});
