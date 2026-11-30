import { getStudent } from '../services/api';
import { useResource } from './useResource';

// GET /api/students/:id (deliberately ~5 seconds). Auto-retries simulated failures.
export function useStudentDetail(studentId) {
  return useResource(({ signal }) => getStudent(studentId, { signal }), { deps: [studentId] });
}
