import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../src/tracking/gmail.mjs';
import { mkJob } from './helpers.mjs';

// Synthetic alert bodies only (no real mailbox content).
const LI = `Your job alert for developer in Testville
New jobs match your preferences.

React Native Developer
Acme Synthetic
India

This company is actively hiring
View job: https://www.linkedin.com/comm/jobs/view/1234567890/?trackingId=abc&otpToken=SECRET123

---------------------------------------------------------

See all jobs on LinkedIn: https://www.linkedin.com/comm/jobs/search-results/?otpToken=SECRET123

New jobs from your other alerts

<strong class="x">developer</strong> jobs in Testville

Frontend Engineer
Beta Synthetic
Testville
₹900K-₹1.6M / year
View job: https://www.linkedin.com/comm/jobs/view/2234567890/?otpToken=SECRET123
`;
const IN = `Indeed Job Alert
Jobs 1-1 of 1 new jobs
See matching results on Indeed: https://in.indeed.com/jobs?q=dev&tmtk=SECRETTK

Full Stack Developer
Gamma Synthetic Pvt Ltd - Hyderabad, Telangana
From ₹9,00,000 a year
Easily apply
Build features with React and Node.
1 day ago
https://in.indeed.com/rc/clk/dl?jk=0123456789abcdef&tk=SECRETTK&bb=SECRET
`;

test('alert parsing extracts vacancies and strips every login/tracking token from URLs', () => {
  const li = G.parseAlert('linkedin', LI);
  assert.deepEqual(li.map((v) => [v.title, v.company, v.location]), [['React Native Developer', 'Acme Synthetic', 'India'], ['Frontend Engineer', 'Beta Synthetic', 'Testville']]);
  assert.equal(li[1].salary_text, '₹900K-₹1.6M / year');
  assert.equal(G.canonicalAlertUrl(li[0].url), 'https://www.linkedin.com/jobs/view/1234567890/');
  const ind = G.parseAlert('indeed', IN);
  assert.equal(ind.length, 1); assert.equal(ind[0].company, 'Gamma Synthetic Pvt Ltd'); assert.equal(ind[0].location, 'Hyderabad, Telangana');
  assert.equal(G.canonicalAlertUrl(ind[0].url), 'https://in.indeed.com/viewjob?jk=0123456789abcdef');
  assert.ok(!G.canonicalAlertUrl('https://example.com/job/1?token=SECRET').includes('SECRET'));
});

test('classification: sensitive emails excluded, fraud flagged, alerts not confused with interviews', () => {
  assert.equal(G.classifyEmail({ sender: 'no-reply@bank.example', subject: 'Your OTP is 123456' }), 'excluded_sensitive');
  assert.equal(G.classifyEmail({ sender: 'jobalerts-noreply@linkedin.com', subject: 'Interview Coordinator at Acme' }), 'job_alert');
  assert.equal(G.classifyEmail({ sender: 'x@thirdparty.example', subject: 'Register your BIGCO Multinational Application' }), 'suspicious');
  assert.equal(G.classifyEmail({ sender: 'talent@acme.example', subject: 'Interview invitation: Frontend role' }), 'interview_invitation');
  assert.equal(G.classifyEmail({ sender: 'no-reply@hire.lever.co', subject: 'Thank you for applying to Acme' }), 'application_confirmation');
});

test('ingest: alerts become leads (not active jobs), duplicates and re-processed messages are skipped, statuses never change', () => {
  const existing = mkJob({ source_platform: 'lever', source_job_id: 'x1', company_token: 'beta', company_name: 'Beta Synthetic', title: 'Frontend Engineer', locations: ['Testville'], description_text: 'React', source_url: 'https://jobs.lever.co/beta/x1' });
  const jobs = { [existing.job_id]: existing }; const leads = {}; const state = structuredClone(G.loadGmail({ data: '/nonexistent-dir' }));
  const apps = { applications: { a1: { application_id: 'a1', company_name: 'Acme Synthetic', job_title: 'React Native Developer', status: 'application_submitted' } } };
  const before = structuredClone(apps);
  const messages = [
    { id: 'm1', date: '2026-11-29T00:00:00Z', sender: 'jobalerts-noreply@linkedin.com', subject: 'React Native Developer at Acme Synthetic', plaintextBody: LI },
    { id: 'm2', date: '2026-11-29T01:00:00Z', sender: 'donotreply@jobalert.indeed.com', subject: 'Full Stack Developer and more', plaintextBody: IN + '\n' + IN },
    { id: 'm3', date: '2026-11-29T02:00:00Z', sender: 'talent@acme.example', subject: 'Interview invitation — Acme Synthetic' },
    { id: 'm4', sender: 'alerts@bank.example', subject: 'Security alert: new sign-in' },
  ];
  const s1 = G.ingestMessages({ state, jobs, leads, apps, messages });
  assert.equal(s1.new_leads.length, 2); // Acme (LinkedIn) + Gamma (Indeed); Beta matches the stored job; 2nd Gamma is a batch duplicate
  assert.equal(s1.duplicates.length, 2);
  assert.ok(s1.duplicates.some((d) => d.of.type === 'job' && d.of.reason === 'same_company_title'));
  assert.ok(Object.values(leads).every((l) => l.status === 'open_manually' && l.source === 'gmail_alert' && !/SECRET/.test(l.url)));
  assert.equal(s1.excluded, 1);
  assert.equal(s1.updates.length, 1); assert.equal(s1.updates[0].possible_application_id, 'a1'); assert.equal(s1.updates[0].status, 'pending_confirmation');
  assert.deepEqual(apps, before);
  assert.ok(!JSON.stringify(state).includes('SECRET') && !JSON.stringify(state).includes('Build features'));
  const s2 = G.ingestMessages({ state, jobs, leads, apps, messages });
  assert.equal(s2.already_processed, 4); assert.equal(s2.new_leads.length, 0);
});

test('check outcomes: a failure keeps the last successful check for the next incremental search', () => {
  const st = { last_successful_check: null };
  G.recordCheck(st, { ok: true, now: new Date('2026-11-30T08:00:00Z') });
  G.recordCheck(st, { ok: false, error: 'connector unavailable', now: new Date('2026-12-01T08:00:00Z') });
  assert.equal(st.last_check_status, 'failed'); assert.equal(st.last_successful_check, '2026-11-30T08:00:00.000Z');
});

test('retry queue: deferred emails are never marked processed and leave the queue only when ingested', () => {
  const st = { processed: {}, updates: {}, retry: {} };
  G.deferMessage(st, { id: 'r1', subject: 'Digest', reason: 'format not parsed' });
  G.deferMessage(st, { id: 'r1', reason: 'still not parsed' });
  assert.equal(st.retry.r1.attempts, 2); assert.ok(!st.processed.r1);
  G.recordCheck(st, { ok: true });
  assert.ok(st.retry.r1, 'advancing the check time keeps the retry entry');
  G.ingestMessages({ state: st, messages: [{ id: 'r1', sender: 'jobmessenger@monsterindia.com', subject: 'Jobs', jobs: [{ title: 'Frontend Engineer', company: 'Delta Synthetic', location: 'Remote', url: 'https://www.foundit.in/job/1?autoLogin=SECRET' }] }] });
  assert.ok(st.processed.r1 && !st.retry.r1);
  assert.throws(() => G.deferMessage(st, { id: 'r1', reason: 'x' }));
});
