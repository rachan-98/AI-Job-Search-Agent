# User guide — AI Job Search Agent

Everything runs on your computer. Nothing is submitted, sent or connected without you.

## 1. Start
- **Claude Code:** open a terminal in `C:\Users\navya\AI-Job-Search-Agent` and run `claude`. CLAUDE.md loads automatically, so you never need to paste long prompts again.
- **Dashboard:** `npm run dashboard`, then open http://localhost:4310 in your personal Chrome. Stop it with Ctrl+C. (Use the built dashboard only; don't run `npm run dashboard:dev`.)

## 2. Daily routine (15–30 minutes)
1. In Claude Code type **`/daily-job-search`**. It checks Gmail first (the plain terminal `node scripts/jobs.mjs daily` skips Gmail).
2. Open the dashboard → **Action center**: work through "Today's queue" top to bottom.
3. For each job you like: **Resumes & packages** → approve the resume → apply yourself (or `/apply-next <company>` for browser-assisted filling that stops before Submit).
4. After submitting, tell Claude "I submitted <company>, evidence: <confirmation email/page>" — it records the submission, locks the resume version and sets a follow-up date (+7 days).
5. Spend 10 minutes on LinkedIn/Naukri searches from `applications/2026-11-30/08-phase7-playbook.md`; paste good finds into **Import & leads**.

## 3. Commands in Claude Code
| Command | What it does | Stops at |
|---|---|---|
| `/daily-job-search` | readiness → incremental discovery → match → today's action queue | your review |
| `/find-jobs [focus]` | targeted search of public career pages / ATS / YC pages, imports live postings | confirmed vs unverified list |
| `/prepare-applications <job ids or "top">` | tailored resume packages, shortlisting | your resume approval |
| `/apply-next <company>` | fills an approved application in your personal Chrome | **before Submit** |
| `/recruiter-outreach <company>` | finds public contacts, drafts messages | you send them yourself |
| `/check-job-emails` | read-only Gmail check: alert leads + recruiter/interview emails for your confirmation | your confirmation |
| `/check-followups` | follow-ups due, recruiter replies you paste in | your confirmation |
| `/interview-prep <company>` | job-specific prep note + optional mock round | — |
| `/career-report` | analytics from your real records | — |
| `/high-value-jobs` | roles publishing 10+ LPA, stretch roles separate | — |

Plain terminal equivalents: `node scripts/jobs.mjs daily | analytics | interview:prep --job <id> | high-value | leads | help`.

Type slash commands in the Claude Code prompt (not in Git Bash — Git Bash turns `/career-report` into a file path). The first time a command runs a script, Claude Code asks permission; allow the read-only `node scripts/jobs.mjs …` commands. Tested end-to-end so far: `/career-report` and `/check-followups`. The other seven are validated for format and use only existing CLI commands, but haven't been run end-to-end yet — the first time you use each, check its output.

### Reading the daily queue
- **Do not apply** — a mandatory requirement is unmet (e.g. "1 year of React Native"; your MERN internship doesn't count toward React Native years).
- **Clarify eligibility before applying** — something is unresolved: years met only if the employer counts your internship, a missing required tool, or an unverified posting. Ask the recruiter, or decide yourself and tell Claude: "Acknowledge eligibility for <company>: <reason>". It stays labelled conditional.
- **Apply yourself** — nothing unresolved and your resume is approved.

## 4. Finding more jobs
- Automatic: public company boards (Greenhouse, Lever, Ashby, Workable, Recruitee) + Remotive — via `daily`.
- Add a company with a public board: `node scripts/jobs.mjs companies:add --ats lever --token <name> --name "<Company>"` then `node scripts/jobs.mjs discover --company <token>`.
- Restricted sites (LinkedIn, Naukri, Indeed, Wellfound, Cutshort, Instahyre, Foundit, Hirist, Glassdoor): set native alerts (playbook §2), search yourself, then import.

## 5. Importing jobs manually
Dashboard → **Import & leads**: paste one job, several jobs (separated by `---`), a CSV, or a list of URLs. For alert emails: **Action center → Import a job-alert email** (copies links only; restricted-site links become leads to open yourself).

## 6. Applications and resumes
- Packages: `applications/packages/<id>/vN/` (resume PDF + ATS text, cover letter, screening answers, coverage report). Never overwritten; a submitted version is locked.
- Approve in the dashboard (**Resumes & packages** → package → Approve). Only approved, final versions can be uploaded.
- Browser-assisted filling uses only your personal Rachan Kumar Chrome profile and never clicks Submit.

## 7. Recruiters, referrals, follow-ups
- Drafts live in **Action center**. Flow: *drafted → "I approve this text" → you send it yourself → "I sent it myself" (with where/when)*. Edited approved drafts need re-approval.
- Follow-ups can't be recorded before their date; max 2 per application. Wing's follow-up is ready for **7 Dec 2026** — send only if Wing hasn't replied.
- Referral requests never claim you know the person; one per company.

## 8. Interview preparation
Action center → **Prepare for interview** (or `/interview-prep <company>`). Notes appear under **Interview & prep notes**, together with: skill plan (`09-…`), AI-assisted & project answers (`10-…`), salary negotiation (`11-…`). Items marked CONFIRM need your own facts.

## 9. Scheduling (proposed — NOT enabled)
| Option | Runs when | Needs | Uses Claude usage? |
|---|---|---|---|
| **Windows Task Scheduler + `node scripts/jobs.mjs daily`** (recommended) | at set times, while the PC is on and you're logged in | nothing new | **No** (plain Node, public APIs only) |
| Claude Code `/loop` or in-session cron | only while a Claude Code session stays open | open terminal | Yes (each run) |
| Claude cloud routines (`/schedule`) | in Anthropic's cloud | the project in a GitHub repo — conflicts with keeping your profile/data private | Yes |
| Anything needing your browser logins (LinkedIn, Naukri…) | can't be scheduled | you, in Chrome | — |

Proposed schedule (Asia/Kolkata; your PC is set to India Standard Time):
- 08:00 — morning discovery + daily report: `node scripts/jobs.mjs daily`
- 18:30 — evening availability refresh: `node scripts/jobs.mjs daily` (feeds younger than 12 h are skipped automatically)
- Follow-up checks and the daily summary are part of each report (`reports/daily-<date>.md`).

To enable later (only after you approve), run in PowerShell:
```
schtasks /Create /TN "JobSearch-Morning" /SC DAILY /ST 08:00 /TR "cmd /c cd /d C:\Users\navya\AI-Job-Search-Agent && node scripts\jobs.mjs daily >> reports\scheduled.log 2>&1"
schtasks /Create /TN "JobSearch-Evening" /SC DAILY /ST 18:30 /TR "cmd /c cd /d C:\Users\navya\AI-Job-Search-Agent && node scripts\jobs.mjs daily >> reports\scheduled.log 2>&1"
```
Remove with `schtasks /Delete /TN "JobSearch-Morning" /F` (same for Evening). Cost: none; it never submits or sends anything.

## 10. Gmail (connected 2026-11-30, read-only)
- **`/check-job-emails`** (and step 0 of `/daily-job-search`): Claude searches your job-search Gmail since the last successful check, using targeted searches only (alert senders, application / interview / assessment / offer subjects, employers you applied to). OTP, password, security, banking and personal emails are never opened.
- Job alerts (LinkedIn and Indeed are parsed automatically; others are extracted from the email text) become **leads**, deduplicated against stored jobs, existing leads and earlier emails. An alert is not proof a job is open: open the lead yourself and paste the live text into **Import**. Lever/Greenhouse/Ashby links can be verified with `import:urls`.
- Recruiter replies, interviews, assessments, rejections and offers appear at the top of the daily queue as **"Confirm email update"**. Nothing changes status until you confirm. When reviewed: `node scripts/jobs.mjs gmail:dismiss --id <message id> --note "..."`.
- Suspicious emails (e.g. third parties saying an "application" you never made is incomplete) are flagged: don't click, pay or share documents.
- Stored: message id, date, sender, subject, type and vacancy fields only (`data/gmail/gmail.json`). No email bodies, and alert links have their login tokens removed.
- Claude never sends, replies to, forwards, labels, archives or deletes email, and never creates Gmail drafts. Reply drafts go to the Action center.
- If Gmail is unavailable, the daily run says so (`gmail` readiness check) and continues normal discovery. Only Claude Code can reach Gmail. The plain `node scripts/jobs.mjs daily` and any Task Scheduler job **cannot** check email.
- Status: `node scripts/jobs.mjs gmail:status`.

## 11. Chrome connection problems
1. Make sure Chrome is open on the **Rachan Kumar** profile with the Claude extension enabled (and not active in the Omega Nexora profile).
2. In Claude Code run `/chrome` and pick that browser. Claude checks the connected-browser list before every browser task and stops if it's unclear or disconnected.
3. Restart Chrome if the extension shows "not connected".

## 12. Maintenance
- After a parser improvement: back up `data\jobs\jobs.json`, then `node scripts/jobs.mjs reparse` and `node scripts/jobs.mjs match` (offline; no re-scan).
- `npm test` must pass and `npm run dashboard:build` must succeed after any code change.

## 13. Keeping your data private
- Private (gitignored): `profile/`, `data/`, `applications/`, `reports/`, resumes, logs. Don't upload these anywhere.
- `profile/resume.pdf` is never modified. Back up the project folder to a private location (e.g. an external drive) occasionally.
- Never share screenshots of the dashboard publicly; it contains your salary details.
