# Scholera Mobile 🎓

A mobile-first course dashboard for professors, built with **React Native (Expo)** and **Node.js/Express**. It helps professors monitor class performance, inspect individual student grades, handle unreliable network conditions, and ask questions about their course through an AI-powered assistant.

## ✨ Features 

### Course Overview
- Class statistics, average grades and grade distribution.
- At-risk student count and assessment summaries.
- Quick overview of course performance.

### Mobile Gradebook
- One course with 45 students and 9 assessments.
- 5 quizzes, 3 assignments and 1 midterm.
- Paginated student list (20 students per page).
- Search and filters for low grades, missing work and pending assessments.
- Mobile-friendly cards instead of a wide desktop-style table.

### Student Details
- Individual student grade breakdown.
- Assessment scores and weights.
- Late penalties and marks lost.
- Clear distinction between missing and pending work.

### Ask the Class
- Natural-language questions about course data using Google Gemini.
- Retrieves actual student and assessment information through backend tools.
- Supports contextual follow-up questions.
- Can perform safe app actions, such as filtering the gradebook or opening a student profile.
- Refuses unsupported requests and requests to modify grades.

### Network Resilience
- Simulated API failures and delayed student-detail responses.
- Automatic retries for transient failures.
- Loading, error and manual retry states.
- Previously loaded data is preserved where applicable.

## 🛠️ Mobile-First Design Decisions 

Desktop dashboards can support complex graphs and detailed analytics. For mobile, I prioritised quick insights, compact statistics, student cards, and easy-to-use filters.

Advanced visualizations and historical performance comparisons were left out to keep the experience readable and focused on a smaller screen.

## Technology Stack

| Area | Technologies |
|---|---|
| Mobile | React Native, Expo, React Navigation |
| Backend | Node.js, Express |
| AI | Google Gemini API, `@google/genai`, function calling |
| Testing | Node.js built-in test runner |

The Gemini API key is stored and used only on the backend. The assistant accesses structured course data through backend services; no vector database, RAG pipeline or embeddings are used.

## Architecture

```mermaid
flowchart LR
    A["React Native App"] --> B["Express API"]
    B --> C["Course & Student Services"]
    B --> D["Assistant Service"]
    D --> C
    D --> E["Gemini API"]
```

The mobile application communicates with the Express backend over HTTP. The backend manages course data, grade calculations, network simulation and AI requests.

## Important Implementation Decisions

The assignment leaves some implementation details open-ended. The following choices were made to keep the application practical and focused.

### 1. Conversation History and Follow-up Questions

The assignment does not explicitly specify whether the assistant should remember previous questions.

**Decision: Session-based conversation history.**

- Chat messages are maintained in memory while the app session is active.
- Recent conversation messages and relevant context are sent with subsequent questions.
- The backend passes this context to Gemini.
- The assistant uses backend tools to verify factual information rather than relying on previous AI responses.

For example:

**User:** Who missed Quiz 5?

**Assistant:** Lists the students who missed Quiz 5.

**User:** Which of them have a total grade below 60%?

**Assistant:** Uses the previous result as context and checks the actual student grades to identify the matching students.

This allows natural follow-up questions without requiring the professor to repeat the original query.

Conversation history survives navigation between tabs during the session but is not persisted across app restarts. A New Chat action clears the current conversation. Persistent chat storage was intentionally left out of scope because it was not required by the assignment.

### 2. Grade Calculation

The course assessment weights total 100%:
- Quizzes: 30%.
- Assignments: 40%.
- Midterm: 30%.

The displayed total grade is calculated against the full course weight.

- Graded work contributes its actual score.
- Late work receives a 10% deduction per day, capped at 50%.
- Missing or unsubmitted work contributes zero.
- Pending or ungraded work also contributes zero to the displayed total until graded.
- Assessment weights are never renormalized based on completed work.

Missing and pending assessments remain visually distinct even though both currently contribute zero to the displayed total.

### 3. Unreliable Network Simulation

The backend supports two modes:

| Mode | Simulated failure rate |
|---|---:|
| Normal | 10% |
| High-failure | 60% |

Failures are probabilistic, so multiple requests may be needed to observe one.

The mobile app retries transient failures and provides error and retry states when requests continue to fail.

### 4. Student Detail Latency

Opening a student detail intentionally takes approximately 5 seconds to simulate a slow API response. This allows the loading experience to be demonstrated.

## Getting Started

### Prerequisites
- Node.js 20 or later.
- npm.
- Expo Go or an Android emulator.
- A Gemini API key for Ask the Class.

### 1. Install dependencies

From the repository root:

```bash
npm run install:all
```

### 2. Configure the backend

Copy the example environment file:

```bash
cp server/.env.example server/.env
```

On Windows PowerShell:

```powershell
Copy-Item server\.env.example server\.env
```

Add your Gemini API key to `server/.env`:

```env
GEMINI_API_KEY=your_api_key
```

Keep this key on the backend. Never add it to the mobile application's environment variables.

### 3. Configure the mobile API URL

For a physical phone, copy `mobile/.env.example` to `mobile/.env` and configure your computer's LAN IP:

```env
EXPO_PUBLIC_API_URL=http://YOUR_COMPUTER_LAN_IP:4000
```

Your phone and computer should be connected to the same Wi-Fi network.

For an Android emulator, the configured default is `http://10.0.2.2:4000`.

### 4. Run the application

Start the backend in normal mode:

```bash
npm run server
```

Or start it in high-failure mode:

```bash
npm run start:high-failure
```

In another terminal, start the mobile app:

```bash
npm run mobile
```

Open it using Expo Go or an Android emulator.

## Testing

The project includes:
- Backend unit and API tests.
- Mobile logic tests.
- Mocked Gemini tests.

Use the test scripts defined in the respective `package.json` files. Live Gemini integration tests require a valid backend API key and may be subject to API rate limits.

## Scope and Limitations

- Uses one demonstration course with 45 seeded students.
- Course and student data are stored in memory; no production database is connected.
- Grade viewing is supported, but editing or publishing grades is not implemented.
- Chat history is session-based and does not persist after an app restart.
- Authentication and multi-professor access are outside the scope of this take-home.

## Demo Walkthrough

The demo covers the main assignment requirements:

1. **Gradebook:** Navigate students, assessments, search and filters.
2. **Overview and Student Details:** Inspect class statistics and an individual student's grades.
3. **Bad Network (High-Failure Mode):** Restart the backend with `npm run start:high-failure`, trigger requests in the app to observe `503` error handling, automatic retries, and manual **Retry** recovery.
4. **Ask the Class:** Demonstrate a data question, a contextual follow-up, an app action and an unsupported request.
5. **Accessibility:** Increase the device font size and demonstrate that the interface remains usable.

