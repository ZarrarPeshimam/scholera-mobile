import { useCallback, useEffect, useRef, useState } from 'react';
import { AUTO_RETRIES } from '../constants/gradebook';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Loads one resource with loading / error / refresh states.
//  - Retryable failures (timeouts, 5xx incl. simulated 503s) are retried automatically a couple of times.
//  - refresh() keeps the existing data on screen; if it fails, `refreshError` is set and data is preserved.
//  - Stale responses and cancelled requests are ignored.
export function useResource(fetcher, { autoRetries = AUTO_RETRIES, deps = [] } = {}) {
  const [state, setState] = useState({
    status: 'loading', // 'loading' | 'success' | 'error'
    data: null,
    error: null,
    refreshError: null,
    isRefreshing: false,
    retryAttempt: 0,
  });

  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const dataRef = useRef(null);
  const requestId = useRef(0);
  const abortRef = useRef(null);

  const run = useCallback(
    async (mode) => {
      const id = ++requestId.current;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (mode === 'initial') {
        setState((s) => ({ ...s, status: 'loading', error: null, refreshError: null, isRefreshing: false, retryAttempt: 0 }));
      } else {
        setState((s) => ({ ...s, isRefreshing: true, refreshError: null }));
      }

      let attempt = 0;
      for (;;) {
        try {
          const data = await fetcherRef.current({ signal: controller.signal });
          if (id !== requestId.current) return;
          dataRef.current = data;
          setState({ status: 'success', data, error: null, refreshError: null, isRefreshing: false, retryAttempt: 0 });
          return;
        } catch (error) {
          if (id !== requestId.current || error.code === 'CANCELLED') return;
          if (error.retryable && attempt < autoRetries) {
            attempt += 1;
            setState((s) => ({ ...s, retryAttempt: attempt }));
            await wait(400 * attempt);
            if (id !== requestId.current) return;
            continue;
          }
          setState((s) =>
            mode === 'initial'
              ? { ...s, status: 'error', error, isRefreshing: false, retryAttempt: 0 }
              : { ...s, isRefreshing: false, refreshError: error, retryAttempt: 0 },
          );
          return;
        }
      }
    },
    [autoRetries],
  );

  useEffect(() => {
    dataRef.current = null;
    run('initial');
    return () => {
      requestId.current += 1;
      abortRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, ...deps]);

  const retry = useCallback(() => run('initial'), [run]);
  // Pull-to-refresh: keep showing existing data; fall back to a full reload if there is none.
  const refresh = useCallback(() => run(dataRef.current ? 'refresh' : 'initial'), [run]);

  return { ...state, retry, refresh };
}
