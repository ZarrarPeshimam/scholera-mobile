import 'dotenv/config';

// All server settings live here. Every value has a default, so the server runs
// with no .env file at all (see ../.env.example for the available variables).

const toNumber = (value, fallback) => {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const toBoolean = (value, fallback = false) =>
  value === undefined ? fallback : ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());

const toProbability = (value, fallback) => Math.min(1, Math.max(0, toNumber(value, fallback)));

// Either the env var or the `--high-failure` CLI flag (works the same on Windows, macOS and Linux).
const highFailureMode = toBoolean(process.env.HIGH_FAILURE_MODE) || process.argv.includes('--high-failure');
const normalFailureRate = toProbability(process.env.FAILURE_RATE, 0.1);
const highFailureRate = toProbability(process.env.HIGH_FAILURE_RATE, 0.6);

// The key is read from the environment only (server/.env or the shell). It is never logged,
// never sent to the mobile app. The .env.example placeholder counts as "not set".
const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
const hasGeminiKey = geminiKey !== '' && !geminiKey.startsWith('your_');

const rawModel = (process.env.GEMINI_MODEL || '').trim();
const geminiModel = rawModel && !rawModel.startsWith('your_') ? rawModel : 'gemini-2.5-flash';

export const config = {
  port: toNumber(process.env.PORT, 4000),
  logRequests: process.env.NODE_ENV !== 'test' && toBoolean(process.env.LOG_REQUESTS, true),
  failure: {
    highFailureMode,
    normalRate: normalFailureRate,
    highRate: highFailureRate,
    // The rate actually used by the failure simulator.
    rate: highFailureMode ? highFailureRate : normalFailureRate,
  },
  studentDetail: {
    delayMs: toNumber(process.env.STUDENT_DETAIL_DELAY_MS, 5000),
    jitterMs: 250, // +/- so "approximately five seconds" is not exactly 5000 every time
  },
  gemini: {
    apiKey: hasGeminiKey ? geminiKey : null,
    model: geminiModel,
    timeoutMs: toNumber(process.env.GEMINI_TIMEOUT_MS, 20000),
    maxToolRounds: 4,
    rateLimitPerMinute: toNumber(process.env.ASSISTANT_RATE_LIMIT_PER_MINUTE, 30),
  },
};
