import { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_HISTORY_MESSAGES, MAX_MESSAGE_LENGTH } from '../constants/assistant';
import { postAssistantChat } from '../services/api';
import { sanitizeResults, validateAssistantAction } from '../utils/assistantActions';

// Chat state for Ask Class.
//  - One request at a time (a ref guard, because state updates are async), so quick double taps
//    cannot send duplicates.
//  - A failed message stays on screen with its error and can be retried; earlier messages are kept.
//  - Requests are cancelled when the screen unmounts or the chat is cleared.
//  - Replies, result cards and actions from the server are validated here before they are shown.
export function useAssistantChat({ knownAssessmentIds } = {}) {
  const [messages, setMessages] = useState([]);
  const [isSending, setIsSending] = useState(false);

  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const knownIdsRef = useRef(knownAssessmentIds);
  knownIdsRef.current = knownAssessmentIds;
  const sendingRef = useRef(false);
  const abortRef = useRef(null);
  const generation = useRef(0);
  const counter = useRef(0);

  const update = useCallback((id, patch) => setMessages((list) => list.map((m) => (m.id === id ? { ...m, ...patch } : m))), []);

  const run = useCallback(
    async (userMessage, history) => {
      sendingRef.current = true;
      setIsSending(true);
      const gen = ++generation.current;
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const data = await postAssistantChat({ message: userMessage.text, history, signal: controller.signal });
        if (gen !== generation.current) return;
        // TEMP_DEBUG_LOGGING: remove after diagnosing 502 / empty-response issue
        console.log('[mobile:hook:assistant]', {
          hasData: Boolean(data && typeof data === 'object'),
          dataKeys: data && typeof data === 'object' ? Object.keys(data) : [],
          replyType: typeof data?.reply,
          replyLength: typeof data?.reply === 'string' ? data.reply.length : 0,
          trimmedLength: typeof data?.reply === 'string' ? data.reply.trim().length : 0,
        });
        if (!data || typeof data.reply !== 'string' || !data.reply.trim()) {
          console.warn('[mobile:hook:assistant] Empty or unreadable reply field', {
            reason: !data ? 'missing_data' : typeof data.reply !== 'string' ? 'reply_not_string' : 'reply_blank',
          });
          throw Object.assign(new Error('The assistant sent an answer the app could not read.'), { retryable: true });
        }
        update(userMessage.id, { failed: false, error: null });
        setMessages((list) => [
          ...list,
          {
            id: `a${++counter.current}`,
            role: 'assistant',
            text: data.reply.trim(),
            results: sanitizeResults(data.results),
            action: validateAssistantAction(data.action, knownIdsRef.current),
            actionOpened: false,
          },
        ]);
      } catch (error) {
        if (gen !== generation.current || error.code === 'CANCELLED') return;
        update(userMessage.id, {
          failed: true,
          error: { message: error.message || 'Something went wrong.', retryable: error.retryable !== false },
        });
      } finally {
        if (gen === generation.current) {
          sendingRef.current = false;
          setIsSending(false);
        }
      }
    },
    [update],
  );

  // Only successfully answered turns go to the server as context (text only, bounded).
  const buildHistory = (before) =>
    before
      .filter((m) => !m.failed && !m.error)
      .map((m) => ({ role: m.role, text: m.text }))
      .slice(-MAX_HISTORY_MESSAGES);

  const send = useCallback(
    (rawText) => {
      const text = (rawText ?? '').trim();
      if (!text || text.length > MAX_MESSAGE_LENGTH || sendingRef.current) return false;
      const history = buildHistory(messagesRef.current);
      const userMessage = { id: `u${++counter.current}`, role: 'user', text, failed: false, error: null };
      setMessages((list) => [...list, userMessage]);
      run(userMessage, history);
      return true;
    },
    [run],
  );

  const retry = useCallback(
    (id) => {
      if (sendingRef.current) return;
      const list = messagesRef.current;
      const index = list.findIndex((m) => m.id === id);
      if (index === -1 || !list[index].failed) return;
      const userMessage = { ...list[index], failed: false, error: null };
      update(id, { failed: false, error: null });
      run(userMessage, buildHistory(list.slice(0, index)));
    },
    [run, update],
  );

  const markActionOpened = useCallback((id) => update(id, { actionOpened: true }), [update]);

  const clear = useCallback(() => {
    generation.current += 1;
    abortRef.current?.abort();
    sendingRef.current = false;
    setIsSending(false);
    setMessages([]);
  }, []);

  useEffect(
    () => () => {
      generation.current += 1;
      abortRef.current?.abort();
    },
    [],
  );

  return { messages, isSending, send, retry, clear, markActionOpened };
}
