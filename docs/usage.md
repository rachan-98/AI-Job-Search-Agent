# Using the Job Search Agent (VS Code terminal)

Open the project folder in VS Code, then open a terminal (**Ctrl+`**). All commands run from the project root. You need Node.js 20 or newer (24 is installed). There are no packages to install.

## Dashboard (Phase 4)

First time only:
```bash
npm run dashboard:install     # installs React + Vite into dashboard/ (4 packages + their dependencies)
npm run dashboard:build       # builds dashboard/dist
```
Every time:
```bash
npm run dashboard             # http://localhost:4310 (local only; Ctrl+C to stop)
```
Pages: Overview · Jobs (filters, sorting, details) · High-value · Applications (pipeline + history) · Preparation (copyable packs) · Import & leads · Companies & sources (run discovery) · Profile & settings.
For frontend development with hot reload: run `npm run dashboard` in one terminal and `npm run dashboard:dev` in another, then open http://127.0.0.1:5173.

## Resumes & application packages (Phase 5)
```bash
node scripts/jobs.mjs resume:categories                       # 11 categories
node scripts/jobs.mjs resume:build --category react_native    # or --category all → applications/resumes/
node scripts/jobs.mjs package:create --job <job_id>           # tailored package → applications/packages/<id>/v<N>/
node scripts/jobs.mjs package:create --job <job_id> --final --accept-timeline   # final, after reviewing the timeline issue
node scripts/jobs.mjs package:list
```
In the dashboard: open a job, then **Generate application package**. Review the package, preview it, generate a final version, **Approve**, apply yourself, then **Record submission** with your confirmation reference.

## Everyday workflow

```bash
node scripts/jobs.mjs run            # probe new seed companies → discover → score → verify top 40 → write report
code reports/latest.md               # read the ranked report (Ctrl+Shift+V for preview)
```

Run it at most twice a day; the tool rate-limits itself (3 s between requests to the same host).

## Individual commands

| Task | Command |
|---|---|
| Discover jobs (least-recently-searched companies first) | `node scripts/jobs.mjs discover --limit 40` |
| Only one ATS / specific companies | `node scripts/jobs.mjs discover --ats lever` · `--company razorpaysoftwareprivatelimited,plane` |
| Probe new seed companies | `node scripts/jobs.mjs companies:discover` (`--retry` re-probes failures) |
| Add a company you found | `node scripts/jobs.mjs companies:add --ats lever --token acme --name "Acme" --type funded_startup --domains hr-tech` |
| List the company registry | `node scripts/jobs.mjs companies:list` (`--all` includes boards that were not found) |
| Check company websites are reachable | `node scripts/jobs.mjs companies:verify-sites` |
| Import a LinkedIn / Naukri / Indeed / Wellfound / Cutshort job | Copy the job text into a file (see below), then `node scripts/jobs.mjs import --file job.txt` |
| Import a Greenhouse / Lever / Ashby job link | `node scripts/jobs.mjs import:url https://jobs.lever.co/acme/<id>` |
| Import a public career page (Workable, Trakstar, company site…) | `node scripts/jobs.mjs import:page <url> --company "Acme" --title "React Native Developer" --location "Hyderabad"` |
| Verify application pages | `node scripts/jobs.mjs verify --limit 40` (`--force` re-checks recent ones) |
| Re-run duplicate detection | `node scripts/jobs.mjs dedup` |
| Re-score everything (after editing profile files) | `node scripts/jobs.mjs match` |
| Write the report | `node scripts/jobs.mjs report --top 25` |
| Higher-paying + stretch roles | `node scripts/jobs.mjs high-value` |
| Past runs + current top jobs | `node scripts/jobs.mjs history` |
| Full details of one job | `node scripts/jobs.mjs show <rank or job_id> --desc` |
| Run the tests | `npm test` |

## Faster manual imports (Phase 3B)

| You have… | Do this |
|---|---|
| Several jobs copied from LinkedIn/Naukri/Cutshort | Paste them into one file, separated by a line `---`, then `node scripts/jobs.mjs import:multi --file data/imports/today.txt` |
| A spreadsheet or exported list | Save as CSV with columns `company,title,location,url,description` (optional `posted,source`), then `node scripts/jobs.mjs import:csv --file data/imports/jobs.csv` |
| A list of links (e.g. from a job-alert email) | One URL per line (optionally `URL \| Company \| Title`), then `node scripts/jobs.mjs import:urls --file data/imports/urls.txt`. Greenhouse/Lever/Ashby/Workable/Recruitee links are fetched via official APIs, other public pages via robots-respecting import, and LinkedIn/Naukri/etc. are saved as **leads** |
| A screenshot of a job | Paste it to Claude in this workspace and ask: "transcribe this job into data/imports/<name>.txt and import it" |
| Leads you still need to open | `node scripts/jobs.mjs leads` |

## Recommended daily workflow (about 15 minutes)
1. `node scripts/jobs.mjs run`. This incremental run skips companies searched in the last 6 hours (`--force` overrides) and skips unchanged feeds.
2. Check LinkedIn, Naukri, Cutshort and Wellfound alerts for "React Native", "MERN" and "Full Stack" in Hyderabad/remote with 0–2 years. Copy promising jobs into `data/imports/today.txt`, separated by `---`, then run `import:multi`.
3. Ask Claude: "review the pending top jobs" (semantic review of new promising roles only).
4. `node scripts/jobs.mjs report`, then open `reports/latest.md` and look at sections 1, 2b and 5b.
5. For roles you approve, ask Claude to prepare an application pack in `applications/`.

## Manual import file format

Save as e.g. `data/imports/acme-rn.txt` (the `data/` folder is gitignored):

```
Company: Acme Technologies
Title: React Native Developer
Location: Hyderabad
URL: https://www.linkedin.com/jobs/view/1234567890
Source: linkedin
Posted: 2026-11-28

<paste the full job description here>
```

Only `Company` and `Title` are required. The agent never opens LinkedIn, Naukri, Indeed, Wellfound, Instahyre, Cutshort, Hirist, Foundit, Glassdoor or YC Work at a Startup itself. It only parses the text you paste. Open the link yourself to confirm the job is still live.

## Semantic review in Claude Code

The deterministic scorer handles skills, experience, salary and location. For judgment calls (project relevance, ambiguous eligibility), ask Claude Code in this workspace:

> Review the pending top jobs and record reviews.

Claude runs `node scripts/jobs.mjs review:pending`, reads the descriptions, and saves reviews with `review:set --job <id> --points 0-20 [--eligibility ineligible|flag --reason "..."] --notes "..."`. Reviews are stored in `data/jobs/reviews.json`, and every review carries a written reason.

## Where things live (all private / gitignored)

- `data/companies/companies.json`: company registry (verification and search history)
- `data/jobs/jobs.json`: every discovered vacancy with status history
- `data/jobs/reviews.json`: Claude's semantic reviews
- `data/jobs/runs/`: one log per discovery run (source coverage)
- `reports/`: Markdown reports (`latest.md` plus dated copies)

## Strict Profile Matching Mode
Deterministic layer in `src/matching/strict.mjs`, stored as `job.match.strict` by every `match`/`run`/`daily`. Classes: Strong Match, Selective Stretch, Insufficient Information, Reject. Mandatory gates (unsupported mandatory tech, strict experience, technical-degree-only, graduation-year restriction, senior title, closed/fraud/location) override the score.
- Daily: `node scripts/jobs.mjs daily` (or `--no-discover`) → "Strict shortlist" section in `reports/daily-<date>.md`.
- Shortlist only: `node scripts/jobs.mjs match` then `node scripts/jobs.mjs shortlist [--top 15] [--rejected]`.
- Dashboard → Jobs → Show: "Strict profile match", "Strict: needs full description", "Strict: rejected (with reasons)".
- Rejected/applied/duplicate jobs are never shortlisted; a rejected job reappears only if re-import/re-match changes its classification.
