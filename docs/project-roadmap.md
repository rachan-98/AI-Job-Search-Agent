# Project Roadmap: AI Job Search & Application Agent

Guiding principles: build phase by phase, get candidate approval at every gate, start minimal (local scripts + JSON files), avoid unneeded frameworks, paid APIs and cloud services, and never fabricate data.

| Phase | Name | Status |
|---|---|---|
| 1 | Resume analysis & candidate profile | ✅ Approved |
| 2 | Job search preferences & permanent agent instructions | ✅ Approved |
| 3 | Job discovery, verification & matching engine | ✅ Approved (incl. 3B) |
| 4 | Application tracking & dashboard | ✅ Approved |
| 5 | Customized resumes, cover letters & application preparation | 🟡 Built, awaiting review |
| 6 | Browser-assisted job application workflow | ⏳ |
| 7 | Recruiter communication & follow-up management | ⏳ |
| 8 | Scheduled automation, interview prep & career analytics | ⏳ |

---

## Phase 1: Resume analysis & candidate profile ✅
Parsed the resume and produced the candidate profile, skills, target roles and resume analysis. Set up `.gitignore` for privacy.

## Phase 2: Preferences & permanent instructions ✅
Confirmed facts were recorded, skills reclassified with an AI-assisted level, and salary, location and role tiers set. This phase also produced the matching rules, source registry, job schema, statuses, screening answers, open questions, `CLAUDE.md` and this roadmap.

## Phase 3: Discovery, verification & matching 🟡 (implemented 2026-11-29; see docs/architecture.md and docs/usage.md)
**Goal:** a small, deterministic pipeline that turns real postings into scored, verified job records.
1. Build a curated company list (`data/companies.json`) with the candidate: Hyderabad and remote-India companies with Greenhouse/Lever/Ashby boards.
2. Write a plain Node.js script (no dependencies; Node 24 has built-in `fetch`) to pull postings from public ATS APIs, filter by keywords and location, and normalize to `job-record-schema.json`.
3. Add a **manual intake** path: the candidate pastes a LinkedIn/Naukri URL or the job description text, and the agent parses it into the same schema.
4. Implement deduplication and verification (check that the employer/ATS URL is live).
5. Implement the scoring engine strictly from `matching-rules.json` (gates → scores → normalization → decision).
6. Output a ranked Markdown report for the candidate to review.

**Exit criteria:** one end-to-end run on real data, every job with a source URL, scores reproducible from rules, no auto-applications.

## Phase 4: Application tracking & dashboard
Status transitions per `application-statuses.json` with status history. Start with CLI/Markdown summaries, then add a simple local HTML dashboard (no backend) once the data model is stable.

## Phase 5: Resumes, cover letters & preparation
Role-specific resume variants (React Native, MERN, Frontend) and JD-tailored cover letters, using only verified facts. Resolve contradiction C-001 first, and get the candidate's approval for each document.

## Phase 6: Browser-assisted application workflow
Claude in Chrome fills forms on the candidate's session, one application at a time. The candidate reviews and clicks Submit (or explicitly approves it). Stop on any CAPTCHA, login or anomaly. Submission is recorded only with confirmation.

## Phase 7: Recruiter communication & follow-ups
Draft messages and follow-up reminders. Every message is sent only with explicit approval. Track responses.

## Phase 8: Automation, interview prep & analytics
Scheduled discovery runs (after approval), interview preparation per company and role (DSA, React Native, system design basics, behavioral questions built on real projects), and funnel analytics (applied → response → interview → offer) to refine targeting.
