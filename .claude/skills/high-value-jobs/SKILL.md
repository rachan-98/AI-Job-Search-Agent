---
name: high-value-jobs
description: "List suitable higher-paying roles (published 10+ LPA), separating stretch roles."
disable-model-invocation: true
---

# /high-value-jobs

1. `node scripts/jobs.mjs daily --no-discover`, then read the "Higher-paying roles" section of reports/daily-<today>.md.
2. For each: eligibility (quote strict vs preferred lines), score, published pay, gaps, and a realistic expectation from the published range only (salaryGuidance in src/interview/prep.mjs). Never reveal the private minimum. Undisclosed pay stays "not published".

If a command cannot run (for example a permission prompt), say so and stop; never present an older report as current data.

Rules: follow CLAUDE.md (especially §8 approvals, §9a Chrome profile, §10 content boundaries). Never submit applications, send messages, connect accounts or change statuses that need the candidate's confirmation. Read only the files this workflow needs. Keep the final answer short and actionable, then stop.
