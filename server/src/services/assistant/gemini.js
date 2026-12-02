import { GoogleGenAI } from '@google/genai';
import { AssistantError } from './errors.js';

// Thin adapter around the official Google GenAI SDK. The rest of the assistant only
// sees a normalised { text, functionCalls, content } result, so tests can replace this
// whole file with a fake.

export function createGeminiClient({ apiKey, model, timeoutMs, fetch }) {
  if (!apiKey) return null;
  // `@google/genai` defaults to `v1`, which rejects `systemInstruction` and `tools` with 400.
  // Keep retries to 1 (2 attempts total) so the mobile client isn't left waiting up to 60s.
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      apiVersion: 'v1beta',
      timeout: timeoutMs,
      retryOptions: { attempts: 2 },
      ...(fetch ? { fetch } : {}),
    },
  });

  return {
    async generate({ systemInstruction, contents, tools, disableToolCalling = false, signal, requestId }) {
      // TEMP_DEBUG_LOGGING
      console.log(
        `[gemini:start] ${JSON.stringify({
          requestId: requestId ?? null,
          model,
          contentsCount: Array.isArray(contents) ? contents.length : 0,
          toolCount: Array.isArray(tools) ? tools.length : 0,
          disableToolCalling,
        })}`,
      );
      const hasTools = Array.isArray(tools) && tools.length > 0;
      const config = {
        systemInstruction,
        temperature: 0.2,
        maxOutputTokens: 1024,
        abortSignal: signal,
        ...(hasTools ? { tools: [{ functionDeclarations: tools }] } : {}),
        // mode NONE is only valid together with declared tools; a tool-less request cannot call functions anyway.
        ...(hasTools && disableToolCalling ? { toolConfig: { functionCallingConfig: { mode: 'NONE' } } } : {}),
      };
      let response;
      try {
        response = await ai.models.generateContent({
          model,
          contents,
          config,
        });
      } catch (error) {
        throw mapGeminiError(error, signal);
      }
      // TEMP_DEBUG_LOGGING
      const candidate0 = response?.candidates?.[0];
      const parts = Array.isArray(candidate0?.content?.parts) ? candidate0.content.parts : [];
      const fnNames = parts.filter((p) => p && typeof p.functionCall?.name === 'string').map((p) => p.functionCall.name);
      const textLen = parts
        .filter((p) => p && typeof p.text === 'string' && !p.thought)
        .map((p) => p.text)
        .join('')
        .trim().length;
      console.log(
        `[gemini:done] ${JSON.stringify({
          requestId: requestId ?? null,
          model,
          candidateCount: Array.isArray(response?.candidates) ? response.candidates.length : 0,
          finishReason: candidate0?.finishReason ?? null,
          blockReason: response?.promptFeedback?.blockReason ?? null,
          responseKeys: response && typeof response === 'object' ? Object.keys(response) : [],
          partCount: parts.length,
          functionCalls: fnNames,
          hasText: textLen > 0,
          textLength: textLen,
        })}`,
      );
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

function redactSecrets(text) {
  return String(text)
    .replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]')
    .replace(/\bAIza[0-9A-Za-z_-]{8,}\b/g, '[REDACTED]');
}

function parseErrorPayload(rawMessage) {
  const trimmed = String(rawMessage || '').trim();
  const jsonStart = trimmed.indexOf('{');
  if (jsonStart === -1) return null;
  try {
    return JSON.parse(trimmed.slice(jsonStart));
  } catch {
    return null;
  }
}

function formatGeminiErrorLog(error, status) {
  const parsed = error?.error && typeof error.error === 'object' ? { error: error.error } : parseErrorPayload(error?.message);
  const apiErr = parsed?.error && typeof parsed.error === 'object' ? parsed.error : parsed;

  const errorCode = apiErr?.status ?? apiErr?.code ?? error?.code ?? null;
  const rawMessage = apiErr?.message || error?.message || '';
  const message = rawMessage ? redactSecrets(rawMessage).slice(0, 500) : null;
  const details = Array.isArray(apiErr?.details) || (apiErr?.details && typeof apiErr.details === 'object')
    ? JSON.parse(redactSecrets(JSON.stringify(apiErr.details)))
    : null;

  return {
    status: status ?? apiErr?.code ?? null,
    name: error?.name || null,
    code: errorCode,
    message,
    ...(details ? { details } : {}),
  };
}

export function mapGeminiError(error, signal) {
  if (signal?.aborted) return new AssistantError(499, 'CANCELLED', 'Request cancelled.');

  const status = typeof error?.status === 'number' ? error.status : null;
  const text = String(error?.message || '');
  const logInfo = formatGeminiErrorLog(error, status);
  console.error(`Gemini request failed (status ${logInfo.status ?? 'none'}${logInfo.name ? `, ${logInfo.name}` : ''}): ${JSON.stringify(logInfo)}`);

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
