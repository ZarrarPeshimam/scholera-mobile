import {
  ASSESSMENT_TYPES,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  WORK_STATUSES,
  getStudentDetail,
  isAssessmentId,
  listStudents,
} from '../services/student.service.js';
import { AppError } from '../utils/errors.js';

// Controllers do HTTP things only: parse + validate input, call a service, shape the response.

function invalidParam(name, message) {
  return new AppError(400, 'INVALID_PARAMETER', `Invalid "${name}": ${message}`, { parameter: name });
}

function parseInteger(name, raw, { min, max }) {
  if (typeof raw !== 'string' || !/^-?\d+$/.test(raw.trim())) throw invalidParam(name, 'must be an integer');
  const value = Number(raw);
  if (value < min || (max !== undefined && value > max)) {
    throw invalidParam(name, max !== undefined ? `must be between ${min} and ${max}` : `must be at least ${min}`);
  }
  return value;
}

function parseQuery(query) {
  const parsed = {};

  parsed.page = query.page === undefined ? 1 : parseInteger('page', query.page, { min: 1 });
  parsed.limit =
    query.limit === undefined
      ? DEFAULT_PAGE_SIZE
      : parseInteger('limit', query.limit, { min: 1, max: MAX_PAGE_SIZE });

  if (query.search !== undefined) {
    if (typeof query.search !== 'string') throw invalidParam('search', 'must be a single text value');
    const search = query.search.trim();
    if (search) parsed.search = search; // an empty search means "no search"
  }

  if (query.belowGrade !== undefined) {
    const value = typeof query.belowGrade === 'string' ? query.belowGrade.trim() : '';
    const number = Number(value);
    if (value === '' || !Number.isFinite(number) || number < 0 || number > 100) {
      throw invalidParam('belowGrade', 'must be a number between 0 and 100');
    }
    parsed.belowGrade = number;
  }

  for (const name of ['hasMissing', 'hasPending']) {
    if (query[name] !== undefined) {
      if (query[name] !== 'true' && query[name] !== 'false') throw invalidParam(name, 'must be "true" or "false"');
      if (query[name] === 'true') parsed[name] = true;
    }
  }

  // Phase 3 additions: ?status=missing|pending|late, optionally with ?assessmentId=quiz-5.
  if (query.status !== undefined) {
    if (!WORK_STATUSES.includes(query.status)) throw invalidParam('status', `must be one of ${WORK_STATUSES.join(', ')}`);
    parsed.status = query.status;
  }
  if (query.assessmentId !== undefined) {
    if (parsed.status === undefined) throw invalidParam('assessmentId', 'requires the "status" parameter');
    if (!isAssessmentId(query.assessmentId)) throw invalidParam('assessmentId', 'is not a known assessment id');
    parsed.assessmentId = query.assessmentId;
  }
  // Additive: ?status=pending&assessmentType=assignment ("pending assignments").
  if (query.assessmentType !== undefined) {
    if (parsed.status === undefined) throw invalidParam('assessmentType', 'requires the "status" parameter');
    if (!ASSESSMENT_TYPES.includes(query.assessmentType)) throw invalidParam('assessmentType', `must be one of ${ASSESSMENT_TYPES.join(', ')}`);
    parsed.assessmentType = query.assessmentType;
  }

  return parsed;
}

export function getStudents(req, res) {
  res.json(listStudents(parseQuery(req.query)));
}

export function getStudent(req, res) {
  const id = parseInteger('id', req.params.id, { min: 1 });
  res.json({ data: getStudentDetail(id) });
}
