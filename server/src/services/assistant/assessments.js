import { assessments } from '../../data/course.js';
import { ToolArgError } from './errors.js';

const normalize = (text) => String(text).toLowerCase().replace(/[^a-z0-9]/g, '');

// Accepts an id ("quiz-5") or a name ("Quiz 5", "quiz5", "Midterm Exam", "midterm").
// Anything else is rejected, so a made-up id can never reach the data layer.
export function resolveAssessment(input) {
  if (typeof input !== 'string' || input.trim() === '' || input.length > 60) {
    throw new ToolArgError('"assessment" must be an assessment id or name');
  }
  const key = normalize(input);
  const found = assessments.find((a) => normalize(a.id) === key || normalize(a.name) === key);
  if (!found) {
    const valid = assessments.map((a) => `${a.id} (${a.name})`).join(', ');
    throw new ToolArgError(`Unknown assessment "${input.trim()}". Valid assessments: ${valid}`);
  }
  return found;
}
