import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assessments } from '../src/data/course.js';
import { students as rawStudents } from '../src/data/students.js';
import { buildFallbackReply, createAssistantService, parseChatRequest } from '../src/services/assistant/assistant.service.js';
import { createGeminiClient } from '../src/services/assistant/gemini.js';
import { SYSTEM_PROMPT } from '../src/services/assistant/prompt.js';
import { TOOL_DECLARATIONS, executeTool } from '../src/services/assistant/tools.js';
import { getAllGradedStudents } from '../src/services/student.service.js';

// Regression tests for Ask Class reliability. Gemini is a deterministic SCRIPT here: no network, no API key.
// Expected values are computed from the raw seed data with an independent formula, never from the code under test.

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
      requests.push(structuredClone({ contents: request.contents, tools: request.tools, disableToolCalling: Boolean(request.disableToolCalling) }));
      const next = script.shift();
      if (!next) throw new Error('script exhausted');
      if (next instanceof Error) throw next;
      return next;
    },
  };
}

// One question exactly as the controller handles it. `prior` = [{ question, out }]; each answer's context is echoed back like the app does.
async function ask(script, message, prior = [], options = {}) {
  const client = fakeClient(script);
  const history = prior.flatMap(({ question, out }) => [
    { role: 'user', text: question },
    { role: 'assistant', text: out.reply, ...(out.context ? { context: JSON.parse(JSON.stringify(out.context)) } : {}) },
  ]);
  const out = await createAssistantService({ client, ...options }).chat(parseChatRequest({ message, history }));
  return { out, client, question: message };
}
const toolResponses = (client, requestIndex) => client.requests[requestIndex].contents.at(-1).parts.map((p) => p.functionResponse);

// ---- independent expectations from the raw seed data ------------------------------------------------
const assessmentById = new Map(assessments.map((a) => [a.id, a]));
const nameOf = new Map(rawStudents.map((s) => [s.id, s.name]));
function countedPercent(raw) {
  const max = assessmentById.get(raw.assessmentId).maxScore;
  if (raw.status === 'graded') return (raw.score / max) * 100;
  if (raw.status === 'late') return (raw.score / max) * 100 * (1 - Math.min(raw.daysLate * 10, 50) / 100);
  return null; // missing: not submitted; pending: not graded -> no score
}
function expectedRanking(assessmentId, order) {
  const rows = rawStudents
    .map((s) => ({ id: s.id, raw: s.results.find((r) => r.assessmentId === assessmentId) }))
    .map((e) => ({ ...e, pct: countedPercent(e.raw) }))
    .filter((e) => e.pct !== null)
    .map((e) => ({ ...e, pct: Math.round(e.pct * 100) / 100 }));
  const levels = [...new Set(rows.map((r) => r.pct))].sort((a, b) => (order === 'highest' ? b - a : a - b));
  return { rows, levels, atLevel: (n) => rows.filter((r) => r.pct === levels[n - 1]).map((r) => r.id).sort((a, b) => a - b) };
}
const rawIdsWith = (assessmentId, status) => rawStudents.filter((s) => s.results.find((r) => r.assessmentId === assessmentId).status === status).map((s) => s.id).sort((a, b) => a - b);
const sortedIds = (rows) => rows.map((r) => r.studentId ?? r.id).sort((a, b) => a - b);

// Every assessment has exactly one lowest scorer, which makes the follow-up chain unambiguous.
const LOWEST_QUIZ = 'quiz-2';
const lowestOne = expectedRanking(LOWEST_QUIZ, 'lowest').atLevel(1);
const secondLowest = expectedRanking(LOWEST_QUIZ, 'lowest').atLevel(2);

describe('rank_students_by_assessment_score (highest / lowest scores)', () => {
  it('highest in Quiz 1: every tied top scorer, with the score as x/10, from the real graded results', () => {
    const exp = expectedRanking('quiz-1', 'highest');
    const { data, card, meta } = executeTool('rank_students_by_assessment_score', { assessment: 'Quiz 1' });
    assert.ok(exp.atLevel(1).length > 1, 'seed data has several 10/10 scores on Quiz 1');
    assert.deepEqual(sortedIds(data.students), exp.atLevel(1));
    assert.equal(data.tie, true);
    assert.ok(data.students.every((s) => s.scoreText === '10/10' && s.rank === 1));
    assert.match(data.suggestedAnswer, /tied for the highest score in Quiz 1 with 10\/10/);
    assert.equal(card.total, exp.atLevel(1).length);
    assert.equal(meta.showCard, true, 'a tie is a list: the card is useful');
  });

  it('lowest in a quiz: the single lowest scorer; no card for a one-student factual answer', () => {
    const { data, card, meta } = executeTool('rank_students_by_assessment_score', { assessment: LOWEST_QUIZ, order: 'lowest' });
    assert.deepEqual(sortedIds(data.students), lowestOne);
    assert.equal(data.tie, false);
    assert.equal(data.students[0].name, nameOf.get(lowestOne[0]));
    assert.match(data.suggestedAnswer, new RegExp(`^${nameOf.get(lowestOne[0])} had the lowest score in Quiz 2`));
    assert.equal(meta.showCard, false);
    assert.equal(card.total, 1);
    assert.deepEqual(meta.studentIds, lowestOne, 'still remembered for follow-ups');
  });

  it('applies the grading rules: late penalty counts, missing and pending are never ranked', () => {
    for (const id of ['quiz-1', 'quiz-2', 'quiz-5', 'assignment-1']) {
      const exp = expectedRanking(id, 'lowest');
      const { data } = executeTool('rank_students_by_assessment_score', { assessment: id, order: 'lowest', limit: 25 });
      assert.equal(data.scoredCount, exp.rows.length, id);
      assert.deepEqual(data.notScored, { missing: rawIdsWith(id, 'missing').length, pending: rawIdsWith(id, 'pending').length }, id);
      const rankedIds = new Set(sortedIds(data.students));
      for (const missingId of [...rawIdsWith(id, 'missing'), ...rawIdsWith(id, 'pending')]) assert.ok(!rankedIds.has(missingId), `${id}: not-scored work must not be ranked`);
      assert.deepEqual(data.students.slice(0, 1).map((s) => s.percentage), [exp.levels[0]]);
    }
    // Mia Garcia: 6/10 on Quiz 1 but late -> 30% counts, which is lower than Leila Johnson's on-time 5/10 (50%).
    const { data } = executeTool('rank_students_by_assessment_score', { assessment: 'quiz-1', order: 'lowest' });
    assert.equal(data.students[0].name, 'Mia Garcia');
    assert.equal(data.students[0].status, 'late');
    assert.match(data.students[0].scoreText, /6\/10, late \(30% after the 50% penalty\)/);
  });

  it('the top percentage equals the existing assessment summary (same grading, not a second calculation)', () => {
    for (const a of assessments) {
      const top = executeTool('rank_students_by_assessment_score', { assessment: a.id }).data.students[0].percentage;
      assert.equal(top, executeTool('get_assessment_summary', { assessment: a.id }).data.scoreStatistics.highestPercentage, a.id);
    }
  });

  it('second-highest / nth-lowest by rank, and top-N by limit without splitting a tie', () => {
    const second = executeTool('rank_students_by_assessment_score', { assessment: LOWEST_QUIZ, order: 'lowest', rank: 2 });
    assert.deepEqual(sortedIds(second.data.students), secondLowest);
    assert.match(second.data.suggestedAnswer, /second-lowest/);
    const exp = expectedRanking('quiz-1', 'highest');
    const top3 = executeTool('rank_students_by_assessment_score', { assessment: 'quiz-1', limit: 3 });
    assert.equal(top3.data.total, exp.atLevel(1).length, 'a tie at the cut-off is kept whole');
  });

  it('is never auto-scoped to the previous result ("the second-highest scorer" is a whole-class question)', () => {
    const previous = { studentIds: [lowestOne[0]], total: 1, title: 'x', filter: null };
    const ctx = { previous, referring: true, named: new Set(), resolved: new Set(), last: null };
    const out = executeTool('rank_students_by_assessment_score', { assessment: LOWEST_QUIZ, order: 'lowest', rank: 2 }, ctx);
    assert.equal(out.ok, true);
    assert.equal(out.data.scope, 'all');
    assert.deepEqual(sortedIds(out.data.students), secondLowest);
  });

  it('rejects bad input with an error the model can act on', () => {
    for (const args of [{}, { assessment: 'quiz-42' }, { assessment: 'quiz-1', order: 'best' }, { assessment: 'quiz-1', rank: 0 }, { assessment: 'quiz-1', rank: 2, limit: 3 }, { assessment: 'quiz-1', rank: 11 }]) {
      const out = executeTool('rank_students_by_assessment_score', args);
      assert.equal(out.ok, false, JSON.stringify(args));
      assert.equal(out.error.code, 'INVALID_ARGUMENT');
    }
  });

  it('tool descriptions steer away from the wrong tools', () => {
    const byName = Object.fromEntries(TOOL_DECLARATIONS.map((d) => [d.name, d.description]));
    assert.ok(byName.rank_students_by_assessment_score);
    assert.match(byName.get_assessment_summary, /NO student names/);
    assert.match(byName.find_students_by_grade, /OVERALL COURSE GRADE/i);
    assert.match(byName.get_student_details, /never call it for many/i);
    assert.match(SYSTEM_PROMPT, /rank_students_by_assessment_score/);
  });
});

describe('simple questions use the smallest number of tools', () => {
  it('"Who scored the highest in Quiz 1?" -> one tool call, one answer, nothing unrelated', async () => {
    const { out, client } = await ask(
      [call(['rank_students_by_assessment_score', { assessment: 'quiz-1' }]), reply('Nine students tied for the highest score in Quiz 1 with 10/10, including Diya Gupta, Leila Hassan and Mateo Rossi.')],
      'Who scored the highest in Quiz 1?',
    );
    assert.equal(client.requests.length, 2, 'one tool round + the answer');
    assert.equal(toolResponses(client, 1).length, 1);
    assert.equal(out.action, null);
    assert.equal(out.results.length, 1);
    assert.equal(out.results[0].title, 'Highest score: Quiz 1');
    assert.equal(out.results[0].total, expectedRanking('quiz-1', 'highest').atLevel(1).length);
  });

  it('a single lowest scorer is answered in text with no student card, but is remembered as context', async () => {
    const lowest = nameOf.get(lowestOne[0]);
    const { out } = await ask([call(['rank_students_by_assessment_score', { assessment: 'Quiz 2', order: 'lowest' }]), reply(`${lowest} scored the lowest in Quiz 2.`)], 'Who scored lowest in Quiz 2?');
    assert.equal(out.results.length, 0, 'no redundant card for a single factual answer');
    assert.deepEqual(out.context.studentIds, lowestOne);
    assert.equal(out.action, null);
  });

  it('who missed Quiz 5 -> the assessment-specific missing filter, exactly the raw missing students', async () => {
    const { out, client } = await ask([call(['find_students_by_assessment_status', { status: 'missing', assessment: 'Quiz 5' }]), reply('2 students missed Quiz 5.')], 'Who missed Quiz 5?');
    assert.equal(client.requests.length, 2);
    assert.deepEqual(sortedIds(out.results[0].students), rawIdsWith('quiz-5', 'missing'));
    assert.equal(out.results[0].total, rawIdsWith('quiz-5', 'missing').length);
  });

  it('who has a grade below 60% and how many are failing -> the current-grade filter, count from its total', async () => {
    const failing = getAllGradedStudents().filter((s) => s.currentGrade !== null && s.currentGrade < 60).length;
    const { out, client } = await ask([call(['find_students_by_grade', { threshold: 60, comparison: 'below', limit: 1 }]), reply(`${failing} students are failing.`)], 'How many students are failing?');
    assert.equal(client.requests.length, 2);
    assert.equal(toolResponses(client, 1)[0].response.result.total, failing);
    assert.equal(out.results[0].total, failing);
  });

  it('who has pending assignments -> the pending + assignment-type filter', async () => {
    const expected = rawStudents.filter((s) => s.results.some((r) => r.assessmentId.startsWith('assignment') && r.status === 'pending')).length;
    const { out, client } = await ask([call(['find_students_by_assessment_status', { status: 'pending', assessmentType: 'assignment' }]), reply(`${expected} students have pending assignments.`)], 'Who has pending assignments?');
    assert.equal(client.requests.length, 2);
    assert.equal(out.results[0].total, expected);
    assert.equal(out.action, null, 'no navigation button unless asked');
  });

  it('show me <student> details -> find the student, then details (two steps, one detail card)', async () => {
    const target = rawStudents[0];
    const { out, client } = await ask(
      [call(['find_student_by_name', { name: target.name }]), call(['get_student_details', { studentId: target.id }]), reply(`Here are the details for ${target.name}.`)],
      `Show me ${target.name}'s details`,
    );
    assert.equal(client.requests.length, 3);
    assert.equal(out.results.length, 1);
    assert.equal(out.results[0].title, 'Student details');
  });
});

describe('the exact failure from the server logs', () => {
  const badModel = () => [
    call(['get_assessment_summary', { assessment: 'quiz-1' }]),
    call(['find_students_by_grade', { threshold: 90, comparison: 'above' }]),
    call(['find_students_by_grade', { comparison: 'above', threshold: 90 }]),
    call(['get_student_details', { studentId: 1 }], ['get_student_details', { studentId: 2 }], ['get_student_details', { studentId: 3 }], ['get_student_details', { studentId: 4 }]),
    call(['find_students_by_grade', { threshold: 80, comparison: 'above' }]),
    call(['get_student_details', { studentId: 5 }]),
    reply('Mei Shah scored the highest in Quiz 1 with 10/10.'), // invented
  ];

  it('no longer ends in a 502: the loop is capped and a grounded answer is returned', async () => {
    const client = fakeClient(badModel());
    const out = await createAssistantService({ client }).chat(parseChatRequest({ message: 'Who scored the highest in Quiz 1?' }));
    assert.ok(out.reply.length > 0);
    assert.equal(out.refused, false);
    assert.ok(client.requests.length <= 6, `bounded number of Gemini requests (${client.requests.length})`);
  });

  it('never runs get_student_details for many students (3 per question, then a clear redirect)', async () => {
    const calls = [1, 2, 3, 4].map((studentId) => ['get_student_details', { studentId }]);
    const { client } = await ask([call(...calls), reply('Done.')], 'Compare everyone');
    const responses = toolResponses(client, 1);
    assert.equal(responses.length, 4, 'every call still gets its response');
    assert.ok(responses.slice(0, 3).every((r) => r.response.result));
    assert.equal(responses[3].response.error.code, 'TOOL_LIMIT');
    assert.match(responses[3].response.error.message, /rank_students_by_assessment_score/);
  });
});

describe('tool loop: duplicates, ordering and exhaustion', () => {
  it('equivalent arguments count as the same call ("Quiz 1" = "quiz-1", key order, case, defaults)', async () => {
    const { out, client } = await ask(
      [
        call(
          ['rank_students_by_assessment_score', { assessment: 'Quiz 1', order: 'highest' }],
          ['rank_students_by_assessment_score', { order: 'HIGHEST', assessment: 'quiz-1', scope: 'all' }],
          ['rank_students_by_assessment_score', { assessment: ' quiz1 ' }],
        ),
        reply('Several students tied on 10/10.'),
      ],
      'Who scored highest in Quiz 1?',
    );
    const responses = toolResponses(client, 1);
    assert.equal(responses.length, 3);
    assert.equal(responses[0].response.duplicateCall, undefined);
    assert.equal(responses[1].response.duplicateCall, true);
    assert.equal(responses[2].response.duplicateCall, true);
    assert.deepEqual(responses[1].response.result, responses[0].response.result, 'useful results are handed back, not discarded');
    assert.equal(out.results.length, 1, 'one card, not three');
  });

  it('a different limit is a different call and is executed', async () => {
    const { client } = await ask(
      [call(['find_students_by_grade', { threshold: 60, comparison: 'below', limit: 3 }], ['find_students_by_grade', { threshold: 60, comparison: 'below', limit: 5 }]), reply('ok')],
      'Who is below 60?',
    );
    assert.ok(toolResponses(client, 1).every((r) => r.response.result && !r.response.duplicateCall));
  });

  it('a step with ONLY repeated calls makes the next request the final, tools-off one', async () => {
    const same = () => call(['find_students_by_assessment_status', { status: 'missing', assessment: 'quiz-5' }]);
    const { out, client } = await ask([same(), same(), reply('2 students missed Quiz 5.')], 'Who missed Quiz 5?');
    assert.equal(client.requests.length, 3);
    assert.equal(client.requests[1].disableToolCalling, false);
    assert.equal(client.requests[2].disableToolCalling, true, 'model is repeating itself: stop offering tools');
    assert.equal(out.reply, '2 students missed Quiz 5.');
    const nudge = client.requests[2].contents.at(-1).parts.at(-1);
    assert.match(nudge.text, /No more lookups/i, 'the final request explicitly asks for text');
  });

  it('answers every function call, in order, with matching ids/names, even for unknown tools and extras', async () => {
    const requested = [
      ['rank_students_by_assessment_score', { assessment: 'quiz-1' }],
      ['find_students_by_assessment_status', { status: 'missing', assessment: 'quiz-5' }],
      ['no_such_tool', {}],
      ['find_students_by_grade', { threshold: 60, comparison: 'below' }],
      ['get_class_summary', {}], // 5th call: over the per-step cap
    ];
    const { client } = await ask([call(...requested), reply('Done.')], 'Several things');
    const modelTurn = client.requests[1].contents.at(-2);
    const userTurn = client.requests[1].contents.at(-1);
    assert.equal(modelTurn.role, 'model');
    assert.equal(userTurn.role, 'user');
    assert.equal(userTurn.parts.length, requested.length);
    userTurn.parts.forEach((part, i) => assert.equal(part.functionResponse.name, requested[i][0]));
    assert.equal(userTurn.parts[2].functionResponse.response.error.code, 'UNKNOWN_TOOL');
    assert.equal(userTurn.parts[4].functionResponse.response.error.code, 'TOO_MANY_CALLS');
    const roles = client.requests[1].contents.map((c) => c.role);
    roles.forEach((role, i) => i && assert.notEqual(role, roles[i - 1], 'roles alternate'));
  });

  it('a compound question is answered with parallel calls in one step', async () => {
    const { out, client } = await ask(
      [call(['rank_students_by_assessment_score', { assessment: 'quiz-2', order: 'lowest' }], ['find_students_by_assessment_status', { status: 'missing', assessment: 'quiz-5' }]), reply('Answered both.')],
      'Who scored lowest in Quiz 2 and who missed Quiz 5?',
    );
    assert.equal(client.requests.length, 2);
    assert.equal(toolResponses(client, 1).length, 2);
    assert.equal(out.results.length, 1, 'the one-student ranking has no card; the missing list does');
  });

  it('the total tool budget is capped even when every step brings new calls', async () => {
    let n = 0;
    const fresh = () => call(...Array.from({ length: 4 }, () => ['find_students_by_grade', { threshold: (n += 1), comparison: 'above' }]));
    const client = fakeClient([fresh(), fresh(), reply('Final answer.')]);
    const out = await createAssistantService({ client, maxToolRounds: 10 }).chat({ message: 'many', history: [] });
    assert.equal(out.reply, 'Final answer.');
    assert.equal(client.requests.length, 3, '8 executions used up after two steps -> the third request is the final one');
    assert.equal(client.requests[2].disableToolCalling, true);
    assert.equal(toolResponses(client, 1).length, 4);
  });

  it('maximum tool rounds: a model that always asks for tools gets a graceful 200, with what was found', async () => {
    let n = 0;
    const client = fakeClient(Array.from({ length: 30 }, () => call(['rank_students_by_assessment_score', { assessment: 'quiz-2', order: 'lowest', rank: ((n += 1) % 5) + 1 }])));
    const out = await createAssistantService({ client, maxToolRounds: 2 }).chat({ message: 'Who scored lowest in Quiz 2?', history: [] });
    assert.equal(out.refused, false);
    assert.match(out.reply, /Quiz 2/);
    assert.ok(client.requests.length <= 4);
  });
});

describe('Gemini returns function calls when text is expected', () => {
  it('final request ignores tools -> the calls are NOT run; a tool-less request with the results produces the answer', async () => {
    const lowest = nameOf.get(lowestOne[0]);
    const script = [
      call(['rank_students_by_assessment_score', { assessment: 'quiz-2', order: 'lowest' }]),
      call(['get_student_details', { studentId: lowestOne[0] }]), // ignores "no tools" on the final request
      reply(`${lowest} scored the lowest in Quiz 2.`), // tool-less synthesis request
    ];
    const client = fakeClient(script);
    const out = await createAssistantService({ client, maxToolRounds: 1 }).chat(parseChatRequest({ message: 'Who scored lowest in Quiz 2?' }));
    assert.equal(out.reply, `${lowest} scored the lowest in Quiz 2.`);
    assert.equal(client.requests.length, 3);
    assert.equal(client.requests[1].disableToolCalling, true);
    assert.equal(client.requests[2].tools.length, 0);
    assert.equal(client.requests[2].contents.length, 1, 'plain-text digest, no function-call history');
    const digest = client.requests[2].contents[0].parts[0].text;
    assert.ok(digest.includes(lowest));
    assert.ok(!digest.includes('functionCall'));
    assert.equal(out.results.length, 0, 'the ignored call was never executed (no detail card)');
  });

  it('synthesis also fails -> a reply is built from the results themselves (no invention, no 502)', async () => {
    const lowest = nameOf.get(lowestOne[0]);
    const client = fakeClient([
      call(['rank_students_by_assessment_score', { assessment: 'quiz-2', order: 'lowest' }]),
      call(['get_class_summary', {}]),
      call(['get_class_summary', {}]),
      call(['get_class_summary', {}]),
    ]);
    const out = await createAssistantService({ client, maxToolRounds: 1 }).chat({ message: 'Who scored lowest in Quiz 2?', history: [] });
    assert.match(out.reply, new RegExp(`${lowest} had the lowest score in Quiz 2`));
    assert.deepEqual(out.context.studentIds, lowestOne);
    assert.equal(out.refused, false);
  });

  it('a hallucinated name in the synthesized text is rejected; the fallback uses real data', async () => {
    const lowest = nameOf.get(lowestOne[0]);
    const invented = rawStudents.find((s) => s.id !== lowestOne[0]).name;
    const client = fakeClient([
      call(['rank_students_by_assessment_score', { assessment: 'quiz-2', order: 'lowest' }]),
      call(['get_class_summary', {}]),
      reply(`${invented} scored the lowest.`), // function-less but ungrounded
    ]);
    const out = await createAssistantService({ client, maxToolRounds: 1 }).chat({ message: 'Who scored lowest in Quiz 2?', history: [] });
    assert.ok(!out.reply.includes(invented));
    assert.ok(out.reply.includes(lowest));
  });

  it('no tools ran at all -> an informative message, not an error', async () => {
    const client = fakeClient([call(['no_such_tool', {}]), call(['no_such_tool', {}]), call(['no_such_tool', {}])]);
    const out = await createAssistantService({ client, maxToolRounds: 1 }).chat({ message: 'hmm', history: [] });
    assert.match(out.reply, /more specifically/i);
    assert.deepEqual(out.results, []);
    assert.equal(buildFallbackReply([]), out.reply);
  });

  it('the Gemini adapter sends mode NONE with tools on the final request, and no toolConfig without tools', async () => {
    const captured = [];
    const client = createGeminiClient({
      apiKey: 'TEST_ONLY_KEY',
      model: 'gemini-2.5-flash',
      timeoutMs: 5000,
      fetch: async (url, init) => {
        captured.push(JSON.parse(init.body));
        return new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: 'ok' }] } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      },
    });
    const contents = [{ role: 'user', parts: [{ text: 'hi' }] }];
    await client.generate({ contents, tools: TOOL_DECLARATIONS });
    await client.generate({ contents, tools: TOOL_DECLARATIONS, disableToolCalling: true });
    await client.generate({ contents, tools: [], disableToolCalling: true });
    assert.equal(captured[0].toolConfig, undefined);
    assert.equal(captured[1].toolConfig.functionCallingConfig.mode, 'NONE');
    assert.ok(captured[1].tools, 'tools stay declared so earlier function calls in the history remain valid');
    assert.equal(captured[2].tools, undefined);
    assert.equal(captured[2].toolConfig, undefined);
  });
});

describe('app actions only when requested', () => {
  const propose = ['propose_app_action', { actionType: 'filter_gradebook', fromLastResult: true }];

  it('a plain question never produces a button, even if the model proposes one', async () => {
    const { out, client } = await ask([call(['find_students_by_assessment_status', { status: 'missing', assessment: 'quiz-5' }], propose), reply('2 students missed Quiz 5.')], 'Who missed Quiz 5?');
    assert.equal(out.action, null);
    assert.equal(toolResponses(client, 1)[1].response.error.code, 'NOT_REQUESTED');
  });

  it('"show them in the Gradebook" does produce the exact filter button', async () => {
    const { out } = await ask([call(['find_students_by_assessment_status', { status: 'missing', assessment: 'quiz-5' }], propose), reply('2 students missed Quiz 5. Use the button to see them.')], 'Who missed Quiz 5? Show them in the Gradebook');
    assert.equal(out.action.type, 'FILTER_GRADEBOOK');
    assert.equal(out.action.payload.assessmentId, 'quiz-5');
    assert.equal(out.action.matchCount, rawIdsWith('quiz-5', 'missing').length);
  });

  it('"show me their details" is a lookup, not navigation', async () => {
    const first = await ask([call(['rank_students_by_assessment_score', { assessment: LOWEST_QUIZ, order: 'lowest' }]), reply(`${nameOf.get(lowestOne[0])} scored the lowest.`)], 'Who scored lowest in Quiz 2?');
    const { out, client } = await ask(
      [call(['get_previous_result_details', {}], ['propose_app_action', { actionType: 'open_student', studentId: lowestOne[0] }]), reply('Here are their details.')],
      'Show me their details',
      [first],
    );
    assert.equal(out.action, null);
    assert.equal(toolResponses(client, 1)[1].response.error.code, 'NOT_REQUESTED');
    assert.equal(out.results[0].title, 'Student details');
  });
});

describe('follow-ups and history', () => {
  it('lowest in Quiz 2 -> their score -> their details -> second-lowest -> open their profile', async () => {
    const lowestName = nameOf.get(lowestOne[0]);
    const secondName = nameOf.get(secondLowest[0]);
    assert.equal(secondLowest.length, 1, 'seed data: a single second-lowest scorer');

    // 1. A single factual answer
    const t1 = await ask([call(['rank_students_by_assessment_score', { assessment: LOWEST_QUIZ, order: 'lowest' }]), reply(`${lowestName} scored the lowest in Quiz 2.`)], 'Who scored lowest in Quiz 2?');
    assert.deepEqual(t1.out.context.studentIds, lowestOne);
    assert.equal(t1.client.requests.length, 2);

    // 2. "What was their score?" -> resolved from the previous result: exactly one lookup, scoped to that student
    const t2 = await ask([call(['get_previous_result_details', {}]), reply(`${lowestName} scored it.`)], 'What was their score?', [t1]);
    assert.equal(t2.client.requests.length, 2);
    const detail = toolResponses(t2.client, 1)[0].response.result;
    assert.equal(detail.studentId, lowestOne[0]);
    const raw = rawStudents.find((s) => s.id === lowestOne[0]).results.find((r) => r.assessmentId === LOWEST_QUIZ);
    assert.equal(detail.assessments.find((a) => a.assessmentId === LOWEST_QUIZ).score, raw.score);

    // 3. "Show me their details"
    const t3 = await ask([call(['get_previous_result_details', {}]), reply('Here are their details.')], 'Show me their details', [t1, t2]);
    assert.equal(t3.out.results.length, 1);
    assert.equal(t3.out.results[0].students[0].id, lowestOne[0]);

    // 4. "What about the second-lowest scorer?" -> a new ranking (rank 2), not limited to the previous student
    const t4 = await ask(
      [call(['rank_students_by_assessment_score', { assessment: LOWEST_QUIZ, order: 'lowest', rank: 2 }]), reply(`${secondName} had the second-lowest score.`)],
      'What about the second-lowest scorer?',
      [t1, t2, t3],
    );
    assert.deepEqual(t4.out.context.studentIds, secondLowest);
    assert.equal(toolResponses(t4.client, 1)[0].response.result.scope, 'all');

    // 5. "Open their profile" -> the app action targets the right student
    const t5 = await ask(
      [call(['propose_app_action', { actionType: 'open_student', studentId: secondLowest[0] }]), reply('You can open their profile with the button.')],
      'Open their profile',
      [t1, t2, t3, t4],
    );
    assert.equal(t5.out.action.type, 'OPEN_STUDENT');
    assert.equal(t5.out.action.payload.studentId, secondLowest[0]);
    assert.equal(t5.client.requests.length, 2);
  });

  it('after a tie, "show me their details" asks which student instead of picking one', async () => {
    const t1 = await ask([call(['rank_students_by_assessment_score', { assessment: 'quiz-1' }]), reply('Nine students tied for the highest score in Quiz 1.')], 'Who scored highest in Quiz 1?');
    const first = t1.out.context.studentIds[0];
    const t2 = await ask(
      [call(['get_student_details', { studentId: first }], ['get_previous_result_details', {}]), reply('Several students tied. Which one would you like?')],
      'Show me their details',
      [t1],
    );
    const [picked, list] = toolResponses(t2.client, 1);
    assert.equal(picked.response.error.code, 'INVALID_ARGUMENT');
    assert.equal(list.response.result.ambiguous, true);
  });

  it('a person named in the validated previous result may be mentioned in the next answer', async () => {
    const lowestName = nameOf.get(lowestOne[0]);
    const t1 = await ask([call(['rank_students_by_assessment_score', { assessment: LOWEST_QUIZ, order: 'lowest' }]), reply(`${lowestName} scored the lowest.`)], 'Who scored lowest in Quiz 2?');
    const t2 = await ask([call(['get_class_summary', {}]), reply(`The class average is shown; ${lowestName} is the one you asked about.`)], 'Give me the class summary', [t1]);
    assert.ok(t2.out.reply.includes(lowestName));
  });

  it('New Chat (no history) carries no context: "their details" has nothing to refer to', async () => {
    assert.equal(parseChatRequest({ message: 'Show me their details', history: [] }).context, null);
    const { client } = await ask([call(['get_previous_result_details', {}]), reply('Which student do you mean?')], 'Show me their details', []);
    const response = toolResponses(client, 1)[0].response;
    assert.equal(response.error.code, 'INVALID_ARGUMENT');
    assert.match(response.error.message, /no previous result/i);
  });

  it('a forged context (unknown ids) from the client is dropped', () => {
    const { context } = parseChatRequest({
      message: 'them',
      history: [
        { role: 'user', text: 'q' },
        { role: 'assistant', text: 'a', context: { studentIds: [999999, -1, 'x'], title: 'x' } },
      ],
    });
    assert.equal(context, null);
  });
});

describe('no hallucinated student data', () => {
  it('a student who appears in no tool result and was not asked about is rejected as unverified', async () => {
    const invented = rawStudents[10].name;
    await assert.rejects(
      ask([call(['rank_students_by_assessment_score', { assessment: LOWEST_QUIZ, order: 'lowest' }]), reply(`${invented} scored the lowest.`)], 'Who scored lowest in Quiz 2?'),
      (e) => e.code === 'ASSISTANT_UNVERIFIED' && e.status === 502 && e.details.retryable === true,
    );
  });

  it('no data -> no names: an assessment nobody has been scored on returns an empty, honest result', () => {
    const students = getAllGradedStudents();
    const original = students.map((s) => s.results.find((r) => r.assessmentId === 'quiz-5').status);
    assert.ok(original.includes('pending'), 'seed data has pending Quiz 5 work');
    const out = executeTool('rank_students_by_assessment_score', { assessment: 'quiz-5', scope: 'previous_result' }, {
      previous: { studentIds: rawIdsWith('quiz-5', 'pending'), total: 7, title: 'Pending: Quiz 5', filter: null },
      referring: false,
      named: new Set(),
      resolved: new Set(),
      last: null,
    });
    assert.equal(out.data.total, 0);
    assert.deepEqual(out.data.students, []);
    assert.equal(out.data.notScored.pending, 7);
    assert.match(out.data.note, /No student has a scored result/);
  });
});
