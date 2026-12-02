import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assessments } from '../src/data/course.js';
import { executeTool } from '../src/services/assistant/tools.js';
import { getCourseOverview } from '../src/services/course.service.js';
import { calculateLatePenaltyPercent, gradeStudent } from '../src/services/grade.service.js';
import { getAllGradedStudents, getStudentDetail, listStudents } from '../src/services/student.service.js';
import { mean, round2 } from '../src/utils/numbers.js';

// Build a raw result set where every assessment has the same outcome, with overrides.
function resultsWhere(defaultResult, overrides = {}) {
  return assessments.map((a) => ({
    assessmentId: a.id,
    score: null,
    daysLate: null,
    ...(overrides[a.id] ?? defaultResult(a)),
  }));
}
const allGradedAt = (fraction) => (a) => ({ status: 'graded', score: a.maxScore * fraction });

describe('course structure', () => {
  it('has 9 assessments: 5 quizzes, 3 assignments, 1 midterm', () => {
    const count = (type) => assessments.filter((a) => a.type === type).length;
    assert.equal(assessments.length, 9);
    assert.deepEqual([count('quiz'), count('assignment'), count('midterm')], [5, 3, 1]);
  });

  it('weights are 30/40/30 by category and total 100', () => {
    const sum = (type) => assessments.filter((a) => a.type === type).reduce((s, a) => s + a.weight, 0);
    assert.ok(Math.abs(sum('quiz') - 30) < 1e-9);
    assert.ok(Math.abs(sum('assignment') - 40) < 1e-9);
    assert.ok(Math.abs(sum('midterm') - 30) < 1e-9);
    assert.ok(Math.abs(assessments.reduce((s, a) => s + a.weight, 0) - 100) < 1e-9);
  });
});

describe('calculateLatePenaltyPercent', () => {
  it('takes 10% per day', () => {
    assert.equal(calculateLatePenaltyPercent(1), 10);
    assert.equal(calculateLatePenaltyPercent(3), 30);
  });
  it('caps at 50%', () => {
    assert.equal(calculateLatePenaltyPercent(5), 50);
    assert.equal(calculateLatePenaltyPercent(6), 50);
    assert.equal(calculateLatePenaltyPercent(30), 50);
  });
});

describe('gradeStudent', () => {
  it('everything graded at 80% -> grade 80, full weight counted', () => {
    const g = gradeStudent(resultsWhere(allGradedAt(0.8)));
    assert.equal(g.currentGrade, 80);
    assert.equal(g.countedWeight, 100);
  });

  it('late work loses 10% of the earned score per day', () => {
    // Midterm (30% weight): 80/100, 2 days late -> 80 * 0.8 = 64. Everything else 100%.
    const g = gradeStudent(
      resultsWhere(allGradedAt(1), { midterm: { status: 'late', score: 80, daysLate: 2 } }),
    );
    const midterm = g.results.find((r) => r.assessmentId === 'midterm');
    assert.equal(midterm.latePenaltyPercent, 20);
    assert.equal(midterm.percentage, 64);
    // 70% of weight at 100 + 30% of weight at 64 = 89.2
    assert.equal(g.currentGrade, 89.2);
  });

  it('late penalty is capped at 50%', () => {
    const g = gradeStudent(
      resultsWhere(allGradedAt(1), { midterm: { status: 'late', score: 100, daysLate: 9 } }),
    );
    const midterm = g.results.find((r) => r.assessmentId === 'midterm');
    assert.equal(midterm.latePenaltyPercent, 50);
    assert.equal(midterm.percentage, 50);
  });

  it('missing work counts as zero and keeps its weight', () => {
    // Quiz 1 (6% weight) missing, everything else 100% -> 94
    const g = gradeStudent(resultsWhere(allGradedAt(1), { 'quiz-1': { status: 'missing' } }));
    assert.equal(g.currentGrade, 94);
    assert.equal(g.countedWeight, 100);
    assert.equal(g.results[0].percentage, 0);
    assert.equal(g.results[0].countsTowardGrade, true);
  });

  it('pending assessment contributes zero and denominator remains 100% (never renormalized)', () => {
    // Assignment 3 (13.333...%) pending; everything else 100% -> 86.67, NOT 100.
    const g = gradeStudent(resultsWhere(allGradedAt(1), { 'assignment-3': { status: 'pending' } }));
    assert.equal(g.currentGrade, 86.67);
    assert.equal(g.countedWeight, 100);
    const a3 = g.results.find((r) => r.assessmentId === 'assignment-3');
    assert.equal(a3.status, 'pending');
    assert.equal(a3.percentage, null);
    assert.equal(a3.countsTowardGrade, false);
  });

  it('pending and missing both contribute zero to the total while preserving status labels', () => {
    const pending = gradeStudent(resultsWhere(allGradedAt(1), { 'assignment-3': { status: 'pending' } }));
    const missing = gradeStudent(resultsWhere(allGradedAt(1), { 'assignment-3': { status: 'missing' } }));
    assert.equal(pending.currentGrade, 86.67);
    assert.equal(missing.currentGrade, 86.67);
    assert.equal(pending.results.find((r) => r.assessmentId === 'assignment-3').status, 'pending');
    assert.equal(missing.results.find((r) => r.assessmentId === 'assignment-3').status, 'missing');
  });

  it('combination of missing, pending, and late uses 100% denominator', () => {
    // quiz-1 (6%) missing -> 0
    // assignment-3 (13.333...%) pending -> 0
    // midterm (30%) 80/100, 2 days late -> 64% -> 19.2
    // remaining 50.666...% at 100% -> 50.666...
    // total = 50.666... + 19.2 = 69.87
    const g = gradeStudent(
      resultsWhere(allGradedAt(1), {
        'quiz-1': { status: 'missing' },
        'assignment-3': { status: 'pending' },
        midterm: { status: 'late', score: 80, daysLate: 2 },
      }),
    );
    assert.equal(g.currentGrade, 69.87);
    assert.equal(g.countedWeight, 100);
  });

  it('only the midterm graded -> grade is midterm contribution out of 100%, not normalized', () => {
    const g = gradeStudent(
      resultsWhere(() => ({ status: 'pending' }), { midterm: { status: 'graded', score: 71 } }),
    );
    assert.equal(g.currentGrade, 21.3);
    assert.equal(g.countedWeight, 100);
  });

  it('all assessments pending -> total grade is 0, denominator is 100%', () => {
    const g = gradeStudent(resultsWhere(() => ({ status: 'pending' })));
    assert.equal(g.currentGrade, 0);
    assert.equal(g.countedWeight, 100);
  });

  it('all assessments missing -> total grade is 0, denominator is 100%', () => {
    const g = gradeStudent(resultsWhere(() => ({ status: 'missing' })));
    assert.equal(g.currentGrade, 0);
    assert.equal(g.countedWeight, 100);
  });

  it('student with exactly 60 total course points', () => {
    const g = gradeStudent(resultsWhere(allGradedAt(0.6)));
    assert.equal(g.currentGrade, 60);
  });

  it('student below 60 total course points', () => {
    const g = gradeStudent(resultsWhere(allGradedAt(0.59)));
    assert.equal(g.currentGrade, 59);
  });

  it('throws on an unknown status or a missing assessment result', () => {
    assert.throws(() => gradeStudent(resultsWhere(() => ({ status: 'banana' }))), /Unknown result status/);
    assert.throws(() => gradeStudent([]), /Missing result for assessment/);
  });
});

describe('class average and cross-surface consistency', () => {
  it('class average equals the mean of all student total grades out of 100%', () => {
    const students = getAllGradedStudents();
    const overview = getCourseOverview();
    const expectedAvg = round2(mean(students.map((s) => s.currentGrade)));
    assert.equal(overview.stats.averageGrade, expectedAvg);
    assert.equal(overview.stats.gradedStudentCount, students.length);
  });

  it('CS201-001 (Aarav Murphy) matches across gradebook, student details, and Ask the Class', () => {
    const gradebookStudent = listStudents({ search: 'Aarav Murphy' }).data[0];
    const detailStudent = getStudentDetail(1);
    const toolResult = executeTool('get_student_details', { studentId: 1 });

    assert.equal(gradebookStudent.rollNumber, 'CS201-001');
    assert.equal(gradebookStudent.currentGrade, 63);
    assert.equal(detailStudent.currentGrade, 63);
    assert.equal(toolResult.data.currentGrade, 63);
    assert.equal(toolResult.data.gradeBasedOnPercentOfCourse, undefined);
  });

  it('overview, gradebook, and Ask the Class agree on below-60% students and class average', () => {
    const overview = getCourseOverview();
    const below60 = listStudents({ belowGrade: 60, limit: 20 });
    const toolBelow60 = executeTool('find_students_by_grade', { comparison: 'below', threshold: 60 });
    const toolSummary = executeTool('get_class_summary', {});

    assert.equal(overview.stats.atRisk.count, below60.pagination.total);
    assert.equal(toolBelow60.data.total, below60.pagination.total);
    assert.equal(toolSummary.data.classAverage, overview.stats.averageGrade);
  });
});
