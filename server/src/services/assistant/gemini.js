import { GoogleGenAI } from '@google/genai';
import { AssistantError } from './errors.js';

// Thin adapter around the official Google GenAI SDK. The rest of the assistant only
// sees a normalised { text, functionCalls, content } result, so tests can replace this
// whole file with a fake.

export function createGeminiClient({ apiKey, model, timeoutMs }) {
  if (!apiKey) return null;
  // The SDK would otherwise retry up to 5 times with delays up to 60s. Keep it to one retry.
  const ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: timeoutMs, retryOptions: { attempts: 2 } } });

  return {
    async generate({ systemInstruction, contents, tools, signal }) {
      let response;
      try {
        response = await ai.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction,
            tools: [{ functionDeclarations: tools }],
            temperature: 0.2,
            maxOutputTokens: 1024,
            abortSignal: signal,
          },
        });
      } catch (error) {
        throw mapGeminiError(error, signal);
      }
      return normalizeResponse(response);
    },
  };
}

export function normalizeResponse(response) {
  if (response?.promptFeedback?.blockReason) {
    throw new AssistantError(502, 'ASSISTANT_BLOCKED', "The assistant couldn't answer that request.");
  }
  const content = response?.candidates?.[0]?.content;
  if (!content || !Array.isArray(content.parts) || content.parts.length === 0) {
    throw new AssistantError(502, 'ASSISTANT_BAD_RESPONSE', 'The assistant sent an empty or unreadable answer. Please try again.', { retryable: true });
  }
  const functionCalls = content.parts
    .filter((p) => p && typeof p.functionCall?.name === 'string')
    .map((p) => ({ id: p.functionCall.id, name: p.functionCall.name, args: p.functionCall.args }));
  const text = content.parts
    .filter((p) => p && typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('')
    .trim();
  // `content` is kept as returned (it may carry thought signatures the API needs on the next turn).
  return { text, functionCalls, content };
}

export function mapGeminiError(error, signal) {
  if (signal?.aborted) return new AssistantError(499, 'CANCELLED', 'Request cancelled.');

  const status = typeof error?.status === 'number' ? error.status : null;
  const text = String(error?.message || '');
  console.error(`Gemini request failed (status ${status ?? 'none'}${error?.name ? `, ${error.name}` : ''})`); // never log the message: it may echo request details

  if (status === 401 || status === 403 || (status === 400 && /api[ _]?key/i.test(text))) {
    return new AssistantError(502, 'ASSISTANT_AUTH_ERROR', "The server's Gemini API key was rejected. Check the server configuration.");
  }
  if (status === 404) {
    return new AssistantError(502, 'ASSISTANT_MODEL_UNAVAILABLE', "The configured Gemini model isn't available. Check GEMINI_MODEL on the server.");
  }
  if (status === 429) {
    return new AssistantError(429, 'ASSISTANT_RATE_LIMITED', 'The AI service is busy right now. Wait a moment and try again.', { retryable: true });
  }
  if (status !== null && status >= 500) {
    return new AssistantError(502, 'ASSISTANT_UNAVAILABLE', 'The AI service is having problems. Please try again.', { retryable: true });
  }
  if (status !== null) {
    return new AssistantError(502, 'ASSISTANT_REQUEST_REJECTED', 'The AI service rejected this request.');
  }
  if (error?.name === 'AbortError' || /timed? ?out|deadline/i.test(text)) {
    return new AssistantError(504, 'ASSISTANT_TIMEOUT', 'The AI service took too long to answer. Please try again.', { retryable: true });
  }
  return new AssistantError(502, 'ASSISTANT_UNAVAILABLE', "Couldn't reach the AI service. Please try again.", { retryable: true });
}
