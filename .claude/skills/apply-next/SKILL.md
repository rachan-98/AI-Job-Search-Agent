---
name: apply-next
description: "Browser-assisted filling of the next approved application, stopping before Submit."
disable-model-invocation: true
---

# /apply-next

Application id or company: $ARGUMENTS
Preconditions (stop and ask if any fails): the candidate approved this specific application in this session; the resume version is approved; the posting is live; it is not already submitted (the tracker blocks duplicates).
1. Low-usage mode (CLAUDE.md §0): do NOT use Chrome. Prepare the package and answers locally; the candidate applies manually and confirms submission with evidence.
2. Read every field first. Fill only from confirmed profile facts, screening-answers.json and the approved package. Upload only the approved resume PDF. Never disclose the private minimum CTC.
3. Leave CAPTCHA, legal declarations, consents and conditional Yes/No questions for the candidate; ask about any answer not already confirmed.
4. Present a field-by-field review and STOP. Never click Submit. After the candidate confirms submission with evidence, record it (application_submitted with evidence, package submission lock, follow-up +7 days).

If a command cannot run (for example a permission prompt), say so and stop; never present an older report as current data.

Rules: follow CLAUDE.md (especially §8 approvals, §9a Chrome profile, §10 content boundaries). Never submit applications, send messages, connect accounts or change statuses that need the candidate's confirmation. Read only the files this workflow needs. Keep the final answer short and actionable, then stop.
