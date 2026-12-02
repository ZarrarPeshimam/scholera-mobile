import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sanitizeContext, sanitizeResults, validateAssistantAction } from '../src/utils/assistantActions.js';
import { buildHistory } from '../src/utils/chatHistory.js';
import { createChatSession } from '../src/utils/chatSession.js';
import { COLLAPSED_ROWS, describeShown, shownStudentIds, showsActionStudent, visibleRows } from '../src/utils/resultCards.js';

const silent = { warn() {}, log() {} };
const row = (id, grade = 70, extra = {}) => ({ id, name: `Student ${id}`, rollNumber: `CS201-${String(id).padStart(3, '0')}`, currentGrade: grade, ...extra });
const rows = (n, start = 1) => Array.from({ length: n }, (_, i) => row(start + i));
const settle = () => new Promise((r) => setImmediate(r));
const known = ['quiz-1', 'quiz-5', 'assignment-1', 'assignment-2', 'midterm'];

function fakeServer(script) {
  const calls = [];
  return { calls, postChat: async ({ message, history }) => (calls.push({ message, history: structuredClone(history) }), script.shift()) };
}
const make = (script) => {
  const server = fakeServer(script);
  return { server, chat: createChatSession({ postChat: server.postChat, getKnownAssessmentIds: () => known, log: silent }) };
};

const pendingContext = { studentIds: Array.from({ length: 21 }, (_, i) => i + 1), total: 21, title: 'Pending assignments', filter: { status: 'pending', assessmentType: 'assignment' } };
const pendingAnswer = {
  reply: '21 students have pending assignments. Here are the first 10.',
  results: [{ kind: 'students', title: 'Pending assignments', total: 21, students: rows(10).map((s) => ({ ...s, note: 'Assignment 2' })) }],
  action: { type: 'FILTER_GRADEBOOK', payload: { filter: 'work_status', status: 'pending', assessmentId: null, assessmentType: 'assignment' }, label: 'View in Gradebook: Pending grading: assignments', summary: '21 students match' },
  context: pendingContext,
};

describe('follow-up context in the chat session', () => {
  it('1/2. the follow-up request carries the context of the PREVIOUS answer (all 21 students)', async () => {
    const { server, chat } = make([pendingAnswer, { reply: '4 of these 21 students are failing.', results: [], action: null }]);
    chat.send('Who has pending assignments?');
    await settle();
    chat.send('How many of these are failing?');
    await settle();
    const sent = server.calls[1].history;
    assert.deepEqual(sent.map((h) => h.role), ['user', 'assistant']);
    assert.deepEqual(sent[1].context.studentIds, pendingContext.studentIds);
    assert.deepEqual(sent[1].context.filter, pendingContext.filter);
    assert.equal(server.calls[1].message, 'How many of these are failing?');
  });

  it('5. after an app-action answer the context the server returned is what the next question carries', async () => {
    const actionOnly = { reply: 'Use the button to open them.', results: [], action: pendingAnswer.action, context: pendingContext };
    const { server, chat } = make([pendingAnswer, actionOnly, { reply: '4 of them.', results: [], action: null }]);
    chat.send('Who has pending assignments?');
    await settle();
    chat.send('Show them in the Gradebook');
    await settle();
    chat.send('Which of them are failing?');
    await settle();
    const last = server.calls[2].history.at(-1);
    assert.equal(last.text, 'Use the button to open them.');
    assert.equal(last.context.studentIds.length, 21);
  });

  it('only the LATEST answer sends a context (older ones are dropped from the request)', async () => {
    const second = { reply: '4 of these.', results: [], action: null, context: { studentIds: [3, 5, 9, 11], total: 4, title: 'Pending assignments · below 60%', filter: null } };
    const { server, chat } = make([pendingAnswer, second, { reply: 'ok', results: [], action: null }]);
    chat.send('Who has pending assignments?');
    await settle();
    chat.send('Which are failing?');
    await settle();
    chat.send('Their details?');
    await settle();
    const withContext = server.calls[2].history.filter((h) => h.context);
    assert.equal(withContext.length, 1);
    assert.deepEqual(withContext[0].context.studentIds, [3, 5, 9, 11]);
  });

  it('6. New Chat clears the stored context: the next question has no history and no context', async () => {
    const { server, chat } = make([pendingAnswer, { reply: 'The average is 71%.', results: [], action: null }]);
    chat.send('Who has pending assignments?');
    await settle();
    assert.ok(chat.getState().messages[1].context);
    chat.clear();
    assert.deepEqual(chat.getState().messages, []);
    chat.send('How many of these are failing?');
    await settle();
    assert.deepEqual(server.calls[1], { message: 'How many of these are failing?', history: [] });
  });

  it('a reply that arrives after New Chat leaves no messages and no context behind', async () => {
    let release;
    const chat = createChatSession({ postChat: () => new Promise((r) => (release = () => r(pendingAnswer))), log: silent });
    chat.send('Who has pending assignments?');
    chat.clear();
    release();
    await settle();
    assert.deepEqual(chat.getState().messages, []);
    chat.send('How many of these are failing?');
    assert.equal(chat.getState().messages.length, 1); // only the new question; nothing carried over
  });

  it('a malformed context from the server is discarded, not stored', async () => {
    const { chat } = make([{ reply: 'x', results: [], action: null, context: { studentIds: ['a', -1, 2.5], title: 5 } }]);
    chat.send('q');
    await settle();
    assert.equal(chat.getState().messages[1].context, null);
  });

  it('a failed question is not part of the next request\'s history, and does not hide the previous context', async () => {
    const { server, chat } = make([pendingAnswer, Object.assign(new Error('offline'), { retryable: true }), { reply: 'ok', results: [], action: null }]);
    chat.send('Who has pending assignments?');
    await settle();
    chat.send('How many of these are failing?'); // fails
    await settle();
    chat.send('Which of them are failing?');
    await settle();
    const history = server.calls[2].history;
    assert.deepEqual(history.map((h) => h.text), ['Who has pending assignments?', pendingAnswer.reply]);
    assert.ok(history[1].context);
  });
});

describe('previous result cards are not duplicated (client)', () => {
  it('7. each answer keeps only ITS OWN cards; a follow-up never re-adds the earlier card', async () => {
    const failing = { reply: '4 of these 21 students are failing.', results: [{ kind: 'students', title: 'Pending assignments · below 60%', total: 4, students: [row(3, 47.7), row(5, 53.6), row(9, 43.1), row(11, 46)] }], action: null, context: null };
    const { chat } = make([pendingAnswer, failing]);
    chat.send('Who has pending assignments?');
    await settle();
    chat.send('How many of these are failing?');
    await settle();
    const [, first, , second] = chat.getState().messages;
    assert.equal(first.results.length, 1);
    assert.equal(second.results.length, 1);
    assert.equal(second.results[0].total, 4);
    assert.equal(second.results[0].students.length, 4);
  });

  it('7. buildHistory never turns result cards back into text for the model', () => {
    const history = buildHistory(
      [
        { role: 'user', text: 'Who has pending assignments?' },
        { role: 'assistant', text: pendingAnswer.reply, results: pendingAnswer.results, context: pendingContext },
      ],
      12,
    );
    assert.equal(history[1].text, pendingAnswer.reply);
    assert.ok(!JSON.stringify(history).includes('Student 1'));
  });

  it('7. no student appears twice in the cards of one message, and the action card does not repeat a listed student', () => {
    const message = {
      results: [{ kind: 'students', title: 'Student details', total: 1, students: [row(4)] }],
      action: { type: 'OPEN_STUDENT', navigation: { name: 'StudentDetail', params: { student: { id: 4, name: 'Student 4', rollNumber: 'CS201-004' } } } },
    };
    assert.deepEqual(shownStudentIds(message), [4]);
    assert.equal(showsActionStudent(message), true);
    assert.equal(showsActionStudent({ ...message, results: [] }), false);
    assert.equal(showsActionStudent({ ...message, action: { ...message.action, navigation: { name: 'StudentDetail', params: { student: { id: 9 } } } } }), false);
    assert.equal(showsActionStudent({ results: message.results, action: { type: 'FILTER_GRADEBOOK', navigation: { name: 'Gradebook', params: {} } } }), false);
    assert.equal(showsActionStudent({ results: [], action: null }), false);
  });
});

describe('result count versus displayed count', () => {
  it('8. 21 match, 10 shown -> "Showing 10 of 21", and the badge total stays 21', () => {
    const [card] = sanitizeResults(pendingAnswer.results);
    assert.equal(card.total, 21);
    assert.equal(card.students.length, 10);
    assert.equal(visibleRows(card, false).length, 10);
    assert.equal(describeShown(visibleRows(card, false).length, card.total), 'Showing 10 of 21');
  });

  it('8. everything shown -> no "Showing" line; fewer visible than returned -> counts what is visible', () => {
    assert.equal(describeShown(4, 4), null);
    const big = { students: rows(25), total: 25 };
    assert.equal(COLLAPSED_ROWS, 10);
    assert.equal(describeShown(visibleRows(big, false).length, big.total), 'Showing 10 of 25');
    assert.equal(describeShown(visibleRows(big, true).length, big.total), null);
  });

  it('8. a card whose total is missing falls back to the rows it actually has (never a made-up number)', () => {
    const [card] = sanitizeResults([{ kind: 'students', title: 'x', students: rows(3) }]);
    assert.equal(card.total, 3);
  });
});

describe('Gradebook action filters match the assistant answer', () => {
  const nav = (payload) => validateAssistantAction({ type: 'FILTER_GRADEBOOK', payload, label: 'View', summary: '21 students match' }, known)?.navigation;

  it('9. pending + any assignment is sent as an exact filter, NOT the broader "any pending work" chip', () => {
    assert.deepEqual(nav({ filter: 'work_status', status: 'pending', assessmentId: null, assessmentType: 'assignment' }), {
      name: 'Gradebook',
      params: { status: 'pending', assessmentId: null, assessmentType: 'assignment' },
    });
  });

  it('9. pending assignments that are failing keep BOTH constraints', () => {
    assert.deepEqual(nav({ filter: 'work_status', status: 'pending', assessmentId: null, assessmentType: 'assignment', belowGrade: 60 }).params, {
      status: 'pending',
      assessmentId: null,
      assessmentType: 'assignment',
      belowGrade: 60,
    });
    assert.deepEqual(nav({ filter: 'work_status', status: 'missing', assessmentId: 'quiz-5', belowGrade: 60 }).params, { status: 'missing', assessmentId: 'quiz-5', belowGrade: 60 });
  });

  it('9. the plain filters still map to the existing chips (unchanged behaviour)', () => {
    assert.deepEqual(nav({ filter: 'below_60' }).params, { filter: 'below60' });
    assert.deepEqual(nav({ filter: 'work_status', status: 'pending', assessmentId: null }).params, { filter: 'pending' });
    assert.deepEqual(nav({ filter: 'work_status', status: 'missing', assessmentId: null }).params, { filter: 'missing' });
    assert.deepEqual(nav({ filter: 'work_status', status: 'missing', assessmentId: 'quiz-5' }).params, { status: 'missing', assessmentId: 'quiz-5' });
  });

  it('9. invalid extras are rejected, so an action can never quietly widen or change scope', () => {
    for (const extra of [{ assessmentType: 'exam' }, { assessmentType: 7 }, { belowGrade: 101 }, { belowGrade: -1 }, { belowGrade: '60' }, { belowGrade: NaN }]) {
      assert.equal(nav({ filter: 'work_status', status: 'pending', assessmentId: null, ...extra }), undefined, JSON.stringify(extra));
    }
  });
});

describe('sanitizeContext (ambiguity and safety)', () => {
  it('10. keeps valid ids/filters and drops everything else', () => {
    const c = sanitizeContext({ studentIds: [1, 1, 2, 'x', -3, 4.5, null, 3], total: 999, title: 't'.repeat(200), filter: { status: 'pending', assessmentType: 'assignment', belowGrade: 60, evil: 1 } });
    assert.deepEqual(c.studentIds, [1, 2, 3]);
    assert.equal(c.total, 3);
    assert.equal(c.title.length, 80);
    assert.deepEqual(c.filter, { status: 'pending', assessmentType: 'assignment', belowGrade: 60 });
  });

  it('10. unusable contexts become null (the server then treats a reference as ambiguous)', () => {
    for (const bad of [null, undefined, 'x', [], {}, { studentIds: [] }, { studentIds: ['a'] }, { studentIds: 'all' }]) assert.equal(sanitizeContext(bad), null, JSON.stringify(bad));
    assert.equal(sanitizeContext({ studentIds: [1], filter: { status: 'graded', belowGrade: 500 } }).filter, null);
  });

  it('bounds the number of ids', () => {
    assert.equal(sanitizeContext({ studentIds: Array.from({ length: 500 }, (_, i) => i + 1) }).studentIds.length, 100);
  });
});

describe('structured context survives the app unchanged (follow-up resolution depends on it)', () => {
  const ranking = { studentIds: [9, 18, 23, 24, 25, 26, 27, 35, 44], total: 9, title: 'Highest score: Quiz 1', filter: null, kind: 'ranking', query: 'Who scored highest in Quiz 1?', assessmentId: 'quiz-1', order: 'highest' };
  const answer = { reply: '9 students tied for the highest score in Quiz 1 with 10/10.', results: [{ kind: 'students', title: ranking.title, total: 9, students: rows(9) }], action: null, context: ranking };

  it('keeps kind, query, assessment, order and focus, and drops anything malformed', () => {
    assert.deepEqual(sanitizeContext({ ...ranking, focusId: 18, rank: 2 }), { ...ranking, focusId: 18, rank: 2 });
    const bad = sanitizeContext({ ...ranking, kind: 'evil', assessmentId: 'QUIZ 1', order: 'best', rank: 99, focusId: 12345, query: 5 });
    assert.deepEqual(Object.keys(bad).sort(), ['filter', 'studentIds', 'title', 'total']);
  });

  it('the next question sends all nine students and the assessment, not just the visible card', async () => {
    const { server, chat } = make([answer, { reply: 'All 9 students scored 10/10 on Quiz 1.', results: answer.results, context: ranking }]);
    chat.send('Who scored highest in Quiz 1?');
    await settle();
    chat.send('What was their score?');
    await settle();
    const entry = server.calls[1].history.find((h) => h.role === 'assistant');
    assert.deepEqual(entry.context, ranking);
    assert.equal(entry.context.studentIds.length, 9);
  });

  it('a failed request does not remove or alter the previous successful context', async () => {
    const calls = [];
    const script = [answer, null, { reply: 'All 9 students scored 10/10 on Quiz 1.', results: answer.results, context: ranking }];
    const session = createChatSession({
      postChat: async ({ message, history }) => {
        calls.push({ message, history: structuredClone(history) });
        const next = script.shift();
        if (next === null) throw Object.assign(new Error('down'), { retryable: true });
        return next;
      },
      getKnownAssessmentIds: () => known,
      log: silent,
    });
    session.send('Who scored highest in Quiz 1?');
    await settle();
    session.send('Who missed Quiz 5?'); // fails
    await settle();
    assert.equal(session.getState().messages.at(-1).failed, true);
    session.send('What was their score?');
    await settle();
    const history = calls[2].history;
    assert.deepEqual(history.find((h) => h.role === 'assistant').context, ranking, 'turn 3 still carries turn 1\'s context');
    assert.ok(!history.some((h) => h.text === 'Who missed Quiz 5?'), 'the failed message is not sent');
  });

  it('New Chat drops the context: the next question has no history at all', async () => {
    const { server, chat } = make([answer, { reply: 'Ok.', results: [] }]);
    chat.send('Who scored highest in Quiz 1?');
    await settle();
    chat.clear();
    chat.send('What was their score?');
    await settle();
    assert.deepEqual(server.calls[1].history, []);
  });
});
