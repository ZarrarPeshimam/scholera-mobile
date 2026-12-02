import { Platform } from 'react-native';

// Where the Express server lives, from the app's point of view:
//   - Android emulator: the host machine is 10.0.2.2 (localhost would be the emulator itself)
//   - iOS simulator / web: localhost works
//   - A physical phone (Expo Go): set EXPO_PUBLIC_API_URL in mobile/.env to
//     your computer's LAN address, e.g. http://192.168.1.20:4000
const DEFAULT_BASE_URL = Platform.OS === 'android' ? 'http://10.0.2.2:4000' : 'http://localhost:4000';

export const API_BASE_URL = (process.env.EXPO_PUBLIC_API_URL || DEFAULT_BASE_URL).replace(/\/$/, '');

// Every failure (network, timeout, HTTP error) becomes an ApiError, so screens
// only need one catch shape. `retryable` is true for failures worth retrying
// (timeouts, no connection, 5xx incl. the server's simulated 503s).
export class ApiError extends Error {
  constructor(message, { status = null, code = 'UNKNOWN_ERROR', retryable = false } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

function buildQueryString(params = {}) {
  const query = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
  return query ? `?${query}` : '';
}

async function request(path, { params, timeoutMs = 10000, signal, method = 'GET', body: payload } = {}) {
  // `signal` lets callers cancel a request that is no longer needed (e.g. a stale search).
  if (signal?.aborted) throw new ApiError('Request cancelled.', { code: 'CANCELLED' });

  const controller = new AbortController();
  let cancelled = false;
  const onAbort = () => {
    cancelled = true;
    controller.abort();
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let response;
    try {
      response = await fetch(`${API_BASE_URL}${path}${buildQueryString(params)}`, {
        method,
        headers: payload === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: payload === undefined ? undefined : JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (error) {
      if (cancelled) throw new ApiError('Request cancelled.', { code: 'CANCELLED' });
      if (error.name === 'AbortError') {
        throw new ApiError('The request took too long. Please try again.', { code: 'TIMEOUT', retryable: true });
      }
      throw new ApiError(
        `Could not reach the server at ${API_BASE_URL}. Make sure the backend is running, and if you are on a physical device, set EXPO_PUBLIC_API_URL to your computer's LAN IP.`,
        { code: 'NETWORK_ERROR', retryable: true }
      );
    } finally {
      clearTimeout(timer);
    }

    let body = null;
    try {
      body = await response.json();
    } catch {
      // Non-JSON body; handled below.
    }
    if (cancelled) throw new ApiError('Request cancelled.', { code: 'CANCELLED' });

    if (!response.ok) {
      throw new ApiError(body?.error?.message || `Request failed (${response.status}).`, {
        status: response.status,
        code: body?.error?.code || 'HTTP_ERROR',
        // The server says explicitly whether a retry makes sense (e.g. AI rate limits); default to 5xx.
        retryable: body?.error?.details?.retryable ?? response.status >= 500,
      });
    }

    if (body === null) {
      throw new ApiError('The server sent an unreadable response.', { status: response.status, code: 'INVALID_RESPONSE', retryable: true });
    }

    return body;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}

// --- Endpoints -----------------------------------------------------------

// Course info, the 9 assessments and class statistics.
export async function getCourse({ signal } = {}) {
  return (await request('/api/course', { signal })).data;
}

// One page of students: { data, pagination, filters }. The server caps `limit` at 20.
// `hasMissing` / `hasPending` (pass true to enable) filter to students with that kind of work.
// `status` (missing | pending | late) with an optional `assessmentId` filters to one kind of work.
export function getStudents({ page = 1, limit = 20, search, belowGrade, hasMissing, hasPending, status, assessmentId, assessmentType, signal } = {}) {
  return request('/api/students', {
    params: { page, limit, search, belowGrade, hasMissing: hasMissing || undefined, hasPending: hasPending || undefined, status, assessmentId, assessmentType },
    signal,
  });
}

// One student's full detail. The server deliberately takes ~5s, so allow 20s.
export async function getStudent(id, { signal } = {}) {
  return (await request(`/api/students/${id}`, { timeoutMs: 20000, signal })).data;
}

// Ask the class assistant. `history` is a short list of { role: 'user' | 'assistant', text, context? }
// (`context` is the server-made description of the students an earlier answer was about).
// Returns { reply, results, action, refused }; the caller must validate `action` before using it.
// Generous timeout: the server may call Gemini several times for one question.
export async function postAssistantChat({ message, history = [], signal }) {
  const res = await request('/api/assistant/chat', { method: 'POST', body: { message, history }, timeoutMs: 45000, signal });
  const data = res?.data;
  // TEMP_DEBUG_LOGGING
  console.log('[mobile:api:assistant]', {
    topLevelKeys: res && typeof res === 'object' ? Object.keys(res) : [],
    dataKeys: data && typeof data === 'object' ? Object.keys(data) : [],
    hasReply: typeof data?.reply === 'string' && data.reply.trim().length > 0,
    replyLength: typeof data?.reply === 'string' ? data.reply.length : 0,
  });
  return data;
}
