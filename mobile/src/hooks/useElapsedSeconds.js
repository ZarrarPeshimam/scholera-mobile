import { useEffect, useState } from 'react';

// Milliseconds elapsed since `active` became true; resets when it becomes false.
export function useElapsedMs(active, tickMs = 200) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!active) {
      setElapsed(0);
      return undefined;
    }
    const startedAt = Date.now();
    const timer = setInterval(() => setElapsed(Date.now() - startedAt), tickMs);
    return () => clearInterval(timer);
  }, [active, tickMs]);
  return elapsed;
}
