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

async function request(path, { params, timeoutMs = 10000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}${buildQueryString(params)}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new ApiError('The request took too long. Please try again.', { code: 'TIMEOUT', retryable: true });
    }
    throw new ApiError(`Could not reach the server at ${API_BASE_URL}.`, { code: 'NETWORK_ERROR', retryable: true });
  } finally {
    clearTimeout(timer);
  }

  let body = null;
  try {
    body = await response.json();
  } catch {
    // Non-JSON body; handled below.
  }

  if (!response.ok) {
    throw new ApiError(body?.error?.message || `Request failed (${response.status}).`, {
      status: response.status,
      code: body?.error?.code || 'HTTP_ERROR',
      retryable: response.status >= 500,
    });
  }

  return body;
}

// --- Endpoints -----------------------------------------------------------

// Course info, the 9 assessments and class statistics.
export async function getCourse() {
  return (await request('/api/course')).data;
}

// One page of students: { data, pagination, filters }. The server caps `limit` at 20.
export function getStudents({ page = 1, limit = 20, search, belowGrade } = {}) {
  return request('/api/students', { params: { page, limit, search, belowGrade } });
}

// One student's full detail. The server deliberately takes ~5s, so allow 20s.
export async function getStudent(id) {
  return (await request(`/api/students/${id}`, { timeoutMs: 20000 })).data;
}
