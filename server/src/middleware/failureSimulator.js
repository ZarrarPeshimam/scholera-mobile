import { AppError } from '../utils/errors.js';

// Randomly rejects a fraction of requests with a 503 so the mobile app's
// error / retry handling can be exercised. `random` is injectable for tests.
export function failureSimulator({ rate, random = Math.random }) {
  return (req, res, next) => {
    if (rate > 0 && random() < rate) {
      // Header lets logs and curl distinguish simulated failures from real bugs.
      res.set('X-Simulated-Failure', 'true');
      return next(
        new AppError(503, 'SIMULATED_FAILURE', 'Simulated server failure. This is intentional - please retry.'),
      );
    }
    next();
  };
}
