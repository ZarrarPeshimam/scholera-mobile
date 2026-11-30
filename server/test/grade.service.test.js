import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assessments } from '../src/data/course.js';
import { calculateLatePenaltyPercent, gradeStudent } from '../src/services/grade.service.js';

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

  it('pending work is excluded and the remaining weights are normalised', () => {
    // Assignment 3 (13.33%) pending; everything else 100% -> still 100, based on 86.67% of weight.
    const g = gradeStudent(resultsWhere(allGradedAt(1), { 'assignment-3': { status: 'pending' } }));
    assert.equal(g.currentGrade, 100);
    assert.equal(g.countedWeight, 86.67);
    const a3 = g.results.find((r) => r.assessmentId === 'assignment-3');
    assert.equal(a3.percentage, null);
    assert.equal(a3.countsTowardGrade, false);
  });

  it('pending is NOT treated as zero (would be 86.67 if it were)', () => {
    const pending = gradeStudent(resultsWhere(allGradedAt(1), { 'assignment-3': { status: 'pending' } }));
    const missing = gradeStudent(resultsWhere(allGradedAt(1), { 'assignment-3': { status: 'missing' } }));
    assert.equal(pending.currentGrade, 100);
    assert.equal(missing.currentGrade, 86.67);
  });

  it('only the midterm graded -> grade is the midterm percentage', () => {
    const g = gradeStudent(
      resultsWhere(() => ({ status: 'pending' }), { midterm: { status: 'graded', score: 71 } }),
    );
    assert.equal(g.currentGrade, 71);
    assert.equal(g.countedWeight, 30);
  });

  it('nothing graded yet -> null grade, 0 weight counted', () => {
    const g = gradeStudent(resultsWhere(() => ({ status: 'pending' })));
    assert.equal(g.currentGrade, null);
    assert.equal(g.countedWeight, 0);
  });

  it('throws on an unknown status or a missing assessment result', () => {
    assert.throws(() => gradeStudent(resultsWhere(() => ({ status: 'banana' }))), /Unknown result status/);
    assert.throws(() => gradeStudent([]), /Missing result for assessment/);
  });
});
