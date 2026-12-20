# Smart Classroom System

## 1. Project overview

Smart Classroom is an academic management platform with separate Student, Lecturer, and Admin experiences. It provides class and enrollment management, schedules, attendance, assignments, grades, quizzes, learning-risk analysis, personalized learning paths, and class grade-distribution analytics.

The implemented application is a local full-stack system:

- React frontend with role-specific navigation
- Express REST API in `server.ts`
- PostgreSQL persistence through the `pg` driver
- JSONB-backed state stored in PostgreSQL; the state row is initialized automatically
- No seeded demo users or records

Analytics endpoints return empty/not-found responses until real records are available; the frontend does not substitute sample data.

## 2. Main features

### Basic features

- Registration and login
- JWT authentication and role-based access control
- User profiles
- Class catalog and enrollment
- Class schedules synchronized with the lecturer's class records; weekly values such as `Mon, Wed 09:00 - 10:30` create recurring timetable entries
- Attendance sessions, check-in, and records
- Assignment publishing and submissions
- Grades and weighted results
- Quiz metadata and quiz results

### Advanced features

- QR/time/location attendance support where configured by the attendance API
- Learning Risk Analysis
- Personalized Learning Path
- Class Grade Distribution Analytics

## Grade calculation

Grade components accept scores on either a 0-10 scale or a 0-100 scale. The system normalizes each score to 0-100, then calculates the weighted average using the component weights stored with the grade records. Equivalent English and Vietnamese component names (for example, `Midterm` and `Giữa kỳ`) are treated as the same grade component; if legacy duplicate rows exist, only the most recently updated row is included in grade calculations and display. Attendance always has a 0% grade weight and remains tracked separately. If a student participates in less than 80% of recorded class sessions (present and late check-ins count as participation), the course's final score is automatically set to 0/10 and the letter grade to F, regardless of component scores. Attendance grade records are normalized to weight `0`, and all weight presets exclude attendance from the weighted component calculation. Assignment cards display the weight returned by the assignment API.

When a lecturer grades a submission, the API recalculates that student's Assignment component from all graded submissions in the class (weighted by each assignment's weight), upserts the grade record while preserving the course-level Assignment weight, and refreshes the lecturer's assignment and grade views. Existing graded submissions are also synchronized when class grades are read, and changing an assignment's score scale or weight recalculates affected student grades.

Student analytics count each assigned deliverable once, distinguish graded, submitted-for-review, pending, and late/missing work, and count a submission as completed even when it is late. Average grade and GPA are calculated only from courses with weighted graded components, using course credits; ungraded courses are excluded rather than counted as zero.

## Curriculum CSV for learning-path recommendations

The CSV must include the columns `course_code,course_name,semester,credits,prerequisites,course_group,related_courses`; separate multiple prerequisite or related course codes with semicolons.

When creating or editing a student in **Admin → Users**, the admin can attach or replace the same CSV format as that student's private learning-path curriculum. It is saved with that student and takes precedence over the shared curriculum for their recommendations. The upload is limited to 2 MB.

New accounts created by an admin receive the default password `12345678`. The password is stored as a hash and is not included in user API responses.

Student learning paths show only course recommendations from the assigned curriculum, not attendance, assignment, study-task, or grade-review cards. They remain available if the student has no approved class enrollment; in that case, eligible entry courses from the private curriculum can be suggested. When approved classes match curriculum course codes, recommendations are limited to related courses whose prerequisites are all among the student's approved classes. Courses are sorted by the average grade of their graded related courses (excluding attendance), highest first; ties and courses without a graded related-course average are sorted by course code ascending. Priority badges are based on the overall weighted grade average: 7/10 or above is high, 5–under 7/10 is medium, and below 5/10 is low. If no weighted grades are available, recommendations remain low priority.

## 3. Technology stack

### Frontend

- React
- TypeScript
- Vite

### API and Database

- Node.js and Express
- `pg` PostgreSQL driver
- PostgreSQL

### Analytics

- Existing backend analytics services and deterministic rule-based calculations
- No separate ML dependency is required by `backend/requirements.txt`

## 4. Architecture

```text
Browser
   |
React + TypeScript frontend
   |
REST API
   |
Express backend (server.ts)
   |
PostgreSQL JSONB state store
```

Analytics flow:

```text
Learning Analytics
   |
Risk Analysis
   |
Personalized Learning Path
   |
Teaching Quality Analytics
```

## 5. Project structure

```text
smart-classroom/
├── backend/
│   ├── app/
│   ├── tests/
│   ├── alembic/
│   ├── requirements.txt
│   ├── alembic.ini
│   └── .env.example
├── src/
│   ├── api/
│   ├── components/
│   ├── data/
│   └── utils/
├── public/
├── package.json
├── vite.config.ts
├── .env.example
└── README.md
```

## 6. Requirements

- Node.js and npm compatible with the installed Vite/TypeScript toolchain
- PostgreSQL 16 (or a compatible PostgreSQL server)

## 7. PostgreSQL setup (Windows PowerShell)

Create an empty database, for example:

```powershell
createdb -U postgres smart_classroom
```

Copy the environment template and set a local connection string in `.env`:

```powershell
Copy-Item .env.example .env
```

Set `DATABASE_URL` to `postgresql://USER:PASSWORD@HOST:5432/smart_classroom`. Keep real credentials only in `.env`; never commit them or paste them into chat. The API creates its empty `smart_classroom_state` table on startup.

Start the API and frontend together:

```powershell
npm install
npm run dev
```

Health check:

```text
http://localhost:3000/api/health
```

## 8. Frontend setup

From the project root:

```powershell
npm install
npm run dev
```

The Express API and Vite frontend are served together on port 3000; frontend requests use the same-origin `/api` routes.

Useful commands:

```powershell
npm run lint
npm run build
```

## 9. Running the complete system

1. Start PostgreSQL and create the database.
2. Configure `DATABASE_URL` in `.env`.
3. Run `npm run dev` and verify `/api/health` reports PostgreSQL connectivity.
4. Provision actual users through the account API/database; no accounts are pre-created.
5. Open `http://localhost:3000` and sign in with a provisioned account.

## 10. Database state

The current Express API stores its collections as JSONB in the PostgreSQL `smart_classroom_state` row. Requests are serialized and committed transactionally. This preserves the existing API contract but is not a normalized relational schema.

## 11. Lecturer AI submission analysis

Lecturers can attach or replace an assignment-prompt PDF and a separate reference-answer PDF, inspect a student's uploaded PDF, request a Gemini analysis, and edit/approve the official score and feedback. Prompt PDFs are visible to the lecturer and approved students in the class; reference answers remain lecturer-only. AI analysis is a draft only: rerunning an analysis creates a separate record and never overwrites an approved score or feedback. Gemini requests use the stateless Interactions API with JSON-schema-constrained output; `store: false` prevents storing interaction request/response records for later retrieval.

Gemini grading requests leave model-specific thinking settings at their defaults to remain compatible with the configured model. This is still a draft analysis; lecturers must review it before approving an official grade.

While an analysis is processing, the lecturer interface refreshes its status every second. The server logs PDF read time, Gemini request time, total processing time, and PDF byte sizes after successful analyses; logs do not include PDF content.

Create a Gemini API key in [Google AI Studio](https://aistudio.google.com/apikey) and configure these server-only values in the ignored `.env` file:

```dotenv
GEMINI_API_KEY=your-server-side-api-key
GEMINI_MODEL=gemini-3.5-flash-lite
AI_FILES_DIR=C:\smart-classroom-private-files
```

Keep the key out of frontend variables, logs, and source control. `GEMINI_MODEL` is configurable; `gemini-3.5-flash-lite` is the default. A Google AI Pro/Gemini subscription does not automatically include Gemini API quota; API access has separate model availability and usage limits. Check the current Gemini API pricing and free-tier terms in Google AI Studio. Free-tier requests may be used by Google to improve its products, so do not submit sensitive student data unless permitted by your institution. `AI_FILES_DIR` must be outside the application root and must be backed up/persisted by the deployment. If omitted, the server creates a sibling `smart-classroom-private-ai-files` directory. AI-generated assignments automatically create a question PDF and a separate answer-key PDF for the existing AI grading workflow; the answer key remains lecturer-only. The server uses an installed Unicode font (Arial on Windows, DejaVu Sans on Linux, or Arial on macOS); set `AI_PDF_FONT_PATH` to a TTF font that supports Vietnamese if no supported system font is available. PDF bytes are never stored in JSONB or served statically; only private storage references and analysis metadata are stored in the existing JSONB state, so no database migration is needed. Reference PDFs and student PDFs are limited to 15 MiB and 100 pages and are validated for MIME type, file extension, PDF signature, and parseability.

The existing non-PDF file-submission flow is unchanged. AI-generated quiz answers are analyzed from the server-stored structured answers, converted to a temporary private PDF for the existing grading pipeline; the correct answers remain server-side. Manual PDF submissions can be analyzed against an uploaded reference-answer PDF, or against the assignment requirements when no answer key is provided. Without an explicit rubric, the AI provides analysis but withholds a suggested score for lecturer review. Uploaded PDFs are validated on the server before analysis. The lecturer-only analysis endpoints verify assignment ownership on every request. A result with an unclear rubric or low-confidence/readability warnings is marked for review, and the model is instructed to treat PDF content as untrusted data.

Use **Lecturer → Assignments → Đề bài PDF** to upload the prompt (while creating an assignment or later from its card); students can use **Xem đề PDF** to view it. Use **Đáp án PDF** to upload a private reference and **Xem đáp án** to inspect it, then **View Submissions → Grade Submission** to open a student PDF and request analysis. The lecturer can copy the draft into the editable grade form; **Publish Grade & Feedback** explicitly records the official result. AI analysis failures remain visible and can be retried.

Hover over an AI answer-key citation or submission-evidence excerpt to open a side-by-side PDF reference. Searchable PDFs are matched through their text layer; image-only scans are rendered and OCR-processed locally in the browser with English and Vietnamese Tesseract models, and matched OCR word boxes are highlighted on the page. Tesseract downloads and caches its language models on first use. When exact OCR matching fails, the recognized text (up to 100,000 characters) can be sent to the configured Gemini Embeddings API for semantic retrieval; the PDF image itself is not sent to that API. OCR can take several seconds per page and may not recognize handwriting or degraded scans; if the excerpt cannot be located, the preview reports that no reliable match was found rather than highlighting a guessed location.

If an exact text match is not found in a searchable PDF, semantic retrieval can use the Google Gemini Embeddings API (`gemini-embedding-001`) through the existing server-only `GEMINI_API_KEY`; no Hugging Face Inference Endpoint or separate embedding service is required. `GEMINI_EMBEDDING_MODEL` can override the embedding model. The backend marks requests as retrieval queries or documents, caches passage embeddings in memory (up to four PDFs), and searches at most 192 text chunks per PDF. For image-only scans, it can also search the bounded text recognized by browser OCR. Semantic matches are labeled as suggestions, show their similarity, and do not determine or approve grades. If the Gemini API key, quota, or model access is unavailable, exact matching and OCR continue to work and the preview reports why semantic fallback did not complete.

Google AI Studio offers free usage for eligible models within account and rate limits; availability and quotas can change. Check the [current Gemini API pricing and free-tier terms](https://ai.google.dev/gemini-api/docs/pricing) before enabling billing. To avoid charges, do not enable paid billing for the API project; requests that exceed the free quota will then fail until the quota resets. The embedding request sends extracted reference-PDF text and the citation excerpt to Google's API. Google notes that free-tier content may be used to improve its products, so follow the existing Gemini data-handling guidance for student information.

For class `DEMO-82DC6C`, assignment 5 (`ALG-01 - Phương trình và hàm số`), `npm run generate:sample-feedback` creates one instructor-style feedback PDF per student under `sample-ai-grading/reviews/`. These are clearly marked as simulated, do not update official grades, and score each question and rubric criterion against `02-dap-an-giang-vien.pdf`. The AI comparison snapshot captures the latest saved analysis per submission from PostgreSQL. At its 2026-11-05 capture, 21 submissions had analysis results: 19 had numeric scores that are compared question-by-question against the deterministic rubric simulation, while two `needs_review` results had scores withheld because the total did not match the question/rubric points. Tests verify those two are withheld and flagged for instructor review. The snapshot records 16 `completed`, 5 `needs_review`, 5 `failed`, and 24 `not_run` submissions. `completed` means the analysis finished without review signals; it does not mean every answer is correct. The snapshot and tests do not invoke Gemini, and results from other classes or assignments are excluded.

## 12. Testing and verified results

Checks:

```powershell
npm run lint
npm test
npm run build
npm run generate:sample-feedback
```

Health:

```text
GET /api/health
```

The latest verified project results are:

- `npm run lint`: PASS
- `npm test`: PASS (44 unit tests, including OCR text matching, all 50 simulated manual grades, generated PDF validation, 19 saved AI-score comparisons, and two withheld-score checks)
- `npm run build`: PASS; Vite reports the main JavaScript bundle exceeds its 500 kB advisory threshold.
- API smoke checks: PASS for role restrictions, private PDF upload/read, invalid-PDF rejection, retry status, and analysis history.
- The AI comparison baseline was captured read-only from PostgreSQL; the unit tests consume the checked-in JSON snapshot and do not require a live database.
- Live Gemini call: not made; configure a server-side key to validate provider/model access.

### Student learning-risk levels

The student risk endpoint calculates a score from 0 to 1 using available class data:

- Attendance: 35%; uses the same class attendance calculation as the student's class grade/attendance summary, including half credit for late check-ins.
- Assignment submission rate: 35%; submitted or graded submissions are counted against all published assignments in the class. Overdue missing assignments are reported separately.
- Academic grade-component average: 30%; includes recorded non-attendance grade components with a positive weight, normalized to a 10-point scale.

The weights are normalized across metrics with data, so missing data is not treated as a zero. Scores below 0.30 are Low, scores from 0.30 to below 0.60 are Medium, and scores of 0.60 or higher are High. If no eligible activity exists, the API reports that there is not enough data instead of assigning a level. Attendance here is only a risk signal and does not contribute to course grades or GPA.

Lecturer class analytics focus on grade distributions. `GET /api/classes/:classId/analytics/grade-distribution` verifies that the requester teaches the selected class, considers approved student enrollments once each, and excludes attendance components. A student's score is the weighted mean of valid positive-weight grade components using the shared 0–10/0–100 normalization rules; students without such scores are excluded rather than counted as zero. Class mean and population standard deviation use that same set of student scores. Histogram normal-reference values are expected student counts per score bin, calculated from a normal curve with the observed mean and standard deviation and normalized over 0–10. Distribution direction is reported using the sign of the moment skewness (at least three scores are needed); histogram-to-normal fit is reported as total-variation distance with no arbitrary close/far cutoff. Recommendations each include an observation, its statistical basis, and an action, and are derived only from the mean, distribution shape/normal fit, and standard deviation. Mean bands reuse existing grade-scale boundaries (5/10 for D+, 8/10 for B+); dispersion is described numerically against the mathematical maximum possible standard deviation at the observed mean instead of being classified with an invented threshold. The lecturer page refreshes when the class changes, on focus, every 30 seconds, or on request.

### Student learning path

For an approved class enrollment, `GET /api/analytics/my-learning-path/:classId` generates and persists recommendations from that student's attendance, overdue/published assignments, and weighted grade components. Recommendations are prioritized, include an explanation and action steps, and retain their progress status when refreshed. Students can start or complete an item through `PATCH /api/analytics/my-learning-path/:classId/recommendations/:recommendationId` with `IN_PROGRESS` or `COMPLETED`. If learning data is not available yet, the path provides a data-collection recommendation rather than returning an empty path.

## 13. Roles

### Student

- Classes and class joining
- Schedule
- Attendance
- Assignments and submissions
- Grades
- Quizzes and own results
- Learning Risk
- Learning Path

### Lecturer

- Owned classes
- Enrollment management
- Schedule
- Attendance sessions and records
- Assignments and submissions
- Grades
- Quizzes and student results
- Teaching Analytics

### Admin

- Dashboard
- Class management
- Users UI
- System management UI

Admin user-management operations and telemetry/statistics are currently UI-only because matching backend APIs are not available.

## 14. API overview

The frontend uses these backend API groups:

- `/api/auth`
- `/api/classes`
- `/api/enrollments`
- `/api/schedules`
- `/api/attendance`
- `/api/assignments`
- `/api/grades`
- `/api/quizzes`
- `/api/analytics`
- `/api/health`

The backend remains authoritative for authentication and RBAC.

## 15. Known limitations

- Admin user-management backend APIs are not currently available.
- Admin telemetry/statistics backend APIs are not currently available.
- Quiz question-management and question-taking APIs are not currently available.
- Full browser automation for every authenticated flow is not implemented.
- Vite reports non-blocking warnings about `__dirname` configuration and bundle size.

## 16. Security and repository hygiene

- Use `backend/.env.example` as a template only.
- Keep `backend/.env` and all real secrets outside version control.
- Do not commit JWT secrets, database passwords, API keys, tokens, `.venv`, `node_modules`, `dist`, or test caches.
