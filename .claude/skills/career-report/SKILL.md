---
name: career-report
description: "Career analytics and recommendations from actual records."
disable-model-invocation: true
---

# /career-report

1. `node scripts/jobs.mjs analytics`.
2. Summarise totals, rates (only when 5+ applications exist), outreach status, published-pay distribution, top missing skills, eligibility blockers and the recommendations. No conclusions from tiny samples; no invented data. Gate meanings: G-EXP years of experience, G-EDU degree, G-SKILL must-have skill not evidenced, G-CONFIRM production TypeScript, G-REVIEW a written review found a mandatory requirement unmet. Prioritise skill gaps only from "target roles"; with fewer than 10 target roles call them tentative. Never prioritise skills that appear only in other/ineligible roles.

If a command cannot run (for example a permission prompt), say so and stop; never present an older report as current data.

Rules: follow CLAUDE.md (especially §8 approvals, §9a Chrome profile, §10 content boundaries). Never submit applications, send messages, connect accounts or change statuses that need the candidate's confirmation. Read only the files this workflow needs. Keep the final answer short and actionable, then stop.
