import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { jobText, LONG_FILLER } from './fixtures/synthetic.mjs';
import { mkJob, score, tmpDataDir } from './helpers.mjs';
import { ROOT, writeJson } from '../src/config.mjs';
import { createDashboardServer } from '../src/server/server.mjs';
import { findEdge } from '../src/resume/render.mjs';

let t; let srv; let base; let runnerCalls = []; let releaseRunner;
const profileTmp = () => {
  const d = path.join(t.dir, 'profile');
  fs.mkdirSync(d, { recursive: true });
  for (const f of fs.readdirSync(path.join(ROOT, 'profile')).filter((n) => n.endsWith('.json'))) fs.copyFileSync(path.join(ROOT, 'profile', f), path.join(d, f));
  return d;
};

before(async () => {
  t = tmpDataDir();
  const jobs = {};
  for (const o of [{ location: ['Hyderabad, India'] }, { location: ['Bengaluru, India'], salaryText: 'Salary range: 32 - 40 LPA' }]) {
    const j = mkJob(jobText({ title: 'React Native Developer', desc: 'Requirements:\n- React Native, Expo, JavaScript, REST APIs' + LONG_FILLER, ...o }));
    j.match = score(j); j.is_synthetic = false; j.first_seen = new Date().toISOString(); jobs[j.job_id] = j;
  }
  writeJson(path.join(t.dir, 'jobs', 'jobs.json'), { schema_version: '1.0.0', jobs });
  const prep = path.join(t.dir, 'applications', '2026-11-29');
  fs.mkdirSync(prep, { recursive: true });
  fs.writeFileSync(path.join(prep, '01-synthetic-react-native.md'), '# Synthetic prep\n\n## Summary\nTest');
  fs.writeFileSync(path.join(t.dir, 'secret.txt'), 'TOP SECRET');
  const runner = (steps, { log }) => { runnerCalls.push(steps); log('fake run'); return new Promise((r) => { releaseRunner = () => r(0); setTimeout(() => r(0), 3000); }); };
  ({ server: srv } = createDashboardServer({ dataDir: t.dir, reportsDir: path.join(t.dir, 'reports'), profileDir: profileTmp(), prepRoot: path.join(t.dir, 'applications'), staticDir: path.join(t.dir, 'dist'), packagesRoot: path.join(t.dir, 'pkgs'), resumesRoot: path.join(t.dir, 'resumes'), runner }));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => { srv.close(); t.cleanup(); });

const api = async (p, opts = {}) => {
  const r = await fetch(base + p, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const raw = (p, headers = {}) => new Promise((resolve) => {
  const u = new URL(base + p);
  http.get({ host: u.hostname, port: u.port, path: p, headers }, (res) => { let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => resolve({ status: res.statusCode, body: d })); });
});

test('API: health, stats and job listing with filters', async () => {
  assert.equal((await api('/api/health')).status, 200);
  const s = await api('/api/stats');
  assert.equal(s.body.total_discovered_vacancies, 2);
  const all = await api('/api/jobs?view=all');
  assert.equal(all.body.total, 2);
  const hi = await api('/api/jobs?view=all&salary=30%2B');
  assert.equal(hi.body.total, 1);
  assert.equal(hi.body.jobs[0].salary.bucket, '30+ LPA');
});

test('API validation: content type, JSON, unknown routes, unknown actions', async () => {
  const r1 = await fetch(base + '/api/applications', { method: 'POST', body: 'x' });
  assert.equal(r1.status, 415);
  const r2 = await fetch(base + '/api/applications', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
  assert.equal(r2.status, 400);
  assert.equal((await api('/api/nope')).status, 404);
  const id = (await api('/api/jobs?view=all')).body.jobs[0].job_id;
  assert.equal((await api(`/api/jobs/${encodeURIComponent(id)}/action`, { method: 'POST', body: { action: 'hack' } })).status, 400);
});

test('API: shortlist → duplicate prevented → approve needs confirmation → submit needs evidence; persisted', async () => {
  const id = (await api('/api/jobs?view=all')).body.jobs[0].job_id;
  const ep = `/api/jobs/${encodeURIComponent(id)}/action`;
  const a = await api(ep, { method: 'POST', body: { action: 'shortlist' } });
  assert.equal(a.status, 200);
  assert.equal((await api(ep, { method: 'POST', body: { action: 'shortlist' } })).status, 409);
  assert.equal((await api(ep, { method: 'POST', body: { action: 'approve' } })).status, 400);
  assert.equal((await api(ep, { method: 'POST', body: { action: 'approve', confirmed: true } })).status, 200);
  const appId = a.body.application.application_id;
  assert.equal((await api(`/api/applications/${appId}`, { method: 'PATCH', body: { status: 'application_prepared' } })).status, 200);
  assert.equal((await api(`/api/applications/${appId}`, { method: 'PATCH', body: { status: 'application_submitted', confirmed: true } })).status, 400);
  const ok = await api(`/api/applications/${appId}`, { method: 'PATCH', body: { status: 'application_submitted', confirmed: true, evidence: 'Greenhouse confirmation email #42', follow_up_date: '2026-12-06' } });
  assert.equal(ok.status, 200);
  const list = await api('/api/applications');
  assert.equal(list.body.applications[0].status, 'application_submitted');
  assert.ok(fs.existsSync(path.join(t.dir, 'applications', 'applications.json')));
});

test('security: host/origin checks, prep path traversal, static traversal, no profile exposure', async () => {
  assert.equal((await raw('/api/health', { Host: 'evil.example.com' })).status, 403);
  assert.equal((await api('/api/health', { headers: { Origin: 'https://evil.example.com' } })).status, 403);
  assert.equal((await api('/api/prep/file?dir=2026-11-29&name=..%2F..%2Fsecret.txt')).status, 400);
  assert.equal((await api('/api/prep/file?dir=..&name=secret.md')).status, 400);
  const good = await api('/api/prep/file?dir=2026-11-29&name=01-synthetic-react-native.md');
  assert.equal(good.status, 200); assert.match(good.body.content, /Synthetic prep/);
  const st = await raw('/..%2f..%2fsecret.txt');
  assert.ok(!st.body.includes('TOP SECRET'));
  const prof = await api('/api/profile');
  assert.equal(prof.status, 200);
  const blob = JSON.stringify(prof.body);
  assert.ok(!blob.includes('9492377297') && !blob.includes('@gmail.com'), 'contact details must not be exposed');
});

test('profile updates are validated and recorded in history', async () => {
  assert.equal((await api('/api/profile', { method: 'PATCH', body: { section: 'compensation', value: { minimum_acceptable_ctc: 500000 } } })).status, 400);
  assert.equal((await api('/api/profile', { method: 'PATCH', body: { section: 'compensation', value: { target_ctc: 500000 } } })).status, 400);
  assert.equal((await api('/api/profile', { method: 'PATCH', body: { section: 'compensation', value: { target_ctc: 1000000 } } })).status, 200);
  assert.equal((await api('/api/profile', { method: 'PATCH', body: { section: 'skill_level', value: { name: 'TypeScript', level: 'strong_practical' } } })).status, 400);
  assert.equal((await api('/api/profile', { method: 'PATCH', body: { section: 'skill_level', value: { name: 'Vercel', level: 'not_evidenced' } } })).status, 200);
  assert.equal((await api('/api/profile', { method: 'PATCH', body: { section: 'location', value: { work_modes_accepted: ['moon'] } } })).status, 400);
  assert.equal((await api('/api/profile', { method: 'PATCH', body: { section: 'experience', value: { years: 5 } } })).status, 400);
  const h = await api('/api/profile/history');
  assert.equal(h.body.history.length, 2);
});

test('concurrent discovery runs are prevented; imports reuse CLI commands', async () => {
  const r1 = await api('/api/discovery/run', { method: 'POST', body: { mode: 'incremental' } });
  assert.equal(r1.status, 200);
  const r2 = await api('/api/discovery/run', { method: 'POST', body: { mode: 'remote' } });
  assert.equal(r2.status, 409);
  const imp = await api('/api/import', { method: 'POST', body: { mode: 'single', content: 'x'.repeat(50) } });
  assert.equal(imp.status, 409);
  releaseRunner();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal((await api('/api/discovery/status')).body.running, false);
  assert.deepEqual(runnerCalls[0].map((s) => s[0]), ['discover', 'match', 'verify', 'report']);
  const p = api('/api/import', { method: 'POST', body: { mode: 'multi', content: 'Company: A\nTitle: B\n\n' + 'job text '.repeat(20) } });
  await new Promise((r) => setTimeout(r, 50)); releaseRunner();
  const res = await p;
  assert.equal(res.status, 200);
  assert.equal(runnerCalls[1][0][0], 'import:multi');
  assert.ok(fs.existsSync(runnerCalls[1][0][2]));
  assert.equal((await api('/api/import', { method: 'POST', body: { mode: 'evil', content: 'xxxxxxxxxxxx' } })).status, 400);
});

test('resume package API: generate, serve whitelisted files, approval rules, submission needs a tracked application', { skip: !findEdge() && 'No local Edge/Chrome' }, async () => {
  const cats = await api('/api/resume/categories');
  assert.equal(cats.body.categories.length, 12);
  assert.equal(cats.body.timeline.resolved, true);
  const jobs = (await api('/api/jobs?view=all')).body.jobs;
  const target = jobs.find((j) => !j.application) || jobs[1];
  const g = await api('/api/packages', { method: 'POST', body: { job_id: target.job_id, category: 'react_native' } });
  assert.equal(g.status, 200, JSON.stringify(g.body));
  const { package_id: id, version: v } = g.body;
  assert.ok(fs.existsSync(path.join(t.dir, 'pkgs', id, 'v1', v.files.pdf)), 'written to temp root, not the real applications folder');
  const pdf = await fetch(`${base}/api/packages/${id}/v1/file?name=${encodeURIComponent(v.files.pdf)}`);
  assert.equal(pdf.status, 200); assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  const html = await fetch(`${base}/api/packages/${id}/v1/file?name=${encodeURIComponent(v.files.source_html)}`);
  assert.match(html.headers.get('content-disposition'), /attachment/); assert.match(html.headers.get('content-type'), /text\/plain/);
  assert.equal((await fetch(`${base}/api/packages/${id}/v1/file?name=manifest.json`)).status, 400);
  assert.equal((await fetch(`${base}/api/packages/${id}/v1/file?name=..%2F..%2Fjobs%2Fjobs.json`)).status, 400);
  assert.equal((await fetch(`${base}/api/packages/..%2F..%2Fprofile/v1/file?name=x.pdf`)).status, 404);
  assert.equal((await api(`/api/packages/${id}/approve`, { method: 'POST', body: { version: 'v1', confirmed: true } })).status, 400, 'drafts cannot be approved');
  assert.equal((await api(`/api/packages/${id}/submitted`, { method: 'POST', body: { version: 'v1', confirmed: true, evidence: 'ref 12345' } })).status, 400, 'needs tracked application');
  const fin = await api('/api/packages', { method: 'POST', body: { job_id: target.job_id, final: true } });
  assert.equal(fin.status, 200); assert.equal(fin.body.version.draft, false, 'timeline confirmed → final allowed, not auto-approved');
  assert.equal(fin.body.version.approved, null);
  assert.equal((await api('/api/packages', { method: 'POST', body: { job_id: target.job_id, category: 'nope' } })).status, 400);
  assert.equal((await api('/api/packages?job_id=' + encodeURIComponent(target.job_id))).body.packages.length, 1);
});
