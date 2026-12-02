// The API caps `limit` at 20, which is also the page size the brief asks for.
export const PAGE_SIZE = 20;

// Mirrors the server's AT_RISK_THRESHOLD (current grade below 60).
export const AT_RISK_THRESHOLD = 60;

export const SEARCH_DEBOUNCE_MS = 350;

// How many times a retryable failure (e.g. a simulated 503) is retried automatically
// before the user sees an error state with a manual Retry button.
export const AUTO_RETRIES = 2;

// Gradebook filters. `params` are merged into GET /api/students.
export const GRADEBOOK_FILTERS = [
  { key: 'all', label: 'All students', params: {} },
  { key: 'below60', label: `Below ${AT_RISK_THRESHOLD}%`, params: { belowGrade: AT_RISK_THRESHOLD } },
  { key: 'missing', label: 'Missing work', params: { hasMissing: true } },
  { key: 'pending', label: 'Pending grading', params: { hasPending: true } },
];

export const FILTER_BY_KEY = Object.fromEntries(GRADEBOOK_FILTERS.map((f) => [f.key, f]));

// Roughly how long GET /api/students/:id takes (used only to pace the loading bar).
export const STUDENT_DETAIL_EXPECTED_MS = 5000;

// Work-status filters the assistant can apply (optionally for one assessment). Mirrors the server.
export const WORK_STATUS_KEYS = ['missing', 'pending', 'late'];

// Kinds of assessment the assistant can scope a work-status filter to (e.g. pending assignments). Mirrors the server.
export const ASSESSMENT_TYPE_KEYS = ['quiz', 'assignment', 'midterm'];
