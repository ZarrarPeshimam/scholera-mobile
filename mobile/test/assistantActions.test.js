import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sanitizeResults, validateAssistantAction } from '../src/utils/assistantActions.js';

const student = { id: 4, name: 'Ava Patel', rollNumber: 'CS201-004' };
const known = ['quiz-1', 'quiz-5', 'midterm'];

describe('validateAssistantAction (frontend allowlist)', () => {
  it('maps the below-60 filter to the existing Gradebook chip', () => {
    const a = validateAssistantAction({ type: 'FILTER_GRADEBOOK', payload: { filter: 'below_60' }, label: 'View', summary: '10 students' }, known);
    assert.deepEqual(a.navigation, { name: 'Gradebook', params: { filter: 'below60' } });
  });

  it('maps missing/pending without an assessment to existing chips, late to a work filter', () => {
    const nav = (status, assessmentId) => validateAssistantAction({ type: 'FILTER_GRADEBOOK', payload: { filter: 'work_status', status, assessmentId } }, known).navigation.params;
    assert.deepEqual(nav('missing', null), { filter: 'missing' });
    assert.deepEqual(nav('pending', null), { filter: 'pending' });
    assert.deepEqual(nav('late', null), { status: 'late', assessmentId: null });
    assert.deepEqual(nav('missing', 'quiz-5'), { status: 'missing', assessmentId: 'quiz-5' });
  });

  it('accepts a valid OPEN_STUDENT and builds the navigation itself', () => {
    const a = validateAssistantAction({ type: 'OPEN_STUDENT', payload: { studentId: 4, student } });
    assert.deepEqual(a.navigation, { name: 'StudentDetail', params: { student } });
  });

  it('ignores extra fields such as screens, urls or code supplied by the server/model', () => {
    const a = validateAssistantAction({ type: 'OPEN_STUDENT', payload: { studentId: 4, student, screen: 'Settings', url: 'https://x.example', js: 'alert(1)' }, navigation: { name: 'Evil' } });
    assert.equal(a.navigation.name, 'StudentDetail');
    assert.ok(!JSON.stringify(a).includes('Settings') && !JSON.stringify(a).includes('x.example') && !JSON.stringify(a).includes('Evil'));
  });

  it('rejects unknown types and malformed payloads', () => {
    for (const bad of [
      null, undefined, 'OPEN_STUDENT', [], {},
      { type: 'NAVIGATE', payload: { screen: 'Settings' } },
      { type: 'RUN_JS', payload: { code: 'x' } },
      { type: 'OPEN_STUDENT', payload: { studentId: '4', student } },
      { type: 'OPEN_STUDENT', payload: { studentId: 0, student: { ...student, id: 0 } } },
      { type: 'OPEN_STUDENT', payload: { studentId: 5, student } }, // preview id mismatch
      { type: 'OPEN_STUDENT', payload: { studentId: 4 } },
      { type: 'FILTER_GRADEBOOK', payload: { filter: 'everyone' } },
      { type: 'FILTER_GRADEBOOK', payload: { filter: 'work_status', status: 'graded', assessmentId: null } },
      { type: 'FILTER_GRADEBOOK', payload: { filter: 'work_status', status: 'missing', assessmentId: '../etc' } },
      { type: 'FILTER_GRADEBOOK', payload: { filter: 'work_status', status: 'missing', assessmentId: 'quiz-42' } }, // not in the loaded course
      { type: 'FILTER_GRADEBOOK', payload: { filter: 'work_status', status: 'missing' } },
    ]) {
      assert.equal(validateAssistantAction(bad, known), null, JSON.stringify(bad));
    }
  });
});

describe('sanitizeResults', () => {
  it('keeps known card shapes and drops everything else', () => {
    const out = sanitizeResults([
      { kind: 'students', title: 'Missing: Quiz 5', total: 9, students: [{ ...student, currentGrade: 51.2 }, { id: 'x', name: 1 }] },
      { kind: 'stats', title: 'Class summary', items: [{ label: 'Students', value: '45' }, { label: 5, value: {} }] },
      { kind: 'html', body: '<script>' },
      null,
    ]);
    assert.equal(out.length, 2);
    assert.equal(out[0].students.length, 1);
    assert.equal(out[1].items.length, 1);
    assert.deepEqual(sanitizeResults('nope'), []);
  });
});
