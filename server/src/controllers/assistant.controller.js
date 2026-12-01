import { parseChatRequest } from '../services/assistant/assistant.service.js';

export function createAssistantController(assistantService) {
  return {
    async chat(req, res) {
      const { message, history } = parseChatRequest(req.body);

      // Stop paying for a Gemini call nobody is waiting for (app cancelled / went away).
      const controller = new AbortController();
      res.on('close', () => {
        if (!res.writableFinished) controller.abort();
      });

      const data = await assistantService.chat({ message, history, signal: controller.signal });
      if (!controller.signal.aborted) res.json({ data });
    },
  };
}
