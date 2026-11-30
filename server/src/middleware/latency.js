// Delays the request by `delayMs` (+/- jitterMs) before passing it on.
export function simulateLatency({ delayMs, jitterMs = 0 }) {
  return (req, res, next) => {
    const jitter = jitterMs ? (Math.random() * 2 - 1) * jitterMs : 0;
    const timer = setTimeout(next, Math.max(0, Math.round(delayMs + jitter)));

    // If the client gives up (timeout / navigates away) stop waiting.
    // Uses res 'close' (not req 'close', which also fires on normal GET completion in modern Node).
    res.on('close', () => clearTimeout(timer));
  };
}
