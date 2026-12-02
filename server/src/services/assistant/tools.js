import { assessments } from '../../data/course.js';
import { round2, median } from '../../utils/numbers.js';
import { AT_RISK_THRESHOLD, getCourseOverview } from '../course.service.js';
import { RESULT_STATUS } from '../grade.service.js';
import { filterByWorkStatus, getAllGradedStudents, getStudentDetail } from '../student.service.js';
import { buildAction } from './actions.js';
import { resolveAssessment } from './assessments.js';
import { MAX_CONTEXT_STUDENTS, createTurnContext, isAmbiguousReference } from './context.js';
import { ToolArgError } from './errors.js';
import { scoreOf, scoreText } from './scores.js';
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

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const cap = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const SCOPES = ['all', 'previous_result'];

// ---- scope + filter helpers ------------------------------------------------

// Which students a lookup runs over: the whole class, or ONLY the students of the previous
// answer. The model only picks the scope; the ids always come from the validated context.
// A message like "how many of these are failing?" is scoped automatically even if the model
// forgets, so a follow-up can never silently widen to the whole class.
function resolveScope(args, ctx) {
  let scope = requireEnum(args, 'scope', SCOPES, { optional: true });
  if (!scope && ctx.previous && ctx.referring && ctx.named.size === 0) scope = 'previous_result';
  if (scope !== 'previous_result') return { scope: 'all', list: getAllGradedStudents(), previous: null };
  if (!ctx.previous) throw new ToolArgError('There is no previous result to refer to. Ask the teacher which students they mean.');
  const byId = new Map(getAllGradedStudents().map((s) => [s.id, s]));
  return { scope, list: ctx.previous.studentIds.map((id) => byId.get(id)).filter(Boolean), previous: ctx.previous };
}

// Combine the previous result's Gradebook filter with a new constraint. Returns null when the
// Gradebook cannot express the combination exactly (e.g. two different statuses).
function mergeFilter(previous, next) {
  if (!previous || !next) return null;
  if (previous.status && next.status) {
    const same =
      previous.status === next.status &&
      (previous.assessmentId ?? null) === (next.assessmentId ?? null) &&
      (previous.assessmentType ?? null) === (next.assessmentType ?? null);
    return same ? previous : null;
  }
  const merged = { ...previous, ...next };
  if (previous.belowGrade !== undefined && next.belowGrade !== undefined) merged.belowGrade = Math.min(previous.belowGrade, next.belowGrade);
  return merged;
}

const rememberResult = (ctx, studentIds, filter) => {
  ctx.last = { studentIds, filter, total: studentIds.length };
};

const countsNote = (student) => {
  const c = (status) => student.results.filter((r) => r.status === status).length;
  const parts = [c('missing') && `${c('missing')} missing`, c('pending') && `${c('pending')} pending`, c('late') && `${c('late')} late`].filter(Boolean);
  return parts.join(' · ') || 'All work graded';
};

// What the card/answer says about counts, so text and card can never disagree.
const displayNote = (total, shown) => (total > shown ? `${total} students match; the card shows the first ${shown}.` : `${plural(total, 'student')} match.`);

// ---- tool implementations (continued) --------------------------------------

function findStudentsByGrade(args, ctx) {
  const threshold = requireNumber(args, 'threshold', { min: 0, max: 100 });
  const comparison = requireEnum(args, 'comparison', ['below', 'above', 'equal']);
  const limit = requireInteger(args, 'limit', { min: 1, max: MAX_RESULTS, optional: true, fallback: DEFAULT_RESULTS });
  const { scope, list, previous } = resolveScope(args, ctx);

  // "equal" on a whole number means "rounds to that percentage"; otherwise exact to 2 decimals.
  const matches = {
    below: (g) => g < threshold,
    above: (g) => g > threshold,
    equal: (g) => (Number.isInteger(threshold) ? Math.round(g) === threshold : Math.abs(g - threshold) < 0.005),
  }[comparison];

  const found = list.filter((s) => s.currentGrade !== null && matches(s.currentGrade));
  found.sort((a, b) => (comparison === 'above' ? b.currentGrade - a.currentGrade : a.currentGrade - b.currentGrade));
  const shown = found.slice(0, limit);

  // Only "below X" can be reproduced by the Gradebook (its belowGrade filter).
  const own = comparison === 'below' ? { belowGrade: threshold } : null;
  const filter = scope === 'previous_result' ? mergeFilter(previous.filter, own) : own;
  const phrase = `${comparison}${comparison === 'equal' ? ' to' : ''} ${threshold}%`;
  const note = (s) => (filter?.status ? describeWorkNote(s, filter) : '');
  rememberResult(ctx, found.map((s) => s.id), filter);

  return {
    data: {
      scope,
      ...(previous ? { searchedWithin: { title: previous.title, students: list.length } } : {}),
      comparison,
      threshold,
      total: found.length,
      returned: shown.length,
      truncated: found.length > shown.length,
      displayNote: displayNote(found.length, shown.length),
      ...(scope === 'all' ? { studentsWithoutGrade: list.filter((s) => s.currentGrade === null).length } : {}),
      students: shown.map(studentRef),
    },
    card: {
      kind: 'students',
      title: (scope === 'previous_result' ? `${previous.title} · ${phrase}` : `Current grade ${phrase}`).slice(0, 80),
      total: found.length,
      students: shown.map((s) => ({ id: s.id, name: s.name, rollNumber: s.rollNumber, currentGrade: s.currentGrade, note: note(s) })),
    },
    meta: { studentIds: found.map((s) => s.id), filter },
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

// Short "which assessment" text for a card row, e.g. "Assignment 2, Assignment 3".
function workNote(row, status, hasAssessment) {
  if (status === 'late' && hasAssessment) return row.work[0] && `${plural(row.work[0].daysLate, 'day')} late (-${row.work[0].latePenaltyPercent}%)`;
  const names = row.work.map((w) => w.name);
  return names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3} more` : names.join(', ');
}
export const describeWorkNote = (student, filter) =>
  workNote({ work: describeWork(student, filter.status, filter.assessmentId, filter.assessmentType) }, filter.status, Boolean(filter.assessmentId));

function statusTitle(status, assessment, assessmentType) {
  if (assessment) return `${cap(status)}: ${assessment.name}`;
  if (assessmentType) return `${cap(status)} ${assessmentType}s`;
  return `${cap(status)} work`;
}

function findStudentsByAssessmentStatus(args, ctx) {
  const status = requireEnum(args, 'status', ['missing', 'pending', 'late']);
  const assessment = args.assessment ? resolveAssessment(args.assessment) : null;
  const assessmentType = requireEnum(args, 'assessmentType', ['quiz', 'assignment', 'midterm'], { optional: true });
  const limit = requireInteger(args, 'limit', { min: 1, max: MAX_RESULTS, optional: true, fallback: DEFAULT_RESULTS });
  if (assessment && assessmentType && assessment.type !== assessmentType) {
    throw new ToolArgError(`${assessment.name} is a ${assessment.type}, not a ${assessmentType}`);
  }
  const { scope, list, previous } = resolveScope(args, ctx);

  const found = filterByWorkStatus(list, { status, assessmentId: assessment?.id, assessmentType });
  const shown = found.slice(0, limit);
  const rows = shown.map((s) => ({ ...studentRef(s), work: describeWork(s, status, assessment?.id, assessmentType) }));

  const own = { status, ...(assessment ? { assessmentId: assessment.id } : {}), ...(assessmentType ? { assessmentType } : {}) };
  const filter = scope === 'previous_result' ? mergeFilter(previous.filter, own) : own;
  rememberResult(ctx, found.map((s) => s.id), filter);
  const base = statusTitle(status, assessment, assessmentType);

  return {
    data: {
      scope,
      ...(previous ? { searchedWithin: { title: previous.title, students: list.length } } : {}),
      status,
      statusMeaning: STATUS_MEANING[status],
      assessment: assessment && { id: assessment.id, name: assessment.name, type: assessment.type },
      assessmentType: assessmentType ?? null,
      total: found.length,
      returned: shown.length,
      truncated: found.length > shown.length,
      displayNote: displayNote(found.length, shown.length),
      students: rows,
    },
    card: {
      kind: 'students',
      title: (scope === 'previous_result' ? `${previous.title} · ${base.toLowerCase()}` : base).slice(0, 80),
      total: found.length,
      students: rows.map((r) => ({ id: r.studentId, name: r.name, rollNumber: r.rollNumber, currentGrade: r.currentGrade, note: workNote(r, status, Boolean(assessment)) })),
    },
    meta: { studentIds: found.map((s) => s.id), filter },
  };
}

function getStudentDetails(args, ctx) {
  const studentId = requireInteger(args, 'studentId', { min: 1, max: 1_000_000 });
  if (isAmbiguousReference(ctx, studentId)) {
    throw new ToolArgError(
      `The teacher referred to several students (${ctx.previous.studentIds.length} in the previous result) without choosing one. Do not pick one: call get_previous_result_details, show the list and ask which student they mean.`,
    );
  }
  let student;
  try {
    student = getStudentDetail(studentId);
  } catch (error) {
    if (error.code === 'STUDENT_NOT_FOUND') throw new ToolArgError(`No student with id ${studentId}`);
    throw error;
  }
  ctx.resolved.add(studentId);
  rememberResult(ctx, [studentId], null);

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
    meta: { studentIds: [student.id], filter: null },
  };
}

// "Their details?" / "open the first one". Resolved ONLY against the previous answer's students.
// One student (or an explicit position) -> that student's full details. Several -> a concise list
// and an instruction to ask which one, never a guess.
function getPreviousResultDetails(args, ctx) {
  const position = requireInteger(args, 'position', { min: 1, max: MAX_CONTEXT_STUDENTS, optional: true });
  const previous = ctx.previous;
  if (!previous) throw new ToolArgError('There is no previous result to refer to. Ask the teacher which student they mean.');
  const ids = previous.studentIds;

  if (position !== undefined) {
    if (position > ids.length) throw new ToolArgError(`The previous result only had ${ids.length} students.`);
    ctx.resolved.add(ids[position - 1]);
    return getStudentDetails({ studentId: ids[position - 1] }, ctx);
  }
  if (ids.length === 1) {
    ctx.resolved.add(ids[0]);
    return getStudentDetails({ studentId: ids[0] }, ctx);
  }

  const rows = ids.slice(0, DEFAULT_RESULTS).map((id) => {
    const s = getStudentDetail(id);
    return { id: s.id, name: s.name, rollNumber: s.rollNumber, currentGrade: s.currentGrade, note: previous.assessmentId ? scoreOf(s, previous.assessmentId).text : countsNote(s) };
  });
  rememberResult(ctx, ids, previous.filter);
  return {
    data: {
      ambiguous: true,
      total: ids.length,
      returned: rows.length,
      truncated: ids.length > rows.length,
      displayNote: displayNote(ids.length, rows.length),
      students: rows.map((r) => ({ studentId: r.id, name: r.name, rollNumber: r.rollNumber, currentGrade: r.currentGrade, summary: r.note })),
      hint: 'Several students are in the previous result, so "their details" is not one student. The list is in the card. Tell the teacher that, and ask which student to open (by name or position). Do NOT call propose_app_action open_student yet.',
    },
    card: {
      kind: 'students',
      title: `Details · ${previous.title}`.slice(0, 80),
      total: ids.length,
      students: rows,
    },
    meta: { studentIds: ids, filter: previous.filter },
  };
}

function findStudentByName(args, ctx) {
  const query = requireText(args, 'name', { max: 60 });
  const limit = requireInteger(args, 'limit', { min: 1, max: 10, optional: true, fallback: 5 });
  const tokens = query.toLowerCase().split(/\s+/);
  const found = getAllGradedStudents().filter((s) => {
    const haystack = `${s.name} ${s.rollNumber}`.toLowerCase();
    return tokens.every((t) => haystack.includes(t));
  });
  const shown = found.slice(0, limit);
  // A single, unambiguous match is a clear choice, UNLESS the teacher said "their/them" about a group and
  // never named this student: then looking the name up must not turn a group into one student.
  const groupReference = ctx.referring && ctx.previous && ctx.previous.studentIds.length > 1;
  if (found.length === 1 && (ctx.named.has(found[0].id) || !groupReference)) ctx.resolved.add(found[0].id);
  if (found.length) rememberResult(ctx, found.map((s) => s.id), null);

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
    meta: found.length ? { studentIds: found.map((s) => s.id), filter: null } : undefined,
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

// ---- highest / lowest score on ONE assessment -----------------------------

const ORDINAL = { 1: '', 2: 'second-', 3: 'third-', 4: 'fourth-', 5: 'fifth-', 6: 'sixth-', 7: 'seventh-', 8: 'eighth-', 9: 'ninth-', 10: 'tenth-' };

function joinNames(names) {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

// One deterministic sentence for the ranking. Used as the answer if the model cannot phrase one.
function describeRanking({ assessment, order, level, rows, atLevel }) {
  const adjective = `${ORDINAL[level] ?? `${level}th-`}${order}`;
  const first = rows[0];
  if (atLevel === 1) return `${first.name} had the ${adjective} score in ${assessment.name}: ${first.scoreText}.`;
  const names = rows.slice(0, 3).map((r) => r.name);
  const more = atLevel > names.length ? `, including ${joinNames(names)}` : ` (${joinNames(names)})`;
  return `${atLevel} students tied for the ${adjective} score in ${assessment.name} with ${first.scoreText}${more}.`;
}

/**
 * Highest / lowest assessment scores. Reads the already-graded results from the student service (the
 * grading rules are NOT re-implemented). Ranks by the score as it counts toward the grade (late penalty
 * applied), so the top value always equals get_assessment_summary's highestPercentage. Only graded and
 * late work has a score: missing (not submitted) and pending (not graded) results are never ranked, they
 * are only counted. Students with the same score share a rank; ranks are consecutive distinct scores.
 */
function rankStudentsByAssessmentScore(args, ctx) {
  const assessment = resolveAssessment(args.assessment);
  const order = requireEnum(args, 'order', ['highest', 'lowest'], { optional: true }) ?? 'highest';
  const rank = requireInteger(args, 'rank', { min: 1, max: 10, optional: true });
  const limit = requireInteger(args, 'limit', { min: 1, max: MAX_RESULTS, optional: true, fallback: 1 });
  if (rank !== undefined && args.limit !== undefined && args.limit !== null) throw new ToolArgError('Use either \"rank\" (the nth highest/lowest score) or \"limit\" (the first N students), not both.');
  // Unlike the other tools this one is never auto-scoped: \"the second-highest scorer\" is a whole-class question.
  const scopeArg = requireEnum(args, 'scope', SCOPES, { optional: true });
  const { scope, list, previous } = scopeArg === 'previous_result' ? resolveScope(args, ctx) : { scope: 'all', list: getAllGradedStudents(), previous: null };

  const entries = list.map((s) => ({ s, r: s.results.find((x) => x.assessmentId === assessment.id) })).filter((e) => e.r);
  const count = (status) => entries.filter((e) => e.r.status === status).length;
  const scored = entries.filter((e) => (e.r.status === 'graded' || e.r.status === 'late') && Number.isFinite(e.r.score) && e.r.percentage !== null);
  const direction = order === 'highest' ? -1 : 1;
  scored.sort((a, b) => direction * (a.r.percentage - b.r.percentage) || a.s.name.localeCompare(b.s.name) || a.s.id - b.s.id);
  const levels = [...new Set(scored.map((e) => e.r.percentage))];

  const base = {
    scope,
    ...(previous ? { searchedWithin: { title: previous.title, students: list.length } } : {}),
    assessment: { id: assessment.id, name: assessment.name, type: assessment.type, maxScore: assessment.maxScore },
    order,
    basis: 'Assessment score as counted toward the grade (a late penalty is applied). This is NOT the overall course grade.',
    scoredCount: scored.length,
    notScored: { missing: count('missing'), pending: count('pending') },
    notScoredNote: 'Missing (not submitted) and pending (not graded yet) results have no score, so they are not ranked.',
  };
  if (scored.length === 0) {
    return { data: { ...base, total: 0, returned: 0, students: [], note: `No student has a scored result for ${assessment.name} yet.` } };
  }

  let chosen;
  if (rank !== undefined) {
    if (rank > levels.length) throw new ToolArgError(`${assessment.name} only has ${levels.length} different ${levels.length === 1 ? 'score' : 'scores'}, so there is no rank ${rank}.`);
    chosen = scored.filter((e) => e.r.percentage === levels[rank - 1]);
  } else {
    const cutoff = scored[Math.min(limit, scored.length) - 1].r.percentage;
    chosen = scored.filter((e, i) => i < limit || e.r.percentage === cutoff); // never split a tie
  }
  const shown = chosen.slice(0, MAX_RESULTS);
  const rows = shown.map(({ s, r }) => ({
    studentId: s.id,
    name: s.name,
    rollNumber: s.rollNumber,
    rank: levels.indexOf(r.percentage) + 1,
    score: r.score,
    maxScore: r.maxScore,
    scoreText: scoreText(r),
    percentage: r.percentage,
    status: r.status,
    ...(r.status === 'late' ? { daysLate: r.daysLate, latePenaltyPercent: r.latePenaltyPercent } : {}),
  }));
  const topLevel = rows[0].rank;
  const atLevel = chosen.filter((e) => e.r.percentage === chosen[0].r.percentage).length;
  const summary = describeRanking({ assessment, order, level: topLevel, rows, atLevel });

  if (chosen.length === 1) ctx.resolved.add(chosen[0].s.id); // one clear match, like find_student_by_name
  rememberResult(ctx, chosen.map((e) => e.s.id), null);

  return {
    data: {
      ...base,
      rank: rank ?? null,
      total: chosen.length,
      returned: rows.length,
      truncated: chosen.length > rows.length,
      tie: atLevel > 1,
      tiedAtFirstRow: atLevel,
      displayNote: displayNote(chosen.length, rows.length),
      answerHint: atLevel > 1 ? `${atLevel} students share this score. Say they tied; name at most three; the rest are in the card.` : 'One student. Answer with their name and scoreText.',
      suggestedAnswer: summary,
      students: rows,
    },
    card: {
      kind: 'students',
      title: `${cap(order)} score: ${assessment.name}`.slice(0, 80),
      total: chosen.length,
      students: shown.map(({ s, r }) => ({ id: s.id, name: s.name, rollNumber: s.rollNumber, currentGrade: s.currentGrade, note: scoreText(r) })),
    },
    // A one-student factual answer needs no card, but the student is still remembered for follow-ups.
    meta: { studentIds: chosen.map((e) => e.s.id), filter: null, showCard: chosen.length > 1, summary, kind: 'ranking', assessmentId: assessment.id, order, ...(rank !== undefined ? { rank } : {}) },
  };
}

function proposeAppAction(args, ctx) {
  const action = buildAction(args, ctx);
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

const SCOPE_PARAM = {
  type: 'STRING',
  enum: ['all', 'previous_result'],
  description:
    'Use "previous_result" when the teacher refers to the students of your previous answer ("these", "them", "of those", "how many of them"). The server then searches ONLY within those students. Otherwise omit it (whole class).',
};

const ASSESSMENT_HELP = 'An assessment id or name: quiz-1..quiz-5, assignment-1..assignment-3, or midterm (e.g. "Quiz 5").';

export const TOOLS = {
  get_class_summary: {
    run: getClassSummary,
    declaration: {
      name: 'get_class_summary',
      description: 'Class-level statistics: student count, class average, median, students below 60%, and missing/pending/late counts. Only when the teacher asks for class statistics or a summary.',
    },
  },
  find_students_by_grade: {
    run: findStudentsByGrade,
    declaration: {
      name: 'find_students_by_grade',
      description: 'List students whose CURRENT OVERALL COURSE GRADE (weighted across all assessments) is below, above or equal to a percentage. Also the way to count failing students (below 60%): use the returned total. NOT for scores on a single quiz or assignment: use rank_students_by_assessment_score for that.',
      parameters: {
        type: 'OBJECT',
        properties: {
          threshold: { type: 'NUMBER', description: 'Percentage from 0 to 100.' },
          comparison: { type: 'STRING', enum: ['below', 'above', 'equal'] },
          limit: { type: 'INTEGER', description: `Max students to return (default ${DEFAULT_RESULTS}, max ${MAX_RESULTS}).` },
          scope: SCOPE_PARAM,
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
          scope: SCOPE_PARAM,
        },
        required: ['status'],
      },
    },
  },
  rank_students_by_assessment_score: {
    run: rankStudentsByAssessmentScore,
    declaration: {
      name: 'rank_students_by_assessment_score',
      description:
        'Who scored highest or lowest on ONE assessment (a quiz, assignment or the midterm). Returns student names with their score (e.g. 10/10) in one call; ties are all returned. Use "rank" for the second-highest, third-lowest, etc. Missing and pending work has no score and is only counted. This is an assessment score, NOT the overall course grade.',
      parameters: {
        type: 'OBJECT',
        properties: {
          assessment: { type: 'STRING', description: ASSESSMENT_HELP },
          order: { type: 'STRING', enum: ['highest', 'lowest'], description: 'Default highest.' },
          rank: { type: 'INTEGER', description: 'nth highest/lowest distinct score (2 = second-highest). Students with that score are returned. Omit for the top.' },
          limit: { type: 'INTEGER', description: 'Instead of rank: return the first N students (e.g. 3 for "top 3 scorers"). Default 1. Ties at the cut-off are included.' },
          scope: SCOPE_PARAM,
        },
        required: ['assessment'],
      },
    },
  },
  get_student_details: {
    run: getStudentDetails,
    declaration: {
      name: 'get_student_details',
      description: 'Full detail for ONE student by numeric studentId (from find_student_by_name or another tool): grade, all 9 assessments, late days, missing and pending work. Only for a student the teacher asked about; never call it for many students to compare or count.',
      parameters: { type: 'OBJECT', properties: { studentId: { type: 'INTEGER' } }, required: ['studentId'] },
    },
  },
  get_previous_result_details: {
    run: getPreviousResultDetails,
    declaration: {
      name: 'get_previous_result_details',
      description:
        'Details for the students of your previous answer, for "their details", "show me them", "open the first one". One student (or a position) gives that student\'s full details; several students give a short list and you must ask which one the teacher means.',
      parameters: {
        type: 'OBJECT',
        properties: { position: { type: 'INTEGER', description: '1-based position in the previous result, only if the teacher said e.g. "the first one".' } },
      },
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
      description: 'Aggregate statistics for one assessment: graded, missing, pending and late counts, average, median, highest and lowest percentage. Contains NO student names: do not use it to find who scored highest or lowest.',
      parameters: { type: 'OBJECT', properties: { assessment: { type: 'STRING', description: ASSESSMENT_HELP } }, required: ['assessment'] },
    },
  },
  propose_app_action: {
    run: proposeAppAction,
    declaration: {
      name: 'propose_app_action',
      description:
        'Offer the teacher a button that opens the Gradebook with a filter, or opens a student profile. This does NOT perform anything; the teacher must tap the button. Call it ONLY when the teacher asked to open a profile or see something in the Gradebook, after looking up the data.',
      parameters: {
        type: 'OBJECT',
        properties: {
          actionType: { type: 'STRING', enum: ['filter_gradebook', 'open_student'] },
          fromLastResult: { type: 'BOOLEAN', description: 'For filter_gradebook: apply EXACTLY the filter of the result you just looked up (preferred; keeps the button and your answer consistent).' },
          filter: { type: 'STRING', enum: ['below_60', 'missing', 'pending', 'late'], description: 'For filter_gradebook when not using fromLastResult.' },
          assessmentId: { type: 'STRING', description: `Optional, for missing/pending/late. ${ASSESSMENT_HELP}` },
          assessmentType: { type: 'STRING', enum: ['quiz', 'assignment', 'midterm'], description: 'Optional, for missing/pending/late, e.g. all assignments.' },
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
export function executeTool(name, rawArgs, ctx = createTurnContext({ message: '', previous: null })) {
  const tool = Object.hasOwn(TOOLS, name) ? TOOLS[name] : null;
  if (!tool) return { ok: false, error: { code: 'UNKNOWN_TOOL', message: `There is no tool named "${String(name).slice(0, 50)}".` } };

  const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs : {};
  try {
    return { ok: true, ...tool.run(args, ctx) };
  } catch (error) {
    if (error instanceof ToolArgError) return { ok: false, error: { code: 'INVALID_ARGUMENT', message: error.message } };
    console.error(`Assistant tool "${name}" failed: ${error?.name}`); // no args, no stack: nothing sensitive in logs
    return { ok: false, error: { code: 'TOOL_FAILED', message: 'The lookup failed. Tell the teacher you could not retrieve this data.' } };
  }
}
