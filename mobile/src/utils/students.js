import { AT_RISK_THRESHOLD } from '../constants/gradebook';

// The backend supplies `rollNumber`; the fallback only matters against a pre-Phase-2 server.
export function getRollNumber(student) {
  return student.rollNumber || `ID ${student.id}`;
}

// Counts per status from a student's `results` array.
export function summarizeResults(results = []) {
  const counts = { graded: 0, late: 0, missing: 0, pending: 0 };
  results.forEach((r) => {
    if (counts[r.status] !== undefined) counts[r.status] += 1;
  });
  return counts;
}

export function isAtRisk(grade) {
  return grade !== null && grade !== undefined && grade < AT_RISK_THRESHOLD;
}

// Colour tone for a grade. Never the only signal: at-risk grades also carry an "At risk" label.
export function gradeTone(grade) {
  if (grade === null || grade === undefined) return 'neutral';
  if (grade < AT_RISK_THRESHOLD) return 'danger';
  if (grade >= 80) return 'success';
  return 'neutral';
}
