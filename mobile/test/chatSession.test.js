import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createChatSession } from '../src/utils/chatSession.js';
import { buildHistory, historyText } from '../src/utils/chatHistory.js';

const silent = { warn() {}, log() {} };
const ava = { id: 4, name: 'Ava Patel', rollNumber: 'CS201-004', currentGrade: 51 };
const ok = (reply, extra = {}) => ({ reply, results: [], action: null, ...extra });

// A fake backend: plays back responses/errors and records exactly what the app sent.
function fakeServer(script) {
  const calls = [];
  const postChat = async ({ message, history, signal }) => {
    calls.push({ message, history: structuredClone(history) });
    const next = script.shift();
    if (typeof next === 'function') return next({ signal });
    if (next instanceof Error) throw next;
    return next;
  };
  return { calls, postChat };
}
const settle = () => new Promise((r) => setImmediate(r));
const make = (script) => {
  const server = fakeServer(script);
  return { server, chat: createChatSession({ postChat: server.postChat, log: silent }) };
};
const texts = (chat) => chat.getState().messages.map((m) => `${m.role}:${m.text}`);

describe('chat session history', () => {
  it('sends empty history for the first message', async () => {
    const { server, chat } = make([ok('Hi')]);
    assert.equal(chat.send('Who missed quiz 5?'), true);
    await settle();
    assert.deepEqual(server.calls[0], { message: 'Who missed quiz 5?', history: [] });
  });

  it('keeps messages in chronological order and sends earlier turns (not the current one) as history', async () => {
    const { server, chat } = make([ok('8 students missed Quiz 5.'), ok('Three of them.')]);
    chat.send('Who missed Quiz 5?');
    await settle();
    chat.send('Which of them scored below 60%?');
    await settle();
    assert.deepEqual(texts(chat), [
      'user:Who missed Quiz 5?',
      'assistant:8 students missed Quiz 5.',
      'user:Which of them scored below 60%?',
      'assistant:Three of them.',
    ]);
    assert.deepEqual(server.calls[1], {
      message: 'Which of them scored below 60%?',
      history: [
        { role: 'user', text: 'Who missed Quiz 5?' },
        { role: 'assistant', text: '8 students missed Quiz 5.' },
      ],
    });
  });

  it('sends the server-made context of the latest answer (all students, not just the cards) instead of a client-written note', async () => {
    const card = { kind: 'students', title: 'Missing: Quiz 5', total: 9, students: [ava, { ...ava, id: 5, name: 'Ben Roy', rollNumber: 'CS201-005' }] };
    const context = { studentIds: [4, 5, 6, 7, 8, 9, 10, 11, 12], total: 9, title: 'Missing: Quiz 5', filter: { status: 'missing', assessmentId: 'quiz-5' } };
    const { server, chat } = make([ok('Cards below.', { results: [card], context }), ok('Opening.')]);
    chat.send('Who missed quiz 5?');
    await settle();
    chat.send('Open the first student');
    await settle();
    const assistantEntry = server.calls[1].history[1];
    assert.equal(assistantEntry.text, 'Cards below.'); // plain answer text, nothing appended by the app
    assert.deepEqual(assistantEntry.context, context);
    assert.equal(assistantEntry.context.studentIds.length, 9); // all of them, not the 2 listed in the card
  });

  it('does not send duplicate entries when many messages are sent', async () => {
    const { server, chat } = make(Array.from({ length: 5 }, (_, i) => ok(`a${i}`)));
    for (let i = 0; i < 5; i += 1) {
      chat.send(`q${i}`);
      await settle();
    }
    const last = server.calls[4].history;
    assert.deepEqual(last.map((h) => h.text), ['q0', 'a0', 'q1', 'a1', 'q2', 'a2', 'q3', 'a3']);
    assert.ok(!last.some((h) => h.text === 'q4'));
  });

  it('bounds history to the last 12 messages and starts on a user turn', async () => {
    const script = Array.from({ length: 12 }, (_, i) => ok(`a${i}`));
    const { server, chat } = make([...script, ok('last')]);
    for (let i = 0; i < 12; i += 1) {
      chat.send(`q${i}`);
      await settle();
    }
    chat.send('final');
    await settle();
    const h = server.calls[12].history;
    assert.equal(h.length, 12);
    assert.equal(h[0].role, 'user');
    assert.deepEqual(h.at(-1), { role: 'assistant', text: 'a11' });
  });

  it('blocks a second send while one is in flight (no duplicates from double taps)', async () => {
    let release;
    const { server, chat } = make([() => new Promise((r) => (release = () => r(ok('done'))))]);
    assert.equal(chat.send('one'), true);
    assert.equal(chat.send('two'), false);
    release();
    await settle();
    assert.equal(server.calls.length, 1);
    assert.deepEqual(texts(chat), ['user:one', 'assistant:done']);
  });
});

describe('chat session failures and retry', () => {
  it('shows the error without inventing an answer, then retry reuses the same message', async () => {
    const err = Object.assign(new Error('Could not reach the server.'), { retryable: true });
    const { server, chat } = make([ok('First answer.'), err, ok('Recovered.')]);
    chat.send('first');
    await settle();
    chat.send('second');
    await settle();
    let [, , failed] = chat.getState().messages;
    assert.equal(chat.getState().messages.length, 3); // no assistant message was fabricated
    assert.equal(failed.failed, true);
    chat.retry(failed.id);
    await settle();
    assert.deepEqual(texts(chat), ['user:first', 'assistant:First answer.', 'user:second', 'assistant:Recovered.']);
    // The retry carried the same context as the failed attempt and did not include the failed message itself.
    assert.deepEqual(server.calls[2].history, server.calls[1].history);
    assert.equal(server.calls[2].message, 'second');
    [, , failed] = chat.getState().messages;
    assert.equal(failed.failed, false);
  });

  it('never sends a failed message as history for later questions', async () => {
    const { server, chat } = make([new Error('boom'), ok('Answer to b.')]);
    chat.send('a');
    await settle();
    chat.send('b');
    await settle();
    assert.deepEqual(server.calls[1].history, []);
    // The older failed question is abandoned, not retryable, so a late retry cannot reorder the chat.
    const [a] = chat.getState().messages;
    assert.equal(a.failed, false);
    assert.equal(a.abandoned, true);
    chat.retry(a.id);
    await settle();
    assert.equal(server.calls.length, 2);
  });

  it('treats an unreadable reply as a retryable failure', async () => {
    const { chat } = make([{ reply: '   ' }]);
    chat.send('hi');
    await settle();
    const [m] = chat.getState().messages;
    assert.equal(m.failed, true);
    assert.equal(m.error.retryable, true);
    assert.equal(chat.getState().messages.length, 1);
  });
});

describe('New Chat', () => {
  it('clears messages and loading state, and the next question carries no previous context', async () => {
    const { server, chat } = make([ok('8 students missed Quiz 5.'), ok('The average is 71%.')]);
    chat.send('Who missed Quiz 5?');
    await settle();
    chat.clear();
    assert.deepEqual(chat.getState(), { messages: [], isSending: false });
    chat.send('What is the class average?');
    await settle();
    assert.deepEqual(server.calls[1], { message: 'What is the class average?', history: [] });
  });

  it('ignores a reply that arrives after New Chat and cancels the request', async () => {
    let signalSeen;
    let release;
    const { chat } = make([({ signal }) => new Promise((r) => { signalSeen = signal; release = () => r(ok('stale answer')); })]);
    chat.send('Who missed Quiz 5?');
    assert.equal(chat.getState().isSending, true);
    chat.clear();
    assert.equal(signalSeen.aborted, true);
    assert.equal(chat.getState().isSending, false);
    release();
    await settle();
    assert.deepEqual(chat.getState().messages, []);
  });

  it('allows a new question immediately after clearing during a request', async () => {
    const { server, chat } = make([() => new Promise(() => {}), ok('fresh')]);
    chat.send('old');
    chat.clear();
    assert.equal(chat.send('new'), true);
    await settle();
    assert.deepEqual(server.calls[1], { message: 'new', history: [] });
    assert.deepEqual(texts(chat), ['user:new', 'assistant:fresh']);
  });

  it('keeps the conversation when listeners come and go (survives leaving and returning to the screen)', async () => {
    const { chat } = make([ok('answer')]);
    const unsubscribe = chat.subscribe(() => {});
    chat.send('question');
    await settle();
    unsubscribe(); // screen left
    chat.subscribe(() => {}); // screen shown again
    assert.deepEqual(texts(chat), ['user:question', 'assistant:answer']);
  });
});

describe('history helpers', () => {
  it('drops failed/abandoned turns and unreadable roles, and never ends up empty-handed', () => {
    const h = buildHistory(
      [
        { role: 'assistant', text: 'orphan' },
        { role: 'user', text: 'a' },
        { role: 'user', text: 'bad', failed: true },
        { role: 'user', text: 'old', abandoned: true },
        { role: 'system', text: 'x' },
        { role: 'assistant', text: 'b' },
      ],
      12,
    );
    assert.deepEqual(h, [{ role: 'user', text: 'a' }, { role: 'assistant', text: 'b' }]);
    assert.deepEqual(buildHistory([], 12), []);
  });

  it('caps one entry below the server limit', () => {
    assert.ok(historyText({ role: 'assistant', text: 'x'.repeat(5000), results: [{ kind: 'students', title: 't', total: 40, students: [] }] }).length <= 950);
    assert.ok(historyText({ role: 'user', text: 'y'.repeat(5000) }).length <= 950);
  });
});
