import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpDataDir } from './helpers.mjs';
import { paths } from '../src/config.mjs';
import * as OUT from '../src/tracking/outreach.mjs';
import { readiness } from '../src/tracking/readiness.mjs';
import { updateApplication } from '../src/tracking/applications.mjs';

const NOW = new Date('2026-11-30T10:00:00Z');
const fresh = () => ({ contacts: {}, communications: {} });

test('contacts require a public URL; guessed emails and duplicates are refused', () => {
  const s = fresh();
  assert.throws(() => OUT.addContact(s, { name: 'Synthetic Person', company: 'Acme' }), /public profile URL/);
  assert.throws(() => OUT.addContact(s, { name: 'Synthetic Person', profile_url: 'https://example.com/p', email: 'x@acme.test' }), /never guess/);
  const c = OUT.addContact(s, { name: 'Synthetic Person', company: 'Acme', profile_url: 'https://example.com/p', evidence: 'Posted a hiring update' });
  assert.equal(c.knows_candidate, false);
  assert.throws(() => OUT.addContact(s, { name: 'synthetic person', company: 'acme', evidence_url: 'https://example.com/q' }), (e) => e.code === 'duplicate');
});

test('communications: drafted → approved → sent needs confirmation + evidence; no sending before not_before; no duplicates', () => {
  const s = fresh();
  const ct = OUT.addContact(s, { name: 'A B', company: 'Acme', profile_url: 'https://example.com/a' });
  assert.throws(() => OUT.addCommunication(s, { kind: 'connection_request', contact_id: ct.contact_id, body: 'x'.repeat(301) }), /≤ 300/);
  assert.throws(() => OUT.addCommunication(s, { kind: 'speculative_inquiry', job_id: 'j1', body: 'hi' }), /speculative/);
  const m = OUT.addCommunication(s, { kind: 'follow_up', application_id: 'app_1', body: 'Following up', not_before: '2026-12-07' }, { now: NOW });
  assert.equal(m.status, 'drafted');
  assert.throws(() => OUT.addCommunication(s, { kind: 'follow_up', application_id: 'app_1', body: 'again' }), (e) => e.code === 'duplicate');
  assert.throws(() => OUT.setCommStatus(s, m.comm_id, { to: 'sent', confirmed: true, evidence: 'sent by email today' }), (e) => e.code === 'invalid_transition');
  assert.throws(() => OUT.setCommStatus(s, m.comm_id, { to: 'approved' }), (e) => e.code === 'confirmation_required');
  OUT.setCommStatus(s, m.comm_id, { to: 'approved', confirmed: true });
  assert.throws(() => OUT.setCommStatus(s, m.comm_id, { to: 'sent', confirmed: true }), (e) => e.code === 'evidence_required');
  assert.throws(() => OUT.setCommStatus(s, m.comm_id, { to: 'sent', confirmed: true, evidence: 'emailed the recruiter', now: NOW }), (e) => e.code === 'too_early');
  OUT.editDraft(s, m.comm_id, { body: 'Edited text' });
  assert.equal(s.communications[m.comm_id].status, 'drafted', 'editing an approved draft requires re-approval');
  OUT.setCommStatus(s, m.comm_id, { to: 'approved', confirmed: true });
  const sent = OUT.setCommStatus(s, m.comm_id, { to: 'sent', confirmed: true, evidence: 'emailed the recruiter', now: new Date('2026-12-07T05:00:00Z') });
  assert.equal(sent.sent_at.slice(0, 10), '2026-12-07');
  assert.throws(() => OUT.editDraft(s, m.comm_id, { body: 'change' }), (e) => e.code === 'locked');
});

test('follow-up queue and action center reflect stored data only', () => {
  const s = fresh();
  const apps = { applications: { app_1: { application_id: 'app_1', job_id: 'j1', company_name: 'Acme', job_title: 'Dev', status: 'application_submitted', submitted_at: '2026-11-29T20:00:00Z', follow_up_date: '2026-12-07' } } };
  assert.equal(OUT.followUpQueue(apps, s, '2026-11-30')[0].state, 'upcoming');
  assert.equal(OUT.followUpQueue(apps, s, '2026-12-07')[0].state, 'due_today');
  assert.equal(OUT.followUpQueue(apps, s, '2026-12-09')[0].state, 'overdue');
  const ac = OUT.actionCenter({ jobs: { j2: { job_id: 'j2', company_name: 'B', job_title: 'RN', verification_status: 'verified_active', match: { category: 'strong', overall_match_score: 80 } } }, apps, store: s, today: '2026-11-30' });
  assert.equal(ac.strong_untracked.length, 1);
  assert.equal(ac.follow_ups.length, 1);
});

test('job-alert link extraction strips tracking and ignores unsubscribe links', () => {
  const t = 'New jobs: https://www.linkedin.com/jobs/view/123/?trackingId=abc&refId=x https://www.linkedin.com/jobs/view/123/ and unsubscribe https://example.com/unsubscribe?u=1 plus https://jobs.lever.co/acme/1-2-3.';
  const links = OUT.extractJobLinks(t);
  assert.deepEqual(links.map((l) => l.url), ['https://www.linkedin.com/jobs/view/123/', 'https://jobs.lever.co/acme/1-2-3']);
});

test('confirmed screening answers on the application satisfy readiness; empty summary refused', () => {
  const store = { applications: { a: { application_id: 'a', notes: [], status: 'application_submitted' } } };
  assert.throws(() => updateApplication(store, 'a', { screening_answers: { completed: true } }), /summary/);
  updateApplication(store, 'a', { screening_answers: { completed: true, summary: 'All 22 form questions answered' } });
  const r = readiness({ job: { verification_status: 'verified_active', match: {} }, app: store.applications.a });
  assert.equal(r.items.find((i) => i.id === 'screening_answers').ok, true);
});

test('outreach store persists to the data dir', () => {
  const t = tmpDataDir();
  try {
    const P = paths(t.dir, t.dir);
    const s = OUT.loadOutreach(P);
    OUT.addContact(s, { name: 'C D', evidence_url: 'https://example.com/post' });
    OUT.saveOutreach(P, s);
    assert.equal(Object.keys(OUT.loadOutreach(P).contacts).length, 1);
  } finally { t.cleanup(); }
});
