import express, { Router } from 'express';
import { createAssistantController } from '../controllers/assistant.controller.js';
import { rateLimit } from '../middleware/rateLimit.js';

export function createAssistantRouter({ assistantService, rateLimitPerMinute }) {
  const router = Router();
  const controller = createAssistantController(assistantService);

  // Small body limit: a question is at most 500 characters plus a short history.
  router.post('/chat', rateLimit({ perMinute: rateLimitPerMinute }), express.json({ limit: '32kb' }), controller.chat);
  return router;
}
