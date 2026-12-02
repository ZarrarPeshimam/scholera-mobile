import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assessments } from '../src/data/course.js';
import { students as rawStudents } from '../src/data/students.js';
import { createAssistantService, parseChatRequest } from '../src/services/assistant/assistant.service.js';
import { describeContext, validateContext } from '../src/services/assistant/context.js';
import { resolveFollowUp } from '../src/services/assistant/followup.js';
import { getAllGradedStudents } from '../src/services/student.service.js';

// Follow-ups about the previous answer: "their score", "their details", "which of them...", "the first student".
// Gemini is a deterministic SCRIPT; an EMPTY script proves a question was answered without any Gemini request.
// Expected values come from the raw seed data, not from the code under test.

const reply = (text) => ({ text, functionCalls: [], content: { role: 'model', parts: [{ text }] } });
const call = (...calls) => ({
  text: '',
  functionCalls: calls.map(([name, args], i) => ({ id: `c${i}`, name, args })),
  content: { role: 'model', parts: calls.map(([name, args]) => ({ functionCall: { name, args } })) },
});
function fakeClient(script) {
  const requests = [];
  return {
    requests,
    async generate(request) {
      requests.push(structuredClone({ contents: request.contents }));
      const next = script.shift();
      if (!next) throw new Error('script exhausted');
      if (next instanceof Error) throw next;
      return next;
    },
  };
}
// Same path as the controller; each prior answer's context is echoed back the way the app does it.
async function ask(script, message, prior = [], options = {}) {
  const client = fakeClient(script);
  const history = prior.flatMap(({ question, out }) => [
    { role: 'user', text: question },
    { role: 'assistant', text: out.reply, ...(out.context ? { context: JSON.parse(JSON.stringify(out.context)) } : {}) },
  ]);
  const out = await createAssistantService({ client, ...options }).chat(parseChatRequest({ message, history }));
  return { out, client, question: message };
}
const turn = async (question, prior = [], script = []) => ask(script, question, prior);

const TOP_NAMES = ['Diya Gupta', 'Leila Hassan', 'Mateo Rossi', 'Maya Kapoor', 'Mei Shah', 'Mei Verma', 'Mia Bose', 'Priya Adeyemi', 'Uma Jain'];
const rawTop = rawStudents.filter((s) => s.results.find((r) => r.assessmentId === 'quiz-1').score === 10 && s.results.find((r) => r.assessmentId === 'quiz-1').status === 'graded');
const topIds = rawTop.map((s) => s.id).sort((a, b) => a - b);
const gradeOf = new Map(getAllGradedStudents().map((s) => [s.id, s.currentGrade]));
const nameOf = new Map(rawStudents.map((s) => [s.id, s.name]));
const cardIds = (out) => out.results[0].students.map((s) => s.id);

// Turn 1 of the reported conversation.
async function rankingTurn() {
  return ask(
    [call(['rank_students_by_assessment_score', { assessment: 'quiz-1' }]), reply('9 students tied for the highest score in Quiz 1 with 10/10, including Diya Gupta, Leila Hassan and Mateo Rossi.')],
    'Who scored highest in Quiz 1?',
  );
}

describe('1. a ranking query returns every tied student', () => {
  it('9 students tied on Quiz 1, in one card, and the context holds all nine with the assessment', async () => {
    const t1 = await rankingTurn();
    assert.deepEqual(rawTop.map((s) => s.name).sort(), [...TOP_NAMES].sort(), 'the seed data matches the reported conversation');
    assert.equal(t1.out.results.length, 1);
    assert.equal(t1.out.results[0].total, 9);
    assert.deepEqual([...cardIds(t1.out)].sort((a, b) => a - b), topIds);
    assert.deepEqual([...t1.out.context.studentIds].sort((a, b) => a - b), topIds);
    assert.equal(t1.out.context.kind, 'ranking');
    assert.equal(t1.out.context.assessmentId, 'quiz-1');
    assert.equal(t1.out.context.order, 'highest');
    assert.equal(t1.out.context.query, 'Who scored highest in Quiz 1?');
  });
});

describe('2. "What was their score?" is about ALL the tied students', () => {
  it('answers "All 9 students scored 10/10 on Quiz 1." with no Gemini request and the same nine-student card', async () => {
    const t1 = await rankingTurn();
    const t2 = await turn('What was their score?', [t1]);
    assert.equal(t2.out.reply, 'All 9 students scored 10/10 on Quiz 1.');
    assert.equal(t2.client.requests.length, 0, 'no tool or Gemini call: it is answered from the retained context');
    assert.equal(t2.out.results.length, 1);
    assert.equal(t2.out.results[0].total, 9);
    assert.deepEqual(cardIds(t2.out), cardIds(t1.out), 'the very same students, in the same order');
    assert.ok(t2.out.results[0].students.every((s) => s.note === '10/10'));
    assert.deepEqual(t2.out.context.studentIds, t1.out.context.studentIds, 'the nine-student context is preserved');
    assert.equal(t2.out.context.focusId, undefined);
    assert.equal(t2.out.action, null);
  });

  it('the reported failure on the MODEL path: looking one name up no longer collapses the group to one student', async () => {
    const t1 = await rankingTurn();
    const first = cardIds(t1.out)[0];
    const { out, client } = await ask(
      [call(['find_student_by_name', { name: nameOf.get(first) }]), call(['get_student_details', { studentId: first }]), reply('The group all scored 10/10.')],
      'What was their score?',
      [t1],
      { resolveFollowUps: false },
    );
    const refused = client.requests[2].contents.at(-1).parts[0].functionResponse.response;
    assert.equal(refused.error.code, 'INVALID_ARGUMENT', 'get_student_details for one student of a group is refused');
    assert.ok(!out.results.some((r) => r.title === 'Student details'));
  });

  it('a mixed group lists a few scores honestly, and unscored work is never shown as a score', () => {
    const quiz5Missing = rawStudents.filter((s) => s.results.find((r) => r.assessmentId === 'quiz-5').status === 'missing').map((s) => s.id);
    const context = { studentIds: quiz5Missing, total: quiz5Missing.length, title: 'Missing: Quiz 5', filter: { status: 'missing', assessmentId: 'quiz-5' }, kind: 'list', assessmentId: 'quiz-5' };
    const out = resolveFollowUp({ message: 'What was their score?', context });
    assert.match(out.reply, /^None of the 2 students has a score on Quiz 5 \(missing \(no score\)\)\.$/);
    const mixed = resolveFollowUp({ message: 'What were their scores?', context: { ...context, studentIds: [...topIds.slice(0, 2), quiz5Missing[0]], title: 'x', filter: null } });
    assert.match(mixed.reply, /^Scores on Quiz 1|^Scores on Quiz 5/);
    assert.match(mixed.reply, /no score \(missing or not graded yet\)/);
  });
});

describe('3. "Show me their details" never picks the first student', () => {
  it('shows all nine, asks which one, makes no Gemini request and proposes no action', async () => {
    const t1 = await rankingTurn();
    for (const message of ['Show me their details.', 'Show all of them']) {
      const t2 = await turn(message, [t1]);
      assert.equal(t2.client.requests.length, 0, message);
      assert.equal(t2.out.results.length, 1);
      assert.equal(t2.out.results[0].title, 'Highest score: Quiz 1', 'the group card, not a "Student details" card');
      assert.deepEqual(cardIds(t2.out), cardIds(t1.out));
      assert.match(t2.out.reply, /^Here are all 9 students/);
      assert.match(t2.out.reply, /which one/i);
      assert.equal(t2.out.action, null);
      assert.deepEqual(t2.out.context.studentIds, t1.out.context.studentIds);
    }
  });

  it('a singular word with a group is ambiguous: it asks instead of choosing', async () => {
    const t1 = await rankingTurn();
    for (const message of ['Open him', 'Show me that student', 'Open their profile']) {
      const t2 = await turn(message, [t1]);
      assert.equal(t2.client.requests.length, 0, message);
      assert.equal(t2.out.action, null, message);
      assert.match(t2.out.reply, /which one|not sure which/i, message);
      assert.equal(t2.out.results[0].total, 9);
      assert.equal(t2.out.context.studentIds.length, 9);
    }
  });
});

describe('4. "Which of them are below 60%?" filters the previous group', () => {
  it('the card, the text and the new context are the filtered group; the assessment is kept', async () => {
    const t1 = await rankingTurn();
    const expected = topIds.filter((id) => gradeOf.get(id) < 60);
    assert.deepEqual(expected, [24], 'Maya Kapoor is the only one of the nine below 60%');
    const t2 = await turn('Which of them are below 60%?', [t1]);
    assert.equal(t2.client.requests.length, 0);
    assert.equal(t2.out.reply, '1 of the 9 students is below 60% (Maya Kapoor).');
    assert.deepEqual(cardIds(t2.out), expected);
    assert.equal(t2.out.results[0].total, 1);
    assert.deepEqual(t2.out.context.studentIds, expected);
    assert.equal(t2.out.context.assessmentId, 'quiz-1');
    // ...and the next follow-up is about that filtered group
    const t3 = await turn('What was their score?', [t1, t2]);
    assert.equal(t3.out.reply, 'Maya Kapoor scored 10/10 on Quiz 1.');
  });

  it('an empty result says so, shows no card and keeps the previous context', async () => {
    const t1 = await rankingTurn();
    const t2 = await turn('Which of them are above 99.5%?', [t1]);
    assert.equal(t2.out.reply, 'None of the 9 students are above 99.5%.');
    assert.deepEqual(t2.out.results, []);
    assert.deepEqual(t2.out.context.studentIds, t1.out.context.studentIds);
  });

  it('"how many of them are failing?" uses the 60% rule on the previous group only', async () => {
    const t1 = await rankingTurn();
    const t2 = await turn('Which of them are failing?', [t1]);
    assert.equal(t2.out.results[0].total, 1);
    assert.match(t2.out.reply, /below 60%/);
  });
});

describe('5-6. ordinal references', () => {
  it('"Open the first student" opens exactly the first student of the previous result, and shows only that student', async () => {
    const t1 = await rankingTurn();
    const t2 = await turn('Open the first student', [t1]);
    const first = t1.out.context.studentIds[0];
    assert.equal(t2.client.requests.length, 0);
    assert.equal(t2.out.action.type, 'OPEN_STUDENT');
    assert.equal(t2.out.action.payload.studentId, first);
    assert.equal(t2.out.results.length, 1);
    assert.equal(t2.out.results[0].total, 1);
    assert.equal(t2.out.results[0].students[0].id, first);
    assert.match(t2.out.reply, new RegExp(`^The first student is ${nameOf.get(first)}.* 10/10 on Quiz 1`));
    assert.equal(t2.out.context.studentIds.length, 9, 'the group stays available for "the third one"');
    assert.equal(t2.out.context.focusId, first);
  });

  it('"What about the second one?" resolves the second student, then "the last one" the last, from the same group', async () => {
    const t1 = await rankingTurn();
    const ids = t1.out.context.studentIds;
    const t2 = await turn('What about the second one?', [t1]);
    assert.equal(t2.client.requests.length, 0);
    assert.equal(t2.out.results[0].students[0].id, ids[1]);
    assert.match(t2.out.reply, new RegExp(`^The second student is ${nameOf.get(ids[1])}, with 10/10 on Quiz 1\\. Current grade: ${gradeOf.get(ids[1])}%\\.$`));
    assert.equal(t2.out.action, null, 'looking at a student is not navigation');
    const t3 = await turn('And the last one?', [t1, t2]);
    assert.equal(t3.out.results[0].students[0].id, ids[8]);
    assert.match(t3.out.reply, /^The last student is Uma Jain/);
  });

  it('"their score" after narrowing to one student is that student; "all of them" is the group again', async () => {
    const t1 = await rankingTurn();
    const t2 = await turn('Open the second student', [t1]);
    const second = t1.out.context.studentIds[1];
    const t3 = await turn('What was their score?', [t1, t2]);
    assert.equal(t3.out.reply, `${nameOf.get(second)} scored 10/10 on Quiz 1.`);
    const t4 = await turn('Show all of them', [t1, t2, t3]);
    assert.equal(t4.out.results[0].total, 9);
    assert.equal(t4.out.context.focusId, undefined);
  });

  it('an out-of-range ordinal says how many students there were', async () => {
    const t1 = await rankingTurn();
    const t2 = await turn('Open the fifth student', [t1].slice(0, 1));
    assert.equal(t2.out.action?.payload.studentId, t1.out.context.studentIds[4]);
    const small = await ask([call(['rank_students_by_assessment_score', { assessment: 'quiz-2', order: 'lowest' }]), reply('One student.')], 'Who scored lowest in Quiz 2?');
    const t3 = await turn('What about the third one?', [small]);
    assert.equal(t3.out.reply, 'The last result only had 1 student.');
  });

  it('a different assessment or a named student is a NEW lookup for Gemini, not a reference', async () => {
    const t1 = await rankingTurn();
    const t2 = await ask([call(['find_students_by_assessment_status', { status: 'missing', assessment: 'quiz-5' }]), reply('2 students missed Quiz 5.')], 'Which of them missed Quiz 5?', [t1]);
    assert.equal(t2.client.requests.length, 2, 'goes to the model');
    const t3 = await ask([call(['rank_students_by_assessment_score', { assessment: 'quiz-4' }]), reply('ok')], 'What was their score in Quiz 4?', [t1]);
    assert.equal(t3.client.requests.length, 2);
    assert.equal(resolveFollowUp({ message: `Show me ${TOP_NAMES[0]}'s details`, context: t1.out.context }), null);
    assert.equal(resolveFollowUp({ message: 'What was their score in Quiz 1?', context: t1.out.context }).reply, 'All 9 students scored 10/10 on Quiz 1.');
  });
});

describe('7. New Chat clears every reference', () => {
  it('without history there is no context: "their score" is not answered from anything old', async () => {
    assert.equal(parseChatRequest({ message: 'What was their score?', history: [] }).context, null);
    assert.equal(resolveFollowUp({ message: 'What was their score?', context: null }), null);
    const { out, client } = await ask([call(['get_previous_result_details', {}]), reply('Which students do you mean?')], 'What was their score?', []);
    assert.equal(client.requests.length, 2, 'the model is asked, and the tool says there is no previous result');
    assert.equal(client.requests[1].contents.at(-1).parts[0].functionResponse.response.error.code, 'INVALID_ARGUMENT');
    assert.deepEqual(out.results, []);
    assert.equal(out.context, null);
  });
});

describe('8. a failed request does not corrupt the previous context', () => {
  it('turn 2 fails; turn 3 (history without the failed message) still resolves against turn 1', async () => {
    const t1 = await rankingTurn();
    const failing = fakeClient([Object.assign(new Error('boom'), { status: 503 })]);
    await assert.rejects(createAssistantService({ client: failing }).chat(parseChatRequest({ message: 'Who missed Quiz 5?', history: [{ role: 'user', text: t1.question }, { role: 'assistant', text: t1.out.reply, context: t1.out.context }] })), (e) => e.status === 502);
    // The app does not send a failed turn, so the next request carries turn 1's answer and context.
    const t3 = await turn('What was their score?', [t1]);
    assert.equal(t3.out.reply, 'All 9 students scored 10/10 on Quiz 1.');
    assert.deepEqual(t3.out.context.studentIds, t1.out.context.studentIds);
  });
});

describe('9. an unrelated new query does not reuse stale context', () => {
  it('a statistics answer carries no students, so "their score" afterwards is not answered from the old nine', async () => {
    const t1 = await rankingTurn();
    const t2 = await ask([call(['get_class_summary', {}]), reply('The class average is shown.')], 'What is the class average?', [t1]);
    assert.equal(t2.out.context, null);
    const t3 = await ask([call(['get_previous_result_details', {}]), reply('Which students do you mean?')], 'What was their score?', [t1, t2]);
    assert.equal(t3.client.requests.length, 2, 'asked the model; nothing was resolved from the old result');
    assert.deepEqual(t3.out.results, []);
  });

  it('a new list replaces the old context: "their score" now means the new group', async () => {
    const t1 = await rankingTurn();
    const t2 = await ask([call(['find_students_by_assessment_status', { status: 'missing', assessment: 'quiz-1' }]), reply('4 students missed Quiz 1.')], 'Who missed Quiz 1?', [t1]);
    const t3 = await turn('What was their score?', [t1, t2]);
    assert.match(t3.out.reply, /^None of the 4 students has a score on Quiz 1/);
    assert.equal(t3.out.results[0].total, 4);
  });

  it('a question with no reference words never reaches the resolver', async () => {
    const t1 = await rankingTurn();
    for (const message of ['Who scored lowest in Quiz 1?', 'Who has pending assignments?', 'How many students are failing?', 'Show me the class summary']) {
      assert.equal(resolveFollowUp({ message, context: t1.out.context }), null, message);
    }
  });
});

describe('10. cards and text always describe the same students', () => {
  it('every deterministic answer: card ids = context ids (or the one student), and the count in the text matches', async () => {
    const t1 = await rankingTurn();
    const checks = [
      ['What was their score?', (o) => /All 9 /.test(o.reply) && o.results[0].total === 9 && o.context.studentIds.length === 9],
      ['Show me their details', (o) => /all 9 students/.test(o.reply) && o.results[0].total === 9 && o.context.studentIds.length === 9],
      ['Which of them are below 60%?', (o) => /^1 of the 9/.test(o.reply) && o.results[0].total === 1 && o.context.studentIds.length === 1],
      ['Open the first student', (o) => o.results[0].total === 1 && o.results[0].students[0].id === o.action.payload.studentId],
    ];
    for (const [message, ok] of checks) {
      const { out } = await turn(message, [t1]);
      assert.ok(ok(out), message);
      const shown = cardIds(out);
      assert.ok(shown.every((id) => out.context.studentIds.includes(id)), `${message}: the card is inside the context`);
      for (const r of out.results) assert.ok(r.students.every((s) => nameOf.get(s.id) === s.name), 'names come from the roster');
    }
  });

  it('at most the first 10 rows are shown, but the total and the context cover everyone', () => {
    const ids = getAllGradedStudents().slice(0, 21).map((s) => s.id);
    const out = resolveFollowUp({ message: 'Show all of them', context: { studentIds: ids, total: 21, title: 'Pending assignments', filter: null } });
    assert.equal(out.results[0].students.length, 10);
    assert.equal(out.results[0].total, 21);
    assert.match(out.reply, /all 21 students .*first 10/);
    assert.equal(out.context.studentIds.length, 21);
  });
});

describe('structured context: compact, validated, never trusted', () => {
  it('holds the query, kind, assessment and ids, but no scores or grades', async () => {
    const t1 = await rankingTurn();
    assert.deepEqual(Object.keys(t1.out.context).sort(), ['assessmentId', 'filter', 'kind', 'order', 'query', 'studentIds', 'title', 'total']);
    assert.ok(JSON.stringify(t1.out.context).length < 400, 'compact');
  });

  it('forged fields are dropped; focus must be one of the students', () => {
    const base = { studentIds: topIds, title: 't' };
    const c = validateContext({ ...base, kind: 'evil', assessmentId: 'quiz-99', order: 'best', rank: 99, focusId: 99999, query: 'q'.repeat(500), scores: { 9: '0/10' } });
    assert.equal(c.kind, undefined);
    assert.equal(c.assessmentId, undefined);
    assert.equal(c.order, undefined);
    assert.equal(c.rank, undefined);
    assert.equal(c.focusId, undefined);
    assert.equal(c.scores, undefined);
    assert.equal(c.query.length, 120);
    assert.equal(validateContext({ ...base, focusId: topIds[2] }).focusId, topIds[2]);
  });

  it('scores come from the roster: a forged score in the context cannot change the answer', () => {
    const out = resolveFollowUp({ message: 'What was their score?', context: validateContext({ studentIds: topIds, title: 'x', assessmentId: 'quiz-1', scores: { [topIds[0]]: '0/10' } }) });
    assert.equal(out.reply, 'All 9 students scored 10/10 on Quiz 1.');
  });

  it('Gemini is told what the group is about, with each student\'s score, and that "their" means all of them', () => {
    const note = describeContext(validateContext({ studentIds: topIds, title: 'Highest score: Quiz 1', assessmentId: 'quiz-1', order: 'highest' }));
    assert.match(note, /about Quiz 1 \(highest scores\), 9 students/);
    assert.match(note, /1\. Diya Gupta \(CS201-009\): 10\/10/);
    assert.match(note, /ALL of these students, never just the first/);
    assert.ok(assessments.some((a) => a.id === 'quiz-1'));
  });
});
