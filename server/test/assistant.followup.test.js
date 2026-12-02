import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { students as rawStudents } from '../src/data/students.js';
import { createAssistantService, parseChatRequest } from '../src/services/assistant/assistant.service.js';
import { sanitizeAction } from '../src/services/assistant/actions.js';
import { executeTool } from '../src/services/assistant/tools.js';
import { getAllGradedStudents, listStudents } from '../src/services/student.service.js';

// Follow-up conversations, answered by a SCRIPTED fake Gemini (no network, no API key).
// Expected values are computed independently from the raw seed data, never from the code under test.

const graded = new Map(getAllGradedStudents().map((s) => [s.id, s]));
const isFailing = (id) => graded.get(id).currentGrade !== null && graded.get(id).currentGrade < 60;
const pendingAssignmentIds = rawStudents
  .filter((s) => s.results.some((r) => r.assessmentId.startsWith('assignment') && r.status === 'pending'))
  .map((s) => s.id);
const failingPendingIds = pendingAssignmentIds.filter(isFailing);
const failingClassIds = rawStudents.map((s) => s.id).filter(isFailing);
const sorted = (ids) => [...ids].sort((a, b) => a - b);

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
      return next;
    },
  };
}

// One question, exactly as the controller handles it: body -> parseChatRequest -> chat().
// `prior` is the [{question, answer}] pairs so far; each answer's `context` is echoed back the way the app does.
async function ask(script, message, prior = []) {
  const client = fakeClient(script);
  const history = prior.flatMap(({ question, out }) => [
    { role: 'user', text: question },
    { role: 'assistant', text: out.reply, ...(out.context ? { context: JSON.parse(JSON.stringify(out.context)) } : {}) },
  ]);
  // These tests exercise the MODEL path (the guards that still protect it), so the deterministic resolver is off;
  // assistant.followups.test.js covers the resolver itself.
  const out = await createAssistantService({ client, resolveFollowUps: false }).chat(parseChatRequest({ message, history }));
  return { out, client };
}
const toolResult = (client, requestIndex, partIndex = 0) => client.requests[requestIndex].contents.at(-1).parts[partIndex].functionResponse.response;

// Turn 1 used by most tests: "Who has pending assignments?"
async function pendingTurn() {
  const question = 'Who has pending assignments? Show them in the Gradebook.';
  const { out } = await ask(
    [
      call(['find_students_by_assessment_status', { status: 'pending', assessmentType: 'assignment' }], ['propose_app_action', { actionType: 'filter_gradebook', fromLastResult: true }]),
      reply('21 students have pending assignments. Here are the first 10.'),
    ],
    question,
  );
  return { question, out };
}

describe('seed data used by these tests', () => {
  it('matches the numbers in the bug report (21 pending, 4 of them failing, 10 failing class-wide)', () => {
    assert.equal(pendingAssignmentIds.length, 21);
    assert.equal(failingPendingIds.length, 4);
    assert.equal(failingClassIds.length, 10);
  });
});

describe('follow-up: pending assignments -> failing', () => {
  it('turn 1 returns ONE card of 10 rows with total 21, and a context holding all 21 students', async () => {
    const { out } = await pendingTurn();
    assert.equal(out.results.length, 1);
    assert.equal(out.results[0].title, 'Pending assignments');
    assert.equal(out.results[0].total, 21);
    assert.equal(out.results[0].students.length, 10);
    assert.deepEqual(sorted(out.context.studentIds), sorted(pendingAssignmentIds));
    assert.equal(out.context.total, 21);
    assert.deepEqual(out.context.filter, { status: 'pending', assessmentType: 'assignment' });
  });

  it('1. "Which of them are failing?" lists exactly the failing students among the 21, not the 10 class-wide', async () => {
    const prior = [await pendingTurn()];
    const { out, client } = await ask(
      [
        call(['find_students_by_grade', { threshold: 60, comparison: 'below', scope: 'previous_result' }]),
        reply('4 of those 21 students are failing.'),
      ],
      'Which of them are failing? Show them in the Gradebook.',
      prior,
    );
    assert.deepEqual(sorted(out.results[0].students.map((s) => s.id)), sorted(failingPendingIds));
    assert.ok(out.results[0].students.every((s) => isFailing(s.id)));
    assert.equal(toolResult(client, 1).result.searchedWithin.students, 21);
    assert.equal(out.results.length, 1);
  });

  it('2. "How many of these are failing?" counts 4 (of 21), not 10, even if the model forgets the scope', async () => {
    const prior = [await pendingTurn()];
    // A model that ignores the instructions and runs a whole-class search:
    const { out, client } = await ask(
      [call(['find_students_by_grade', { threshold: 60, comparison: 'below' }]), reply('4 of these students are failing.')],
      'How many of these are failing?',
      prior,
    );
    assert.equal(toolResult(client, 1).result.total, failingPendingIds.length);
    assert.equal(toolResult(client, 1).result.scope, 'previous_result');
    assert.equal(out.results[0].total, 4);
    assert.notEqual(out.results[0].total, failingClassIds.length);
    // The earlier 4-vs-10 confusion also shows in the follow-up context: it is now the 4.
    assert.deepEqual(sorted(out.context.studentIds), sorted(failingPendingIds));
  });

  it('a new whole-class question after a follow-up is NOT scoped (no "these"/"them")', async () => {
    const prior = [await pendingTurn()];
    const { out } = await ask([call(['find_students_by_grade', { threshold: 60, comparison: 'below' }]), reply('10 students are below 60%.')], 'Show everyone below 60%.', prior);
    assert.equal(out.results[0].total, failingClassIds.length);
  });

  it('scope "previous_result" without any previous result is an error, never a guess', async () => {
    const { out, client } = await ask([call(['find_students_by_grade', { threshold: 60, comparison: 'below', scope: 'previous_result' }]), reply('Which students do you mean?')], 'How many of these are failing?');
    assert.equal(toolResult(client, 1).error.code, 'INVALID_ARGUMENT');
    assert.match(toolResult(client, 1).error.message, /no previous result/i);
    assert.equal(out.results.length, 0);
  });
});

describe('follow-up: "their details" and ambiguity', () => {
  it('3. several students -> a concise list and NO guessed student (get_student_details / open_student are refused)', async () => {
    const prior = [await pendingTurn()];
    const first = prior[0].out.context.studentIds[0];
    const { out, client } = await ask(
      [
        // A model that picks the first student on its own AND asks for the list:
        call(['get_student_details', { studentId: first }], ['get_previous_result_details', {}]),
        call(['propose_app_action', { actionType: 'open_student', studentId: first }]),
        reply('There are 21 students in that result. Which one would you like to open?'),
      ],
      'Open their profile',
      prior,
    );
    assert.equal(toolResult(client, 1, 0).error.code, 'INVALID_ARGUMENT');
    assert.match(toolResult(client, 1, 0).error.message, /several students/i);
    assert.equal(toolResult(client, 1, 1).result.ambiguous, true);
    assert.equal(toolResult(client, 2).error.code, 'INVALID_ARGUMENT');
    assert.equal(out.action, null);
    assert.equal(out.results.length, 1);
    assert.equal(out.results[0].total, 21);
    assert.equal(out.results[0].students.length, 10);
    assert.ok(out.results[0].students.every((s) => pendingAssignmentIds.includes(s.id)));
    assert.notEqual(out.results[0].title, 'Student details');
    assert.deepEqual(sorted(out.context.studentIds), sorted(pendingAssignmentIds)); // still the same 21
  });

  it('a single student in the previous result resolves "their details" to that student only', async () => {
    const onlyOne = failingPendingIds[0];
    const name = graded.get(onlyOne).name;
    const one = {
      question: `Who is ${name}?`,
      out: { reply: 'One student.', context: { studentIds: [onlyOne], total: 1, title: 'Student found', filter: null } },
    };
    const { out } = await ask([call(['get_previous_result_details', {}]), reply(`${name}'s details are in the card.`)], 'Their details?', [one]);
    assert.equal(out.results.length, 1);
    assert.equal(out.results[0].title, 'Student details');
    assert.equal(out.results[0].students[0].id, onlyOne);
  });

  it('10. "the first one" is resolved by position against the previous result, then an open action is allowed for exactly that student', async () => {
    const prior = [await pendingTurn()];
    const first = prior[0].out.context.studentIds[0];
    const { out } = await ask(
      [
        call(['get_previous_result_details', { position: 1 }]),
        call(['propose_app_action', { actionType: 'open_student', studentId: first }]),
        reply(`Their profile is ready to open.`),
      ],
      'Open the first one',
      prior,
    );
    assert.equal(out.action.type, 'OPEN_STUDENT');
    assert.equal(out.action.payload.studentId, first);
    assert.equal(out.results.length, 1);
    assert.equal(out.results[0].students[0].id, first);
  });

  it('10. an out-of-range position and a forged student id are rejected', async () => {
    const prior = [await pendingTurn()];
    const { out, client } = await ask([call(['get_previous_result_details', { position: 99 }]), reply('Which one do you mean?')], 'Open the 99th', prior);
    assert.equal(toolResult(client, 1).error.code, 'INVALID_ARGUMENT');
    assert.equal(out.results.length, 0);
    assert.equal(executeTool('get_previous_result_details', { position: 1 }).error.code, 'INVALID_ARGUMENT'); // no context at all
  });

  it('4. a student NAME in the message resolves to that student (and opens the profile) even after a multi-student answer', async () => {
    const prior = [await pendingTurn()];
    const target = prior[0].out.context.studentIds[3];
    const name = graded.get(target).name;
    const { out } = await ask(
      [
        call(['find_student_by_name', { name }]),
        call(['get_student_details', { studentId: target }], ['propose_app_action', { actionType: 'open_student', studentId: target }]),
        reply(`${name}'s profile is ready to open.`),
      ],
      `Open ${name}'s profile`,
      prior,
    );
    assert.equal(out.results.length, 1, 'the lookup card and the details card must not both appear');
    assert.equal(out.results[0].title, 'Student details');
    assert.equal(out.results[0].students[0].id, target);
    assert.equal(out.action.type, 'OPEN_STUDENT');
    assert.equal(out.action.payload.studentId, target);
    assert.deepEqual(out.context.studentIds, [target]);
  });

  it('4. profile details always come from the data layer, not from the model text', async () => {
    const target = failingPendingIds[0];
    const { out } = await ask([call(['get_student_details', { studentId: target }]), reply('Their profile is below.')], 'Show me details for them', [
      { question: 'x', out: { reply: 'One.', context: { studentIds: [target], total: 1, title: 'Student found', filter: null } } },
    ]);
    assert.equal(out.results[0].students[0].currentGrade, graded.get(target).currentGrade);
  });
});

describe('follow-up after an app-action answer', () => {
  it('5. "Show them in the Gradebook" keeps the context, so "which of them are failing?" still works', async () => {
    const prior = [await pendingTurn()];
    const buttonTurn = await ask([call(['propose_app_action', { actionType: 'filter_gradebook', fromLastResult: true }]), reply('Use the button to see them in the Gradebook.')], 'Show them in the Gradebook', prior);
    assert.equal(buttonTurn.out.action.type, 'FILTER_GRADEBOOK');
    assert.equal(buttonTurn.out.action.matchCount, 21);
    assert.equal(buttonTurn.out.results.length, 0);
    assert.deepEqual(sorted(buttonTurn.out.context.studentIds), sorted(pendingAssignmentIds)); // carried forward

    const { out } = await ask(
      [call(['find_students_by_grade', { threshold: 60, comparison: 'below', scope: 'previous_result' }]), reply('4 of them are failing.')],
      'Which of them are failing?',
      [...prior, { question: 'Show them in the Gradebook', out: buttonTurn.out }],
    );
    assert.deepEqual(sorted(out.results[0].students.map((s) => s.id)), sorted(failingPendingIds));
  });

  it('a plain answer with no student card and no button does not leak an old context forward', async () => {
    const prior = [await pendingTurn()];
    const { out } = await ask([call(['get_class_summary', {}]), reply('The class average is in the card.')], 'What is the class average?', prior);
    assert.equal(out.context, null);
  });
});

describe('New Chat', () => {
  it('6. without history/context nothing from an earlier chat reaches Gemini or the tools', async () => {
    const stale = await pendingTurn();
    const parsedFresh = parseChatRequest({ message: 'How many of these are failing?', history: [] });
    assert.equal(parsedFresh.context, null);
    assert.deepEqual(parsedFresh.history, []);
    const { client } = await ask([call(['find_students_by_grade', { threshold: 60, comparison: 'below' }]), reply('10 students are below 60%.')], 'How many of these are failing?', []);
    assert.ok(!JSON.stringify(client.requests[0].contents).includes('Previous result'));
    assert.equal(toolResult(client, 1).result.total, failingClassIds.length); // whole class: there is nothing to scope to
    assert.ok(stale.out.context); // (the old chat did have one)
  });
});

describe('context hardening', () => {
  const entry = (context) => [{ role: 'user', text: 'Who has pending assignments?' }, { role: 'assistant', text: '21 students.', context }];

  it('10. forged, unknown, duplicate and non-integer ids are dropped; an empty result becomes no context', () => {
    const ok = parseChatRequest({ message: 'x', history: entry({ studentIds: [1, 1, 999, '2', 3.5, null, 4], total: 5000, title: 't'.repeat(500), filter: { status: 'pending', evil: 1 } }) });
    assert.deepEqual(ok.context.studentIds, [1, 4]);
    assert.equal(ok.context.total, 2); // total is recomputed, never trusted
    assert.equal(ok.context.title.length, 80);
    assert.deepEqual(ok.context.filter, { status: 'pending' });
    for (const bad of [null, 'ctx', [], {}, { studentIds: 'all' }, { studentIds: [999, 1000] }]) {
      assert.equal(parseChatRequest({ message: 'x', history: entry(bad) }).context, null, JSON.stringify(bad));
    }
  });

  it('10. an invalid filter in the context is discarded (it can never become a Gradebook action)', () => {
    for (const filter of [{ status: 'graded' }, { assessmentId: 'quiz-99', status: 'missing' }, { belowGrade: 500 }, { assessmentType: 'exam', status: 'late' }, 'all']) {
      assert.equal(parseChatRequest({ message: 'x', history: entry({ studentIds: [1], filter }) }).context.filter, null, JSON.stringify(filter));
    }
  });

  it('bounds the number of students and uses only the LATEST answer\'s context', () => {
    const all = Array.from({ length: 45 }, (_, i) => i + 1);
    const history = [
      ...entry({ studentIds: all, title: 'Old' }),
      { role: 'user', text: 'Who missed quiz 5?' },
      { role: 'assistant', text: 'Some students.', context: { studentIds: [2, 3], title: 'Missing: Quiz 5' } },
    ];
    const { context } = parseChatRequest({ message: 'them?', history });
    assert.deepEqual(context.studentIds, [2, 3]);
    assert.equal(context.title, 'Missing: Quiz 5');
    // an answer without context after one with context means "no context" (the latest answer decides)
    const none = parseChatRequest({ message: 'them?', history: [...history, { role: 'user', text: 'Hi' }, { role: 'assistant', text: 'Hello.' }] });
    assert.equal(none.context, null);
  });

  it('describes the previous result to Gemini from ROSTER data (names in display order, "and N more")', async () => {
    const prior = [await pendingTurn()];
    const { client } = await ask([reply('ok')], 'Their details?', prior);
    const note = client.requests[0].contents.at(-2).parts[0].text; // the model turn
    assert.match(note, /\[Previous result: "Pending assignments", 21 students, in display order: 1\. /);
    assert.match(note, /and 11 more/);
    assert.ok(note.includes(graded.get(prior[0].out.context.studentIds[0]).name));
  });
});

describe('result cards are not duplicated', () => {
  it('7. a model that runs every lookup still produces ONE student card and no class summary', async () => {
    const prior = [await pendingTurn()];
    const { out } = await ask(
      [
        call(
          ['get_class_summary', {}],
          ['find_students_by_assessment_status', { status: 'pending', assessmentType: 'assignment', scope: 'previous_result' }],
          ['find_students_by_grade', { threshold: 60, comparison: 'below' }], // auto-scoped
          ['find_students_by_grade', { threshold: 60, comparison: 'below', scope: 'previous_result', limit: 5 }],
        ),
        reply('4 of these students are failing.'),
      ],
      'How many of these are failing?',
      prior,
    );
    assert.equal(out.results.length, 1);
    assert.equal(out.results[0].kind, 'students');
    assert.equal(out.results[0].total, 4);
  });

  it('7. the narrower follow-up card wins whatever order the model fetched them in', async () => {
    const prior = [await pendingTurn()];
    const { out } = await ask(
      [
        call(['find_students_by_grade', { threshold: 60, comparison: 'below', scope: 'previous_result' }]),
        call(['find_students_by_assessment_status', { status: 'pending', assessmentType: 'assignment', scope: 'previous_result' }]), // fetched LATER, but wider
        reply('4 of these students are failing.'),
      ],
      'How many of these are failing?',
      prior,
    );
    assert.equal(out.results.length, 1);
    assert.equal(out.results[0].total, 4);
  });

  it('7. the same student never appears in two cards of one response', async () => {
    const { out } = await ask(
      [
        call(['find_students_by_grade', { threshold: 60, comparison: 'below' }], ['find_students_by_assessment_status', { status: 'pending', assessmentType: 'assignment' }], ['find_students_by_assessment_status', { status: 'missing' }]),
        reply('The results are in the card.'),
      ],
      'Who is failing, has pending assignments or missing work?',
    );
    const ids = out.results.flatMap((c) => c.students.map((s) => s.id));
    assert.equal(new Set(ids).size, ids.length);
  });

  it('7. disjoint lists a person explicitly compares are all kept', async () => {
    const { out } = await ask(
      [call(['find_students_by_grade', { threshold: 60, comparison: 'below' }], ['find_students_by_grade', { threshold: 90, comparison: 'above' }]), reply('Both groups are shown.')],
      'Compare below 60 and above 90',
    );
    assert.equal(out.results.length, 2);
  });

  it('7. a class summary is shown only when asked for (or when it is the only thing)', async () => {
    const asked = await ask([call(['get_class_summary', {}], ['find_students_by_grade', { threshold: 60, comparison: 'below' }]), reply('Summary and at-risk students are shown.')], 'Give me a class summary and who is failing');
    assert.deepEqual(asked.out.results.map((c) => c.kind).sort(), ['stats', 'students']);
    const unasked = await ask([call(['get_class_summary', {}], ['find_students_by_grade', { threshold: 60, comparison: 'below' }]), reply('Ten students are failing.')], 'Who is failing?');
    assert.deepEqual(unasked.out.results.map((c) => c.kind), ['students']);
    const only = await ask([call(['get_class_summary', {}]), reply('The average is in the card.')], 'What is the class average?');
    assert.deepEqual(only.out.results.map((c) => c.kind), ['stats']);
  });

  it('7. a student detail card replaces list/lookup cards, and the same student is not repeated', async () => {
    const target = failingPendingIds[0];
    const { out } = await ask(
      [
        call(['find_students_by_grade', { threshold: 60, comparison: 'below' }], ['find_student_by_name', { name: graded.get(target).name }], ['get_student_details', { studentId: target }]),
        reply(`${graded.get(target).name} is shown below.`),
      ],
      `Tell me about ${graded.get(target).name}`,
    );
    assert.equal(out.results.length, 1);
    assert.equal(out.results[0].title, 'Student details');
  });
});

describe('counts: total, returned and Gradebook agree', () => {
  it('8. 21 match, 10 returned: card.total is 21, rows are 10, the tool tells the model both, the button says 21', async () => {
    const { out } = await pendingTurn();
    assert.equal(out.results[0].total, 21);
    assert.equal(out.results[0].students.length, 10);
    assert.equal(out.action.matchCount, 21);
    assert.equal(out.action.summary, '21 students match');
    const tool = executeTool('find_students_by_assessment_status', { status: 'pending', assessmentType: 'assignment' });
    assert.equal(tool.data.total, 21);
    assert.equal(tool.data.returned, 10);
    assert.equal(tool.data.truncated, true);
    assert.equal(tool.data.displayNote, '21 students match; the card shows the first 10.');
  });

  it('8. a result that fits entirely is not described as truncated', () => {
    const tool = executeTool('find_students_by_grade', { threshold: 60, comparison: 'below', limit: 25 });
    assert.equal(tool.data.truncated, false);
    assert.equal(tool.data.displayNote, '10 students match.');
    assert.equal(tool.card.students.length, tool.card.total);
  });
});

describe('Gradebook action matches the answer', () => {
  it('9. pending assignments -> the exact Gradebook filter (status + assessment type), 21 students', async () => {
    const { out } = await pendingTurn();
    assert.deepEqual(out.action.payload, { filter: 'work_status', status: 'pending', assessmentId: null, assessmentType: 'assignment' });
    assert.equal(out.action.matchCount, listStudents({ status: 'pending', assessmentType: 'assignment', limit: 1 }).pagination.total);
    assert.equal(sanitizeAction(out.action), out.action);
  });

  it('9. failing among pending -> the Gradebook filter keeps the pending-assignment scope AND adds below 60% (4, not 10)', async () => {
    const prior = [await pendingTurn()];
    const { out } = await ask(
      [
        call(['find_students_by_grade', { threshold: 60, comparison: 'below', scope: 'previous_result' }], ['propose_app_action', { actionType: 'filter_gradebook', fromLastResult: true }]),
        reply('4 of those 21 students are failing. You can open them in the Gradebook.'),
      ],
      'Which of them are failing? Show them in the Gradebook.',
      prior,
    );
    assert.deepEqual(out.action.payload, { filter: 'work_status', status: 'pending', assessmentId: null, assessmentType: 'assignment', belowGrade: 60 });
    assert.equal(out.action.matchCount, out.results[0].total);
    const gradebook = listStudents({ status: 'pending', assessmentType: 'assignment', belowGrade: 60, limit: 20 });
    assert.equal(gradebook.pagination.total, 4);
    assert.deepEqual(sorted(gradebook.data.map((s) => s.id)), sorted(out.results[0].students.map((s) => s.id)));
  });

  it('9. a stale or mismatching button (10 class-wide) is rebuilt to match the 4 shown', async () => {
    const prior = [await pendingTurn()];
    const { out } = await ask(
      [
        call(['find_students_by_grade', { threshold: 60, comparison: 'below', scope: 'previous_result' }], ['propose_app_action', { actionType: 'filter_gradebook', filter: 'below_60' }]),
        reply('4 of those students are failing.'),
      ],
      'Which of them are failing? Show them in the Gradebook.',
      prior,
    );
    assert.equal(out.results[0].total, 4);
    assert.equal(out.action.matchCount, 4);
    assert.equal(out.action.payload.belowGrade, 60);
    assert.equal(out.action.payload.status, 'pending');
  });

  it('9. a result the Gradebook cannot express exactly gets NO button (never a different count)', async () => {
    // Pick an assessment where "missing within the 21" differs from "missing class-wide", so a class-wide
    // button would visibly show another number than the card.
    const missingIn = (assessmentId, ids) => rawStudents.filter((s) => ids.includes(s.id) && s.results.find((r) => r.assessmentId === assessmentId).status === 'missing').length;
    const allIds = rawStudents.map((s) => s.id);
    const assessmentId = ['quiz-1', 'quiz-2', 'quiz-3', 'quiz-4', 'quiz-5', 'assignment-1', 'assignment-2', 'assignment-3', 'midterm'].find(
      (id) => missingIn(id, pendingAssignmentIds) !== missingIn(id, allIds),
    );
    assert.ok(assessmentId, 'seed data should have such an assessment');

    const prior = [await pendingTurn()];
    const { out } = await ask(
      [
        call(['find_students_by_assessment_status', { status: 'missing', assessment: assessmentId, scope: 'previous_result' }], ['propose_app_action', { actionType: 'filter_gradebook', fromLastResult: true }]),
        call(['propose_app_action', { actionType: 'filter_gradebook', filter: 'missing', assessmentId }]),
        reply('Those are in the card.'),
      ],
      'Which of these are missing another assessment? Show them in the Gradebook.',
      prior,
    );
    // pending + missing cannot be one Gradebook filter, and the explicit class-wide button would show another count
    assert.equal(out.results[0].total, missingIn(assessmentId, pendingAssignmentIds));
    assert.equal(out.action, null);
  });

  it('9. the plain filters keep their original payloads (no extra keys)', () => {
    const quiz = executeTool('propose_app_action', { actionType: 'filter_gradebook', filter: 'missing', assessmentId: 'quiz-5' });
    assert.deepEqual(quiz.action.payload, { filter: 'work_status', status: 'missing', assessmentId: 'quiz-5' });
    const below = executeTool('propose_app_action', { actionType: 'filter_gradebook', filter: 'below_60' });
    assert.deepEqual(below.action.payload, { filter: 'below_60' });
    const bad = executeTool('propose_app_action', { actionType: 'filter_gradebook', filter: 'missing', assessmentId: 'quiz-5', assessmentType: 'assignment' });
    assert.equal(bad.ok, false);
  });

  it('9. sanitizeAction accepts the new fields only when valid', () => {
    const base = { type: 'FILTER_GRADEBOOK', payload: { filter: 'work_status', status: 'pending', assessmentId: null } };
    assert.ok(sanitizeAction({ ...base, payload: { ...base.payload, assessmentType: 'assignment', belowGrade: 60 } }));
    for (const extra of [{ assessmentType: 'exam' }, { belowGrade: 101 }, { belowGrade: '60' }]) {
      assert.equal(sanitizeAction({ ...base, payload: { ...base.payload, ...extra } }), null, JSON.stringify(extra));
    }
  });
});

describe('GET /api/students supports the same filter the assistant uses (assessmentType)', () => {
  let server;
  let base;
  before(async () => {
    const app = createApp({ logRequests: false, failureRate: 0, studentDetailDelayMs: 0, studentDetailJitterMs: 0 });
    server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => new Promise((resolve) => server.close(resolve)));
  const get = async (path) => {
    const res = await fetch(base + path);
    return { status: res.status, body: await res.json() };
  };

  it('9. status=pending&assessmentType=assignment -> the same 21 students; adding belowGrade=60 -> the same 4', async () => {
    const all = await get('/api/students?status=pending&assessmentType=assignment&limit=20');
    assert.equal(all.body.pagination.total, 21);
    assert.equal(all.body.filters.assessmentType, 'assignment');
    const failing = await get('/api/students?status=pending&assessmentType=assignment&belowGrade=60');
    assert.equal(failing.body.pagination.total, 4);
    assert.deepEqual(sorted(failing.body.data.map((s) => s.id)), sorted(failingPendingIds));
  });

  it('rejects assessmentType without status, or with an unknown type', async () => {
    assert.equal((await get('/api/students?assessmentType=assignment')).status, 400);
    assert.equal((await get('/api/students?status=pending&assessmentType=exam')).status, 400);
  });

  it('existing filters are unchanged (no assessmentType -> same totals as before)', async () => {
    assert.equal((await get('/api/students?status=pending')).body.pagination.total, listStudents({ status: 'pending' }).pagination.total);
    assert.equal((await get('/api/students?belowGrade=60')).body.pagination.total, failingClassIds.length);
  });
});

describe('full round trip over HTTP (context survives JSON and the controller)', () => {
  let server;
  let base;
  let script;
  before(async () => {
    const client = { generate: async () => script.shift() };
    const app = createApp({ logRequests: false, failureRate: 1, assistantService: createAssistantService({ client }), assistantRateLimitPerMinute: 1000 });
    server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => new Promise((resolve) => server.close(resolve)));
  const post = async (body) => {
    const res = await fetch(`${base}/api/assistant/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return (await res.json()).data;
  };

  it('pending assignments, then "how many of these are failing?" over the real endpoint', async () => {
    script = [call(['find_students_by_assessment_status', { status: 'pending', assessmentType: 'assignment' }]), reply('21 students have pending assignments. Here are the first 10.')];
    const first = await post({ message: 'Who has pending assignments?', history: [] });
    assert.equal(first.results[0].total, 21);

    script = [call(['find_students_by_grade', { threshold: 60, comparison: 'below' }]), reply('4 of these students are failing.')];
    const second = await post({
      message: 'How many of these are failing?',
      history: [
        { role: 'user', text: 'Who has pending assignments?' },
        { role: 'assistant', text: first.reply, context: first.context },
      ],
    });
    assert.equal(second.results[0].total, 4);
    assert.deepEqual(sorted(second.results[0].students.map((s) => s.id)), sorted(failingPendingIds));
  });
});
