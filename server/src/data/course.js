// Single source of truth for the course structure and grading policy.
// Assessment weights are DERIVED from the category weights so they can't drift apart.

export const course = {
  id: 'cs201-fall-2026',
  code: 'CS 201',
  name: 'Data Structures and Algorithms',
  term: 'Fall 2026',
  instructor: 'Dr. Meera Iyer',
};

export const gradingPolicy = {
  // Percent of the final grade contributed by each category (must total 100).
  categoryWeights: { quiz: 30, assignment: 40, midterm: 30 },
  // Late work: lose 10% of the earned score per day late, capped at a 50% deduction.
  latePenaltyPerDayPercent: 10,
  maxLatePenaltyPercent: 50,
  // Missing and pending (not graded yet) work both contribute 0 to the total
  // course grade out of 100%; weights are never re-normalised. See services/grade.service.js.
  missingCountsAsZero: true,
  pendingCountsAsZero: true,
  pendingIsExcludedAndWeightsNormalized: false,
};

// Listed in (rough) chronological order across the term.
const definitions = [
  { id: 'quiz-1', name: 'Quiz 1', type: 'quiz', maxScore: 10 },
  { id: 'quiz-2', name: 'Quiz 2', type: 'quiz', maxScore: 10 },
  { id: 'assignment-1', name: 'Assignment 1', type: 'assignment', maxScore: 100 },
  { id: 'quiz-3', name: 'Quiz 3', type: 'quiz', maxScore: 10 },
  { id: 'midterm', name: 'Midterm Exam', type: 'midterm', maxScore: 100 },
  { id: 'quiz-4', name: 'Quiz 4', type: 'quiz', maxScore: 10 },
  { id: 'assignment-2', name: 'Assignment 2', type: 'assignment', maxScore: 100 },
  { id: 'quiz-5', name: 'Quiz 5', type: 'quiz', maxScore: 10 },
  { id: 'assignment-3', name: 'Assignment 3', type: 'assignment', maxScore: 100 },
];

const countByType = definitions.reduce((counts, d) => {
  counts[d.type] = (counts[d.type] || 0) + 1;
  return counts;
}, {});

// Items within a category are weighted equally: quizzes 6% each, assignments
// 13.33% each, midterm 30%. `weight` is exact (unrounded) - round only for display.
export const assessments = definitions.map((d) => ({
  ...d,
  weight: gradingPolicy.categoryWeights[d.type] / countByType[d.type],
}));
