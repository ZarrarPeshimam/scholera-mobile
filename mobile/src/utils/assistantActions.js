// The app NEVER runs what the server/Gemini sends. It only accepts the two action shapes
// below, re-checks every field, and builds the navigation call itself from known screen names.
// Pure JS (no React Native imports) so it can be unit-tested with `node --test`.

const WORK_STATUSES = ['missing', 'pending', 'late'];
const ASSESSMENT_ID = /^[a-z]+(-\d{1,2})?$/;
const text = (value, max, fallback) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : fallback);

/**
 * Returns a safe action { type, label, summary, navigation: { name, params } } or null.
 * `knownAssessmentIds` (optional) additionally restricts assessments to the loaded course.
 */
export function validateAssistantAction(action, knownAssessmentIds) {
  if (!action || typeof action !== 'object' || Array.isArray(action)) return null;
  const { type, payload } = action;
  if (!payload || typeof payload !== 'object') return null;

  if (type === 'OPEN_STUDENT') {
    const { studentId, student } = payload;
    if (!Number.isInteger(studentId) || studentId < 1) return null;
    if (!student || student.id !== studentId || typeof student.name !== 'string' || typeof student.rollNumber !== 'string') return null;
    return {
      type,
      label: text(action.label, 120, 'Open student profile'),
      summary: text(action.summary, 120, ''),
      navigation: {
        name: 'StudentDetail',
        params: { student: { id: studentId, name: student.name.slice(0, 80), rollNumber: student.rollNumber.slice(0, 20) } },
      },
    };
  }

  if (type === 'FILTER_GRADEBOOK') {
    let params = null;
    if (payload.filter === 'below_60') {
      params = { filter: 'below60' };
    } else if (payload.filter === 'work_status' && WORK_STATUSES.includes(payload.status)) {
      const { assessmentId } = payload;
      if (assessmentId === null) {
        // "any missing work" / "any pending work" already exist as Gradebook filter chips.
        params = payload.status === 'late' ? { status: 'late', assessmentId: null } : { filter: payload.status };
      } else if (typeof assessmentId === 'string' && ASSESSMENT_ID.test(assessmentId)) {
        if (knownAssessmentIds && !knownAssessmentIds.includes(assessmentId)) return null;
        params = { status: payload.status, assessmentId };
      }
    }
    if (!params) return null;
    return {
      type,
      label: text(action.label, 120, 'View in Gradebook'),
      summary: text(action.summary, 120, ''),
      navigation: { name: 'Gradebook', params },
    };
  }

  return null; // anything else (including unknown types) is ignored
}

const isStudentRow = (s) => s && Number.isInteger(s.id) && s.id > 0 && typeof s.name === 'string' && typeof s.rollNumber === 'string';

/** Keeps only result cards in the two known shapes, with bounded sizes. */
export function sanitizeResults(results) {
  if (!Array.isArray(results)) return [];
  const cards = [];
  for (const card of results.slice(0, 3)) {
    if (card?.kind === 'students' && Array.isArray(card.students)) {
      cards.push({
        kind: 'students',
        title: text(card.title, 80, 'Students'),
        total: Number.isInteger(card.total) ? card.total : card.students.length,
        students: card.students.filter(isStudentRow).slice(0, 25).map((s) => ({
          id: s.id,
          name: s.name.slice(0, 80),
          rollNumber: s.rollNumber.slice(0, 20),
          currentGrade: typeof s.currentGrade === 'number' ? s.currentGrade : null,
          note: typeof s.note === 'string' ? s.note.slice(0, 160) : '',
        })),
      });
    } else if (card?.kind === 'stats' && Array.isArray(card.items)) {
      cards.push({
        kind: 'stats',
        title: text(card.title, 80, 'Summary'),
        items: card.items
          .filter((i) => typeof i?.label === 'string' && typeof i?.value === 'string')
          .slice(0, 12)
          .map((i) => ({ label: i.label.slice(0, 40), value: i.value.slice(0, 40) })),
      });
    }
  }
  return cards;
}
