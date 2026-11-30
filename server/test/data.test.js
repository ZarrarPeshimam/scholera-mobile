import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assessments } from '../src/data/course.js';
import { generateStudents, students } from '../src/data/students.js';
import { getAllGradedStudents } from '../src/services/student.service.js';

describe('fake student data', () => {
  it('has exactly 45 students with unique ids and names', () => {
    assert.equal(students.length, 45);
    assert.equal(new Set(students.map((s) => s.id)).size, 45);
    assert.equal(new Set(students.map((s) => s.name)).size, 45);
  });

  it('gives every student one result for each of the 9 assessments', () => {
    for (const student of students) {
      assert.deepEqual(
        student.results.map((r) => r.assessmentId),
        assessments.map((a) => a.id),
      );
    }
  });

  it('is deterministic', () => {
    assert.deepEqual(generateStudents(), generateStudents());
  });

  it('contains all four statuses', () => {
    const statuses = new Set(students.flatMap((s) => s.results.map((r) => r.status)));
    assert.deepEqual([...statuses].sort(), ['graded', 'late', 'missing', 'pending']);
  });

  it('only has scores on graded/late results, and daysLate only on late results', () => {
    for (const r of students.flatMap((s) => s.results)) {
      assert.equal(r.score !== null, r.status === 'graded' || r.status === 'late');
      assert.equal(r.daysLate !== null, r.status === 'late');
    }
  });

  it('produces a useful spread of grades (some at risk, some excellent)', () => {
    const grades = getAllGradedStudents().map((s) => s.currentGrade);
    assert.ok(grades.every((g) => g !== null && g >= 0 && g <= 100));
    assert.ok(grades.filter((g) => g < 60).length >= 3, 'expected a few students below 60');
    assert.ok(grades.filter((g) => g >= 90).length >= 3, 'expected a few students at 90+');
  });
});
