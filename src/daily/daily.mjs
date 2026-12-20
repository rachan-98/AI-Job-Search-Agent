// Daily workflow: readiness check → (incremental discovery, done by the CLI) → ranked action queue → report.
// Deterministic and local. Never submits, sends or changes application statuses.
import fs from 'node:fs';
import path from 'node:path';
import { readJson } from '../config.mjs';
import { loadApps } from '../tracking/applications.mjs';
import { loadOutreach, actionCenter } from '../tracking/outreach.mjs';
import { computeAnalytics, recommendations } from '../dashboard/analytics.mjs';
import { loadGmail, pendingUpdates } from '../tracking/gmail.mjs';
import { strictShortlist, shortlistLines } from '../matching/strict.mjs';

const REQUIRED_PROFILE = ['candidate-profile.json', 'skills.json', 'preferences.json', 'matching-rules.json', 'resume-knowledge.json'];
const ACTIVE = new Set(['verified_active', 'listed_in_employer_feed', 'apparently_active']);

export function systemReadiness({ P, profileDir, now = new Date() }) {
  const checks = [];
  const add = (id, ok, detail) => checks.push({ id, ok, detail });
  const missing = REQUIRED_PROFILE.filter((f) => !fs.existsSync(path.join(profileDir, f)));
  add('profile', !missing.length, missing.length ? `Missing: ${missing.join(', ')}` : 'Profile files present');
  const apps = loadApps(P);
  add('applications', true, `${Object.keys(apps.applications).length} tracked application(s)`);
  const reg = readJson(P.companies, null);
  const verified = reg ? Object.values(reg.companies || reg).filter((c) => c && c.verified === true).length : 0;
  add('sources', verified > 0, `${verified} verified company board(s)`);
  const runsDir = P.runs;
  const runs = fs.existsSync(runsDir) ? fs.readdirSync(runsDir).filter((f) => f.endsWith('.json')).sort() : [];
  const last = runs.length ? readJson(path.join(runsDir, runs.at(-1)), {}) : null;
  const hours = last?.started_at ? Math.round((now - Date.parse(last.started_at)) / 3600000) : null;
  add('last_discovery', hours != null && hours <= 36, last ? `Last run ${last.started_at} (${hours} h ago)` : 'No discovery run yet');
  const lock = readJson(path.join(P.data, '.writer.lock'), null);
  add('writer_lock', !lock, lock ? `Writer lock held by pid ${lock.pid} (${lock.kind}) — dashboard job running?` : 'Free');
  const leads = Object.values(readJson(path.join(P.data, 'jobs', 'leads.json'), { leads: {} }).leads).filter((l) => !['imported', 'not_relevant'].includes(l.status));
  add('manual_leads', true, `${leads.length} manual lead(s) to open yourself`);
  // Gmail is read by Claude through the claude.ai connector (not by this script); this only reports the last recorded check.
  const g = loadGmail(P); const gh = g.last_successful_check ? Math.round((now - Date.parse(g.last_successful_check)) / 3600000) : null;
  add('gmail', g.last_check_status !== 'failed' && gh != null && gh <= 36, g.last_check_status === 'failed' ? `Last Gmail check FAILED (${g.last_error}); last success ${g.last_successful_check || 'never'}` : g.last_successful_check ? `Last Gmail check ${g.last_successful_check} (${gh} h ago)` : 'Gmail not checked yet (run /check-job-emails in Claude Code)');
  return { ok: checks.every((c) => c.ok), checks };
}

/** Higher-paying suitable roles (published ≥ 10 LPA) that are live and not ineligible; stretch kept separate. */
export function highValueJobs(jobs, appsByJob = new Map()) {
  return Object.values(jobs)
    .filter((j) => ACTIVE.has(j.verification_status) && !j.duplicate_of && (j.salary?.annual_inr_max ?? 0) >= 1000000 && !['ineligible', 'closed'].includes(j.match?.category))
    .map((j) => ({ job_id: j.job_id, company: j.company_name, title: j.job_title, score: j.match?.overall_match_score ?? null, category: j.match?.category, pay: `${j.salary.annual_inr_min / 100000}–${j.salary.annual_inr_max / 100000} LPA`, stretch: (j.match?.overall_match_score ?? 0) < 70, tracked: appsByJob.get(j.job_id)?.status || null, url: j.direct_application_url || j.source_url }))
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
}

export function buildDaily({ P, profileDir, jobs, today = new Date().toISOString().slice(0, 10), now = new Date() }) {
  const apps = loadApps(P); const store = loadOutreach(P);
  const leads = readJson(path.join(P.data, 'jobs', 'leads.json'), { leads: {} }).leads;
  const ready = systemReadiness({ P, profileDir, now });
  const ac = actionCenter({ jobs, apps, store, leads, packages: [], today });
  const an = computeAnalytics({ apps, jobs, outreach: store, today });
  const hv = highValueJobs(jobs, new Map(Object.values(apps.applications).map((a) => [a.job_id, a])));
  // Priority: replies/interviews → due follow-ups → ready to apply → strong untracked → clarification → outreach review → leads.
  const queue = [];
  for (const u of pendingUpdates(loadGmail(P))) queue.push(u.kind === 'suspicious' ? `Ignore suspicious email (fraud signals, do not click): ${u.subject} — ${u.sender}` : `Confirm email update (${u.kind.replace(/_/g, ' ')}): ${u.subject} — ${u.sender}${u.possible_application_id ? ` [maybe ${u.possible_application_id}]` : ''}`);
  for (const a of ac.responses_and_interviews) queue.push(`Respond: ${a.company} — ${a.title} (${a.status})`);
  for (const f of ac.follow_ups.filter((x) => ['due_today', 'overdue'].includes(x.state))) queue.push(`Follow up (${f.state.replace('_', ' ')}): ${f.company} — ${f.title}. Draft is in the Action center; send it yourself, then record it.`);
  const why = (e) => e.reasons.slice(0, 2).map((r) => r.replace(/^G-[A-Z]+: /, '')).join('; ');
  const gate = (e, ok, text) => (e.status === 'eligible' || (e.status === 'conditional' && e.acknowledged) ? `${ok}: ${text}` : e.status === 'ineligible' ? `Do not apply (mandatory requirement unmet): ${text} — ${why(e)}` : `Clarify eligibility before applying: ${text} — ${why(e)}`);
  for (const a of ac.ready_to_apply) queue.push(gate(a.eligibility, 'Apply yourself', `${a.company} — ${a.title} (${a.status})`));
  for (const a of ac.shortlisted) queue.push(gate(a.eligibility, 'Review & approve resume, then apply', `${a.company} — ${a.title}`));
  for (const j of ac.strong_untracked.slice(0, 5)) queue.push(gate(j.eligibility, `Consider (score ${j.score})`, `${j.company} — ${j.title} ${j.url}`));
  for (const j of ac.eligibility_clarification.slice(0, 3)) queue.push(`Decide eligibility (score ${j.score}): ${j.company} — ${j.title}`);
  if (ac.messages_to_review.length) queue.push(`Review ${ac.messages_to_review.length} message draft(s) in the Action center (approve only what you'll send).`);
  if (ac.manual_leads.length) queue.push(`Open ${ac.manual_leads.length} manual lead(s) on restricted sites and paste the live ones into Import.`);
  const L = [`# Daily job search — ${today}`, '', 'Nothing was submitted or sent. Scores are custom relevance scores, not hiring probabilities.', '', '## System readiness'];
  for (const c of ready.checks) L.push(`- ${c.ok ? '✓' : '⚠'} ${c.id}: ${c.detail}`);
  L.push('', '## Today\'s actions (priority order)', ...(queue.length ? queue.map((q, i) => `${i + 1}. ${q}`) : ['- Nothing urgent. Run more searches on LinkedIn/Naukri and import good finds.']));
  const strict = strictShortlist(jobs, apps);
  L.push('', '## Strict shortlist (primary)', ...shortlistLines(strict));
  L.push('', '## Upcoming follow-ups', ...(ac.follow_ups.length ? ac.follow_ups.map((f) => `- ${f.company} — ${f.title}: ${f.follow_up_date} (${f.state})`) : ['- None']));
  L.push('', '## Higher-paying roles (published ≥ 10 LPA)', ...(hv.length ? hv.map((h) => `- ${h.stretch ? '[stretch] ' : ''}${h.company} — ${h.title}: ${h.pay}, score ${h.score}${h.tracked ? `, tracked: ${h.tracked}` : ''}`) : ['- None live right now']));
  L.push('', '## Analytics', `- Submitted ${an.totals.submitted} · responses ${an.totals.responded} · interviews ${an.totals.interviews} · offers ${an.totals.offers}`, ...(an.sample_note ? [`- ${an.sample_note}`] : []), ...recommendations(an).map((r) => `- ${r}`));
  return { markdown: L.join('\n') + '\n', queue, readiness: ready, analytics: an, high_value: hv, action_center: ac };
}
