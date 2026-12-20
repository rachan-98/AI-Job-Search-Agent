---
name: check-followups
description: "Check pending follow-ups, recruiter responses and interview invitations."
disable-model-invocation: true
---

# /check-followups

1. Run `node scripts/jobs.mjs daily --no-discover` and read the follow-up section.
2. If the candidate pastes recruiter or ATS emails, extract the facts (company, role, request, dates) and propose the tracker update; apply status changes only after the candidate confirms.
3. A follow-up is due only on or after its date and only if no reply was received; at most 2 per application. Prepare or adjust the existing draft; never send.
4. Use Gmail only if the candidate connected it in this session, and only with job-search-scoped queries (label "Job Search"). Report and stop.

If a command cannot run (for example a permission prompt), say so and stop; never present an older report as current data.

Rules: follow CLAUDE.md (especially §8 approvals, §9a Chrome profile, §10 content boundaries). Never submit applications, send messages, connect accounts or change statuses that need the candidate's confirmation. Read only the files this workflow needs. Keep the final answer short and actionable, then stop.
