// Builds the bounded conversation history sent with each question. Pure JS (no React Native
// imports) so it can be unit-tested with `node --test`.
//
// The history text is only a hint for resolving references ("them", "the first student"). The
// server re-reads every fact through its tools, so nothing here is treated as a record.
//
// Follow-ups are resolved from `context`, NOT from the assistant's wording or from names listed in
// text: it is the server-made description of every student the previous answer was about (all 21,
// not just the 10 shown in the card). Only the context of the most recent answer is sent, and the
// server re-validates it against the roster.

const MAX_ENTRY_TEXT = 950; // server keeps at most 1000 characters per history entry

/** The text stored in history for one message. */
export function historyText(message) {
  return String(message.text ?? '').trim().slice(0, MAX_ENTRY_TEXT);
}

/**
 * `before` is the chat as it was BEFORE the message being sent, so the current message can
 * never appear in its own history. Only turns that were answered successfully are included:
 * failed or abandoned user messages and any unreadable replies are skipped.
 */
export function buildHistory(before, max) {
  const items = [];
  for (const m of before) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) continue;
    if (m.failed || m.error || m.abandoned) continue;
    const text = historyText(m);
    if (!text) continue;
    const last = items[items.length - 1];
    if (last && last.role === m.role && last.text === text) continue; // no duplicate entries
    items.push({ role: m.role, text, ...(m.role === 'assistant' && m.context ? { context: m.context } : {}) });
  }
  const bounded = items.slice(-max);
  while (bounded.length && bounded[0].role !== 'user') bounded.shift(); // start on a user turn

  // Only the latest answer's context matters ("their", "these" mean the answer just given).
  const lastAssistant = bounded.map((h) => h.role).lastIndexOf('assistant');
  return bounded.map((h, i) => {
    if (h.context && i !== lastAssistant) {
      const { context, ...rest } = h; // eslint-disable-line no-unused-vars
      return rest;
    }
    return h;
  });
}
