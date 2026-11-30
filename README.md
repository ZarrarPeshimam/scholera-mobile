# Scholera Course Dashboard

A mobile dashboard for professors (React Native + Expo) backed by a fake Express API.

> **Status: Phase 1 of the build is complete (project setup + fake backend API).**
> The dashboard UI and the Gemini assistant are not built yet, so the mobile app is only a connectivity check for now.

## Project structure

```
scholera-mobile/
  package.json          Convenience scripts only (server/ and mobile/ are independent npm projects)
  README.md
  server/               Node.js + Express fake API (in-memory data, no database)
    src/
      data/             Course definition, seeded random generator, fake students
      routes/           URL -> controller wiring
      controllers/      HTTP only: validate input, call a service, send JSON
      services/         Business logic: grade calculation, student queries, course stats
      middleware/       Failure simulation, latency, request logging, error handling
      utils/            AppError, small number helpers
      app.js            Builds the Express app (a factory, so tests can configure it)
      config.js         Reads settings from environment variables
      index.js          Starts the server
    test/               node:test suites (grading rules, data, HTTP API)
    .env.example
  mobile/               Expo (SDK 58) app, plain JavaScript
    App.js
    src/{screens,components,navigation,services,hooks,utils}
    .env.example
```

## Prerequisites

- Node.js 20 or newer (developed on Node 22)
- For the mobile app: the Expo Go app on a phone, or an Android emulator / iOS simulator

## Running the backend

```bash
cd server
npm install
npm start            # http://localhost:4000
```

Or from the repo root: `npm run install:all`, then `npm run server`.

| Command | What it does |
| --- | --- |
| `npm start` | Normal mode: ~10% of `/api` requests fail |
| `npm run start:high-failure` | High-failure mode: ~60% of `/api` requests fail |
| `npm run dev` | Restarts automatically when files change |
| `npm test` | Runs the automated tests (no server needed) |

Every setting is optional. To override, copy `server/.env.example` to `server/.env`:

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `4000` | Port to listen on |
| `FAILURE_RATE` | `0.1` | Share of `/api` requests that fail in normal mode |
| `HIGH_FAILURE_MODE` | `false` | `true` switches to `HIGH_FAILURE_RATE` (same as `--high-failure`) |
| `HIGH_FAILURE_RATE` | `0.6` | Failure share in high-failure mode |
| `STUDENT_DETAIL_DELAY_MS` | `5000` | Latency of `GET /api/students/:id` (plus or minus 250 ms jitter) |
| `LOG_REQUESTS` | `true` | One log line per request |

## Running the mobile app

```bash
cd mobile
npm install
npx expo start
```

Then press `a` (Android emulator), `i` (iOS simulator), or scan the QR code with Expo Go.

The app has to know where the server is:

- **Android emulator**: works out of the box (`http://10.0.2.2:4000`).
- **iOS simulator**: works out of the box (`http://localhost:4000`).
- **Physical phone**: `localhost` is the phone itself, so copy `mobile/.env.example` to `mobile/.env`, set `EXPO_PUBLIC_API_URL` to your computer's LAN address (e.g. `http://192.168.1.20:4000`), and make sure both devices are on the same Wi-Fi. Restart `expo start` after changing it.

## API reference

All responses are JSON. Errors always look like `{ "error": { "code", "message", "status", "details"? } }`.

| Endpoint | Notes |
| --- | --- |
| `GET /health` | Server status and active failure settings. **Never fails randomly.** |
| `GET /api/course` | Course info, the 9 assessments, grading policy, class statistics |
| `GET /api/students?page=1&limit=20` | Paginated students, each with all 9 results (powers the gradebook). `limit` is 1-20, default 20 |
| `GET /api/students?search=<name>` | Case-insensitive name match |
| `GET /api/students?belowGrade=60` | Students whose current grade is below the value (0-100) |
| `GET /api/students/:id` | One student in detail with missing / pending / late summaries. **Takes about 5 seconds.** |

`search`, `belowGrade`, `page` and `limit` can be combined. Filters are applied first, then pagination, so `pagination.total` describes the filtered set.

### `GET /api/students?page=1&limit=20`

```json
{
  "data": [
    {
      "id": 4,
      "name": "Ava Patel",
      "email": "ava.patel@students.example.edu",
      "results": [
        { "assessmentId": "quiz-1", "status": "graded", "score": 8, "maxScore": 10,
          "daysLate": null, "latePenaltyPercent": null, "percentage": 80, "countsTowardGrade": true },
        { "assessmentId": "quiz-2", "status": "missing", "score": null, "maxScore": 10,
          "daysLate": null, "latePenaltyPercent": null, "percentage": 0, "countsTowardGrade": true }
      ],
      "currentGrade": 62.46,
      "countedWeight": 86.67
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 45, "totalPages": 3, "hasNextPage": true, "hasPreviousPage": false },
  "filters": { "search": null, "belowGrade": null }
}
```

(`results` is trimmed here; the real response has all 9.) A page past the end returns `data: []` with a 200, not an error.

### `GET /api/students/4` (after about 5 seconds)

Same student object as above, but each result also carries `name`, `type` and `weight`, plus:

```json
{
  "summary": {
    "gradedCount": 6, "lateCount": 1, "missingCount": 1, "pendingCount": 1,
    "lateWork":    [{ "assessmentId": "assignment-2", "name": "Assignment 2", "daysLate": 1, "latePenaltyPercent": 10 }],
    "missingWork": [{ "assessmentId": "quiz-2", "name": "Quiz 2" }],
    "pendingWork": [{ "assessmentId": "assignment-3", "name": "Assignment 3" }]
  }
}
```

### `GET /api/course` (trimmed)

```json
{
  "data": {
    "id": "cs201-fall-2026", "code": "CS 201", "name": "Data Structures and Algorithms",
    "term": "Fall 2026", "instructor": "Dr. Meera Iyer", "studentCount": 45,
    "assessments": [{ "id": "quiz-1", "name": "Quiz 1", "type": "quiz", "maxScore": 10, "weight": 6 }],
    "gradingPolicy": { "categoryWeights": { "quiz": 30, "assignment": 40, "midterm": 30 },
                       "latePenaltyPerDayPercent": 10, "maxLatePenaltyPercent": 50 },
    "stats": {
      "averageGrade": 74.07, "medianGrade": 77.65, "highestGrade": 99.4, "lowestGrade": 43.08,
      "atRisk": { "threshold": 60, "count": 10 },
      "gradeDistribution": [{ "label": "0-59", "count": 10 }, { "label": "60-69", "count": 8 }],
      "pendingResultCount": 32,
      "assessments": [{ "assessmentId": "quiz-1", "statusCounts": { "graded": 40, "late": 1, "missing": 4, "pending": 0 }, "averagePercentage": 74.89 }]
    }
  }
}
```

### Simulated failure

```
HTTP/1.1 503 Service Unavailable
X-Simulated-Failure: true

{ "error": { "code": "SIMULATED_FAILURE", "message": "Simulated server failure. This is intentional - please retry.", "status": 503 } }
```

## Testing the API

```bash
cd server && npm test        # 38 automated tests
```

By hand (restart the server with `FAILURE_RATE=0 npm start` to avoid random 503s while exploring):

```bash
curl localhost:4000/health
curl localhost:4000/api/course
curl "localhost:4000/api/students?page=2&limit=20"
curl "localhost:4000/api/students?search=patel"
curl "localhost:4000/api/students?belowGrade=60"
time curl localhost:4000/api/students/4        # ~5 seconds
```

Count failures in either mode:

```bash
for i in $(seq 1 200); do curl -s -o /dev/null -w "%{http_code}\n" localhost:4000/api/course; done | sort | uniq -c
```

The server logs one line per request; simulated failures are tagged:

```
2026-11-30T10:00:00.000Z GET /api/course 503 1ms [simulated failure]
```

## Grade calculation

All grading lives in one function, `gradeStudent()` in `server/src/services/grade.service.js`. Nothing else calculates grades.

**Weights.** Quizzes 30% (5 quizzes, 6% each), assignments 40% (3 assignments, 13.33% each), midterm 30%. Items inside a category are weighted equally.

**Each result becomes a percentage:**

| Status | Percentage used | Counts toward grade? |
| --- | --- | --- |
| `graded` | `score / maxScore` | Yes |
| `late` | `score / maxScore`, reduced by 10% per day late (max 50% reduction) | Yes |
| `missing` | 0 | Yes |
| `pending` (not graded yet) | none | **No** |

**Current grade** = `sum(weight x percentage) / sum(weight)` over the counted items only. Dividing by the counted weight is the normalisation: pending items are removed and the remaining weights are scaled to add up to 100%. `countedWeight` reports how much of the course the grade is based on (100 = nothing pending). If nothing is graded yet, `currentGrade` is `null`.

Worked example (student #4): Quiz 2 missing (counts as 0), Assignment 2 one day late (75/100 becomes 67.5), Assignment 3 pending (excluded). The weighted sum is 5413.33 over a counted weight of 86.67, which gives **62.46**.

## Assumptions

1. **Late penalty is multiplicative.** "Lose 10% per day" is read as 10% of the *earned score* per day, so 80/100 two days late becomes 64. The alternative reading (subtract 10 percentage points of the maximum per day) would give 60. It is a one-line change in `evaluateResult()`.
2. **Pending work is excluded, not penalised.** A student's grade is "so far", based only on work that has been graded or is missing.
3. **Equal weights within a category.**
4. **Late days beyond 5 are possible in the data** (up to 8) so the 50% cap is exercised.
5. **"At risk" means current grade below 60**, matching the `belowGrade=60` example. Students with no grade yet are never "below" a threshold.
6. **`limit` is capped at 20** (a larger value returns a 400) so the "pages of 20" requirement can't be bypassed.
7. **Simulated failures happen before the 5 second delay**, so a failing request returns immediately instead of after 5 seconds. Failures apply to every `/api` route except `/health`.
8. **Data is deterministic.** It is generated from a fixed seed, so every run (and every machine) sees the same 45 students. It is intentionally tuned to look like a real class (average about 74, 10 students below 60).

## Known limitations (Phase 1)

- The server is stateless and in-memory; restarting changes nothing because the data is seeded.
- The mobile app has no retry logic yet; the API service only classifies errors as retryable.
- No authentication, by design (out of scope for this assignment).

## Omitted scope

To be completed as the later phases land (dashboard UI, Gemini assistant, demo video).
