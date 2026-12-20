import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { jobText, LONG_FILLER } from './fixtures/synthetic.mjs';
import { mkJob, score, tmpDataDir, profile, NOW } from './helpers.mjs';
import { paths, ROOT } from '../src/config.mjs';
import { createApplication, transition, updateApplication, loadApps, saveApps, TrackerError } from '../src/tracking/applications.mjs';
import { filterJobs, salaryLpa } from '../src/dashboard/query.mjs';
import { computeStats } from '../src/dashboard/stats.mjs';

const defs = JSON.parse(fs.readFileSync(path.join(ROOT, 'profile', 'application-statuses.json'), 'utf8'));
const DESC = 'Requirements:\n- React Native, Expo, JavaScript, REST APIs' + LONG_FILLER;
// is_synthetic=false only inside these unit tests so the real-view filter (which hides synthetic jobs) can be exercised
const mk = (o = {}) => { const j = mkJob(jobText({ title: 'React Native Developer', desc: DESC, ...o })); j.match = score(j); j.is_synthetic = false; return j; };

test('application creation records all tracked fields', () => {
  const store = { applications: {} };
  const a = createApplication(store, mk(), defs, { now: NOW });
  for (const k of ['application_id', 'job_id', 'company_name', 'job_title', 'location', 'work_mode', 'employment_type', 'application_url', 'match_score', 'eligibility_status', 'verification_status', 'published_salary', 'expected_salary', 'priority', 'status', 'resume_version', 'cover_letter_version', 'prepared_at', 'submitted_at', 'recruiter_contact', 'follow_up_date', 'interview_details', 'assessment_details', 'offer_details', 'notes', 'status_history', 'last_updated']) assert.ok(k in a, k);
  assert.equal(a.status, 'shortlisted');
  assert.equal(a.submitted_at, null);
});

test('duplicate applications to the same opening are prevented (same job, duplicate-of, canonical URL)', () => {
  const store = { applications: {} };
  const j = mk();
  createApplication(store, j, defs);
  assert.throws(() => createApplication(store, j, defs), (e) => e instanceof TrackerError && e.code === 'duplicate');
  const dupe = { ...mk(), duplicate_of: j.job_id };
  assert.throws(() => createApplication(store, dupe, defs), (e) => e.code === 'duplicate');
  const sameUrl = { ...mk(), canonical_url: j.canonical_url };
  assert.throws(() => createApplication(store, sameUrl, defs), (e) => e.code === 'duplicate');
});

test('valid and invalid status transitions; approval and evidence rules; never auto-submitted', () => {
  const store = { applications: {} };
  const a = createApplication(store, mk(), defs);
  assert.throws(() => transition(store, a.application_id, defs, { to: 'application_submitted' }), (e) => e.code === 'invalid_transition');
  assert.throws(() => transition(store, a.application_id, defs, { to: 'not_a_status' }), (e) => e.code === 'invalid_status');
  transition(store, a.application_id, defs, { to: 'under_review' });
  assert.throws(() => transition(store, a.application_id, defs, { to: 'approved_for_application' }), (e) => e.code === 'approval_required');
  assert.throws(() => transition(store, a.application_id, defs, { to: 'approved_for_application', actor: 'agent', confirmed: true }), (e) => e.code === 'approval_required');
  transition(store, a.application_id, defs, { to: 'approved_for_application', confirmed: true });
  transition(store, a.application_id, defs, { to: 'application_prepared' });
  assert.ok(a.prepared_at);
  assert.throws(() => transition(store, a.application_id, defs, { to: 'application_submitted', confirmed: true }), (e) => e.code === 'evidence_required');
  assert.throws(() => transition(store, a.application_id, defs, { to: 'application_submitted', evidence: 'Ref ABC-123' }), (e) => e.code === 'approval_required');
  transition(store, a.application_id, defs, { to: 'application_submitted', confirmed: true, evidence: 'Confirmation email ref ABC-123' });
  assert.ok(a.submitted_at);
  assert.equal(a.status_history.length, 5);
  assert.throws(() => transition(store, a.application_id, defs, { to: 'not_suitable' }), (e) => e.code === 'invalid_transition');
});

test('not suitable requires a reason; field updates are validated', () => {
  const store = { applications: {} };
  const a = createApplication(store, mk(), defs);
  assert.throws(() => transition(store, a.application_id, defs, { to: 'not_suitable' }), (e) => e.code === 'reason_required');
  assert.throws(() => updateApplication(store, a.application_id, { follow_up_date: '29/11/2026' }), (e) => e.code === 'invalid_value');
  assert.throws(() => updateApplication(store, a.application_id, { status: 'application_submitted' }), (e) => e.code === 'invalid_field');
  updateApplication(store, a.application_id, { note: 'Asked for referral', follow_up_date: '2026-12-03', priority: 'high', interview: { date: '2026-12-10', round: 'Tech 1' } });
  assert.equal(a.notes.length, 1); assert.equal(a.interview_details.length, 1); assert.equal(a.priority, 'high');
});

test('application history persists across reloads', () => {
  const t = tmpDataDir();
  try {
    const P = paths(t.dir, t.dir);
    const store = loadApps(P);
    const a = createApplication(store, mk(), defs);
    transition(store, a.application_id, defs, { to: 'under_review', note: 'checking' });
    saveApps(P, store);
    const again = loadApps(P);
    assert.equal(again.applications[a.application_id].status_history.length, 2);
    assert.equal(again.applications[a.application_id].status_history[1].note, 'checking');
  } finally { t.cleanup(); }
});

test('job filtering: location, role, salary buckets with NO upper limit, undisclosed', () => {
  const hyd = mk({ location: ['Hyderabad, India'], salaryText: 'Salary: 8.5 - 9 LPA' });
  const high = mk({ location: ['Bengaluru, India'], salaryText: 'Salary range: 32 - 40 LPA' });
  const none = mk({ location: ['Remote - India'] });
  const all = [hyd, high, none];
  assert.deepEqual(filterJobs(all, { location: ['hyderabad'] }).map((j) => j.job_id), [hyd.job_id]);
  assert.deepEqual(filterJobs(all, { salary: ['30+'] }).map((j) => j.job_id), [high.job_id]);
  assert.equal(salaryLpa(high), 36);
  assert.deepEqual(filterJobs(all, { salary: ['gte10'] }).map((j) => j.job_id), [high.job_id]);
  assert.deepEqual(filterJobs(all, { salary: ['undisclosed'] }).map((j) => j.job_id), [none.job_id]);
  assert.equal(filterJobs(all, { salary: ['8-10', '30+'] }).length, 2);
  assert.equal(filterJobs(all, { role: ['react_native'] }).length, 3);
  assert.deepEqual(filterJobs(all, { location: ['remote_india'] }).map((j) => j.job_id), [none.job_id]);
  assert.equal(filterJobs(all, { sort: 'salary' })[0].job_id, high.job_id);
});

test('dashboard statistics are computed from real stored data', () => {
  const j = mk(); const k = mk({ title: 'Senior Java Developer', desc: 'Requirements:\n- 8+ years Java' + LONG_FILLER }); k.match = score(k);
  const store = { applications: {} };
  const a = createApplication(store, j, defs);
  transition(store, a.application_id, defs, { to: 'under_review' });
  store.applications[a.application_id].follow_up_date = '2026-11-01';
  const s = computeStats({ db: { jobs: { [j.job_id]: { ...j, is_synthetic: false }, [k.job_id]: { ...k, is_synthetic: false } } }, companies: { companies: { a: { verified: true }, b: { verified: false } } }, apps: store, leads: { leads: { u: { status: 'open_manually' } } }, runs: [], now: NOW });
  assert.equal(s.registered_companies, 2); assert.equal(s.verified_company_sources, 1);
  assert.equal(s.total_discovered_vacancies, 2); assert.equal(s.ineligible, 1);
  assert.equal(s.applications_total, 1); assert.equal(s.applications_submitted, 0);
  assert.equal(s.pending_follow_ups, 1); assert.equal(s.manual_leads, 1);
});

test('profile files used by the dashboard keep confirmed answers', () => {
  assert.equal(profile.preferences.intermediaries_accepted, true);
  assert.equal(profile.skills.skills.languages.find((s) => s.name === 'TypeScript').production, false);
  assert.equal(profile.candidate.experience.find((e) => e.id === 'exp-omeganexora').employment_type.value, 'full_time');
});

// ---------- Phase 6: application readiness ----------
import { readiness, unansweredScreening, followUpDate } from '../src/tracking/readiness.mjs';

test('readiness: blocks until tracked, approved, final resume approved and screening answers complete', () => {
  const j = mk(); j.verification_status = 'verified_active';
  let r = readiness({ job: j });
  assert.equal(r.ready, false);
  assert.ok(r.blocking.includes('tracked') && r.blocking.includes('resume_approved'));
  const draftOnly = [{ package_id: 'p', versions: [{ version: 'v1', draft: true, approved: null, reports: {} }] }];
  r = readiness({ job: j, app: { status: 'approved_for_application' }, manifests: draftOnly });
  assert.ok(r.blocking.includes('final_resume'), 'draft versions never count as final');
  const t = tmpDataDir();
  try {
    fs.mkdirSync(path.join(t.dir, 'p', 'v2'), { recursive: true });
    fs.writeFileSync(path.join(t.dir, 'p', 'v2', 'screening-answers.md'), '## Expected CTC\n\n**REQUIRES YOUR CONFIRMATION**\n');
    const m = [{ package_id: 'p', versions: [{ version: 'v1', draft: true, approved: null, reports: {} }, { version: 'v2', draft: false, approved: { at: 'x' }, reports: { screening_answers: 'screening-answers.md' } }] }];
    r = readiness({ job: j, app: { status: 'application_prepared' }, manifests: m, pkgRoot: t.dir });
    assert.deepEqual(r.blocking, ['screening_answers']);
    fs.writeFileSync(path.join(t.dir, 'p', 'v2', 'screening-answers.md'), '## Notice\n\nImmediate joiner.\n');
    r = readiness({ job: j, app: { status: 'application_prepared' }, manifests: m, pkgRoot: t.dir });
    assert.equal(r.ready, true);
  } finally { t.cleanup(); }
  const bad = mk({ title: 'Senior Java Developer', desc: 'Requirements:\n- 8+ years Java' + LONG_FILLER }); bad.match = score(bad);
  assert.ok(readiness({ job: bad }).blocking.includes('eligible'));
  assert.equal(unansweredScreening('REQUIRES YOUR DECISION and **REQUIRES YOUR CONFIRMATION**'), 2);
  assert.equal(followUpDate(new Date('2026-11-29T10:00:00Z')), '2026-12-06');
});
