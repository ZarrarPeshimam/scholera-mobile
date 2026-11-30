// An error that is safe to show to API clients. Anything that is NOT an AppError
// is treated as an unexpected bug and returned as a generic 500.
export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
