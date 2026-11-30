import { assessments, course, gradingPolicy } from '../data/course.js';
import { mean, median, round2 } from '../utils/numbers.js';
import { RESULT_STATUS } from './grade.service.js';
import { getAllGradedStudents } from './student.service.js';

// Assumption: a current grade below 60 is "at risk". Same threshold as the
// ?belowGrade=60 example in the assignment brief.
export const AT_RISK_THRESHOLD = 60;

// Ascending, so charts read low -> high. Upper bound is exclusive; 100 falls in the last band.
const GRADE_BANDS = [
  { label: '0-59', min: -Infinity, max: 60 },
  { label: '60-69', min: 60, max: 70 },
  { label: '70-79', min: 70, max: 80 },
  { label: '80-89', min: 80, max: 90 },
  { label: '90-100', min: 90, max: Infinity },
];

function buildAssessmentStats(students) {
  return assessments.map((assessment) => {
    const results = students.map((s) => s.results.find((r) => r.assessmentId === assessment.id));
    const statusCounts = Object.fromEntries(Object.values(RESULT_STATUS).map((status) => [status, 0]));
    results.forEach((r) => (statusCounts[r.status] += 1));

    // Average of every result that counts toward the grade (late adjusted, missing = 0).
    const counted = results.filter((r) => r.countsTowardGrade);

    return {
      assessmentId: assessment.id,
      name: assessment.name,
      type: assessment.type,
      weight: round2(assessment.weight),
      maxScore: assessment.maxScore,
      statusCounts,
      averagePercentage: counted.length ? round2(mean(counted.map((r) => r.percentage))) : null,
    };
  });
}

export function getCourseOverview() {
  const students = getAllGradedStudents();
  const grades = students.filter((s) => s.currentGrade !== null).map((s) => s.currentGrade);

  return {
    ...course,
    studentCount: students.length,
    assessments: assessments.map((a) => ({ ...a, weight: round2(a.weight) })),
    gradingPolicy,
    stats: {
      gradedStudentCount: grades.length,
      averageGrade: grades.length ? round2(mean(grades)) : null,
      medianGrade: grades.length ? round2(median(grades)) : null,
      highestGrade: grades.length ? Math.max(...grades) : null,
      lowestGrade: grades.length ? Math.min(...grades) : null,
      atRisk: {
        threshold: AT_RISK_THRESHOLD,
        count: grades.filter((g) => g < AT_RISK_THRESHOLD).length,
      },
      gradeDistribution: GRADE_BANDS.map((band) => ({
        label: band.label,
        count: grades.filter((g) => g >= band.min && g < band.max).length,
      })),
      pendingResultCount: students.reduce(
        (sum, s) => sum + s.results.filter((r) => r.status === RESULT_STATUS.PENDING).length,
        0,
      ),
      assessments: buildAssessmentStats(students),
    },
  };
}
