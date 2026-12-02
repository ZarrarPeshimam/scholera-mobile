import { useCallback, useEffect, useRef, useState } from 'react';
import { AUTO_RETRIES, FILTER_BY_KEY, PAGE_SIZE } from '../constants/gradebook';
import { getStudents } from '../services/api';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const INITIAL = {
  status: 'loading', // 'loading' (no data yet) | 'ready' | 'error' (first page failed)
  items: [],
  pagination: null,
  error: null,
  isRefreshing: false,
  refreshError: null, // pull-to-refresh failed; old data is kept
  isLoadingMore: false,
  loadMoreError: null, // next page failed; loaded pages are kept
};

// Paginated, searchable, filterable list of students (pages of 20).
//  - A new search/filter resets the list and cancels anything in flight.
//  - loadMore() ignores calls while a request is running, so duplicate pages can't be requested.
//  - Failed refreshes / page loads never throw away rows that are already loaded.
// `workFilter` ({ status, assessmentId|null, assessmentType?, belowGrade? }) is the optional assistant filter,
// e.g. missing + quiz-5, or pending + any assignment + below 60%. It is sent to the API as-is, so the
// Gradebook shows exactly the students the assistant described.
export function useGradebook({ search, filterKey, workFilter = null }) {
  const [state, setState] = useState(INITIAL);

  const stateRef = useRef(state);
  stateRef.current = state;
  const queryRef = useRef({ search, filterKey, workFilter });
  queryRef.current = { search, filterKey, workFilter };
  const workKey = workFilter ? `${workFilter.status}|${workFilter.assessmentId ?? ''}|${workFilter.assessmentType ?? ''}|${workFilter.belowGrade ?? ''}` : '';
  const generation = useRef(0); // bumped whenever the list is reset/refreshed; late responses are dropped
  const abortRef = useRef(null);
  const loadingMoreRef = useRef(false); // synchronous guard (state updates are async)

  const fetchPage = useCallback((page, signal) => {
    const { search: q, filterKey: key, workFilter: work } = queryRef.current;
    return getStudents({
      page,
      limit: PAGE_SIZE,
      search: q || undefined,
      ...FILTER_BY_KEY[key].params,
      ...(work
        ? {
            status: work.status,
            assessmentId: work.assessmentId || undefined,
            assessmentType: work.assessmentType || undefined,
            ...(work.belowGrade !== null && work.belowGrade !== undefined ? { belowGrade: work.belowGrade } : {}),
          }
        : {}),
      signal,
    });
  }, []);

  // Fetch page 1 with automatic retries for retryable failures.
  const fetchFirstPage = useCallback(
    async (gen, signal) => {
      let attempt = 0;
      for (;;) {
        try {
          return await fetchPage(1, signal);
        } catch (error) {
          if (gen !== generation.current || error.code === 'CANCELLED') throw error;
          if (error.retryable && attempt < AUTO_RETRIES) {
            attempt += 1;
            await wait(400 * attempt);
            if (gen !== generation.current) throw error;
            continue;
          }
          throw error;
        }
      }
    },
    [fetchPage],
  );

  const begin = useCallback(() => {
    const gen = ++generation.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    loadingMoreRef.current = false;
    return { gen, signal: controller.signal };
  }, []);

  // Full (re)load of page 1 for the current query. Clears the list because the query changed.
  const loadFirst = useCallback(async () => {
    const { gen, signal } = begin();
    setState(INITIAL);
    try {
      const response = await fetchFirstPage(gen, signal);
      if (gen !== generation.current) return;
      setState({ ...INITIAL, status: 'ready', items: response.data, pagination: response.pagination });
    } catch (error) {
      if (gen !== generation.current || error.code === 'CANCELLED') return;
      setState({ ...INITIAL, status: 'error', error });
    }
  }, [begin, fetchFirstPage]);

  // Pull-to-refresh: keeps current rows visible; on failure keeps them and reports refreshError.
  const refresh = useCallback(async () => {
    if (stateRef.current.items.length === 0) return loadFirst();
    const { gen, signal } = begin();
    setState((s) => ({ ...s, isRefreshing: true, refreshError: null, isLoadingMore: false, loadMoreError: null }));
    try {
      const response = await fetchFirstPage(gen, signal);
      if (gen !== generation.current) return;
      setState({ ...INITIAL, status: 'ready', items: response.data, pagination: response.pagination });
    } catch (error) {
      if (gen !== generation.current || error.code === 'CANCELLED') return;
      setState((s) => ({ ...s, isRefreshing: false, refreshError: error }));
    }
  }, [begin, fetchFirstPage, loadFirst]);

  // Next page. `force` is used by the footer Retry button (automatic calls stop after a failure).
  const loadMore = useCallback(
    async ({ force = false } = {}) => {
      const s = stateRef.current;
      if (loadingMoreRef.current) return;
      if (s.status !== 'ready' || s.isRefreshing || !s.pagination?.hasNextPage) return;
      if (s.loadMoreError && !force) return;

      loadingMoreRef.current = true;
      const gen = generation.current;
      const signal = abortRef.current?.signal;
      const nextPage = s.pagination.page + 1;
      setState((prev) => ({ ...prev, isLoadingMore: true, loadMoreError: null }));

      try {
        const response = await fetchPage(nextPage, signal);
        if (gen !== generation.current) return;
        setState((prev) => {
          const seen = new Set(prev.items.map((item) => item.id));
          const fresh = response.data.filter((item) => !seen.has(item.id));
          return { ...prev, items: [...prev.items, ...fresh], pagination: response.pagination, isLoadingMore: false };
        });
      } catch (error) {
        if (gen !== generation.current || error.code === 'CANCELLED') return;
        setState((prev) => ({ ...prev, isLoadingMore: false, loadMoreError: error }));
      } finally {
        if (gen === generation.current) loadingMoreRef.current = false;
      }
    },
    [fetchPage],
  );

  // A different search or filter starts a fresh list.
  useEffect(() => {
    loadFirst();
    return () => {
      generation.current += 1;
      abortRef.current?.abort();
    };
  }, [search, filterKey, workKey, loadFirst]);

  return { ...state, retry: loadFirst, refresh, loadMore };
}
