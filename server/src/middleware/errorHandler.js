import { AppError } from '../utils/errors.js';

// Unknown routes -> 404 in the same JSON shape as every other error.
export function notFoundHandler(req, res, next) {
  next(new AppError(404, 'NOT_FOUND', `Route not found: ${req.method} ${req.originalUrl}`));
}

// Every error leaves the API as: { "error": { "code", "message", "status", "details"? } }
// eslint-disable-next-line no-unused-vars -- Express identifies error handlers by their 4 arguments
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  const isKnown = err instanceof AppError;
  const status = isKnown ? err.status : err.status || err.statusCode || 500;

  // Only log real bugs; simulated failures and 4xx are expected noise.
  if (!isKnown && status >= 500) console.error(err);

  res.status(status).json({
    error: {
      code: isKnown ? err.code : status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST',
      // Never leak internals of unexpected errors to clients.
      message: isKnown || status < 500 ? err.message : 'Internal server error',
      status,
      ...(isKnown && err.details ? { details: err.details } : {}),
    },
  });
}
