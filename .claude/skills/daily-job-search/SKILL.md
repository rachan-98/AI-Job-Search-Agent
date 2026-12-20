---
name: daily-job-search
description: "Run the daily job search workflow: readiness, incremental discovery, matching, action queue."
disable-model-invocation: true
---

# /daily-job-search

0. Gmail first: follow `.claude/skills/check-job-emails/SKILL.md` steps 1–6 (searches since the last successful Gmail check). If the Gmail connector is unavailable, run `node scripts/jobs.mjs gmail:fail --error "<reason>"`, say so clearly in the report, and continue with step 1 — discovery never depends on Gmail.
1. Run `node scripts/jobs.mjs daily` (add `--no-discover` if the user only wants today's queue, or a discovery run finished within the last few hours).
2. Read `reports/daily-<today>.md` only if the console output is not enough.
3. For any NEW job scoring 70+ or publishing 10+ LPA, read it with `node scripts/jobs.mjs show <id> --desc`. Only if the parser clearly misread a requirement, record a written review with `review:set` (`--downgrade-gate` needs a `--reason`).
4. Report: Gmail status (ok / failed + reason), email updates awaiting confirmation, new relevant email-alert leads, today's numbered action list, new verified jobs (score, pay if published, link), follow-ups due, readiness warnings. Stop.

If a command cannot run (for example a permission prompt), say so and stop; never present an older report as current data.

Rules: follow CLAUDE.md (especially §8 approvals, §9a Chrome profile, §10 content boundaries). Never submit applications, send messages, connect accounts or change statuses that need the candidate's confirmation. Read only the files this workflow needs. Keep the final answer short and actionable, then stop.
