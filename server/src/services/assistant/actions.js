import { filterByWorkStatus, getAllGradedStudents, WORK_STATUSES } from '../student.service.js';
import { resolveAssessment } from './assessments.js';
import { ToolArgError } from './errors.js';
import { requireEnum, requireInteger } from './validate.js';

// The ONLY things the assistant can ask the app to do. The model never writes a
// payload: it names an action type and a few parameters, and this file validates
// them against real data and builds the payload itself.
export const ACTION_TYPES = Object.freeze({
  FILTER_GRADEBOOK: 'FILTER_GRADEBOOK',
  OPEN_STUDENT: 'OPEN_STUDENT',
});

export const GRADEBOOK_FILTERS = Object.freeze(['below_60', ...WORK_STATUSES]);

const STATUS_LABEL = { missing: 'Missing', pending: 'Pending grading', late: 'Late' };

export function buildAction(args) {
  const type = requireEnum(args, 'actionType', ['filter_gradebook', 'open_student']);

  if (type === 'open_student') {
    const studentId = requireInteger(args, 'studentId', { min: 1, max: 1_000_000 });
    const student = getAllGradedStudents().find((s) => s.id === studentId);
    if (!student) throw new ToolArgError(`No student with id ${studentId}`);
    return {
      type: ACTION_TYPES.OPEN_STUDENT,
      payload: { studentId: student.id, student: { id: student.id, name: student.name, rollNumber: student.rollNumber } },
      label: `Open ${student.name}'s profile`,
      summary: `${student.name} (${student.rollNumber})`,
      matchCount: 1,
    };
  }

  const filter = requireEnum(args, 'filter', GRADEBOOK_FILTERS);
  const students = getAllGradedStudents();

  if (filter === 'below_60') {
    const count = students.filter((s) => s.currentGrade !== null && s.currentGrade < 60).length;
    return {
      type: ACTION_TYPES.FILTER_GRADEBOOK,
      payload: { filter: 'below_60' },
      label: 'View students below 60% in Gradebook',
      summary: `${count} ${count === 1 ? 'student' : 'students'} below 60%`,
      matchCount: count,
    };
  }

  const assessment = args.assessmentId ? resolveAssessment(args.assessmentId) : null;
  const count = filterByWorkStatus(students, { status: filter, assessmentId: assessment?.id }).length;
  const scope = assessment ? `${assessment.name}: ${STATUS_LABEL[filter].toLowerCase()}` : `${STATUS_LABEL[filter]} work`;
  return {
    type: ACTION_TYPES.FILTER_GRADEBOOK,
    payload: { filter: 'work_status', status: filter, assessmentId: assessment?.id ?? null },
    label: `View in Gradebook: ${scope}`,
    summary: `${count} ${count === 1 ? 'student' : 'students'} match`,
    matchCount: count,
  };
}

// Last line of defence before an action leaves the server: re-checks the exact
// shape, the allowlist and the ids. Anything unexpected becomes null (no action).
export function sanitizeAction(action) {
  try {
    if (!action || typeof action !== 'object') return null;
    const { type, payload } = action;
    if (type === ACTION_TYPES.OPEN_STUDENT) {
      const student = getAllGradedStudents().find((s) => s.id === payload?.studentId);
      return student ? action : null;
    }
    if (type === ACTION_TYPES.FILTER_GRADEBOOK) {
      if (payload?.filter === 'below_60') return action;
      if (payload?.filter === 'work_status' && WORK_STATUSES.includes(payload.status)) {
        if (payload.assessmentId === null) return action;
        resolveAssessment(payload.assessmentId);
        return action;
      }
    }
    return null;
  } catch {
    return null;
  }
}
