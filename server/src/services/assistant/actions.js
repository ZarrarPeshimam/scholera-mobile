import { ASSESSMENT_TYPES, WORK_STATUSES, getAllGradedStudents, listStudents } from '../student.service.js';
import { resolveAssessment } from './assessments.js';
import { isAmbiguousReference, sanitizeFilter } from './context.js';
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
const PLURAL_TYPE = { quiz: 'quizzes', assignment: 'assignments', midterm: 'midterms' };

// The number of students the Gradebook will show for this exact filter: the same service
// function GET /api/students uses, so the assistant's count and the Gradebook cannot drift apart.
export function countForFilter({ status, assessmentId, assessmentType, belowGrade }) {
  return listStudents({ limit: 1, status, assessmentId, assessmentType, belowGrade }).pagination.total;
}

function filterAction(filter) {
  const count = countForFilter(filter);
  const summary = `${count} ${count === 1 ? 'student' : 'students'} ${filter.status ? 'match' : 'below 60%'}`;

  if (!filter.status) {
    // Only the existing "Below 60%" Gradebook chip exists for grade-only filters.
    if (filter.belowGrade !== 60) throw new ToolArgError('The Gradebook can only filter grades below 60%. Do not propose a Gradebook filter for this result.');
    return {
      type: ACTION_TYPES.FILTER_GRADEBOOK,
      payload: { filter: 'below_60' },
      label: 'View students below 60% in Gradebook',
      summary,
      matchCount: count,
    };
  }

  const assessment = filter.assessmentId ? resolveAssessment(filter.assessmentId) : null;
  const status = STATUS_LABEL[filter.status];
  let scope;
  if (assessment) scope = `${assessment.name}: ${status.toLowerCase()}`;
  else if (filter.assessmentType) scope = `${status}: ${PLURAL_TYPE[filter.assessmentType]}`;
  else scope = `${status} work`;
  if (filter.belowGrade !== undefined) scope += ` · below ${filter.belowGrade}%`;

  return {
    type: ACTION_TYPES.FILTER_GRADEBOOK,
    // Keys other than the original three are only present when they apply.
    payload: {
      filter: 'work_status',
      status: filter.status,
      assessmentId: assessment?.id ?? null,
      ...(filter.assessmentType ? { assessmentType: filter.assessmentType } : {}),
      ...(filter.belowGrade !== undefined ? { belowGrade: filter.belowGrade } : {}),
    },
    label: `View in Gradebook: ${scope}`,
    summary,
    matchCount: count,
  };
}

// `ctx` (optional) is the per-turn state from context.js: it lets the action reuse the exact
// filter of the result the assistant just looked up, and blocks guessing between students.
export function buildAction(args, ctx = {}) {
  const type = requireEnum(args, 'actionType', ['filter_gradebook', 'open_student']);

  if (type === 'open_student') {
    const studentId = requireInteger(args, 'studentId', { min: 1, max: 1_000_000 });
    const student = getAllGradedStudents().find((s) => s.id === studentId);
    if (!student) throw new ToolArgError(`No student with id ${studentId}`);
    if (isAmbiguousReference(ctx, studentId)) {
      throw new ToolArgError('The teacher has not said which of the previous students to open. Show the list and ask which one instead of choosing.');
    }
    return {
      type: ACTION_TYPES.OPEN_STUDENT,
      payload: { studentId: student.id, student: { id: student.id, name: student.name, rollNumber: student.rollNumber } },
      label: `Open ${student.name}'s profile`,
      summary: `${student.name} (${student.rollNumber})`,
      matchCount: 1,
    };
  }

  if (args.fromLastResult === true) {
    const filter = sanitizeFilter(ctx.last ? ctx.last.filter : ctx.previous?.filter);
    if (!filter) throw new ToolArgError('The Gradebook cannot show that result exactly. Do not propose a Gradebook filter; say the list is in the card.');
    return filterAction(filter);
  }

  const name = requireEnum(args, 'filter', GRADEBOOK_FILTERS);
  if (name === 'below_60') return filterAction({ belowGrade: 60 });

  const assessment = args.assessmentId ? resolveAssessment(args.assessmentId) : null;
  const assessmentType = requireEnum(args, 'assessmentType', ASSESSMENT_TYPES, { optional: true });
  if (assessment && assessmentType && assessment.type !== assessmentType) {
    throw new ToolArgError(`${assessment.name} is a ${assessment.type}, not a ${assessmentType}`);
  }
  return filterAction({ status: name, ...(assessment ? { assessmentId: assessment.id } : {}), ...(assessmentType ? { assessmentType } : {}) });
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
        if (payload.assessmentId !== null && typeof payload.assessmentId !== 'string') return null; // must be explicit
        const clean = sanitizeFilter({
          status: payload.status,
          assessmentId: payload.assessmentId,
          assessmentType: payload.assessmentType,
          belowGrade: payload.belowGrade,
        });
        return clean ? action : null;
      }
    }
    return null;
  } catch {
    return null;
  }
}
