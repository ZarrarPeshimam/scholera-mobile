// The app NEVER runs what the server/Gemini sends. It only accepts the two action shapes
// below, re-checks every field, and builds the navigation call itself from known screen names.
// Pure JS (no React Native imports) so it can be unit-tested with `node --test`.

const WORK_STATUSES = ['missing', 'pending', 'late'];
const ASSESSMENT_TYPES = ['quiz', 'assignment', 'midterm'];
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
      const { assessmentId, assessmentType, belowGrade } = payload;
      const typeOk = assessmentType === undefined || assessmentType === null || ASSESSMENT_TYPES.includes(assessmentType);
      const belowOk = belowGrade === undefined || belowGrade === null || (typeof belowGrade === 'number' && Number.isFinite(belowGrade) && belowGrade >= 0 && belowGrade <= 100);
      if (typeOk && belowOk && (assessmentId === null || (typeof assessmentId === 'string' && ASSESSMENT_ID.test(assessmentId)))) {
        if (assessmentId !== null && knownAssessmentIds && !knownAssessmentIds.includes(assessmentId)) return null;
        const extras = {
          ...(assessmentType ? { assessmentType } : {}),
          ...(typeof belowGrade === 'number' ? { belowGrade } : {}),
        };
        if (assessmentId === null && Object.keys(extras).length === 0) {
          // "any missing work" / "any pending work" already exist as Gradebook filter chips.
          params = payload.status === 'late' ? { status: 'late', assessmentId: null } : { filter: payload.status };
        } else {
          // Anything narrower than a chip (one assessment, one kind of assessment, or a grade limit) is
          // sent as an exact work filter so the Gradebook shows the same students the answer described.
          params = { status: payload.status, assessmentId, ...extras };
        }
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

const CONTEXT_STUDENTS = 100;

/**
 * The follow-up context the SERVER returned with an answer ({ studentIds, total, title, filter }).
 * It is echoed back with the next question. The server re-validates all of it; this only keeps the
 * app from storing or sending anything of an unexpected shape or size.
 */
export function sanitizeContext(context) {
  if (!context || typeof context !== 'object' || !Array.isArray(context.studentIds)) return null;
  const studentIds = [...new Set(context.studentIds.filter((id) => Number.isInteger(id) && id > 0))].slice(0, CONTEXT_STUDENTS);
  if (studentIds.length === 0) return null;

  let filter = null;
  const f = context.filter;
  if (f && typeof f === 'object' && !Array.isArray(f)) {
    const clean = {};
    if (WORK_STATUSES.includes(f.status)) clean.status = f.status;
    if (clean.status && typeof f.assessmentId === 'string' && ASSESSMENT_ID.test(f.assessmentId)) clean.assessmentId = f.assessmentId;
    if (clean.status && ASSESSMENT_TYPES.includes(f.assessmentType)) clean.assessmentType = f.assessmentType;
    if (typeof f.belowGrade === 'number' && Number.isFinite(f.belowGrade) && f.belowGrade >= 0 && f.belowGrade <= 100) clean.belowGrade = f.belowGrade;
    if (Object.keys(clean).length) filter = clean;
  }
  const out = { studentIds, total: studentIds.length, title: text(context.title, 80, 'Previous result'), filter };
  // Optional fields the server uses to resolve follow-ups; passed on only when well formed (the server validates them again).
  if (['ranking', 'list', 'detail'].includes(context.kind)) out.kind = context.kind;
  if (typeof context.query === 'string' && context.query.trim()) out.query = context.query.trim().slice(0, 120);
  if (typeof context.assessmentId === 'string' && ASSESSMENT_ID.test(context.assessmentId)) out.assessmentId = context.assessmentId;
  if (out.assessmentId && (context.order === 'highest' || context.order === 'lowest')) out.order = context.order;
  if (Number.isInteger(context.rank) && context.rank >= 1 && context.rank <= 10) out.rank = context.rank;
  if (Number.isInteger(context.focusId) && studentIds.includes(context.focusId)) out.focusId = context.focusId;
  return out;
}
