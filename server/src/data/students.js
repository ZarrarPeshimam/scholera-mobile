import { assessments } from './course.js';
import { createRandom } from './random.js';

// Changing this seed produces a different (but still deterministic) class.
const SEED = 20260401;
const STUDENT_COUNT = 45;

const FIRST_NAMES = [
  'Aarav', 'Aisha', 'Amelia', 'Arjun', 'Ava', 'Benjamin', 'Carlos', 'Chloe', 'Daniel', 'Diya',
  'Elena', 'Emma', 'Ethan', 'Fatima', 'Gabriel', 'Hannah', 'Ibrahim', 'Isabella', 'Ishaan', 'Jack',
  'Kavya', 'Leila', 'Liam', 'Lucas', 'Maya', 'Mateo', 'Mia', 'Mohammed', 'Nadia', 'Noah',
  'Olivia', 'Omar', 'Priya', 'Rahul', 'Riya', 'Samuel', 'Sara', 'Sofia', 'Tariq', 'Theo',
  'Uma', 'Vikram', 'William', 'Yara', 'Zoe', 'Anika', 'Mei', 'Kenji', 'Naomi', 'Rohan',
];

const LAST_NAMES = [
  'Adeyemi', 'Ahmed', 'Anderson', 'Bose', 'Brown', 'Chen', 'Costa', 'Das', 'Davis', 'Dubois',
  'Fernandez', 'Garcia', 'Gupta', 'Hassan', 'Hughes', 'Iyer', 'Jain', 'Johnson', 'Kapoor', 'Khan',
  'Kim', 'Kumar', 'Lee', 'Lopez', 'Martin', 'Mehta', 'Miller', 'Murphy', 'Nair', 'Nguyen',
  'Okafor', 'Patel', 'Pereira', 'Rao', 'Reddy', 'Rossi', 'Sato', 'Shah', 'Singh', 'Smith',
  'Tanaka', 'Taylor', 'Verma', 'Walker', 'Wang', 'Williams', 'Wilson', 'Yadav', 'Young', 'Zhang',
];

// Hidden "student profiles" make the data look like a real class instead of
// uniform noise: strong students rarely miss work, struggling ones often do.
// The profile itself is NOT exposed through the API.
const PROFILES = [
  { weight: 0.3, ability: { mean: 0.92, sd: 0.04 }, missingMultiplier: 0.3, lateMultiplier: 0.5 },
  { weight: 0.5, ability: { mean: 0.81, sd: 0.07 }, missingMultiplier: 1, lateMultiplier: 1 },
  { weight: 0.2, ability: { mean: 0.66, sd: 0.1 }, missingMultiplier: 3, lateMultiplier: 1.5 },
];

// Later assessments are more likely to still be "not graded yet" (grading backlog).
const PENDING_RATE = {
  'quiz-1': 0,
  'quiz-2': 0.02,
  'assignment-1': 0,
  'quiz-3': 0.04,
  midterm: 0.05,
  'quiz-4': 0.1,
  'assignment-2': 0.12,
  'quiz-5': 0.2,
  'assignment-3': 0.3,
};

const BASE_MISSING_RATE = { quiz: 0.05, assignment: 0.06, midterm: 0.02 };
const BASE_LATE_RATE = { quiz: 0.04, assignment: 0.14, midterm: 0.03 };

// Repeated values = more likely. Includes 6 and 8 days so the 50% cap is exercised.
const LATE_DAYS_POOL = [1, 1, 1, 2, 2, 3, 3, 4, 5, 6, 8];

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function generateName(rng, usedNames) {
  // Retry on a duplicate so all 45 names are unique.
  for (;;) {
    const name = `${rng.pick(FIRST_NAMES)} ${rng.pick(LAST_NAMES)}`;
    if (!usedNames.has(name)) {
      usedNames.add(name);
      return name;
    }
  }
}

function generateResult(rng, assessment, profile, ability) {
  // Draw every random value up front so each result consumes the same number of draws.
  const pending = rng.chance(PENDING_RATE[assessment.id]);
  const missing = rng.chance(BASE_MISSING_RATE[assessment.type] * profile.missingMultiplier);
  const late = rng.chance(BASE_LATE_RATE[assessment.type] * profile.lateMultiplier);
  const percent = clamp(ability + rng.normal(0, 0.09), 0.15, 1);
  const daysLate = rng.pick(LATE_DAYS_POOL);

  const rawPoints = percent * assessment.maxScore;
  // Quizzes are scored in half points, everything else in whole points.
  const score = assessment.type === 'quiz' ? Math.round(rawPoints * 2) / 2 : Math.round(rawPoints);

  const base = { assessmentId: assessment.id, score: null, daysLate: null };
  if (pending) return { ...base, status: 'pending' };
  if (missing) return { ...base, status: 'missing' };
  if (late) return { ...base, status: 'late', score, daysLate };
  return { ...base, status: 'graded', score };
}

// Returns raw (ungraded) students: { id, name, email, results: [...] }.
// Grades are NOT computed here - that's grade.service.js's job.
export function generateStudents() {
  const rng = createRandom(SEED);
  const usedNames = new Set();

  // Names first, sorted, so ids 1..45 follow alphabetical order (a sensible default gradebook order).
  const names = Array.from({ length: STUDENT_COUNT }, () => generateName(rng, usedNames)).sort((a, b) =>
    a.localeCompare(b),
  );

  return names.map((name, index) => {
    const profile = rng.weighted(PROFILES);
    const ability = clamp(rng.normal(profile.ability.mean, profile.ability.sd), 0.3, 0.99);

    return {
      id: index + 1,
      name,
      email: `${name.toLowerCase().replace(/\s+/g, '.')}@students.example.edu`,
      results: assessments.map((assessment) => generateResult(rng, assessment, profile, ability)),
    };
  });
}

export const students = generateStudents();
