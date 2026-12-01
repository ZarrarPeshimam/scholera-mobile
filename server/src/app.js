import cors from 'cors';
import express from 'express';
import { config } from './config.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { failureSimulator } from './middleware/failureSimulator.js';
import { requestLogger } from './middleware/requestLogger.js';
import { createDefaultAssistantService } from './services/assistant/assistant.service.js';
import { createApiRouter } from './routes/index.js';
import { createAssistantRouter } from './routes/assistant.routes.js';

// A factory (instead of a module-level app) so tests can build an app with
// their own failure rate / delay without touching environment variables.
export function createApp(overrides = {}) {
  const options = {
    logRequests: config.logRequests,
    failureRate: config.failure.rate,
    highFailureMode: config.failure.highFailureMode,
    studentDetailDelayMs: config.studentDetail.delayMs,
    studentDetailJitterMs: config.studentDetail.jitterMs,
    assistantRateLimitPerMinute: config.gemini.rateLimitPerMinute,
    ...overrides,
  };

  const app = express();
  app.disable('x-powered-by');

  app.use(cors()); // lets Expo Web (a browser) call the API; native apps don't need it
  app.use(requestLogger({ enabled: options.logRequests }));

  // Outside /api on purpose: never fails randomly, so you can always check the server is up.
  app.get('/health', (req, res) => {
    res.json({
      status: 'ok',
      failureRate: options.failureRate,
      highFailureMode: options.highFailureMode,
      studentDetailDelayMs: options.studentDetailDelayMs,
    });
  });

  // Mounted BEFORE the failure simulator on purpose: the random 503s exist to exercise the
  // gradebook screens, and the assistant has its own real error handling (and costs money per call).
  app.use(
    '/api/assistant',
    createAssistantRouter({
      assistantService: options.assistantService ?? createDefaultAssistantService(),
      rateLimitPerMinute: options.assistantRateLimitPerMinute,
    }),
  );

  app.use('/api', failureSimulator({ rate: options.failureRate }), createApiRouter(options));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
