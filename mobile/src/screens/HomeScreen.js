import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { API_BASE_URL, getCourse } from '../services/api';

// Phase 1 placeholder: proves the app can reach the API. The real dashboard replaces this later.
export default function HomeScreen() {
  const [state, setState] = useState({ status: 'loading', course: null, error: null });

  const load = useCallback(async () => {
    setState({ status: 'loading', course: null, error: null });
    try {
      const course = await getCourse();
      setState({ status: 'success', course, error: null });
    } catch (error) {
      setState({ status: 'error', course: null, error });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const { status, course, error } = state;

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Scholera Course Dashboard</Text>
      <Text style={styles.muted}>API: {API_BASE_URL}</Text>

      {status === 'loading' && <ActivityIndicator style={styles.gap} size="large" />}

      {status === 'success' && (
        <View style={styles.gap}>
          <Text style={styles.ok}>Connected to the API</Text>
          <Text style={styles.course}>
            {course.code}: {course.name}
          </Text>
          <Text>
            {course.studentCount} students, {course.assessments.length} assessments
          </Text>
        </View>
      )}

      {status === 'error' && (
        <View style={styles.gap}>
          <Text style={styles.error}>{error.message}</Text>
          {error.code === 'SIMULATED_FAILURE' && <Text style={styles.muted}>(Simulated failure, just retry.)</Text>}
        </View>
      )}

      <Pressable style={styles.button} onPress={load} disabled={status === 'loading'}>
        <Text style={styles.buttonText}>{status === 'error' ? 'Retry' : 'Check connection'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#fff' },
  title: { fontSize: 22, fontWeight: '700', marginBottom: 4 },
  muted: { color: '#666', fontSize: 12 },
  gap: { marginTop: 24, alignItems: 'center' },
  ok: { color: '#1a7f37', fontWeight: '600', marginBottom: 8 },
  course: { fontSize: 16, fontWeight: '600', marginBottom: 4 },
  error: { color: '#b42318', textAlign: 'center' },
  button: { marginTop: 32, backgroundColor: '#2563eb', paddingVertical: 12, paddingHorizontal: 24, borderRadius: 8 },
  buttonText: { color: '#fff', fontWeight: '600' },
});
