# Mind Masters: AI-first academic platform for schools & colleges

Next.js 16 (App Router, TypeScript, Tailwind v4) + Postgres with row-level security.
It implements all 8 differentiating features from the product brief, plus the ERP basics they depend on.

| # | Feature | Where |
|---|---------|-------|
| 1 | **PDF → assessment & question bank.** Extracts text from PDFs and generates MCQ, true/false and short-answer questions tagged by Bloom's level, sub-topic, difficulty and CO. Drafts are reviewed and approved, then grouped into blueprint assessments that are auto-graded (short answers graded by AI). | `/app/materials`, `/app/questions`, `/app/assessments` |
| 2 | **Zero-prompt teacher co-pilot.** Lesson plans, differentiated worksheets, rubrics, slide outlines and remedial plans, aligned to the subject, grade and board. Output can be edited, printed and translated. | `/app/copilot` |
| 3 | **Socratic AI tutor & adaptive practice.** The tutor gives hints and never dumps answers. Practice serves the weakest sub-topic first, picks difficulty from mastery, and shows a hint before it reveals any answer. | `/app/tutor`, `/app/practice` |
| 4 | **Knowledge-gap heatmaps.** Section × sub-topic and student × sub-topic grids with revision alerts, one-click revision quizzes and remedial plans. | `/app/heatmap` |
| 5 | **Multi-branch drill-down.** Group → branch/department → section → student, showing active learners, mastery, syllabus coverage, attendance anomalies and fee-recovery risk. | `/app/overview` |
| 6 | **Regional language.** Bilingual WhatsApp nudges and absence/fee alerts in each parent's language (Telugu, Hindi, Tamil, Kannada, Marathi), plus translated questions and co-pilot docs. | heatmap → *Send parent nudges*, attendance, fees |
| 7 | **Compliance co-pilot.** NBA-method CO and PO attainment, NEP 2020 Holistic Progress Cards with AI-drafted remarks, and a UDISE+ enrolment summary, all exportable to CSV. | `/app/compliance` |
| 8 | **Data isolation & safety.** Postgres RLS per institution and per learner, PII redaction before AI calls, content filters with staff alerts, teacher-visible tutor logs and an audit log. | `db/migrations/`, `src/lib/safety.ts`, `/app/tutor-logs` |

ERP and operations included: self-service institution signup, an admin console (branches/departments, sections, subjects, syllabus, COs/POs, staff, students, parents, teaching assignments), CSV imports with printable login slips, attendance, fees with concessions, office payments and Razorpay online payments, notices, syllabus coverage tracking, a WhatsApp/email outbox, and an audit log.

## Onboarding a real institution

1. **Register** at `/signup`. This creates the institution, a "Main campus" branch for schools, and your management account. You land in **Administration**, which shows a setup checklist.
2. **Structure**: add branches (schools) or departments (colleges), then the sections in each, such as "Class 9 · A" or "B.Tech CSE · Sem 3 · A".
3. **Subjects & syllabus**: add a subject, then paste its table of contents. Without an AI key, use one chapter per line and start sub-topic lines with `-`. With AI, any format works. Colleges can also add COs, load NBA PO1–PO12 in one click, and fill in the CO-PO matrix.
4. **Staff**: add people one at a time, or import a CSV with columns `name, role, branch, email, phone`. Staff who have an email get an invite link. Everyone else gets a one-time password shown on screen, with downloadable/printable login slips.
5. **Students**: import a CSV with columns `name, admission_no, class, section, roll_no, gender, dob, parent_name, parent_phone, parent_email, language`. Header spelling is forgiving (for example `Parent Phone` or `mobile`).
   * Each student signs in as `<institution-code>-<admission_no>`.
   * Parents sign in with their mobile number. Siblings share one parent account.
   * The import is all-or-nothing: any bad row rolls back the whole file, and the error names the row.
6. **Assignments**: link each teacher to the sections and subjects they teach. Teachers see only their own classes.
7. **Institution settings**: profile, default language, whether the AI tutor is on, and Razorpay keys. Keys are stored encrypted, and the page shows the webhook URL to paste into the Razorpay dashboard.

## Accounts and security

* Users sign in with email, username or mobile number.
* Every temporary password must be changed on first sign-in.
* Passwords need at least 8 characters, including letters and digits.
* Changing or resetting a password signs out every other session.
* Login is locked for 15 minutes after 8 failed attempts on the same ID.
* "Forgot password" emails a single-use link that expires after 2 hours. The response is the same whether or not the account exists. Students and parents without email are reset by the office (Admin → Staff/Students → Reset password).
* Deactivating an account ends its session immediately.
* Security headers are sent on every response: HSTS, a frame-ancestors CSP, `X-Frame-Options`, `nosniff`, a referrer policy and a permissions policy.

## Daily operations

* **Fees** (`/app/fees`):
  * Raise invoices for chosen sections, one per active student; duplicates are skipped.
  * Record office payments by cash, UPI, cheque, bank transfer or card, with a reference.
  * Give concessions.
  * Send translated WhatsApp reminders for overdue invoices.
  * Parents can **Pay now** with Razorpay Checkout. The payment is verified by HMAC signature and also confirmed by webhook, so it settles even if the browser closes.
* **Notices** (`/app/notices`): post to everyone, parents, students or staff, for the whole institution or a single section. Parents can also get a WhatsApp copy in their own language.
* **Syllabus coverage** (`/app/syllabus`): teachers tick sub-topics as they teach them. Leaders see coverage next to mastery.
* **Study material** (`/app/materials`) accepts:
  * text PDFs and `.txt` files;
  * photos of textbook pages or worksheets (AI vision);
  * scanned PDFs, where image-only pages are read by the vision model automatically;
  * "Read diagrams with AI vision", which adds figure descriptions so questions can cover the diagrams.

## Built-in data and models

| Feature | Source data | Where |
|---|---|---|
| **NCERT question bank**: 18,116 questions for classes 9–12 (Maths, Science, Physics, Chemistry, Biology, Social Science, English, Hindi) across 348 named chapters | AIKosh "Gurukul" NCERT Q&A dataset, cleaned by `scripts/build_ncert.py` into `data/ncert-gurukul.json.gz` | Question bank → "NCERT question bank" panel |
| **Textbook-grounded AI tutor**: the tutor gets the 3 most relevant NCERT passages for the student's question (class 9–12 subjects) | Same dataset (context column) | `src/lib/ncert.ts`, `/app/tutor` |
| **Early-warning risk score**: chance a student ends the term below the pass mark, with plain-language reasons | Logistic regression trained on UCI "Student Performance" (`student-mat.csv`, 395 students): 5-fold CV AUC 0.96 | Teacher home, group overview, student profile (`src/lib/risk.ts`) |
| **Engagement index**: daily access % and learning events per 1,000 students per school day (last 14 days) | Metric definitions from the LearnPlatform "COVID-19 Impact on Digital Learning" dataset | Group overview |

About the data:
* **NCERT answers were machine-written and some are wrong.** For example, one Heron's-formula answer gives 1,344 m² where the correct area is 96 m². Imports always arrive as **drafts** for a teacher to approve.
* The import maps each question to the school's own syllabus sub-topics and can add any missing chapters to the syllabus. Re-importing a chapter never creates duplicates.
* Classes 9–10 "Physics/Chemistry/Biology" subjects map to the single NCERT Science book.
* **The risk model only works with test scores.** Without them it is barely better than chance (AUC 0.59), so it scores only students with at least 2 tests in the last 120 days.
* **The risk model's inputs are mapped from the source data:**
  * score = average test %;
  * trend = change in % between earlier and later tests;
  * absence = % of days absent;
  * failures = tests below 40%.
* Re-fit the risk model on the school's own results once a term of data exists.
* **Licences:** check the AIKosh Gurukul terms before commercial use. The UCI dataset is CC BY 4.0 (credit: Cortez & Silva, 2008).
* **To rebuild the bank:** `python -I scripts/build_ncert.py path/to/gurukul_dataset.csv`

## Run it locally

```bash
cd web
npm install
npm run dev        # http://localhost:3000
```

With no `DATABASE_URL`, an embedded Postgres (PGlite) starts in `./.data/pglite`. On the first request it applies the migrations in `db/migrations/`. In development it also seeds two **fictional** demo tenants:

* **Sri Saraswathi Vidyalayam Group**: CBSE school group, 6 branches, 168 Class 8 students, Maths & Science
* **Mind Masters Institute of Technology**: engineering college, CSE & ECE, OBE/CO-PO

In development, the sign-in page lists one-click demo accounts (password `demo1234`): `md@ssv.demo`, `principal@ssv.demo`, `teacher@ssv.demo`, `student@ssv.demo`, `parent@ssv.demo`, `dean@mmit.demo`, `hod@mmit.demo`, `faculty@mmit.demo` and `student@mmit.demo`. To start over, stop the server and delete `.data/`.

Without AI keys the app runs in **offline mode**:

* Question generation falls back to fill-in-the-blank heuristics.
* The tutor follows Socratic rules without a model.
* Co-pilot output is a template.
* Translation is skipped.
* Scanned PDFs and photos can't be read.

Without `RESEND_API_KEY`, development mode prints outgoing emails, including reset and invite links, to the server log.

## Configuration

Copy `.env.example` to `.env.local` (or set the variables in Vercel).

| Variable | Purpose |
|---|---|
| `SESSION_SECRET` | **Required in production.** Signs session cookies and derives the key that encrypts Razorpay secrets. Keep it stable. |
| `APP_URL` | Public URL, used in invite/reset links and the webhook URL. Falls back to `VERCEL_URL`. |
| `DATABASE_URL` | Supabase / Postgres URI. Migrations apply automatically on the first request. |
| `SEED_DEMO` | Seed demo tenants into a *new* database. Defaults to `true` in development and `false` in production. |
| `ALLOW_SIGNUP` | `false` closes public self-registration at `/signup`. |
| `SHOW_DEMO_LOGINS` | `true` shows demo accounts on the login page in production (for a sales demo instance). |
| `GROQ_API_KEY`, `GROQ_MODEL` | Primary LLM (OpenAI-compatible API). |
| `GROQ_VISION_MODEL` | Vision model for scans, photos and diagrams (default `meta-llama/llama-4-scout-17b-16e-instruct`). |
| `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `OLLAMA_VISION_MODEL` | Self-hosted alternative (data stays on-premise). |
| `WASENDER_API_KEY` | WhatsApp delivery. Without it, messages are stored as *simulated*. |
| `RESEND_API_KEY`, `RESEND_FROM` | Email delivery (invites, password resets). |

Razorpay keys are configured per institution in **Admin → Institution**, not as environment variables, so each school is paid into its own account.

### Deploying to Vercel + Supabase

1. Create a Supabase project and copy the **connection string** (the transaction pooler on port 6543 is fine).
2. In Vercel, set the root directory to `web` and add `DATABASE_URL`, `SESSION_SECRET`, `APP_URL`, `GROQ_API_KEY`, `RESEND_API_KEY`/`RESEND_FROM` and `WASENDER_API_KEY`.
3. Deploy, then open `/api/health` once. It applies the migrations. The production database starts empty, ready for `/signup`.
4. For each institution using online payments, paste the webhook URL shown in Admin → Institution into the Razorpay dashboard (events: `payment.captured`, `order.paid`) with the same webhook secret.

PGlite is for local or single-server use only. Serverless hosts need `DATABASE_URL`.

### Database migrations

The SQL files in `db/migrations/` are applied in name order. Each one is recorded in `schema_migrations`, and an advisory lock stops two instances from migrating at the same time. To change the schema, add a new file such as `003_something.sql`. Never edit one that has already shipped.

## How tenant isolation works

`src/lib/db.ts` runs every request inside a transaction that sets `app.institution_id`, `app.user_id` and `app.role`, then runs `SET LOCAL ROLE app_user`. The policies in `db/migrations/` filter every tenant table by institution. A restrictive `learner_privacy` policy also limits students to their own attempts, responses, tutor chats, attendance, fees and payments, and parents to their children's. Analytics views use `security_invoker`, so they inherit the same rules. This means a bug in application code still cannot read another school's data.

`system()` (which bypasses RLS) is used only for login, password tokens, signup, bootstrap, payment settlement and the notification dispatcher. The login-attempt and token tables have no grants for `app_user` at all.

## Project layout

```
web/
  db/migrations/             versioned SQL: tables, RLS policies, mastery view
  src/lib/
    db.ts                    postgres.js / PGlite driver, tenant() & system() scopes, migration runner
    auth.ts                  JWT sessions, login by email/username/phone, throttling, tokens, roles, audit
    people.ts                account creation with temporary passwords
    payments.ts, secrets.ts  Razorpay orders, signature checks, settlement; AES-GCM secret storage
    csv.ts, mail.ts          CSV import/export; Resend email
    ai.ts, pdf.ts            Groq / Ollama / offline gateway, vision, translation; PDF text + vision OCR
    qgen.ts                  question generation + short-answer grading
    tutor.ts, copilot.ts     Socratic tutor; co-pilot document types and prompts
    analytics.ts             heatmaps, revision alerts, drill-down KPIs, CO-PO attainment
    notify.ts, safety.ts     outbox + WhatsApp/email dispatch; PII redaction and screening
    seed.ts                  demo tenants (development only by default)
  src/app/app/admin/…        administration console
  src/app/app/…              role-based screens (server components + server actions)
  src/app/(signup|login|forgot-password|reset|invite|account)  account lifecycle
```

## Known limits

* There is no native React Native app. The web app is responsive and installable as a PWA (Add to Home Screen) on Android and iOS.
* There is no SMS OTP or Google/Microsoft SSO yet. Login uses a password, with email-based reset.
* Online payments need the institution's own Razorpay keys. Signature verification and settlement are implemented but have not been exercised against live Razorpay in this build, so run one test-mode payment before going live.
* AI vision reads at most 20 pages per upload. Upload long books chapter by chapter.
* The NCERT bank covers classes 9–12 only (Class 9 is 60% of it). Classes 1–8 still rely on PDF→quiz generation.
* The embedded database (PGlite) has no autovacuum, so the app runs `ANALYZE` at start-up and every 15 minutes. Hosted Postgres does this on its own.
* `/api/dev-login` is a development-only shortcut and returns 404 in production.
