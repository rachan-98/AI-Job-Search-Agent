# Architecture & Decisions (Phase 3)

## Overview

```
config/company-seeds.json ──probe──► data/companies/companies.json (registry: verified boards, search history)
                                              │ least-recently-searched first
                                              ▼
 src/sources/{greenhouse,lever,ashby}.mjs ── public ATS APIs (read-only)      src/sources/manual.mjs (pasted text)
                                              │                                src/sources/page.mjs (single public page, robots.txt)
                                              ▼
 src/normalization/normalize.mjs + extract.mjs + lexicon.mjs   →  job record (profile/job-record-schema.json)
                                              │  relevance filter (software title + India/remote-eligible)
                                              ▼
 src/storage/store.mjs (upsert, history, feed-missing → closed)  ◄─ src/dedup/dedup.mjs
                                              ▼
 src/matching/candidate.mjs + score.mjs  (gates → 7 components → normalization → category/decision)
                                              ▲  data/jobs/reviews.json (Claude semantic reviews: project points, G-REVIEW)
                                              ▼
 src/verification/verify.mjs (application page check) + fraud.mjs (red flags)
                                              ▼
 src/reports/report.mjs  →  reports/job-report-YYYY-MM-DD.md, reports/latest.md
 scripts/jobs.mjs (CLI)  ·  tests/*.test.mjs (node:test, synthetic fixtures only)
```

## Key decisions

| Decision | Reason |
|---|---|
| Plain Node.js 24, no dependencies | Native `fetch`, `node:test` and `fs` cover everything. No install step, no supply-chain risk, nothing to maintain. |
| Public ATS APIs (Greenhouse, Lever, Ashby) as the only automated sources | Documented, unauthenticated, read-only endpoints meant for listing jobs. Docs checked 2026-11-29 (see source-registry.json). |
| Restricted platforms are manual-import only | LinkedIn, Naukri, Indeed and similar are not scraped or automated. The candidate pastes text and the agent parses it locally. |
| Single public pages (`import:page`) honour robots.txt | Polite one-off reads for career pages on other systems (Workable, Trakstar…), refused for restricted hosts. |
| Per-host throttle of 3 s, limited retries, stop on 401/403/CAPTCHA | Respects rate limits and access controls; nothing is bypassed. |
| Deterministic scoring plus Claude review overrides | Code handles fetching, parsing, gates, scoring and dedup so results are repeatable. Claude records semantic judgments (project relevance, ambiguous eligibility) with written reasons in `reviews.json`. |
| Evidence-based skill weights | AI-assisted skills are weighted by evidence and the depth the employer demands, not a flat 50% (`matching-rules.json → skill_evaluation`). |
| Experience computed as a union of intervals at run time | No double counting. Unconfirmed employment type is not counted as verified full-time. "Full-time experience required" excludes internship time. |
| Titles never auto-reject | Senior/Lead/Founding roles are evaluated on their stated mandatory requirements. |
| Undisclosed salary excluded and normalized, never guessed | Completeness and confidence are reported; Exceptional needs ≥ 85 % completeness and high confidence. |
| Salary provenance labelled | Employer-published, recruiter-published (intermediary) and market estimates are kept distinct. Non-INR pay is not converted. |
| Discovery history | `first_seen`, `seen_count`, `last_seen_in_source`; jobs that drop out of an employer feed become `closed`. Reports mark new jobs. |
| Local JSON storage | Small data volume. Human-readable, easy to back up, no database to run. |
| Tests use a temp data dir and synthetic fixtures | Synthetic jobs are flagged `is_synthetic` and excluded from reports. |

## Verification semantics

| Status | Meaning |
|---|---|
| `verified_active` | Listed in the employer's official ATS feed **and** the application page loaded without closed signals |
| `listed_in_employer_feed` | In the official feed; application page not yet checked (apparently active) |
| `apparently_active` | Page loads with the title and no closed text, but there is no official feed (manual/page imports) |
| `expired` / `closed` | Closed text, 404/410, Greenhouse error redirect, or dropped from the employer feed |
| `inaccessible` | Network error, login wall, block or CAPTCHA (never bypassed) |
| `unverified` | Not checked |

## Known limitations

- Most Indian startups hiring junior JavaScript/React Native developers use Workable, Keka, Trakstar, Kula, iCIMS, Zoho Recruit or job boards. None of these has a verified public API here, so coverage depends on manual imports.
- The deterministic parser reads English job text with regex heuristics. Unusual layouts can misplace requirements, which is why Claude reviews the top results.
- Lever's `createdAt` is undocumented and Ashby's `publishedAt` is "last published", so posting dates are labelled with their source.
- Some boards (Wing, Weekday, Smart Working) are recruiting intermediaries. They are flagged, and their pay is labelled recruiter-published.

## Phase 4: dashboard and application tracking

```
dashboard/ (React 18 + Vite 5, plain CSS, hash routing, no other libraries)
   │  fetch /api/*  (same origin; dev server proxies to 4310)
   ▼
src/server/server.mjs (node:http, 127.0.0.1 only)
   ├─ reads: data/jobs/jobs.json, reviews.json, leads.json, companies, runs  (existing store, unchanged format)
   ├─ src/dashboard/query.mjs   pure filtering/sorting (location, role, salary buckets with no upper limit, freshness…)
   ├─ src/dashboard/stats.mjs   overview statistics from stored data only
   ├─ src/tracking/applications.mjs  application records + validated transitions → data/applications/applications.json
   ├─ data/jobs/user-actions.json   job-level notes / "not suitable" (kept separate from discovery writes)
   ├─ data/profile-history.json     audit log of dashboard profile edits
   └─ spawns scripts/jobs.mjs (discover / match / verify / report / import:*) under a writer lock (data/.writer.lock)
```

| Decision | Reason |
|---|---|
| node:http instead of Express | A few JSON routes don't need a framework; zero server dependencies. |
| React + Vite, no router or UI library | Requested stack. A hash router and plain CSS keep the bundle small (≈62 kB gzipped). |
| Keep JSON storage (no SQLite) | Data volume is small (hundreds of jobs). The CLI and tests already use JSON, so migrating wasn't justified. |
| Separate files for applications and user actions | Discovery runs rewrite `jobs.json`; user data never shares a file with automated writers. |
| Writer lock shared by server and CLI | Prevents concurrent discovery or import runs from corrupting the job store. |
| Plain-text rendering of job descriptions and prep files | External content is untrusted, so no HTML is injected (React escapes text). A CSP is set on static files. |
| Whitelisted prep-file access | Only `applications/<YYYY-MM-DD>/<name>.md` can be read. Profile, resume, data and credentials are never served. |


## Phase 5: resume generation

```
profile/resume-knowledge.json (facts + provenance) + profile/resume-categories.json (11 emphasis configs)
   → src/resume/builder.mjs   model: category order + job relevance (capped), overlap removal, validateResume safeguards
   → src/resume/render.mjs    ATS HTML (single column) → PDF via local Edge --print-to-pdf → pdftotext verification; fits 1 page (≥9.7pt) else 2
   → src/resume/ats.mjs       job match | keyword alignment (genuine skills only) | formatting on extracted text | eligibility
   → src/resume/documents.mjs cover letter, messages, screening answers, interview prep, checklist (verified facts only)
   → src/resume/package.mjs   applications/packages/<id>/v<N>/ + manifest (versions, approval, locked submission)
```
No new runtime dependencies: PDF printing uses the installed Edge browser, and text extraction uses Poppler pdftotext bundled with Git for Windows.
