import { ASSESSMENT_TYPES, WORK_STATUSES, getAllGradedStudents } from '../student.service.js';
import { assessments } from '../../data/course.js';
import { assessmentName, scoreOf } from './scores.js';

// Follow-up context.
//
// The app echoes back, for the assistant message it is following up on, a small `context`
// object that THIS SERVER produced: { studentIds, total, title, filter } plus, when they apply,
// { kind, query, assessmentId, order, rank, focusId } (what was asked, which assessment, which
// student the conversation has narrowed to). Scores and grades are NEVER stored in it: they are read
// from the roster again whenever they are needed, so the context stays small and cannot carry invented data. It is the full set of
// students the previous answer was about (not just the 10 shown in the card), so "how many of
// these are failing?" can be answered against all 21 students.
//
// The client (and anything it sends) is still untrusted: every field is re-validated here
// against the roster and the allowlists, ids are deduplicated and bounded, and the model never
// sees or writes ids itself. It only chooses scope: "previous_result", and the server applies it.

export const MAX_CONTEXT_STUDENTS = 100;
const MAX_TITLE = 80;
const MAX_QUERY = 120;
const KINDS = ['ranking', 'list', 'detail'];
const NOTE_STUDENTS = 10;

// Words that make a message a reference to the previous answer ("them", "these", "the first one").
export const REFERRING = /\b(they|them|their|theirs|these|those|of\s+(?:these|those|them)|each\s+of|the\s+(?:first|second|third|fourth|fifth|last|top)|(?:first|second|third|last)\s+(?:one|student))\b/i;

const assessmentIds = new Set(assessments.map((a) => a.id));
const rosterById = () => new Map(getAllGradedStudents().map((s) => [s.id, s]));

/**
 * A filter the Gradebook can apply exactly: { status?, assessmentId?, assessmentType?, belowGrade? }.
 * Returns null for anything else so an inexpressible filter is never turned into an action.
 */
export function sanitizeFilter(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  if (raw.status !== undefined && raw.status !== null) {
    if (!WORK_STATUSES.includes(raw.status)) return null;
    out.status = raw.status;
  }
  if (raw.assessmentId !== undefined && raw.assessmentId !== null) {
    if (!out.status || !assessmentIds.has(raw.assessmentId)) return null;
    out.assessmentId = raw.assessmentId;
  }
  if (raw.assessmentType !== undefined && raw.assessmentType !== null) {
    if (!out.status || !ASSESSMENT_TYPES.includes(raw.assessmentType)) return null;
    out.assessmentType = raw.assessmentType;
  }
  if (raw.belowGrade !== undefined && raw.belowGrade !== null) {
    if (typeof raw.belowGrade !== 'number' || !Number.isFinite(raw.belowGrade) || raw.belowGrade < 0 || raw.belowGrade > 100) return null;
    out.belowGrade = raw.belowGrade;
  }
  return Object.keys(out).length ? out : null;
}

/** Validates a context sent by the app. Returns a clean context or null. */
export function validateContext(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Array.isArray(raw.studentIds)) return null;
  const roster = rosterById();
  const seen = new Set();
  const studentIds = [];
  for (const id of raw.studentIds.slice(0, MAX_CONTEXT_STUDENTS)) {
    if (Number.isInteger(id) && roster.has(id) && !seen.has(id)) {
      seen.add(id);
      studentIds.push(id);
    }
  }
  if (studentIds.length === 0) return null;
  const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, MAX_TITLE) : 'Previous result';
  const out = { studentIds, total: studentIds.length, title, filter: sanitizeFilter(raw.filter) };
  if (KINDS.includes(raw.kind)) out.kind = raw.kind;
  if (typeof raw.query === 'string' && raw.query.trim()) out.query = raw.query.trim().slice(0, MAX_QUERY);
  if (typeof raw.assessmentId === 'string' && assessmentIds.has(raw.assessmentId)) out.assessmentId = raw.assessmentId;
  if (out.assessmentId && (raw.order === 'highest' || raw.order === 'lowest')) out.order = raw.order;
  if (Number.isInteger(raw.rank) && raw.rank >= 1 && raw.rank <= 10) out.rank = raw.rank;
  if (Number.isInteger(raw.focusId) && seen.has(raw.focusId)) out.focusId = raw.focusId;
  return out;
}

/**
 * Builds the context to return with a response, from the student cards that survived selection.
 * Student cards that were NOT shown (superseded or dropped) are never part of the context.
 */
export function buildContext(entries, { message } = {}) {
  const withStudents = entries.filter((e) => e.card?.kind === 'students' && Array.isArray(e.meta?.studentIds) && e.meta.studentIds.length);
  if (withStudents.length === 0) return null;
  const ids = [...new Set(withStudents.flatMap((e) => e.meta.studentIds))].slice(0, MAX_CONTEXT_STUDENTS);
  const last = withStudents[withStudents.length - 1];
  const single = withStudents.length === 1;
  const context = {
    studentIds: ids,
    total: ids.length,
    title: single ? last.card.title : withStudents.map((e) => e.card.title).join(' + ').slice(0, MAX_TITLE),
    filter: single ? last.meta.filter ?? null : null,
    kind: single ? last.meta.kind ?? (last.card.title === 'Student details' ? 'detail' : 'list') : 'list',
  };
  const assessmentId = single ? last.meta.assessmentId ?? last.meta.filter?.assessmentId : undefined;
  if (assessmentId && assessmentIds.has(assessmentId)) context.assessmentId = assessmentId;
  if (single && context.assessmentId && last.meta.order) context.order = last.meta.order;
  if (single && last.meta.rank) context.rank = last.meta.rank;
  if (typeof message === 'string' && message.trim()) context.query = message.trim().slice(0, MAX_QUERY);
  return context;
}

/** One server-generated line telling Gemini what "these/them/the first one" refers to. */
export function describeContext(context) {
  if (!context) return '';
  const roster = rosterById();
  const withScores = Boolean(context.assessmentId);
  const list = context.studentIds
    .slice(0, NOTE_STUDENTS)
    .map((id, i) => {
      const s = roster.get(id);
      return `${i + 1}. ${s.name} (${s.rollNumber})${withScores ? `: ${scoreOf(s, context.assessmentId).text}` : ''}`;
    })
    .join('; ');
  const more = context.total > NOTE_STUDENTS ? `; and ${context.total - NOTE_STUDENTS} more` : '';
  const about = withScores ? ` about ${assessmentName(context.assessmentId)}${context.order ? ` (${context.order} scores)` : ''}` : '';
  const focus = context.focusId && roster.has(context.focusId) ? ` The conversation is currently about ${roster.get(context.focusId).name} only.` : '';
  return `\n[Previous result: \"${context.title}\"${about}, ${context.total} ${context.total === 1 ? 'student' : 'students'}, in display order: ${list}${more}.${focus} \"Their/them/these\" means ALL of these students, never just the first; to refer to them, use scope \"previous_result\" or get_previous_result_details.]`;
}

/** Per-turn state shared by the tools. Never leaves the server. */
export function createTurnContext({ message, previous }) {
  const lower = message.toLowerCase();
  const named = getAllGradedStudents().filter((s) => lower.includes(s.name.toLowerCase())).map((s) => s.id);
  return {
    previous: previous ?? null,
    referring: REFERRING.test(message),
    named: new Set(named),
    resolved: new Set(named), // students the teacher has clearly identified this turn
    last: null, // { studentIds, filter, total } of the most recent student result this turn
  };
}

/**
 * True when the teacher said "them / their / the first one" about a previous result of SEVERAL
 * students and nothing this turn has singled one out yet. Opening or detailing one student
 * then would be a guess.
 */
export function isAmbiguousReference(ctx, studentId) {
  if (!ctx?.previous || ctx.previous.studentIds.length < 2) return false;
  if (!ctx.referring) return false;
  return !ctx.resolved.has(studentId);
}
