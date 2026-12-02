# Scholera Course Dashboard

A mobile dashboard for professors (React Native + Expo) backed by a fake Express API.

> **Status: Phases 1, 2 and 3 are implemented (fake backend API, mobile UI, Gemini "Ask the Class" assistant).**
> The assistant needs a Gemini API key on the server (see [Ask the Class](#ask-the-class-phase-3)). Everything else runs without one.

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
    App.js              Providers + navigation only
    src/
      screens/          Overview, Gradebook, StudentDetail, AskClass
      components/       Cards, badges, student row, search, filter chips, loading/error states
      navigation/       Bottom tabs (Overview, Gradebook, Ask Class) + student detail stack
      services/         api.js (all HTTP, errors, cancellation)
      hooks/            useResource, useGradebook (pagination/search/filter), useStudentDetail, CourseProvider
      utils/            Formatting, status presentation, course summary/insights
      constants/        Theme tokens, gradebook filters and page size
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
| `GET /api/students?hasMissing=true` | Students with at least one missing assessment (Phase 2 addition) |
| `GET /api/students?hasPending=true` | Students with at least one assessment pending grading (Phase 2 addition) |
| `GET /api/students/:id` | One student in detail with missing / pending / late summaries. **Takes about 5 seconds.** |

`search`, `belowGrade`, `hasMissing`, `hasPending`, `page` and `limit` can be combined. Filters are applied first, then pagination, so `pagination.total` describes the filtered set.

Phase 2 also added a derived `rollNumber` (e.g. `CS201-004`, from the student id) to every student object, because the seed data had none.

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
cd server && npm test        # 41 automated tests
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
- Mobile UI was verified by an Android bundle export, headless tests of the pagination/retry logic and API cross-checks, not on a physical device or emulator.
- No authentication, by design (out of scope for this assignment).

## Mobile app (Phase 2)

- **Overview**: course details, class average, students below 60%, missing / pending / late counts, grade distribution, insights and per-assessment breakdown. Everything is derived from `GET /api/course`.
- **Gradebook**: compact student cards (name, roll number, grade, missing/late/pending badges) with infinite scroll (20 per page), name search, filters (All, Below 60%, Missing work, Pending grading), pull-to-refresh and an expandable list of the nine scores. Failed refreshes or page loads keep the rows already loaded; duplicate page requests are prevented.
- **Student details**: `GET /api/students/:id` (about 5 seconds) with a progress/loading panel, automatic retry of simulated failures and a manual Retry.
- **Ask Class**: the AI assistant, see [Ask the Class](#ask-the-class-phase-3).
- Retryable failures (timeouts, 5xx incl. simulated 503s) are retried twice automatically before an error with a Retry button is shown.
- Layouts wrap and stack at large system font sizes; statuses are always written out as text.

## Ask the Class (Phase 3)

A course assistant for the instructor: ask in plain language, get answers grounded in the gradebook, and (after a tap) jump to the matching Gradebook filter or student.

### Configure Gemini (backend only)

```bash
cd server
cp .env.example .env     # then edit .env and set:
#   GEMINI_API_KEY=<your key from https://aistudio.google.com/apikey>
#   GEMINI_MODEL=gemini-2.5-flash       (optional; any Gemini model that supports function calling)
npm run dev
```

The key is read by the Express server only. It is never sent to, or bundled into, the mobile app (there is no `EXPO_PUBLIC_` variable for it), never logged, and never returned in errors. `server/.env` is git-ignored. Without a key the rest of the app works and Ask Class shows "The assistant is not set up on the server yet".

### Run

```bash
npm run install:all
npm run server           # terminal 1 (Express on :4000)
npm run mobile           # terminal 2 (Expo)
```

### Architecture

```
Ask Class screen (React Native)
   -> POST /api/assistant/chat { message, history }
   -> Gemini (official @google/genai SDK) with function declarations
   -> backend tool functions (validated arguments, bounded results)
   -> existing student / course services + grade calculation (source of truth)
   -> verified tool results back to Gemini -> short natural-language reply
   <- { reply, results[], action, refused }
   -> app validates `action` again, then shows a button; navigation happens only on tap
```

- Gemini has no database, file or URL access. Its only capabilities are the tools below, which call the existing services directly (so grade rules are not duplicated or changed).
- The tool loop is capped (4 rounds, 4 calls per round). Conversation history is text only, last 12 messages, 1000 characters each, and every fact is re-fetched by tools on every question. Follow-ups ("how many of these are failing?", "their details") are resolved from a server-made `context` (`{ studentIds, total, title, filter }`, the full set of students the previous answer was about) that the app echoes back with the latest answer; the server re-validates it against the roster, and the model only chooses `scope: "previous_result"` — it never supplies ids. The app shows at most one result card per question (superseded or exploratory lookups are not shown) and a Gradebook button is only kept if its count equals the card's total.
- A guard rejects any reply that names a roster student no tool returned in that turn (the user gets a retryable error rather than a possibly invented name).
- `/api/assistant/*` is mounted before the random 503 simulator (that simulator exists to exercise the gradebook screens) and has its own per-IP rate limit (`ASSISTANT_RATE_LIMIT_PER_MINUTE`, default 30).

### Tools

| Tool | Purpose |
| --- | --- |
| `get_class_summary` | Students, average/median, students below 60%, missing/pending/late counts |
| `find_students_by_grade` | Students below / above / equal to a percentage (limit 25) |
| `find_students_by_assessment_status` | Students with `missing`, `pending` or `late` work, for one assessment, one type (e.g. assignments) or any |
| `get_student_details` | One student: grade, all nine assessments, late days/penalties, missing and pending work |
| `get_assessment_summary` | Counts and score statistics for one assessment |
| `find_student_by_name` | Resolves a name to a student id; several matches = ambiguous, the assistant asks which |
| `propose_app_action` | Offers an allowlisted app action (below) |
| `decline_request` | Fixed refusal for off-topic, grade-changing or unsupported requests |

Missing (not submitted, counts as zero), pending (not graded yet, excluded) and late (submitted late, penalised) are kept separate everywhere. There is no tool that modifies data.

### App actions

| Action | Payload | Result in the app |
| --- | --- | --- |
| `FILTER_GRADEBOOK` | `{ filter: "below_60" }` or `{ filter: "work_status", status, assessmentId \| null, assessmentType?, belowGrade? }` | Opens Gradebook with that filter (existing chips for below 60 / any missing / any pending; a clearable "Filtered by Ask Class" banner for assessment-specific and late filters) |
| `OPEN_STUDENT` | `{ studentId, student: { id, name, rollNumber } }` | Opens that student's detail screen |

The model only names an action and parameters; the backend validates them against real data and builds the payload. The app validates again (`mobile/src/utils/assistantActions.js`) and builds the navigation call itself, so unknown types, extra fields, screens or URLs are ignored. Actions always need a tap on an explicit button. Student rows in result cards open the student directly.

To support the "missed quiz 5" and "late" Gradebook filters, `GET /api/students` gained optional `status=missing|pending|late`, `assessmentId` and `assessmentType=quiz|assignment|midterm` parameters (additive; existing behaviour unchanged). They combine with `belowGrade`, so "pending assignments who are failing" is one exact Gradebook filter.

### Example

```
POST /api/assistant/chat
{ "message": "Who missed quiz 5?", "history": [] }

200 { "data": {
  "reply": "2 students missed Quiz 5. They are listed below.",
  "results": [ { "kind": "students", "title": "Missing: Quiz 5", "total": 2,
                 "students": [ { "id": 19, "name": "Leila Johnson", "rollNumber": "CS201-019", "currentGrade": 53.33, "note": "Quiz 5" } /* ...1 more */ ] } ],
  "action": { "type": "FILTER_GRADEBOOK",
              "payload": { "filter": "work_status", "status": "missing", "assessmentId": "quiz-5" },
              "label": "View in Gradebook: Quiz 5: missing", "summary": "2 students match", "matchCount": 2 },
  "refused": false } }
```
(Counts and the first student are from the seeded data; the reply wording is whatever Gemini writes.)

Errors use the existing shape `{ error: { code, message, status, details: { retryable } } }`: `INVALID_REQUEST` (empty/over 500 chars), `ASSISTANT_NOT_CONFIGURED`, `ASSISTANT_AUTH_ERROR`, `ASSISTANT_RATE_LIMITED`, `ASSISTANT_TIMEOUT`, `ASSISTANT_UNAVAILABLE`, `ASSISTANT_BAD_RESPONSE`, `ASSISTANT_UNVERIFIED`. The app shows a Retry button only when `retryable` is true and keeps earlier messages.

### Testing without Gemini credentials

`npm test` (from the repo root) runs the server tests (Gemini is replaced by a scripted fake, no key, no network, no cost) and a small mobile test for the action validator. These cover the tools, validation, actions, refusals, error mapping and the HTTP endpoint. They do **not** test Gemini's own behaviour: choosing tools and wording, or follow-up understanding, only happen with a real key.

### Known limitations

- Whether Gemini picks the right tool, follows the scope rules and words answers well depends on the model; the code constrains and checks it (tool validation, the name guard, fixed refusals) but cannot guarantee it. Numbers in free text are not machine-checked; the result cards show the verified figures.
- Out-of-scope refusals normally come from the `decline_request` tool; if the model replies in plain text instead, that text is shown as is.
- "Equal to N%" means the grade rounds to N. Results given to the model are capped at 25 students.
- Chat history lives in memory only (cleared when the app restarts or on Clear).
- Keyboard handling uses `KeyboardAvoidingView` (padding on iOS, height on Android); layout should be checked on a device.
- The mobile action test needs Node 20.19+ / 22.12+ (it imports an ES module from the Expo package).
