---
name: interview-prep
description: "Generate and walk through job-specific interview preparation."
disable-model-invocation: true
---

# /interview-prep

Job id or company: $ARGUMENTS
1. `node scripts/jobs.mjs interview:prep --job <id>` (writes applications/<date>/NN-<company>-interview-prep.md, shown in the dashboard).
2. Optionally add verified company facts from the company's own website, with URLs. Never invent architecture or project details: anything not in resume-knowledge.json stays marked CONFIRM.
3. Offer a short mock round: one question at a time, feedback on the candidate's own answer. Never complete live assessments or impersonate the candidate.

If a command cannot run (for example a permission prompt), say so and stop; never present an older report as current data.

Rules: follow CLAUDE.md (especially §8 approvals, §9a Chrome profile, §10 content boundaries). Never submit applications, send messages, connect accounts or change statuses that need the candidate's confirmation. Read only the files this workflow needs. Keep the final answer short and actionable, then stop.
