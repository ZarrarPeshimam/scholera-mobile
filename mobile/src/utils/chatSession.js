import { MAX_HISTORY_MESSAGES, MAX_MESSAGE_LENGTH } from '../constants/assistant.js';
import { sanitizeContext, sanitizeResults, validateAssistantAction } from './assistantActions.js';
import { buildHistory } from './chatHistory.js';

// The session-based Ask Class conversation, kept outside any screen so it survives navigation.
// Memory only: nothing is stored on disk, so an app restart (or New Chat) starts from nothing.
//
//  - One request at a time (a plain flag, because state updates are async), so double taps
//    cannot send duplicates.
//  - A failed message stays on screen with its error and can be retried. Retrying reuses the
//    same message (no duplicate) and never adds an answer that was not received.
//  - Sending a new question while an older one is still failed abandons the old one: it stays
//    visible but is not retryable and is never sent as context, so replies stay in order.
//  - clear() bumps a generation number, so a reply that arrives after New Chat is ignored.
//
// `postChat({ message, history, signal })` resolves with the server's reply data.
export function createChatSession({ postChat, getKnownAssessmentIds = () => undefined, log = console }) {
  let state = { messages: [], isSending: false };
  const listeners = new Set();
  let sending = false;
  let generation = 0;
  let counter = 0;
  let controller = null;

  const setState = (patch) => {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  };
  const setMessages = (fn) => setState({ messages: fn(state.messages) });
  const update = (id, patch) => setMessages((list) => list.map((m) => (m.id === id ? { ...m, ...patch } : m)));

  async function run(userMessage, history) {
    sending = true;
    setState({ isSending: true });
    const gen = ++generation;
    controller = new AbortController();
    const { signal } = controller;

    try {
      const data = await postChat({ message: userMessage.text, history, signal });
      if (gen !== generation) return;
      if (!data || typeof data.reply !== 'string' || !data.reply.trim()) {
        log.warn('[mobile:chat] Empty or unreadable reply field', {
          reason: !data ? 'missing_data' : typeof data.reply !== 'string' ? 'reply_not_string' : 'reply_blank',
        });
        throw Object.assign(new Error('The assistant sent an answer the app could not read.'), { retryable: true });
      }
      update(userMessage.id, { failed: false, error: null });
      setMessages((list) => [
        ...list,
        {
          id: `a${++counter}`,
          role: 'assistant',
          text: data.reply.trim(),
          results: sanitizeResults(data.results),
          action: validateAssistantAction(data.action, getKnownAssessmentIds()),
          context: sanitizeContext(data.context), // who this answer was about, for the next follow-up
          actionOpened: false,
        },
      ]);
    } catch (error) {
      if (gen !== generation || error.code === 'CANCELLED') return;
      update(userMessage.id, {
        failed: true,
        error: { message: error.message || 'Something went wrong.', retryable: error.retryable !== false },
      });
    } finally {
      if (gen === generation) {
        sending = false;
        controller = null;
        setState({ isSending: false });
      }
    }
  }

  function send(rawText) {
    const text = (rawText ?? '').trim();
    if (!text || text.length > MAX_MESSAGE_LENGTH || sending) return false;
    const history = buildHistory(state.messages, MAX_HISTORY_MESSAGES);
    const userMessage = { id: `u${++counter}`, role: 'user', text, failed: false, error: null };
    setMessages((list) => [
      ...list.map((m) => (m.failed ? { ...m, failed: false, error: null, abandoned: true } : m)),
      userMessage,
    ]);
    run(userMessage, history);
    return true;
  }

  function retry(id) {
    if (sending) return;
    const list = state.messages;
    const index = list.findIndex((m) => m.id === id);
    if (index === -1 || !list[index].failed) return;
    const userMessage = { ...list[index], failed: false, error: null };
    update(id, { failed: false, error: null });
    run(userMessage, buildHistory(list.slice(0, index), MAX_HISTORY_MESSAGES));
  }

  // New Chat: drop every message (the only source of history), cancel anything in flight and
  // reset loading state. Gradebook filters and course data live elsewhere and are untouched.
  function clear() {
    generation += 1;
    controller?.abort();
    controller = null;
    sending = false;
    setState({ messages: [], isSending: false });
  }

  function dispose() {
    generation += 1;
    controller?.abort();
    listeners.clear();
  }

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    send,
    retry,
    clear,
    markActionOpened: (id) => update(id, { actionOpened: true }),
    dispose,
  };
}
