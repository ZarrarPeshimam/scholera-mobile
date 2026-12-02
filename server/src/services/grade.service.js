import { assessments as courseAssessments, gradingPolicy } from '../data/course.js';
import { round2 } from '../utils/numbers.js';

export const RESULT_STATUS = Object.freeze({
  GRADED: 'graded',
  LATE: 'late',
  MISSING: 'missing',
  PENDING: 'pending',
});

/**
 * Late deduction in percent: 10% per day, capped at 50%.
 *   1 day -> 10, 3 days -> 30, 5 days -> 50, 8 days -> 50 (capped)
 */
export function calculateLatePenaltyPercent(daysLate) {
  const { latePenaltyPerDayPercent, maxLatePenaltyPercent } = gradingPolicy;
  return Math.min(daysLate * latePenaltyPerDayPercent, maxLatePenaltyPercent);
}

/**
 * Turns ONE raw result into the percentage that feeds the grade.
 * Returns UNROUNDED numbers; rounding only happens when building API output,
 * so rounding error never accumulates inside the grade calculation.
 *
 *   graded  -> score / maxScore
 *   late    -> (score / maxScore) reduced by the late penalty
 *   missing -> 0, and it still counts (a zero hurts the grade)
 *   pending -> not counted at all (percentage = null)
 */
export function evaluateResult(result, assessment) {
  switch (result.status) {
    case RESULT_STATUS.GRADED:
      return {
        countsTowardGrade: true,
        latePenaltyPercent: null,
        percentage: (result.score / assessment.maxScore) * 100,
      };

    case RESULT_STATUS.LATE: {
      const latePenaltyPercent = calculateLatePenaltyPercent(result.daysLate);
      const earnedPercentage = (result.score / assessment.maxScore) * 100;
      return {
        countsTowardGrade: true,
        latePenaltyPercent,
        percentage: earnedPercentage * (1 - latePenaltyPercent / 100),
      };
    }

    case RESULT_STATUS.MISSING:
      return { countsTowardGrade: true, latePenaltyPercent: null, percentage: 0 };

    case RESULT_STATUS.PENDING:
      return { countsTowardGrade: false, latePenaltyPercent: null, percentage: null };

    default:
      throw new Error(`Unknown result status "${result.status}" for ${result.assessmentId}`);
  }
}

/**
 * Grades one student out of the full 100% course weight.
 * This is the ONLY place the total course grade is calculated.
 *
 *   currentGrade = sum(weight_i * effectivePercentage_i) / sum(weight_i)
 *                  over ALL assessments in the course (denominator is always 100%).
 *
 * Missing and pending (not graded yet) assessments both contribute 0 until a
 * score is available, while preserving their distinct status labels.
 *
 * Returns { results, currentGrade, countedWeight }:
 *   currentGrade  0-100 total course grade
 *   countedWeight always 100 (full course weight is always the denominator)
 */
export function gradeStudent(rawResults, assessments = courseAssessments) {
  const rawById = new Map(rawResults.map((r) => [r.assessmentId, r]));

  let weightedSum = 0;
  let totalWeight = 0;

  const results = assessments.map((assessment) => {
    const raw = rawById.get(assessment.id);
    if (!raw) throw new Error(`Missing result for assessment ${assessment.id}`);

    const evaluation = evaluateResult(raw, assessment);
    totalWeight += assessment.weight;

    // Missing and pending both contribute 0; never re-normalise the denominator.
    const effectivePercentage = evaluation.countsTowardGrade ? evaluation.percentage : 0;
    weightedSum += assessment.weight * effectivePercentage;

    return {
      assessmentId: assessment.id,
      status: raw.status,
      score: raw.score,
      maxScore: assessment.maxScore,
      daysLate: raw.daysLate,
      latePenaltyPercent: evaluation.latePenaltyPercent,
      percentage: evaluation.percentage === null ? null : round2(evaluation.percentage),
      countsTowardGrade: evaluation.countsTowardGrade,
    };
  });

  return {
    results,
    currentGrade: totalWeight > 0 ? round2(weightedSum / totalWeight) : 0,
    countedWeight: 100,
  };
}
