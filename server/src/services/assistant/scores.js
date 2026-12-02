import { assessments } from '../../data/course.js';

// Assessment scores as the gradebook counts them. Read from the already-graded results of the
// student service (nothing is recalculated here), shared by the ranking tool, the follow-up
// resolver and the context description.

export const fmtNumber = (n) => String(Math.round(n * 100) / 100);

/** "10/10", or "6/10, late (30% after the 50% penalty)". Only for graded or late results. */
export function scoreText(result) {
  const base = `${fmtNumber(result.score)}/${result.maxScore}`;
  return result.status === 'late' ? `${base}, late (${fmtNumber(result.percentage)}% after the ${result.latePenaltyPercent}% penalty)` : base;
}

/**
 * One student's result on one assessment: { scored, text, percentage, status }.
 * Missing (not submitted) and pending (not graded) work has no score, so it is never presented as one.
 */
export function scoreOf(student, assessmentId) {
  const result = student.results.find((r) => r.assessmentId === assessmentId);
  if (!result) return { scored: false, text: 'no result', percentage: null, status: null };
  if (result.status === 'graded' || result.status === 'late') return { scored: true, text: scoreText(result), percentage: result.percentage, status: result.status };
  return { scored: false, text: result.status === 'missing' ? 'missing (no score)' : 'not graded yet', percentage: null, status: result.status };
}

export const assessmentName = (id) => assessments.find((a) => a.id === id)?.name ?? id;
