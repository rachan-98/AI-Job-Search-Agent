---
name: prepare-applications
description: "Prepare tailored application packages for selected or top eligible jobs (no submission)."
disable-model-invocation: true
---

# /prepare-applications

Job ids or "top": $ARGUMENTS
1. For each job, check `node scripts/jobs.mjs show <id> --desc`: live posting, gates, strict vs preferred requirements. Skip ineligible or closed jobs and say why. Do not assume an internship satisfies "N years" unless the wording or the employer says so; list it as an open question.
2. Reuse an existing package (`package:list`); otherwise `package:create --job <id> --category <best of resume:categories> --final --accept-timeline`.
3. Shortlist untracked jobs (status shortlisted, actor agent). Never approve resumes or mark anything submitted.
4. Report per job: eligibility, score, link, published pay, resume version and approval state, open questions. Stop for approval.

If a command cannot run (for example a permission prompt), say so and stop; never present an older report as current data.

Rules: follow CLAUDE.md (especially §8 approvals, §9a Chrome profile, §10 content boundaries). Never submit applications, send messages, connect accounts or change statuses that need the candidate's confirmation. Read only the files this workflow needs. Keep the final answer short and actionable, then stop.
