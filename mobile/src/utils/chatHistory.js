// Builds the bounded conversation history sent with each question. Pure JS (no React Native
// imports) so it can be unit-tested with `node --test`.
//
// The history is only a hint for resolving references ("them", "the first student"). The server
// still re-reads every fact through its tools, so nothing here is treated as a record.

const MAX_ENTRY_TEXT = 950; // server keeps at most 1000 characters per history entry
const MAX_CONTEXT_STUDENTS = 8; // students listed per card in the compact note

// A short, ordered note of what the result cards showed, so "the first student" is resolvable.
function describeCards(results) {
  const parts = [];
  for (const card of Array.isArray(results) ? results : []) {
    if (card?.kind !== 'students' || !Array.isArray(card.students) || card.students.length === 0) continue;
    const list = card.students
      .slice(0, MAX_CONTEXT_STUDENTS)
      .map((s, i) => `${i + 1}. ${s.name} (${s.rollNumber})`)
      .join('; ');
    const more = card.total > Math.min(card.students.length, MAX_CONTEXT_STUDENTS) ? `; ${card.total} in total` : '';
    parts.push(`${card.title}: ${list}${more}`);
  }
  return parts.length ? `\n[Cards shown, in order: ${parts.join(' | ')}]` : '';
}

/** The text stored in history for one message. */
export function historyText(message) {
  const base = String(message.text ?? '').trim();
  if (message.role !== 'assistant') return base.slice(0, MAX_ENTRY_TEXT);
  const note = describeCards(message.results);
  const room = Math.max(0, MAX_ENTRY_TEXT - note.length);
  return `${base.slice(0, room || MAX_ENTRY_TEXT)}${room ? note : ''}`.slice(0, MAX_ENTRY_TEXT);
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
    items.push({ role: m.role, text });
  }
  const bounded = items.slice(-max);
  while (bounded.length && bounded[0].role !== 'user') bounded.shift(); // start on a user turn
  return bounded;
}
