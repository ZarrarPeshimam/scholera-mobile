import { config } from '../../config.js';
import { getAllGradedStudents } from '../student.service.js';
import { sanitizeAction } from './actions.js';
import { AssistantError } from './errors.js';
import { createGeminiClient, mapGeminiError } from './gemini.js';
import { SYSTEM_PROMPT } from './prompt.js';
import { TOOL_DECLARATIONS, executeTool } from './tools.js';

export const MAX_MESSAGE_LENGTH = 500;
export const MAX_HISTORY_MESSAGES = 8;
const MAX_HISTORY_TEXT = 1000;
const MAX_CALLS_PER_ROUND = 4;
const MAX_CARDS = 3;
const MAX_REPLY_LENGTH = 2000;

const badRequest = (message) => new AssistantError(400, 'INVALID_REQUEST', message);

/** Validates the request body. History is untrusted: text only, bounded, normalised. */
export function parseChatRequest(body) {
  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  if (!message) throw badRequest('Type a question first.');
  if (message.length > MAX_MESSAGE_LENGTH) throw badRequest(`Please keep questions under ${MAX_MESSAGE_LENGTH} characters.`);

  const rawHistory = body.history === undefined ? [] : body.history;
  if (!Array.isArray(rawHistory)) throw badRequest('"history" must be a list.');

  const turns = [];
  for (const item of rawHistory.slice(-MAX_HISTORY_MESSAGES)) {
    if (!item || (item.role !== 'user' && item.role !== 'assistant') || typeof item.text !== 'string') continue;
    const text = item.text.trim().slice(0, MAX_HISTORY_TEXT);
    if (!text) continue;
    const role = item.role === 'user' ? 'user' : 'model';
    const last = turns[turns.length - 1];
    if (last && last.role === role) last.parts[0].text += `\n${text}`;
    else turns.push({ role, parts: [{ text }] });
  }
  while (turns.length && turns[0].role !== 'user') turns.shift();
  if (turns.length && turns[turns.length - 1].role === 'user') turns.pop(); // new message follows; keep roles alternating

  return { message, history: turns };
}

// Names of roster students that appear in `text`.
function namesIn(text) {
  const lower = text.toLowerCase();
  return getAllGradedStudents().filter((s) => lower.includes(s.name.toLowerCase())).map((s) => s.name);
}

/**
 * `client` is { generate({systemInstruction, contents, tools, signal}) } (the Gemini
 * adapter, or a fake in tests). Pass null when no API key is configured.
 */
export function createAssistantService({ client, maxToolRounds = config.gemini.maxToolRounds } = {}) {
  async function chat({ message, history, signal, requestId }) {
    if (!client) {
      throw new AssistantError(503, 'ASSISTANT_NOT_CONFIGURED', 'The assistant is not set up on the server yet (missing Gemini API key).');
    }

    const contents = [...history, { role: 'user', parts: [{ text: message }] }];
    const cards = [];
    const allowedNames = new Set(namesIn(message));
    let action = null;

    for (let round = 0; round <= maxToolRounds; round += 1) {
      let result;
      try {
        result = await client.generate({ systemInstruction: SYSTEM_PROMPT, contents, tools: TOOL_DECLARATIONS, signal, requestId });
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
        return { reply, results: cards.slice(0, MAX_CARDS), action: sanitizeAction(action), refused: false };
      }

      contents.push(result.content);
      const responseParts = [];

      for (const call of result.functionCalls.slice(0, MAX_CALLS_PER_ROUND)) {
        const outcome = executeTool(call.name, call.args);

        if (outcome.decline) return { reply: outcome.decline, results: [], action: null, refused: true };

        if (outcome.ok) {
          if (outcome.card) cards.push(outcome.card);
          if (outcome.action && !action) action = outcome.action; // first valid proposal wins
          JSON.stringify(outcome.data) // names the model may now mention
            .match(/"name":"([^"]+)"/g)
            ?.forEach((m) => allowedNames.add(m.slice(8, -1)));
        }
        responseParts.push({
          functionResponse: { ...(call.id ? { id: call.id } : {}), name: call.name, response: outcome.ok ? { result: outcome.data } : { error: outcome.error } },
        });
      }
      contents.push({ role: 'user', parts: responseParts });
    }

    throw new AssistantError(502, 'ASSISTANT_TOO_MANY_STEPS', "The assistant couldn't finish answering that. Try a simpler question.", { retryable: true });
  }

  return { chat };
}

export function createDefaultAssistantService() {
  return createAssistantService({ client: createGeminiClient(config.gemini) });
}
