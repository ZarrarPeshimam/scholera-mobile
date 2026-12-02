import { config } from '../../config.js';
import { getAllGradedStudents } from '../student.service.js';
import { buildAction, sanitizeAction } from './actions.js';
import { buildContext, createTurnContext, describeContext, validateContext } from './context.js';
import { AssistantError } from './errors.js';
import { createGeminiClient, mapGeminiError } from './gemini.js';
import { SYSTEM_PROMPT } from './prompt.js';
import { TOOL_DECLARATIONS, executeTool } from './tools.js';

export const MAX_MESSAGE_LENGTH = 500;
export const MAX_HISTORY_MESSAGES = 12;
const MAX_HISTORY_TEXT = 1000;
const MAX_CALLS_PER_ROUND = 4;
const MAX_CARDS = 3;
const MAX_REPLY_LENGTH = 2000;

const badRequest = (message) => new AssistantError(400, 'INVALID_REQUEST', message);

/**
 * Validates the request body. History is untrusted: text only, bounded, normalised.
 * An assistant entry may carry the `context` this server returned with that answer (the full set
 * of students it was about). It is re-validated against the roster, and only the context of the
 * immediately preceding answer is used.
 */
export function parseChatRequest(body) {
  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  if (!message) throw badRequest('Type a question first.');
  if (message.length > MAX_MESSAGE_LENGTH) throw badRequest(`Please keep questions under ${MAX_MESSAGE_LENGTH} characters.`);

  const rawHistory = body.history === undefined ? [] : body.history;
  if (!Array.isArray(rawHistory)) throw badRequest('"history" must be a list.');

  const turns = [];
  let context = null;
  for (const item of rawHistory.slice(-MAX_HISTORY_MESSAGES)) {
    if (!item || (item.role !== 'user' && item.role !== 'assistant') || typeof item.text !== 'string') continue;
    const text = item.text.trim().slice(0, MAX_HISTORY_TEXT);
    if (!text) continue;
    const role = item.role === 'user' ? 'user' : 'model';
    if (role === 'model') context = validateContext(item.context); // the latest answer decides; none means none
    const last = turns[turns.length - 1];
    if (last && last.role === role && last.parts[0].text.split('\n').pop() === text) continue; // exact repeat of the previous entry
    if (last && last.role === role) last.parts[0].text += `\n${text}`;
    else turns.push({ role, parts: [{ text }] });
  }
  while (turns.length && turns[0].role !== 'user') turns.shift();
  if (turns.length && turns[turns.length - 1].role === 'user') turns.pop(); // new message follows; keep roles alternating

  // The context only makes sense after an answer, and is described to Gemini by the SERVER (from
  // roster data), never by text the client wrote.
  const lastTurn = turns[turns.length - 1];
  if (!lastTurn || lastTurn.role !== 'model') context = null;
  else if (context) lastTurn.parts[0].text += describeContext(context);

  return { message, history: turns, context };
}

// Names of roster students that appear in `text`.
function namesIn(text) {
  const lower = text.toLowerCase();
  return getAllGradedStudents().filter((s) => lower.includes(s.name.toLowerCase())).map((s) => s.name);
}

// Canonical key for (tool name, args) so identical repeated calls are detected regardless of key order.
function stableArgsKey(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableArgsKey).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableArgsKey(value[k])}`).join(',')}}`;
}

const ASKS_FOR_STATS = /\b(summary|summarize|summarise|average|mean|median|stats|statistics|overview|class performance)\b/i;
const isDetailCard = (e) => e.card?.kind === 'students' && e.card.title === 'Student details';
const idsOf = (e) => (e.meta?.studentIds?.length ? e.meta.studentIds : e.card.students.map((s) => s.id));

/**
 * Decides which result cards the person sees. The model may call several tools to reach an answer;
 * the exploratory ones must not become cards. Rules (in order):
 *  1. Student detail cards answer "tell me about X": they are the only student cards shown.
 *  2. Otherwise lists that share students are collapsed into ONE card, the narrower refinement ("of these,
 *     who is failing") or else the later list, so the same student never appears in two cards.
 *     Disjoint lists (e.g. "compare below 60 and above 90") are all kept.
 *  3. Stats cards only when the person asked for a summary/statistics, or nothing else was shown.
 * Returns the selected executed entries, in the order they were produced.
 */
export function selectRelevantCards({ message, executed }) {
  const studentEntries = executed.filter((e) => e.card?.kind === 'students');
  let students;

  if (studentEntries.some(isDetailCard)) {
    const seen = new Set();
    students = studentEntries.filter(isDetailCard).filter((e) => {
      const id = e.card.students[0]?.id;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  } else {
    // Chronological pass. For two lists that share students: if the EARLIER one is strictly narrower it
    // is the refinement ("of these, who is failing") and stays; otherwise the later one replaces it.
    let kept = [];
    for (const entry of studentEntries) {
      const ids = new Set(idsOf(entry));
      if (ids.size === 0) continue;
      const overlaps = kept.filter((k) => idsOf(k).some((id) => ids.has(id)));
      const earlierIsNarrower = overlaps.some((k) => {
        const kIds = idsOf(k);
        return kIds.length < ids.size && kIds.every((id) => ids.has(id));
      });
      if (earlierIsNarrower) continue;
      kept = [...kept.filter((k) => !overlaps.includes(k)), entry];
    }
    students = kept;
  }

  const seenTitles = new Set();
  const stats = executed
    .filter((e) => e.card?.kind === 'stats')
    .filter((e) => (students.length === 0 || ASKS_FOR_STATS.test(message)) && !seenTitles.has(e.card.title) && seenTitles.add(e.card.title));

  const chosen = new Set([...students, ...stats]);
  return executed.filter((e) => chosen.has(e)).slice(0, MAX_CARDS);
}

function toolCallKey(name, rawArgs) {
  const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs : {};
  return `${name}:${stableArgsKey(args)}`;
}

/**
 * Final assembly of one answer: which cards to show, whether the Gradebook button agrees with them,
 * and the context the app should echo back on the next question.
 */
function finishTurn({ reply, message, executed, action, turn }) {
  const selected = selectRelevantCards({ message, executed });
  const results = selected.map((e) => e.card);

  // A Gradebook button must open exactly what the answer describes. When the one list shown has a
  // different total than the button's filter (e.g. a stale proposal from an earlier step), rebuild
  // the button from that list's own filter, or drop it if the Gradebook cannot express it.
  let finalAction = sanitizeAction(action);
  const lists = selected.filter((e) => e.card.kind === 'students' && !isDetailCard(e));
  if (finalAction?.type === 'FILTER_GRADEBOOK' && lists.length === 1 && lists[0].card.total !== finalAction.matchCount) {
    try {
      turn.last = { studentIds: lists[0].meta?.studentIds ?? [], filter: lists[0].meta?.filter ?? null, total: lists[0].card.total };
      finalAction = sanitizeAction(buildAction({ actionType: 'filter_gradebook', fromLastResult: true }, turn));
      if (finalAction && finalAction.matchCount !== lists[0].card.total) finalAction = null;
    } catch {
      finalAction = null;
    }
  }

  // New students -> their context. A turn that only offered a button keeps the previous context,
  // so "show them in the Gradebook" followed by "which of them are failing?" still works.
  let nextContext = buildContext(selected);
  if (!nextContext && finalAction && turn.previous) nextContext = turn.previous;

  return { reply, results, action: finalAction, refused: false, context: nextContext };
}

/**
 * `client` is { generate({systemInstruction, contents, tools, signal}) } (the Gemini
 * adapter, or a fake in tests). Pass null when no API key is configured.
 */
export function createAssistantService({ client, maxToolRounds = config.gemini.maxToolRounds } = {}) {
  async function chat({ message, history, context = null, signal, requestId }) {
    if (!client) {
      throw new AssistantError(503, 'ASSISTANT_NOT_CONFIGURED', 'The assistant is not set up on the server yet (missing Gemini API key).');
    }

    const contents = [...history, { role: 'user', parts: [{ text: message }] }];
    const executedCards = [];
    const turn = createTurnContext({ message, previous: context });
    const allowedNames = new Set(namesIn(message));
    const seenToolCalls = new Set();
    let action = null;

    for (let round = 0; round <= maxToolRounds; round += 1) {
      // On the final permitted round, disable function calling so Gemini synthesizes a text answer.
      const disableToolCalling = round >= maxToolRounds;
      let result;
      try {
        result = await client.generate({ systemInstruction: SYSTEM_PROMPT, contents, tools: TOOL_DECLARATIONS, disableToolCalling, signal, requestId });
      } catch (error) {
        // Whatever the client throws, only a mapped, safe AssistantError leaves this service.
        throw error instanceof AssistantError ? error : mapGeminiError(error, signal);
      }

      if (result.functionCalls.length === 0) {
        const reply = result.text.slice(0, MAX_REPLY_LENGTH);
        if (!reply) throw new AssistantError(502, 'ASSISTANT_BAD_RESPONSE', 'The assistant sent an empty answer. Please try again.', { retryable: true });
        // Grounding guard: a student named in the reply must have come from a tool result (or the user).
        if (namesIn(reply).some((name) => !allowedNames.has(name))) {
          throw new AssistantError(502, 'ASSISTANT_UNVERIFIED', "The assistant's answer couldn't be verified against the gradebook. Please try again.", { retryable: true });
        }
        return finishTurn({ reply, message, executed: executedCards, action, turn });
      }

      contents.push(result.content);
      const responseParts = [];
      const roundCallKeys = [];

      // Gemini requires one functionResponse per functionCall in the model turn, in the same order,
      // so calls beyond the cap are answered with an error instead of being dropped.
      for (const [index, call] of result.functionCalls.entries()) {
        if (index >= MAX_CALLS_PER_ROUND) {
          responseParts.push({
            functionResponse: { ...(call.id ? { id: call.id } : {}), name: call.name, response: { error: 'Too many tool calls in one step; this call was skipped. Ask for fewer at a time.' } },
          });
          continue;
        }
        const callKey = toolCallKey(call.name, call.args);
        if (seenToolCalls.has(callKey)) {
          responseParts.push({
            functionResponse: {
              ...(call.id ? { id: call.id } : {}),
              name: call.name,
              response: {
                error: {
                  code: 'DUPLICATE_TOOL_CALL',
                  message: 'This exact tool call was already executed in an earlier step. Use the earlier result to answer the teacher.',
                },
              },
            },
          });
          continue;
        }
        roundCallKeys.push(callKey);

        const outcome = executeTool(call.name, call.args, turn);

        if (outcome.decline) return { reply: outcome.decline, results: [], action: null, refused: true, context: null };

        if (outcome.ok) {
          if (outcome.card) executedCards.push({ toolName: call.name, args: call.args, card: outcome.card, meta: outcome.meta });
          if (outcome.action) action = outcome.action; // the latest valid proposal wins (it saw the most data)
          JSON.stringify(outcome.data) // names the model may now mention
            .match(/"name":"([^"]+)"/g)
            ?.forEach((m) => allowedNames.add(m.slice(8, -1)));
        }
        responseParts.push({
          functionResponse: { ...(call.id ? { id: call.id } : {}), name: call.name, response: outcome.ok ? { result: outcome.data } : { error: outcome.error } },
        });
      }
      for (const key of roundCallKeys) seenToolCalls.add(key);
      contents.push({ role: 'user', parts: responseParts });
    }

    throw new AssistantError(502, 'ASSISTANT_TOO_MANY_STEPS', "The assistant couldn't finish answering that. Try a simpler question.", { retryable: true });
  }

  return { chat };
}

export function createDefaultAssistantService() {
  return createAssistantService({ client: createGeminiClient(config.gemini) });
}
