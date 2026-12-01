import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { failureSimulator } from '../src/middleware/failureSimulator.js';

// Starts the real Express app on a random port and calls it over HTTP.
async function startServer(overrides) {
  const app = createApp({ logRequests: false, failureRate: 0, studentDetailDelayMs: 0, studentDetailJitterMs: 0, ...overrides });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (path) => {
    const res = await fetch(base + path);
    return { status: res.status, headers: res.headers, body: await res.json() };
  };
  return { get, close: () => new Promise((resolve) => server.close(resolve)) };
}

describe('API', () => {
  let api;
  before(async () => {
    api = await startServer();
  });
  after(() => api.close());

  describe('GET /api/course', () => {
    it('returns course info, the 9 assessments and class stats', async () => {
      const { status, body } = await api.get('/api/course');
      assert.equal(status, 200);
      assert.equal(body.data.studentCount, 45);
      assert.equal(body.data.assessments.length, 9);
      assert.equal(body.data.stats.assessments.length, 9);
      const distributed = body.data.stats.gradeDistribution.reduce((s, b) => s + b.count, 0);
      assert.equal(distributed, body.data.stats.gradedStudentCount);
    });
  });

  describe('GET /api/students (pagination)', () => {
    it('returns 20 / 20 / 5 across three pages, with metadata', async () => {
      const p1 = await api.get('/api/students?page=1&limit=20');
      const p2 = await api.get('/api/students?page=2&limit=20');
      const p3 = await api.get('/api/students?page=3&limit=20');
      assert.deepEqual([p1.body.data.length, p2.body.data.length, p3.body.data.length], [20, 20, 5]);
      assert.deepEqual(p1.body.pagination, {
        page: 1, limit: 20, total: 45, totalPages: 3, hasNextPage: true, hasPreviousPage: false,
      });
      assert.equal(p3.body.pagination.hasNextPage, false);
      assert.equal(p3.body.pagination.hasPreviousPage, true);

      const ids = [...p1.body.data, ...p2.body.data, ...p3.body.data].map((s) => s.id);
      assert.equal(new Set(ids).size, 45, 'no duplicates or gaps across pages');
    });

    it('defaults to page 1 with 20 students', async () => {
      const { body } = await api.get('/api/students');
      assert.equal(body.data.length, 20);
      assert.equal(body.pagination.page, 1);
    });

    it('returns an empty page (not an error) beyond the last page', async () => {
      const { status, body } = await api.get('/api/students?page=99');
      assert.equal(status, 200);
      assert.deepEqual(body.data, []);
    });

    it('includes all 9 results per student for the gradebook', async () => {
      const { body } = await api.get('/api/students');
      assert.ok(body.data.every((s) => s.results.length === 9));
    });

    it('rejects bad page / limit values with 400', async () => {
      for (const query of ['page=0', 'page=abc', 'limit=0', 'limit=21', 'limit=1.5']) {
        const { status, body } = await api.get(`/api/students?${query}`);
        assert.equal(status, 400, query);
        assert.equal(body.error.code, 'INVALID_PARAMETER', query);
      }
    });
  });

  describe('GET /api/students (filters)', () => {
    it('search matches names case-insensitively and reports filtered totals', async () => {
      const all = await api.get('/api/students');
      const needle = all.body.data[0].name.split(' ')[0].toUpperCase();
      const { body } = await api.get(`/api/students?search=${needle}`);
      assert.ok(body.data.length >= 1);
      assert.ok(body.data.every((s) => s.name.toUpperCase().includes(needle)));
      assert.equal(body.pagination.total, body.data.length);
    });

    it('search with no match returns an empty list', async () => {
      const { status, body } = await api.get('/api/students?search=zzzzzz');
      assert.equal(status, 200);
      assert.equal(body.pagination.total, 0);
      assert.equal(body.pagination.totalPages, 0);
    });

    it('belowGrade only returns students under the threshold', async () => {
      const { body } = await api.get('/api/students?belowGrade=60');
      assert.ok(body.data.length > 0);
      assert.ok(body.data.every((s) => s.currentGrade < 60));
    });

    it('filters combine with pagination', async () => {
      const { body } = await api.get('/api/students?belowGrade=75&limit=3&page=2');
      assert.equal(body.data.length, 3);
      assert.equal(body.pagination.page, 2);
      assert.ok(body.pagination.total > 3);
    });

    it('hasMissing / hasPending only return students with that kind of work', async () => {
      const missing = await api.get('/api/students?hasMissing=true');
      assert.ok(missing.body.pagination.total > 0);
      assert.ok(missing.body.data.every((s) => s.results.some((r) => r.status === 'missing')));

      const pending = await api.get('/api/students?hasPending=true&limit=20&page=1');
      assert.ok(pending.body.pagination.total > 0);
      assert.ok(pending.body.data.every((s) => s.results.some((r) => r.status === 'pending')));

      const off = await api.get('/api/students?hasMissing=false');
      assert.equal(off.body.pagination.total, 45);
    });

    it('rejects an invalid hasMissing with 400', async () => {
      const { status } = await api.get('/api/students?hasMissing=yes');
      assert.equal(status, 400);
    });

    it('every student has a stable roll number', async () => {
      const { body } = await api.get('/api/students?limit=3');
      assert.deepEqual(body.data.map((s) => s.rollNumber), ['CS201-001', 'CS201-002', 'CS201-003']);
    });

    it('rejects an invalid belowGrade with 400', async () => {
      for (const value of ['abc', '-1', '101', '']) {
        const { status } = await api.get(`/api/students?belowGrade=${value}`);
        assert.equal(status, 400, `belowGrade=${value}`);
      }
    });
  });

  describe('GET /api/students/:id', () => {
    it('returns student detail with missing/pending summary', async () => {
      const { status, body } = await api.get('/api/students/1');
      assert.equal(status, 200);
      assert.equal(body.data.id, 1);
      assert.equal(body.data.results.length, 9);
      const { summary } = body.data;
      assert.equal(summary.gradedCount + summary.lateCount + summary.missingCount + summary.pendingCount, 9);
      assert.equal(summary.missingWork.length, summary.missingCount);
      assert.equal(summary.pendingWork.length, summary.pendingCount);
    });

    it('404s for an unknown student, 400s for a non-numeric id', async () => {
      const missing = await api.get('/api/students/999');
      assert.equal(missing.status, 404);
      assert.equal(missing.body.error.code, 'STUDENT_NOT_FOUND');
      assert.equal((await api.get('/api/students/abc')).status, 400);
    });
  });

  describe('errors', () => {
    it('unknown routes return a JSON 404', async () => {
      const { status, body } = await api.get('/api/nope');
      assert.equal(status, 404);
      assert.equal(body.error.code, 'NOT_FOUND');
    });
  });
});

describe('latency simulation', () => {
  it('delays GET /api/students/:id but not the list endpoint', async () => {
    const api = await startServer({ studentDetailDelayMs: 300 });
    try {
      let t = Date.now();
      await api.get('/api/students/1');
      assert.ok(Date.now() - t >= 280, 'detail should take ~300ms');

      t = Date.now();
      await api.get('/api/students');
      assert.ok(Date.now() - t < 200, 'list should be fast');
    } finally {
      await api.close();
    }
  });
});

describe('failure simulation', () => {
  it('failureRate 1 makes every /api request fail with a 503 and the marker header', async () => {
    const api = await startServer({ failureRate: 1 });
    try {
      const { status, headers, body } = await api.get('/api/course');
      assert.equal(status, 503);
      assert.equal(headers.get('x-simulated-failure'), 'true');
      assert.equal(body.error.code, 'SIMULATED_FAILURE');
    } finally {
      await api.close();
    }
  });

  it('/health never fails, even at failureRate 1', async () => {
    const api = await startServer({ failureRate: 1 });
    try {
      assert.equal((await api.get('/health')).status, 200);
    } finally {
      await api.close();
    }
  });

  it('failureRate 0 never fails', async () => {
    const api = await startServer({ failureRate: 0 });
    try {
      for (let i = 0; i < 25; i++) assert.equal((await api.get('/api/course')).status, 200);
    } finally {
      await api.close();
    }
  });

  it('fails the configured fraction of requests (deterministic random source)', () => {
    for (const rate of [0.1, 0.6]) {
      // Evenly spaced values in [0,1) stand in for Math.random().
      let i = 0;
      const middleware = failureSimulator({ rate, random: () => (i++ % 1000) / 1000 });
      let failures = 0;
      for (let n = 0; n < 1000; n++) {
        const res = { set() {} };
        middleware({}, res, (err) => err && failures++);
      }
      assert.equal(failures, rate * 1000);
    }
  });
});

describe('GET /api/students (work status filter, Phase 3)', () => {
  let api;
  before(async () => {
    api = await startServer();
  });
  after(() => api.close());

  it('?status=missing&assessmentId=quiz-5 matches the data', async () => {
    const { students: raw } = await import('../src/data/students.js');
    const expected = raw.filter((s) => s.results.find((r) => r.assessmentId === 'quiz-5').status === 'missing').length;
    const { status, body } = await api.get('/api/students?status=missing&assessmentId=quiz-5&limit=20');
    assert.equal(status, 200);
    assert.equal(body.pagination.total, expected);
    assert.ok(body.data.every((s) => s.results.find((r) => r.assessmentId === 'quiz-5').status === 'missing'));
    assert.equal(body.filters.assessmentId, 'quiz-5');
  });

  it('?status=late works across all assessments', async () => {
    const { body } = await api.get('/api/students?status=late');
    assert.ok(body.pagination.total > 0);
    assert.ok(body.data.every((s) => s.results.some((r) => r.status === 'late')));
  });

  it('rejects bad status / assessmentId values', async () => {
    for (const q of ['status=graded', 'status=nope', 'assessmentId=quiz-5', 'status=missing&assessmentId=quiz-99']) {
      const r = await api.get(`/api/students?${q}`);
      assert.equal(r.status, 400, q);
      assert.equal(r.body.error.code, 'INVALID_PARAMETER');
    }
  });
});
