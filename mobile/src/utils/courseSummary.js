import { formatPercent, pluralize } from './format';

// Turns the GET /api/course payload into everything the Overview screen shows.
// Nothing here is hardcoded: every number comes from the response.
export function buildCourseSummary(course) {
  const { stats, assessments: definitions } = course;
  const assessmentStats = stats.assessments.map((a) => ({
    ...a,
    name: a.name || definitions.find((d) => d.id === a.assessmentId)?.name || a.assessmentId,
  }));

  const sum = (key) => assessmentStats.reduce((total, a) => total + (a.statusCounts[key] || 0), 0);
  const missingCount = sum('missing');
  const lateCount = sum('late');
  const pendingCount = stats.pendingResultCount ?? sum('pending');
  const totalResults = course.studentCount * assessmentStats.length;
  const gradedStudents = stats.gradedStudentCount ?? course.studentCount;

  const distribution = stats.gradeDistribution.map((band) => ({
    ...band,
    share: gradedStudents ? (band.count / gradedStudents) * 100 : 0,
  }));
  const maxBand = Math.max(1, ...distribution.map((b) => b.count));

  return {
    totalStudents: course.studentCount,
    assessmentCount: assessmentStats.length,
    average: stats.averageGrade,
    median: stats.medianGrade,
    highest: stats.highestGrade,
    lowest: stats.lowestGrade,
    threshold: stats.atRisk.threshold,
    belowCount: stats.atRisk.count,
    belowShare: gradedStudents ? (stats.atRisk.count / gradedStudents) * 100 : 0,
    missingCount,
    lateCount,
    pendingCount,
    totalResults,
    distribution,
    maxBand,
    assessmentStats,
    insights: buildInsights({ stats, assessmentStats, missingCount, lateCount, pendingCount, gradedStudents }),
  };
}

function maxBy(list, fn) {
  return list.reduce((best, item) => (best === null || fn(item) > fn(best) ? item : best), null);
}
function minBy(list, fn) {
  return list.reduce((best, item) => (best === null || fn(item) < fn(best) ? item : best), null);
}

function buildInsights({ stats, assessmentStats, missingCount, lateCount, pendingCount, gradedStudents }) {
  const insights = [];

  if (stats.medianGrade !== null) {
    insights.push({
      id: 'spread',
      title: 'Grade spread',
      body: `Median ${formatPercent(stats.medianGrade)}, ranging from ${formatPercent(stats.lowestGrade)} to ${formatPercent(stats.highestGrade)}.`,
    });
  }

  if (stats.atRisk.count > 0 && gradedStudents) {
    insights.push({
      id: 'at-risk',
      title: 'Students needing attention',
      body: `${pluralize(stats.atRisk.count, 'student')} (${formatPercent((stats.atRisk.count / gradedStudents) * 100, 0)} of the class) are below ${stats.atRisk.threshold}%.`,
      tone: 'danger',
    });
  }

  const scored = assessmentStats.filter((a) => a.averagePercentage !== null);
  const hardest = minBy(scored, (a) => a.averagePercentage);
  if (hardest) {
    insights.push({
      id: 'hardest',
      title: 'Lowest-scoring assessment',
      body: `${hardest.name} averages ${formatPercent(hardest.averagePercentage)}, including zeros for missing work.`,
    });
  }

  const mostMissing = maxBy(assessmentStats, (a) => a.statusCounts.missing || 0);
  if (mostMissing && mostMissing.statusCounts.missing > 0) {
    insights.push({
      id: 'missing',
      title: 'Most missing work',
      body: `${mostMissing.name} has ${mostMissing.statusCounts.missing} missing out of ${missingCount} missing in total.`,
      tone: 'danger',
    });
  }

  const biggestBacklog = maxBy(assessmentStats, (a) => a.statusCounts.pending || 0);
  if (biggestBacklog && biggestBacklog.statusCounts.pending > 0) {
    insights.push({
      id: 'backlog',
      title: 'Grading backlog',
      body: `${biggestBacklog.name} has ${biggestBacklog.statusCounts.pending} submissions waiting to be graded (${pendingCount} across all assessments).`,
      tone: 'warning',
    });
  }

  if (lateCount > 0) {
    insights.push({
      id: 'late',
      title: 'Late submissions',
      body: `${pluralize(lateCount, 'late submission')} received so far, each with a late penalty applied.`,
      tone: 'warning',
    });
  }

  return insights;
}
