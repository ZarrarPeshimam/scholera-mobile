import { AppError } from '../../utils/errors.js';

// Errors the assistant endpoint is allowed to show to the app. `details.retryable`
// tells the mobile app whether a Retry button makes sense.
export class AssistantError extends AppError {
  constructor(status, code, message, { retryable = false } = {}) {
    super(status, code, message, { retryable });
    this.name = 'AssistantError';
  }
}

// Thrown by tool argument validation. Reported to the model so it can correct itself.
export class ToolArgError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ToolArgError';
  }
}
