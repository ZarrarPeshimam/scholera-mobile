// One line per request, written when the response finishes:
//   2026-11-30T10:00:00.000Z GET /api/students?page=1 200 12ms
export function requestLogger({ enabled = true } = {}) {
  return (req, res, next) => {
    if (!enabled) return next();

    const startedAt = process.hrtime.bigint();

    res.on('close', () => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
      const outcome = res.writableFinished ? res.statusCode : 'ABORTED';
      const simulated = res.getHeader('X-Simulated-Failure') ? ' [simulated failure]' : '';
      console.log(
        `${new Date().toISOString()} ${req.method} ${req.originalUrl} ${outcome} ${durationMs.toFixed(0)}ms${simulated}`,
      );
    });

    next();
  };
}
