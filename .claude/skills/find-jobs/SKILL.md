---
name: find-jobs
description: "Targeted discovery of new suitable vacancies beyond the scheduled feeds (public sources only)."
disable-model-invocation: true
---

# /find-jobs

Optional focus: $ARGUMENTS
1. `node scripts/jobs.mjs run` only if the last run is older than about 12 hours (`node scripts/jobs.mjs history --top 3`).
2. At most 3 standard web searches aimed at employer career pages, public ATS boards (Greenhouse, Lever, Ashby, Workable) and ycombinator.com/companies job pages. Prefer postings from the last 7 days.
3. Import live public postings with `import:page` or `import:url`; add new ATS companies with `companies:add` then `discover --company <token>`. Restricted sites (LinkedIn, Naukri, Indeed, Wellfound, Cutshort, Foundit, Hirist, Instahyre, Glassdoor) go through `import:urls` and become manual leads. Never browse their results automatically.
4. Read mandatory requirements yourself and record reviews with reasons. Report confirmed vacancies separately from unverified leads. Never invent jobs or pay.

If a command cannot run (for example a permission prompt), say so and stop; never present an older report as current data.

Rules: follow CLAUDE.md (especially §8 approvals, §9a Chrome profile, §10 content boundaries). Never submit applications, send messages, connect accounts or change statuses that need the candidate's confirmation. Read only the files this workflow needs. Keep the final answer short and actionable, then stop.
