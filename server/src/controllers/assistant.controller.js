import { randomUUID } from 'node:crypto';
import { parseChatRequest } from '../services/assistant/assistant.service.js';

export function createAssistantController(assistantService) {
  return {
    async chat(req, res) {
      // TEMP_DEBUG_LOGGING: remove after diagnosing 502 / empty-response issue
      const requestId = randomUUID().slice(0, 8);
      const bodyKeys = req.body && typeof req.body === 'object' ? Object.keys(req.body) : [];
      const rawMessageLen = typeof req.body?.message === 'string' ? req.body.message.length : null;
      const rawHistoryCount = Array.isArray(req.body?.history) ? req.body.history.length : null;
      console.log(
        `[assistant:req] ${JSON.stringify({
          requestId,
          timestamp: new Date().toISOString(),
          method: req.method,
          path: req.originalUrl || req.path,
          bodyKeys,
          messageLength: rawMessageLen,
          historyCount: rawHistoryCount,
        })}`,
      );

      try {
        const { message, history } = parseChatRequest(req.body);

        // Stop paying for a Gemini call nobody is waiting for (app cancelled / went away).
        const controller = new AbortController();
        res.on('close', () => {
          if (!res.writableFinished) controller.abort();
        });

        const data = await assistantService.chat({ message, history, signal: controller.signal, requestId });
        if (!controller.signal.aborted) {
          // TEMP_DEBUG_LOGGING
          console.log(
            `[assistant:res] ${JSON.stringify({
              requestId,
              status: 200,
              responseKeys: data && typeof data === 'object' ? Object.keys(data) : [],
              hasReply: typeof data?.reply === 'string' && data.reply.length > 0,
              replyLength: typeof data?.reply === 'string' ? data.reply.length : 0,
              resultsCount: Array.isArray(data?.results) ? data.results.length : 0,
              hasAction: Boolean(data?.action),
              refused: Boolean(data?.refused),
            })}`,
          );
          res.json({ data });
        }
      } catch (error) {
        // TEMP_DEBUG_LOGGING
        console.error(
          `[assistant:err] ${JSON.stringify({
            requestId,
            status: error?.status ?? 500,
            code: error?.code ?? error?.name ?? 'UNKNOWN_ERROR',
            message: String(error?.message || 'Unknown error').slice(0, 300),
          })}`,
        );
        throw error;
      }
    },
  };
}
