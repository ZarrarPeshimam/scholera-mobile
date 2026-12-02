import { getAllGradedStudents } from '../student.service.js';
import { buildAction, sanitizeAction } from './actions.js';
import { buildContext, createTurnContext } from './context.js';
import { assessmentName, scoreOf } from './scores.js';
import { DEFAULT_RESULTS, describeWorkNote, executeTool } from './tools.js';

// Deterministic resolution of follow-ups about the previous answer.
//
// "What was their score?", "Show me their details", "Which of them are below 60%?", "Open the first
// student", "What about the second one?" and "Show all of them" do not need the model to guess who
// "them" is. The server holds the validated context of the previous answer (every student it was about,
// in display order, plus the assessment it concerned), so it resolves the reference itself and reads the
// facts from the roster / existing tools. Anything it is not sure about returns null and goes to Gemini
// exactly as before.
//
// Resolution rules:
//  - ordinal ("the first student", "the second one", "the last one") -> that position in the previous result;
//  - singular word ("him", "her", "that student") -> the student the conversation is about (context.focusId),
//    or the only student of the previous result; with several students it is ambiguous -> ask, never pick;
//  - plural/neutral word ("their", "them", "these") -> the WHOLE previous result, or the focused student
//    when the conversation has already narrowed to one ("all of them / these / those" always means the group).

const ORDINALS = { first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, fifth: 5, '5th': 5, last: -1 };
const ORDINAL_WORDS = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth' };
const ORD = '(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|last)';
const ORDINAL_NOUN = new RegExp(`\\b${ORD}\\s+(?:one|student|person)\\b`);
const ORDINAL_ABOUT = new RegExp(`^(?:and\\s+)?(?:what|how)\\s+about\\s+(?:the\\s+)?${ORD}\\s*[?.!]*$`);
const PLURAL = /\b(they|them|their|theirs|these|those|everyone|all\s+of\s+(?:them|these|those)|all\s+(?:the\s+)?students)\b/;
const GROUP = /\b(all\s+of\s+(?:them|these|those)|all\s+(?:the\s+)?students|everyone|these|those|of\s+them)\b/;
const SINGULAR = /\b(him|his|her|hers|that\s+(?:student|one|person)|this\s+(?:student|one|person)|the\s+student)\b/;
const OPEN = /\b(open|go\s+to|take\s+me\s+to|navigate\s+to|bring\s+up|profile)\b/;
const NAVIGATION = /\b(gradebook|filter|button|screen|in\s+the\s+app)\b/;
const SCORE = /\b(scor(?:e|es|ed)|marks?|points?)\b/;
const DETAILS = /\b(details?|info|information|overview|breakdown)\b|^(?:show|list|display|see|give)\b/;
const RANKING = /\b(highest|lowest|best|worst|top|bottom|rank|ranking|average|mean|median)\b/;
const COMPARE = /\b(below|under|less\s+than|above|over|more\s+than|greater\s+than)\s+(\d{1,3}(?:\.\d+)?)\s*%?/;
const FAILING = /\b(failing|fail|at\s+risk)\b/;
const MENTIONED_ASSESSMENT = /\b(?:(quiz|assignment)\s*-?\s*(\d)|(midterm))\b/g;

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const joinNames = (names) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

function ordinalOf(lower) {
  const hit = lower.match(ORDINAL_NOUN) ?? lower.match(ORDINAL_ABOUT);
  return hit ? ORDINALS[hit[1]] : null;
}

// Assessments the message names ("quiz 4"). A follow-up about a DIFFERENT assessment is not about the previous result.
function mentionedAssessmentIds(lower) {
  return [...lower.matchAll(MENTIONED_ASSESSMENT)].map((m) => (m[3] ? 'midterm' : `${m[1]}-${m[2]}`));
}

function groupCard(context, roster) {
  const rows = context.studentIds.slice(0, DEFAULT_RESULTS).map((id) => {
    const s = roster.get(id);
    let note = '';
    if (context.filter?.status) note = describeWorkNote(s, context.filter);
    else if (context.assessmentId) note = scoreOf(s, context.assessmentId).text;
    return { id: s.id, name: s.name, rollNumber: s.rollNumber, currentGrade: s.currentGrade, note };
  });
  return { kind: 'students', title: context.title, total: context.studentIds.length, students: rows };
}

const answer = ({ reply, results = [], action = null, context }) => ({ reply, results, action, refused: false, context });

function scoreReply(context, students) {
  const name = assessmentName(context.assessmentId);
  const scores = students.map((s) => ({ s, score: scoreOf(s, context.assessmentId) }));
  if (scores.length === 1) {
    const [{ s, score }] = scores;
    return score.scored ? `${s.name} scored ${score.text} on ${name}.` : `${s.name} has no score on ${name}: ${score.text}.`;
  }
  const n = scores.length;
  if (scores.every((x) => !x.score.scored)) return `None of the ${n} students has a score on ${name} (${[...new Set(scores.map((x) => x.score.text))].join(', ')}).`;
  if (scores.every((x) => x.score.scored && x.score.text === scores[0].score.text)) return `All ${n} students scored ${scores[0].score.text} on ${name}.`;
  const listed = scores.slice(0, 3).map((x) => `${x.s.name} ${x.score.text}`);
  const unscored = scores.filter((x) => !x.score.scored).length;
  return `Scores on ${name}: ${listed.join(', ')}${n > 3 ? `, and ${n - 3} more (see the card)` : ''}.${unscored ? ` ${plural(unscored, 'student')} ${unscored === 1 ? 'has' : 'have'} no score (missing or not graded yet).` : ''}`;
}

function filterGroup({ message, context, lower, turn }) {
  const match = lower.match(COMPARE);
  const failing = FAILING.test(lower);
  if (!match && !failing) return null;
  const threshold = match ? Number(match[2]) : 60;
  const comparison = match && /above|over|more|greater/.test(match[1]) ? 'above' : 'below';
  const outcome = executeTool('find_students_by_grade', { threshold, comparison, scope: 'previous_result', limit: DEFAULT_RESULTS }, turn);
  if (!outcome.ok) return null; // let the model deal with it
  const n = context.studentIds.length;
  const { total } = outcome.data;
  const phrase = `${comparison} ${threshold}%`;
  if (total === 0) return answer({ reply: `None of the ${plural(n, 'student')} are ${phrase}.`, context });
  const names = total <= 3 ? ` (${joinNames(outcome.data.students.map((s) => s.name))})` : '';
  const next = buildContext([{ card: outcome.card, meta: outcome.meta }], { message });
  next.kind = 'list';
  if (context.assessmentId) next.assessmentId = context.assessmentId; // the filtered group is still about that assessment
  return answer({ reply: `${total} of the ${plural(n, 'student')} ${total === 1 ? 'is' : 'are'} ${phrase}${names}.${total > DEFAULT_RESULTS ? ` Here are the first ${DEFAULT_RESULTS}.` : ''}`, results: [outcome.card], context: next });
}

/**
 * Returns a complete answer { reply, results, action, refused, context } when the follow-up can be
 * resolved from the previous result, or null to let the model handle it.
 */
export function resolveFollowUp({ message, context }) {
  if (!context || typeof message !== 'string' || message.length > 200) return null;
  const lower = message.toLowerCase().trim();
  const ordinal = ordinalOf(lower);
  const hasPlural = PLURAL.test(lower);
  const hasSingular = SINGULAR.test(lower);
  if (ordinal === null && !hasPlural && !hasSingular) return null; // not a reference to the previous answer

  const mentioned = mentionedAssessmentIds(lower);
  if (mentioned.length && !mentioned.every((id) => id === context.assessmentId)) return null; // about another assessment
  if (RANKING.test(lower)) return null; // new ranking / statistics question: a lookup

  const turn = createTurnContext({ message, previous: context });
  if (turn.named.size > 0) return null; // a student was named: that is a new lookup, not a reference
  const roster = new Map(getAllGradedStudents().map((s) => [s.id, s]));
  const ids = context.studentIds;
  const group = ids.map((id) => roster.get(id));

  if (ordinal === null && !hasSingular && !NAVIGATION.test(lower) && (COMPARE.test(lower) || FAILING.test(lower))) {
    return filterGroup({ message, context, lower, turn });
  }

  const intent = OPEN.test(lower) ? 'open' : SCORE.test(lower) ? 'score' : DETAILS.test(lower) || ordinal !== null ? 'details' : null;
  if (!intent || (NAVIGATION.test(lower) && intent !== 'open')) return null;
  if (intent === 'score' && !context.assessmentId) return null; // "their score" without an assessment: ask the model/lookup

  const groupContext = (() => {
    const { focusId, ...rest } = context; // eslint-disable-line no-unused-vars
    return rest;
  })();
  const card = groupCard(context, roster);
  const clarify = (reply) => answer({ reply, results: [card], context });

  // ---- who is the reference? ------------------------------------------------------------------
  let target = null; // { id, position? }
  if (ordinal !== null) {
    const position = ordinal === -1 ? ids.length : ordinal;
    if (position > ids.length) return clarify(`The last result only had ${plural(ids.length, 'student')}.`);
    target = { id: ids[position - 1], position: ordinal === -1 ? -1 : position };
  } else if (context.focusId && !GROUP.test(lower)) {
    target = { id: context.focusId };
  } else if (ids.length === 1) {
    target = { id: ids[0] };
  } else if (hasSingular && !hasPlural) {
    return clarify(`The last result had ${plural(ids.length, 'student')}, so I'm not sure which one you mean. Tell me a name or say "the first student".`);
  }

  // ---- the whole group ------------------------------------------------------------------------
  if (!target) {
    if (intent === 'open') return clarify(`The last result had ${plural(ids.length, 'student')}. Which one should I open? Tell me a name or say "the first student".`);
    if (intent === 'score') return answer({ reply: scoreReply(context, group), results: [card], context: groupContext });
    return answer({ reply: `Here are all ${plural(ids.length, 'student')} from the last result${ids.length > DEFAULT_RESULTS ? ` (the card shows the first ${DEFAULT_RESULTS})` : ''}. For one student's full details, tell me which one, for example "the first student".`, results: [card], context: groupContext });
  }

  // ---- one student ----------------------------------------------------------------------------
  const student = roster.get(target.id);
  const focused = { ...context, focusId: student.id };
  const assessmentClause = context.assessmentId ? `, with ${scoreOf(student, context.assessmentId).text} on ${assessmentName(context.assessmentId)}` : '';

  if (intent === 'score') return answer({ reply: scoreReply(context, [student]), context: focused });

  turn.resolved.add(student.id); // the teacher singled this student out
  const details = executeTool('get_student_details', { studentId: student.id }, turn);
  if (!details.ok) return null;
  const grade = student.currentGrade === null ? '' : ` Current grade: ${student.currentGrade}%.`;
  const lead = target.position ? `The ${target.position === -1 ? 'last' : ORDINAL_WORDS[target.position] ?? `#${target.position}`} student is ${student.name}` : student.name;

  if (intent === 'open') {
    const action = sanitizeAction(buildAction({ actionType: 'open_student', studentId: student.id }, turn));
    if (!action) return null;
    return answer({ reply: `${lead}${assessmentClause}. Tap the button to open their profile.`, results: [details.card], action, context: focused });
  }
  return answer({ reply: `${lead}${assessmentClause}.${grade}`, results: [details.card], context: focused });
}
