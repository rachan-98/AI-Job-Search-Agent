---
name: recruiter-outreach
description: "Find genuine public contacts for a tracked vacancy and draft personalised messages (never sends)."
disable-model-invocation: true
---

# /recruiter-outreach

Application id or company: $ARGUMENTS
1. Only for vacancies the candidate applied to or approved. Find contacts on public pages (company or YC pages, the posting itself). Never guess emails or LinkedIn URLs; never scrape LinkedIn.
2. Record contacts with evidence (addContact in src/tracking/outreach.mjs) and drafts (addCommunication; connection notes 300 characters max). One contact per company per vacancy; referral requests never claim acquaintance.
3. Use only facts from profile/resume-knowledge.json with correct ownership (implemented, led, team) and honest AI-assisted wording.
4. Report the drafts. The candidate approves and sends personally, then records "sent" with evidence in the Action center.

If a command cannot run (for example a permission prompt), say so and stop; never present an older report as current data.

Rules: follow CLAUDE.md (especially §8 approvals, §9a Chrome profile, §10 content boundaries). Never submit applications, send messages, connect accounts or change statuses that need the candidate's confirmation. Read only the files this workflow needs. Keep the final answer short and actionable, then stop.
