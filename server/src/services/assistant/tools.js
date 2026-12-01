import { assessments } from '../../data/course.js';
import { round2, median } from '../../utils/numbers.js';
import { AT_RISK_THRESHOLD, getCourseOverview } from '../course.service.js';
import { RESULT_STATUS } from '../grade.service.js';
import { filterByWorkStatus, getAllGradedStudents, getStudentDetail } from '../student.service.js';
import { buildAction } from './actions.js';
import { resolveAssessment } from './assessments.js';
import { ToolArgError } from './errors.js';
import { requireEnum, requireInteger, requireNumber, requireText } from './validate.js';

// Every tool is a plain function over the EXISTING services (grades are never
// recalculated here). Gemini only sees these declarations; it has no other access.

export const DEFAULT_RESULTS = 10;
export const MAX_RESULTS = 25;

const STATUS_MEANING = {
  missing: 'Not submitted. Counts as a zero in the current grade.',
  pending: 'Submitted but not graded yet. Excluded from the current grade. NOT missing.',
  late: 'Submitted after the deadline and graded with a late penalty. It is NOT missing.',
};

const studentRef = (s) => ({ studentId: s.id, name: s.name, rollNumber: s.rollNumber, currentGrade: s.currentGrade });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---- tool implementations. Each returns { data, card? } -------------------

function getClassSummary() {
  const { stats, studentCount, name, code, term } = getCourseOverview();
  const students = getAllGradedStudents();
  const sum = (status) => stats.assessments.reduce((t, a) => t + a.statusCounts[status], 0);
  const studentsWith = (status) => students.filter((s) => s.results.some((r) => r.status === status)).length;

  const scored = stats.assessments.filter((a) => a.averagePercentage !== null);
  const lowest = scored.reduce((b, a) => (b === null || a.averagePercentage < b.averagePercentage ? a : b), null);
  const mostMissed = stats.assessments.reduce((b, a) => (b === null || a.statusCounts.missing > b.statusCounts.missing ? a : b), null);

  const data = {
    course: { code, name, term },
    totalStudents: studentCount,
    studentsWithAGrade: stats.gradedStudentCount,
    classAverage: stats.averageGrade,
    medianGrade: stats.medianGrade,
    highestGrade: stats.highestGrade,
    lowestGrade: stats.lowestGrade,
    studentsBelow60: { threshold: AT_RISK_THRESHOLD, count: stats.atRisk.count },
    missingResultCount: sum(RESULT_STATUS.MISSING),
    pendingResultCount: sum(RESULT_STATUS.PENDING),
    lateResultCount: sum(RESULT_STATUS.LATE),
    studentsWithMissingWork: studentsWith(RESULT_STATUS.MISSING),
    studentsWithPendingWork: studentsWith(RESULT_STATUS.PENDING),
    studentsWithLateWork: studentsWith(RESULT_STATUS.LATE),
    lowestScoringAssessment: lowest && { name: lowest.name, averagePercentage: lowest.averagePercentage },
    mostMissedAssessment: mostMissed?.statusCounts.missing ? { name: mostMissed.name, missingCount: mostMissed.statusCounts.missing } : null,
    note: 'Averages use the course grading policy: missing counts as zero, pending is excluded, late work is penalised.',
  };

  return {
    data,
    card: {
      kind: 'stats',
      title: 'Class summary',
      items: [
        { label: 'Students', value: String(data.totalStudents) },
        { label: 'Class average', value: `${data.classAverage}%` },
        { label: 'Median', value: `${data.medianGrade}%` },
        { label: 'Below 60%', value: String(data.studentsBelow60.count) },
        { label: 'Missing results', value: String(data.missingResultCount) },
        { label: 'Pending results', value: String(data.pendingResultCount) },
        { label: 'Late results', value: String(data.lateResultCount) },
      ],
    },
  };
}

function findStudentsByGrade(args) {
  const threshold = requireNumber(args, 'threshold', { min: 0, max: 100 });
  const comparison = requireEnum(args, 'comparison', ['below', 'above', 'equal']);
  const limit = requireInteger(args, 'limit', { min: 1, max: MAX_RESULTS, optional: true, fallback: DEFAULT_RESULTS });

  // "equal" on a whole number means "rounds to that percentage"; otherwise exact to 2 decimals.
  const matches = {
    below: (g) => g < threshold,
    above: (g) => g > threshold,
    equal: (g) => (Number.isInteger(threshold) ? Math.round(g) === threshold : Math.abs(g - threshold) < 0.005),
  }[comparison];

  const all = getAllGradedStudents();
  const found = all.filter((s) => s.currentGrade !== null && matches(s.currentGrade));
  found.sort((a, b) => (comparison === 'above' ? b.currentGrade - a.currentGrade : a.currentGrade - b.currentGrade));
  const shown = found.slice(0, limit);

  return {
    data: {
      comparison,
      threshold,
      total: found.length,
      returned: shown.length,
      truncated: found.length > shown.length,
      studentsWithoutGrade: all.filter((s) => s.currentGrade === null).length,
      students: shown.map(studentRef),
    },
    card: {
      kind: 'students',
      title: `Current grade ${comparison}${comparison === 'equal' ? ' to' : ''} ${threshold}%`,
      total: found.length,
      students: shown.map((s) => ({ id: s.id, name: s.name, rollNumber: s.rollNumber, currentGrade: s.currentGrade })),
    },
  };
}

function describeWork(student, status, assessmentId, assessmentType) {
  return student.results
    .filter((r) => r.status === status && (!assessmentId || r.assessmentId === assessmentId))
    .map((r) => ({ r, a: assessments.find((x) => x.id === r.assessmentId) }))
    .filter(({ a }) => !assessmentType || a.type === assessmentType)
    .map(({ r, a }) => ({
      assessmentId: a.id,
      name: a.name,
      ...(status === 'late' ? { daysLate: r.daysLate, latePenaltyPercent: r.latePenaltyPercent } : {}),
    }));
}

function findStudentsByAssessmentStatus(args) {
  const status = requireEnum(args, 'status', ['missing', 'pending', 'late']);
  const assessment = args.assessment ? resolveAssessment(args.assessment) : null;
  const assessmentType = requireEnum(args, 'assessmentType', ['quiz', 'assignment', 'midterm'], { optional: true });
  const limit = requireInteger(args, 'limit', { min: 1, max: MAX_RESULTS, optional: true, fallback: DEFAULT_RESULTS });
  if (assessment && assessmentType && assessment.type !== assessmentType) {
    throw new ToolArgError(`${assessment.name} is a ${assessment.type}, not a ${assessmentType}`);
  }

  const found = filterByWorkStatus(getAllGradedStudents(), { status, assessmentId: assessment?.id, assessmentType });
  const shown = found.slice(0, limit);
  const rows = shown.map((s) => ({ ...studentRef(s), work: describeWork(s, status, assessment?.id, assessmentType) }));

  const scope = assessment ? assessment.name : assessmentType ? `any ${assessmentType}` : 'any assessment';
  const note = (row) => {
    if (status === 'late' && assessment) return row.work[0] && `${plural(row.work[0].daysLate, 'day')} late (-${row.work[0].latePenaltyPercent}%)`;
    const names = row.work.map((w) => w.name);
    return names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3} more` : names.join(', ');
  };

  return {
    data: {
      status,
      statusMeaning: STATUS_MEANING[status],
      assessment: assessment && { id: assessment.id, name: assessment.name, type: assessment.type },
      assessmentType: assessmentType ?? null,
      total: found.length,
      returned: shown.length,
      truncated: found.length > shown.length,
      students: rows,
    },
    card: {
      kind: 'students',
      title: `${status.charAt(0).toUpperCase() + status.slice(1)}: ${scope}`,
      total: found.length,
      students: rows.map((r) => ({ id: r.studentId, name: r.name, rollNumber: r.rollNumber, currentGrade: r.currentGrade, note: note(r) })),
    },
  };
}

function getStudentDetails(args) {
  const studentId = requireInteger(args, 'studentId', { min: 1, max: 1_000_000 });
  let student;
  try {
    student = getStudentDetail(studentId);
  } catch (error) {
    if (error.code === 'STUDENT_NOT_FOUND') throw new ToolArgError(`No student with id ${studentId}`);
    throw error;
  }

  const results = student.results.map((r) => ({
    assessmentId: r.assessmentId,
    name: r.name,
    type: r.type,
    status: r.status,
    score: r.score,
    maxScore: r.maxScore,
    adjustedPercentage: r.percentage, // after any late penalty; null when pending
    daysLate: r.daysLate,
    latePenaltyPercent: r.latePenaltyPercent,
    countsTowardGrade: r.countsTowardGrade,
  }));
  const { summary } = student;

  const notes = [
    summary.missingWork.length && `Missing: ${summary.missingWork.map((w) => w.name).join(', ')}`,
    summary.lateWork.length && `Late: ${summary.lateWork.map((w) => `${w.name} (${w.daysLate}d)`).join(', ')}`,
    summary.pendingWork.length && `Pending: ${summary.pendingWork.map((w) => w.name).join(', ')}`,
  ].filter(Boolean);

  return {
    data: {
      studentId: student.id,
      name: student.name,
      rollNumber: student.rollNumber,
      currentGrade: student.currentGrade,
      gradeBasedOnPercentOfCourse: student.countedWeight,
      assessmentCount: results.length,
      assessments: results,
      counts: { graded: summary.gradedCount, late: summary.lateCount, missing: summary.missingCount, pending: summary.pendingCount },
      missingWork: summary.missingWork,
      pendingWork: summary.pendingWork,
      lateWork: summary.lateWork,
    },
    card: {
      kind: 'students',
      title: 'Student details',
      total: 1,
      students: [{ id: student.id, name: student.name, rollNumber: student.rollNumber, currentGrade: student.currentGrade, note: notes.join(' · ') || 'All work graded' }],
    },
  };
}

function findStudentByName(args) {
  const query = requireText(args, 'name', { max: 60 });
  const limit = requireInteger(args, 'limit', { min: 1, max: 10, optional: true, fallback: 5 });
  const tokens = query.toLowerCase().split(/\s+/);
  const found = getAllGradedStudents().filter((s) => {
    const haystack = `${s.name} ${s.rollNumber}`.toLowerCase();
    return tokens.every((t) => haystack.includes(t));
  });
  const shown = found.slice(0, limit);

  return {
    data: {
      query,
      total: found.length,
      ambiguous: found.length > 1,
      students: shown.map(studentRef),
      hint: found.length > 1 ? 'Several students match. Ask the teacher which one they mean.' : undefined,
    },
    card: found.length
      ? {
          kind: 'students',
          title: found.length > 1 ? `Students matching "${query}"` : 'Student found',
          total: found.length,
          students: shown.map((s) => ({ id: s.id, name: s.name, rollNumber: s.rollNumber, currentGrade: s.currentGrade })),
        }
      : undefined,
  };
}

function getAssessmentSummary(args) {
  const assessment = resolveAssessment(args.assessment);
  const row = getCourseOverview().stats.assessments.find((a) => a.assessmentId === assessment.id);
  const counted = getAllGradedStudents()
    .map((s) => s.results.find((r) => r.assessmentId === assessment.id))
    .filter((r) => r.countsTowardGrade)
    .map((r) => r.percentage);

  const data = {
    assessment: { id: assessment.id, name: assessment.name, type: assessment.type, maxScore: assessment.maxScore, weightPercent: round2(assessment.weight) },
    studentsGraded: row.statusCounts.graded + row.statusCounts.late,
    gradedOnTime: row.statusCounts.graded,
    lateCount: row.statusCounts.late,
    missingCount: row.statusCounts.missing,
    pendingCount: row.statusCounts.pending,
    scoreStatistics: counted.length
      ? {
          averagePercentage: row.averagePercentage,
          medianPercentage: round2(median(counted)),
          highestPercentage: round2(Math.max(...counted)),
          lowestPercentage: round2(Math.min(...counted)),
          basedOnResults: counted.length,
          note: 'Includes zeros for missing work and late penalties; pending work is excluded.',
        }
      : null,
  };

  return {
    data,
    card: {
      kind: 'stats',
      title: assessment.name,
      items: [
        { label: 'Graded', value: String(data.studentsGraded) },
        { label: 'Missing', value: String(data.missingCount) },
        { label: 'Pending', value: String(data.pendingCount) },
        { label: 'Late', value: String(data.lateCount) },
        ...(data.scoreStatistics ? [{ label: 'Average', value: `${data.scoreStatistics.averagePercentage}%` }] : []),
      ],
    },
  };
}

function proposeAppAction(args) {
  const action = buildAction(args);
  return {
    data: { proposed: true, label: action.label, summary: action.summary, note: 'The teacher sees a button and must tap it. Nothing has been opened yet.' },
    action,
  };
}

export const DECLINE_MESSAGES = {
  out_of_scope: "I can only help with this course's gradebook: class statistics, student grades, assessments, and missing, pending or late work.",
  modify_data: "I can't change grades or student records. I can only look up and explain what's already in the gradebook.",
  unsupported_data: "I don't have that information in the course data. I can help with grades, assessments, and missing, pending or late work.",
};

function declineRequest(args) {
  const reason = requireEnum(args, 'reason', Object.keys(DECLINE_MESSAGES));
  return { data: { declined: true }, decline: DECLINE_MESSAGES[reason] };
}

// ---- registry + Gemini declarations ----------------------------------------

const ASSESSMENT_HELP = 'An assessment id or name: quiz-1..quiz-5, assignment-1..assignment-3, or midterm (e.g. "Quiz 5").';

export const TOOLS = {
  get_class_summary: {
    run: getClassSummary,
    declaration: {
      name: 'get_class_summary',
      description: 'Class-level statistics: student count, class average, median, students below 60%, and missing/pending/late counts.',
      parameters: { type: 'OBJECT', properties: {} },
    },
  },
  find_students_by_grade: {
    run: findStudentsByGrade,
    declaration: {
      name: 'find_students_by_grade',
      description: 'List students whose current grade is below, above or equal to a percentage.',
      parameters: {
        type: 'OBJECT',
        properties: {
          threshold: { type: 'NUMBER', description: 'Percentage from 0 to 100.' },
          comparison: { type: 'STRING', enum: ['below', 'above', 'equal'] },
          limit: { type: 'INTEGER', description: `Max students to return (default ${DEFAULT_RESULTS}, max ${MAX_RESULTS}).` },
        },
        required: ['threshold', 'comparison'],
      },
    },
  },
  find_students_by_assessment_status: {
    run: findStudentsByAssessmentStatus,
    declaration: {
      name: 'find_students_by_assessment_status',
      description:
        'List students with missing, pending or late work. missing = not submitted (zero). pending = not graded yet. late = submitted late with a penalty. These are different. Omit "assessment" to search all assessments.',
      parameters: {
        type: 'OBJECT',
        properties: {
          status: { type: 'STRING', enum: ['missing', 'pending', 'late'] },
          assessment: { type: 'STRING', description: ASSESSMENT_HELP },
          assessmentType: { type: 'STRING', enum: ['quiz', 'assignment', 'midterm'], description: 'Only when asking about a kind of assessment, e.g. "pending assignments".' },
          limit: { type: 'INTEGER' },
        },
        required: ['status'],
      },
    },
  },
  get_student_details: {
    run: getStudentDetails,
    declaration: {
      name: 'get_student_details',
      description: 'Full detail for one student by numeric studentId (from find_student_by_name or another tool): grade, all 9 assessments, late days, missing and pending work.',
      parameters: { type: 'OBJECT', properties: { studentId: { type: 'INTEGER' } }, required: ['studentId'] },
    },
  },
  find_student_by_name: {
    run: findStudentByName,
    declaration: {
      name: 'find_student_by_name',
      description: 'Look up students by (part of) a name or roll number to get their studentId. Always use this before get_student_details or opening a profile. Several matches means the name is ambiguous.',
      parameters: { type: 'OBJECT', properties: { name: { type: 'STRING' } }, required: ['name'] },
    },
  },
  get_assessment_summary: {
    run: getAssessmentSummary,
    declaration: {
      name: 'get_assessment_summary',
      description: 'Statistics for one assessment: graded, missing, pending and late counts and score statistics.',
      parameters: { type: 'OBJECT', properties: { assessment: { type: 'STRING', description: ASSESSMENT_HELP } }, required: ['assessment'] },
    },
  },
  propose_app_action: {
    run: proposeAppAction,
    declaration: {
      name: 'propose_app_action',
      description:
        'Offer the teacher a button that opens the Gradebook with a filter, or opens a student profile. This does NOT perform anything; the teacher must tap the button. Use it after looking up the data.',
      parameters: {
        type: 'OBJECT',
        properties: {
          actionType: { type: 'STRING', enum: ['filter_gradebook', 'open_student'] },
          filter: { type: 'STRING', enum: ['below_60', 'missing', 'pending', 'late'], description: 'For filter_gradebook.' },
          assessmentId: { type: 'STRING', description: `Optional, for missing/pending/late. ${ASSESSMENT_HELP}` },
          studentId: { type: 'INTEGER', description: 'For open_student; must come from a tool result.' },
        },
        required: ['actionType'],
      },
    },
  },
  decline_request: {
    run: declineRequest,
    declaration: {
      name: 'decline_request',
      description: 'Refuse a request: out_of_scope (not about this course), modify_data (asks to change/invent grades or records), unsupported_data (course data cannot answer it).',
      parameters: { type: 'OBJECT', properties: { reason: { type: 'STRING', enum: Object.keys(DECLINE_MESSAGES) } }, required: ['reason'] },
    },
  },
};

export const TOOL_DECLARATIONS = Object.values(TOOLS).map((t) => t.declaration);

/**
 * Validates and runs one model-requested tool. Never throws: the result is always
 * { ok, data|error, card?, action?, decline? } so the model can recover from a bad call.
 */
export function executeTool(name, rawArgs) {
  const tool = Object.hasOwn(TOOLS, name) ? TOOLS[name] : null;
  if (!tool) return { ok: false, error: { code: 'UNKNOWN_TOOL', message: `There is no tool named "${String(name).slice(0, 50)}".` } };

  const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs : {};
  try {
    return { ok: true, ...tool.run(args) };
  } catch (error) {
    if (error instanceof ToolArgError) return { ok: false, error: { code: 'INVALID_ARGUMENT', message: error.message } };
    console.error(`Assistant tool "${name}" failed: ${error?.name}`); // no args, no stack: nothing sensitive in logs
    return { ok: false, error: { code: 'TOOL_FAILED', message: 'The lookup failed. Tell the teacher you could not retrieve this data.' } };
  }
}
