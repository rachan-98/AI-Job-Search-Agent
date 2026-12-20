import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { tmpDataDir } from './helpers.mjs';
import { paths, writeJson, ROOT } from '../src/config.mjs';
import { saveApps, loadApps, createApplication, transition, TrackerError } from '../src/tracking/applications.mjs';
import { buildDaily, highValueJobs } from '../src/daily/daily.mjs';
import { computeAnalytics, recommendations, MIN_SAMPLE } from '../src/dashboard/analytics.mjs';
import { buildInterviewPrep, salaryGuidance } from '../src/interview/prep.mjs';

const PROFILE = path.join(ROOT, 'profile');
const read = (f) => JSON.parse(fs.readFileSync(path.join(PROFILE, f), 'utf8'));
const defs = read('application-statuses.json');
const prefs = read('preferences.json');

const job = (id, extra = {}) => ({
  job_id: id, company_name: `Co ${id}`, job_title: 'React Native Developer', location: ['Hyderabad'], verification_status: 'verified_active', source_platform: 'greenhouse',
  required_skills: [{ ids: ['react_native'] }, { ids: ['node'] }], salary: {}, source_url: `https://example.com/${id}`,
  match: { overall_match_score: 82, category: 'strong', matching_skills: ['React Native', 'Node.js'], missing_required_skills: ['Redis'], partially_matching_skills: [], gate_results: { 'G-EXP': 'flag' }, gate_notes: { 'G-EXP': 'Met only when internship is counted' } },
  ...extra,
});
const submittedApp = (id, jobId, date, extra = {}) => ({ application_id: id, job_id: jobId, company_name: 'Co', job_title: 'Dev', status: 'application_submitted', submitted_at: `${date}T10:00:00Z`, follow_up_date: '2026-12-07', resume_version: 'pkg/v1', notes: [], status_history: [{ status: 'application_submitted', at: `${date}T10:00:00Z` }], ...extra });

test('daily workflow builds a prioritised queue and never changes stored applications', () => {
  const t = tmpDataDir();
  try {
    const P = paths(t.dir, t.dir);
    saveApps(P, { schema_version: '1.0.0', applications: { a1: submittedApp('a1', 'j0', '2026-11-30') } });
    const before = fs.readFileSync(path.join(P.data, 'applications', 'applications.json'), 'utf8');
    const jobs = { j1: job('j1'), j2: job('j2', { salary: { annual_inr_min: 1500000, annual_inr_max: 3500000 }, match: { ...job('j2').match, overall_match_score: 56, category: 'low_priority' } }) };
    const d = buildDaily({ P, profileDir: PROFILE, jobs, today: '2026-12-07', now: new Date('2026-12-07T03:00:00Z') });
    assert.match(d.markdown, /## System readiness/);
    assert.match(d.markdown, /## Today's actions/);
    assert.ok(d.queue[0].startsWith('Follow up (due today)'), 'due follow-up comes first');
    assert.ok(d.queue.some((q) => q.includes('Co j1')));
    assert.equal(d.high_value.length, 1); assert.equal(d.high_value[0].stretch, true);
    assert.equal(fs.readFileSync(path.join(P.data, 'applications', 'applications.json'), 'utf8'), before, 'daily is read-only for applications');
    assert.ok(d.readiness.checks.find((c) => c.id === 'last_discovery').ok === false, 'no run → readiness warns');
  } finally { t.cleanup(); }
});

test('high-value list excludes ineligible, closed and duplicate jobs', () => {
  const hv = highValueJobs({
    a: job('a', { salary: { annual_inr_min: 1200000, annual_inr_max: 2000000 } }),
    b: job('b', { salary: { annual_inr_min: 1200000, annual_inr_max: 2000000 }, match: { category: 'ineligible' } }),
    c: job('c', { salary: { annual_inr_min: 1200000, annual_inr_max: 2000000 }, duplicate_of: 'a' }),
    d: job('d', { salary: { annual_inr_min: 1200000, annual_inr_max: 2000000 }, verification_status: 'closed' }),
  });
  assert.deepEqual(hv.map((h) => h.job_id), ['a']);
});

test('submitted applications are preserved: no duplicate application, no moving backwards', () => {
  const store = { applications: {} };
  const j = { job_id: 'jx', company_name: 'X', job_title: 'Dev', canonical_url: 'https://x.test/1', source_url: 'https://x.test/1' };
  const app = createApplication(store, j, defs, { status: 'shortlisted' });
  assert.throws(() => createApplication(store, j, defs, { status: 'shortlisted' }), (e) => e instanceof TrackerError && e.code === 'duplicate');
  store.applications[app.application_id].status = 'application_submitted';
  assert.throws(() => transition(store, app.application_id, defs, { to: 'application_prepared' }));
});

test('analytics come only from records and withhold rates below the minimum sample', () => {
  const small = computeAnalytics({ apps: { applications: { a: submittedApp('a', 'j1', '2026-11-30') } }, jobs: { j1: job('j1') } });
  assert.equal(small.totals.submitted, 1);
  assert.equal(small.rates.response_rate, null);
  assert.ok(small.sample_note);
  const apps = {};
  for (let i = 0; i < MIN_SAMPLE; i++) apps[`a${i}`] = submittedApp(`a${i}`, 'j1', '2026-11-20', i < 2 ? { status: 'interview_scheduled', status_history: [{ status: 'application_submitted' }, { status: 'recruiter_responded' }, { status: 'interview_scheduled' }] } : {});
  const an = computeAnalytics({ apps: { applications: apps }, jobs: { j1: job('j1') } });
  assert.equal(an.rates.response_rate, 40);
  assert.equal(an.rates.interview_rate, 40);
  assert.equal(an.by_source[0].key, 'greenhouse');
  assert.ok(recommendations(an).length >= 1);
});

test('interview prep uses verified knowledge, marks unknowns CONFIRM and keeps the minimum CTC private', () => {
  const md = buildInterviewPrep({ job: job('j1'), knowledge: read('resume-knowledge.json'), skills: read('skills.json'), prefs, today: '2026-11-30' });
  for (const h of ['## Required skills vs your evidence', '## Your projects', '## Likely technical questions', '## AI-assisted development questions', '## Questions to ask them', '## Salary guidance', '## Leadership']) assert.ok(md.includes(h), h);
  assert.match(md, /CONFIRM/);
  assert.match(md, /react native/i);
  assert.doesNotMatch(md, /600000|6 LPA|minimum acceptable/i);
});

test('salary guidance never reveals the private minimum, for every published-pay shape', () => {
  const shapes = [{}, { annual_inr_min: 400000, annual_inr_max: 500000 }, { annual_inr_min: 700000, annual_inr_max: 1000000 }, { annual_inr_min: 1500000, annual_inr_max: 3500000 }, { currency: 'USD', raw_text: 'USD 830-1,670/month' }];
  for (const s of shapes) {
    const g = salaryGuidance({ salary: s }, prefs).join(' ');
    assert.doesNotMatch(g, /\b6 LPA\b|600000|minimum/i, JSON.stringify(s));
    assert.match(g, /8 LPA/);
  }
  assert.match(salaryGuidance({ salary: { annual_inr_min: 400000, annual_inr_max: 500000 } }, prefs).join(' '), /below your target/);
});

test('reusable commands: every skill is valid, user-invoked only, and references real CLI commands', () => {
  const dir = path.join(ROOT, '.claude', 'skills');
  const names = fs.readdirSync(dir);
  for (const n of ['daily-job-search', 'find-jobs', 'prepare-applications', 'apply-next', 'recruiter-outreach', 'check-followups', 'interview-prep', 'career-report', 'high-value-jobs']) assert.ok(names.includes(n), n);
  const help = execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'jobs.mjs'), 'help'], { encoding: 'utf8' });
  for (const n of names) {
    const md = fs.readFileSync(path.join(dir, n, 'SKILL.md'), 'utf8');
    assert.match(md, new RegExp(`^---\\nname: ${n}\\ndescription: ".+"\\ndisable-model-invocation: true\\n---`));
    assert.match(md, /Never submit applications, send messages/);
    for (const [, c] of md.matchAll(/node scripts\/jobs\.mjs ([a-z:-]+)/g)) assert.ok(help.includes(`jobs.mjs ${c}`), `${n} uses unknown command ${c}`);
  }
});

test('daily CLI writes nothing to the real data dir when pointed at a temp dir', () => {
  const t = tmpDataDir();
  try {
    writeJson(path.join(t.dir, 'applications', 'applications.json'), { applications: {} });
    const out = execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'jobs.mjs'), 'daily', '--no-discover'], { encoding: 'utf8', env: { ...process.env, JOBS_DATA_DIR: t.dir, JOBS_REPORTS_DIR: t.dir } });
    assert.match(out, /Today's actions/);
    assert.ok(fs.readdirSync(t.dir).some((f) => /^daily-\d{4}-\d{2}-\d{2}\.md$/.test(f)));
    assert.deepEqual(Object.keys(loadApps(paths(t.dir, t.dir)).applications), []);
  } finally { t.cleanup(); }
});

// ---------- final maintenance ----------
import { parseSalaryText } from '../src/normalization/extract.mjs';
import { eligibilityStatus, readiness } from '../src/tracking/readiness.mjs';
import { actionCenter } from '../src/tracking/outreach.mjs';

test('salary formats: K/M/L/LPA ranges, monthly, hourly, USD, components; non-pay figures ignored', () => {
  const cases = [
    ['Mobile App Developer ₹100K - ₹1.5M INR • Bengaluru', ['INR', 100000, 1500000, 'annual']],
    ['Salary: ₹15L – ₹35L', ['INR', 1500000, 3500000, 'annual']],
    ['Compensation: INR 800K per annum', ['INR', 800000, 800000, 'annual']],
    ['USD 830-1,670/month', ['USD', 830, 1670, 'monthly']],
    ['As per experience: 15 to 35LPA', ['INR', 1500000, 3500000, 'annual']],
    ['Compensation: USD 60–120 per hour', ['USD', 60, 120, 'hourly']],
  ];
  for (const [t, [c, mn, mx, per]] of cases) { const r = parseSalaryText(t); assert.deepEqual([r.currency, r.min, r.max, r.period], [c, mn, mx, per], t); }
  assert.equal(parseSalaryText('CTC 8 - 12 LPA (fixed 10 LPA + variable)').component, 'includes_variable');
  assert.equal(parseSalaryText('Fixed salary ₹12 LPA').component, 'fixed');
  assert.equal(parseSalaryText('Stipend: Rs. 25,000 per month').component, 'stipend');
  for (const t of ['Experience: 1 - 3 years', 'The database market is massive (IDC estimates it to be $121B+ by 2026!)', 'We match up to $2000 for financial wellness', 'Raised ₹50 Cr in Series A']) assert.equal(parseSalaryText(t), null, t);
});

test('jobs with unmet or unresolved mandatory requirements are never unconditionally ready, whatever the score', () => {
  const base = { verification_status: 'verified_active', match: { overall_match_score: 95, category: 'exceptional', gate_results: { 'G-EXP': 'flag' }, gate_notes: { 'G-EXP': 'Met only when internship is counted' }, missing_required_skills: [] } };
  const app = { application_id: 'a', job_id: 'j', status: 'application_prepared', notes: [] };
  const e = eligibilityStatus(base, app);
  assert.equal(e.status, 'conditional');
  const r = readiness({ job: base, app });
  assert.equal(r.ready, false); assert.ok(r.blocking.includes('requirements_resolved'));
  const fail = eligibilityStatus({ ...base, match: { ...base.match, gate_results: { 'G-EXP': 'fail' } } });
  assert.equal(fail.status, 'ineligible');
  const skills = eligibilityStatus({ ...base, match: { ...base.match, gate_results: {}, missing_required_skills: ['CSS preprocessors'] } });
  assert.equal(skills.status, 'conditional');
  // A written acknowledgement allows preparation but keeps the label.
  const ack = eligibilityStatus(base, { ...app, eligibility_ack: { reason: 'Recruiter confirmed internships count' } });
  assert.equal(ack.status, 'conditional'); assert.equal(ack.acknowledged, true);
  // Already-submitted applications are not re-judged.
  assert.ok(readiness({ job: base, app: { ...app, status: 'application_submitted' } }).items.find((i) => i.id === 'requirements_resolved').ok);
  // Action center never lists an ineligible job as a strong untracked match.
  const ac = actionCenter({ jobs: { x: { ...base, job_id: 'x', match: { ...base.match, gate_results: { 'G-EXP': 'fail' }, category: 'strong' } } }, apps: { applications: {} }, store: { contacts: {}, communications: {} } });
  assert.equal(ac.strong_untracked.length, 0);
});

test('missing-skill analytics come from suitable target roles only; other roles reported separately', () => {
  const mk = (id, tier, cat, miss) => job(id, { match: { overall_match_score: 70, category: cat, title_tier: tier, missing_required_skills: miss, gate_results: {} } });
  const an = computeAnalytics({ apps: { applications: {} }, jobs: { a: mk('a', 'tier_1', 'good', ['Redis']), b: mk('b', 'tier_2', 'strong', ['Redis']), c: mk('c', 'tier_2', 'manual_review', ['SQL']), d: mk('d', null, 'low_priority', ['Machine learning']), e: mk('e', 'tier_2', 'ineligible', ['Python']) } });
  assert.equal(an.target_roles_considered, 3);
  assert.deepEqual(an.missing_skills.map((s) => s.key), ['Redis', 'SQL']);
  assert.ok(an.missing_skills_other_roles.some((s) => s.key === 'Machine learning'));
  assert.ok(!recommendations(an).join(' ').includes('Machine learning'));
});
