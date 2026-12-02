import { assessments } from '../data/course.js';
import { students as rawStudents } from '../data/students.js';
import { AppError } from '../utils/errors.js';
import { round2 } from '../utils/numbers.js';
import { RESULT_STATUS, gradeStudent } from './grade.service.js';

export const MAX_PAGE_SIZE = 20;
export const DEFAULT_PAGE_SIZE = 20;

const assessmentsById = new Map(assessments.map((a) => [a.id, a]));

// Work statuses that can be filtered on (graded work is never "filtered for").
export const WORK_STATUSES = Object.freeze([RESULT_STATUS.MISSING, RESULT_STATUS.PENDING, RESULT_STATUS.LATE]);
export const ASSESSMENT_TYPES = Object.freeze(['quiz', 'assignment', 'midterm']);
export const isAssessmentId = (id) => typeof id === 'string' && assessmentsById.has(id);

// Grades are calculated once at startup; the fake data never changes.
// The brief asks for a roll number but the seed data has none, so derive a stable one from the id.
export const formatRollNumber = (id) => `CS201-${String(id).padStart(3, '0')}`;

const students = rawStudents.map((raw) => ({
  id: raw.id,
  rollNumber: formatRollNumber(raw.id),
  name: raw.name,
  email: raw.email,
  ...gradeStudent(raw.results),
}));

// Compact view used by the list endpoint (enough to render the gradebook grid).
export function getAllGradedStudents() {
  return students;
}

/**
 * Students with at least one result of `status`, optionally limited to one assessment
 * (`assessmentId`) or one kind of assessment (`assessmentType`: quiz | assignment | midterm).
 * Shared by GET /api/students and the assistant tools, so the Gradebook and the
 * assistant can never disagree about who "missed Quiz 5".
 */
export function filterByWorkStatus(list, { status, assessmentId, assessmentType }) {
  return list.filter((s) =>
    s.results.some(
      (r) =>
        r.status === status &&
        (!assessmentId || r.assessmentId === assessmentId) &&
        (!assessmentType || assessmentsById.get(r.assessmentId)?.type === assessmentType),
    ),
  );
}

/**
 * Filters are applied first, THEN the result is paginated, so `total` and
 * `totalPages` always describe the filtered set.
 */
export function listStudents({
  page = 1,
  limit = DEFAULT_PAGE_SIZE,
  search,
  belowGrade,
  hasMissing,
  hasPending,
  status,
  assessmentId,
  assessmentType,
} = {}) {
  let matches = students;

  if (search) {
    const needle = search.toLowerCase();
    matches = matches.filter((s) => s.name.toLowerCase().includes(needle));
  }

  if (belowGrade !== undefined) {
    // Students with no grade yet (currentGrade === null) are not "below" anything.
    matches = matches.filter((s) => s.currentGrade !== null && s.currentGrade < belowGrade);
  }

  // Optional work-status filters (additive; used by the mobile gradebook tabs).
  if (hasMissing) matches = matches.filter((s) => s.results.some((r) => r.status === RESULT_STATUS.MISSING));
  if (hasPending) matches = matches.filter((s) => s.results.some((r) => r.status === RESULT_STATUS.PENDING));

  // Phase 3 addition: one status, optionally on one assessment (e.g. missing + quiz-5).
  // Additive: one kind of assessment (e.g. pending + assignment). Needs `status`, like assessmentId.
  if (status) matches = filterByWorkStatus(matches, { status, assessmentId, assessmentType });

  const total = matches.length;
  const totalPages = Math.ceil(total / limit);
  const start = (page - 1) * limit;

  return {
    data: matches.slice(start, start + limit),
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1 && total > 0,
    },
    filters: {
      search: search ?? null,
      belowGrade: belowGrade ?? null,
      hasMissing: hasMissing ?? null,
      hasPending: hasPending ?? null,
      status: status ?? null,
      assessmentId: assessmentId ?? null,
      assessmentType: assessmentType ?? null,
    },
  };
}

// Detail view: the list view plus assessment metadata and missing/pending/late summaries.
export function getStudentDetail(id) {
  const student = students.find((s) => s.id === id);
  if (!student) throw new AppError(404, 'STUDENT_NOT_FOUND', `No student with id ${id}`);

  const results = student.results.map((result) => {
    const { name, type, weight } = assessmentsById.get(result.assessmentId);
    return { name, type, weight: round2(weight), ...result };
  });

  const workWithStatus = (status) =>
    results.filter((r) => r.status === status).map((r) => ({ assessmentId: r.assessmentId, name: r.name }));

  return {
    ...student,
    results,
    summary: {
      gradedCount: results.filter((r) => r.status === RESULT_STATUS.GRADED).length,
      lateCount: results.filter((r) => r.status === RESULT_STATUS.LATE).length,
      missingCount: results.filter((r) => r.status === RESULT_STATUS.MISSING).length,
      pendingCount: results.filter((r) => r.status === RESULT_STATUS.PENDING).length,
      lateWork: results
        .filter((r) => r.status === RESULT_STATUS.LATE)
        .map((r) => ({
          assessmentId: r.assessmentId,
          name: r.name,
          daysLate: r.daysLate,
          latePenaltyPercent: r.latePenaltyPercent,
        })),
      missingWork: workWithStatus(RESULT_STATUS.MISSING),
      pendingWork: workWithStatus(RESULT_STATUS.PENDING),
    },
  };
}
