import { AppError } from '../utils/errors.js';

// Fixed-window, per-IP, in-memory limiter. Protects the Gemini quota; not a security boundary.
export function rateLimit({ perMinute, now = Date.now }) {
  const windows = new Map();
  return (req, res, next) => {
    if (!(perMinute > 0)) return next();
    const t = now();
    const key = req.ip || 'unknown';
    const w = windows.get(key);
    if (!w || t - w.start >= 60_000) {
      windows.set(key, { start: t, count: 1 });
      return next();
    }
    w.count += 1;
    if (w.count > perMinute) {
      const retryAfter = Math.ceil((60_000 - (t - w.start)) / 1000);
      res.set('Retry-After', String(retryAfter));
      return next(new AppError(429, 'ASSISTANT_RATE_LIMITED', `Too many questions. Try again in ${retryAfter} seconds.`, { retryable: true }));
    }
    next();
  };
}
