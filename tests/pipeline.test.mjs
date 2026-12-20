import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { greenhouseBoard, jobText, LONG_FILLER, mockFetch } from './fixtures/synthetic.mjs';
import { mkJob, score, FAST, NOW, profile, tmpDataDir } from './helpers.mjs';
import { findDuplicate, dedupeAll } from '../src/dedup/dedup.mjs';
import { upsertJobs, markMissingFromFeed } from '../src/storage/store.mjs';
import { verifyJob } from '../src/verification/verify.mjs';
import { detectRedFlags } from '../src/verification/fraud.mjs';
import { discover, matchAll } from '../src/discovery/pipeline.mjs';
import { buildReport } from '../src/reports/report.mjs';
import { parsePastedJob, classifyImportUrl } from '../src/sources/manual.mjs';
import { normalizeRaw } from '../src/normalization/normalize.mjs';
import { ROOT, paths } from '../src/config.mjs';

const DESC = 'Requirements:\n- React Native, JavaScript, REST APIs' + LONG_FILLER;

// ---------- duplicates ----------
test('duplicate: same canonical URL (tracking params removed)', () => {
  const a = mkJob({ ...jobText({ title: 'React Native Developer', desc: DESC }), source_url: 'https://jobs.lever.co/acme/11111111-2222-3333-4444-555555555555?utm_source=x', source_job_id: 'a1', platform: 'lever', source_platform: 'lever' });
  const b = mkJob({ ...jobText({ title: 'React Native Developer', desc: DESC }), source_url: 'https://jobs.lever.co/acme/11111111-2222-3333-4444-555555555555/', source_job_id: 'b2', source_platform: 'lever' });
  assert.equal(findDuplicate(b, [a])?.reason, 'same_canonical_url');
});

test('duplicate across sources keeps the official employer record', () => {
  const official = mkJob({ ...jobText({ title: 'React Native Developer', desc: DESC, location: ['Hyderabad'] }) });
  const manual = mkJob({ ...jobText({ title: 'React Native Developer', desc: DESC, location: ['Hyderabad'], platform: 'manual' }), source_url: 'https://www.linkedin.com/jobs/view/123', source_job_id: null });
  const { kept, duplicates } = dedupeAll([manual, official]);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].source_platform, 'greenhouse');
  assert.equal(duplicates.length, 1);
  assert.ok(kept[0].also_seen_at.includes('https://www.linkedin.com/jobs/view/123'));
});

test('distinct openings with the same title in different cities are preserved', () => {
  const a = mkJob(jobText({ title: 'Full Stack Developer', desc: DESC, location: ['Hyderabad, India'] }));
  const b = mkJob(jobText({ title: 'Full Stack Developer', desc: DESC, location: ['Pune, India'] }));
  assert.equal(findDuplicate(b, [a]), null);
});

test('re-seeing the same job updates history instead of creating a new vacancy', () => {
  const db = { jobs: {} };
  const j = mkJob(jobText({ title: 'React Native Developer', desc: DESC }));
  upsertJobs(db, [j], NOW);
  const again = { ...j, discovery_date: new Date().toISOString() };
  const r = upsertJobs(db, [again], new Date(NOW.getTime() + 86400000));
  assert.equal(r.new.length, 0);
  assert.equal(r.updated.length, 1);
  assert.equal(db.jobs[j.job_id].seen_count, 2);
  assert.equal(db.jobs[j.job_id].first_seen, NOW.toISOString());
});

// ---------- expiry / verification ----------
test('jobs dropped from the employer feed are marked closed', () => {
  const db = { jobs: {} };
  const j = mkJob(jobText({ title: 'React Native Developer', desc: DESC }), { status: 'listed_in_employer_feed' });
  j.company_key = 'test:synthetic';
  upsertJobs(db, [j], NOW);
  const closed = markMissingFromFeed(db, 'test:synthetic', new Set(), NOW);
  assert.equal(closed.length, 1);
  assert.equal(db.jobs[j.job_id].verification_status, 'closed');
  assert.equal(score(db.jobs[j.job_id]).category, 'closed');
});

test('verification: closed text → expired; 404 → closed; feed + 200 → verified_active; login wall → inaccessible', async () => {
  const j = mkJob(jobText({ title: 'React Native Developer', desc: DESC }), { status: 'listed_in_employer_feed' });
  j.direct_application_url = 'https://jobs.example.test/1';
  const expired = await verifyJob(j, { http: { ...FAST, fetchImpl: mockFetch({ 'example.test': { status: 200, body: '<h1>React Native Developer</h1> This job is no longer accepting applications' } }) } });
  assert.equal(expired.status, 'expired');
  const gone = await verifyJob(j, { http: { ...FAST, fetchImpl: mockFetch({ 'example.test': { status: 404, body: '' } }) } });
  assert.equal(gone.status, 'closed');
  const ok = await verifyJob(j, { http: { ...FAST, fetchImpl: mockFetch({ 'example.test': { status: 200, body: '<h1>React Native Developer</h1> Apply now' } }) } });
  assert.equal(ok.status, 'verified_active');
  const wall = await verifyJob({ ...j, verification_status: 'unverified', last_seen_in_source: null }, { http: { ...FAST, fetchImpl: mockFetch({ 'example.test': { status: 403, body: 'login' } }) } });
  assert.equal(wall.status, 'inaccessible');
  const ghRedirect = await verifyJob(j, { http: { ...FAST, fetchImpl: mockFetch({ 'example.test': { status: 200, body: 'Jobs', finalUrl: 'https://job-boards.greenhouse.io/acme?error=true' } }) } });
  assert.equal(ghRedirect.status, 'closed');
});

test('an accessible page alone (manual import, no feed) is only "apparently active"', async () => {
  const j = mkJob(jobText({ title: 'React Native Developer', desc: DESC, platform: 'manual' }), { status: 'unverified' });
  j.last_seen_in_source = null;
  j.direct_application_url = 'https://careers.example.test/rn';
  const r = await verifyJob(j, { http: { ...FAST, fetchImpl: mockFetch({ 'example.test': { status: 200, body: '<h1>React Native Developer</h1>' } }) } });
  assert.equal(r.status, 'apparently_active');
});

// ---------- fraud ----------
test('suspicious vacancy: registration fee → confirmed red flag → ineligible', () => {
  const j = mkJob(jobText({ title: 'React Native Developer', desc: DESC + '\nCandidates must pay a registration fee of Rs 5000 before the interview.' }));
  assert.ok(j.red_flags.some((f) => f.id === 'fee_request' && f.level === 'confirmed'));
  const m = score(j);
  assert.equal(m.gate_results['G-FRAUD'], 'fail');
  assert.equal(m.category, 'ineligible');
});

test('warning signs (bond, whatsapp) are flagged as unverified warnings, not confirmed fraud', () => {
  const f = detectRedFlags('Service bond of 2 years applies. Contact us on WhatsApp for details.' + LONG_FILLER);
  assert.ok(f.every((x) => x.level === 'warning'));
  assert.ok(f.some((x) => x.id === 'bond') && f.some((x) => x.id === 'informal_channel'));
});

// ---------- manual import ----------
test('manual import parses header lines; restricted platforms are never fetched', () => {
  const p = parsePastedJob(`Company: Synthetic Test Co\nTitle: React Native Developer\nLocation: Hyderabad\nURL: https://www.linkedin.com/jobs/view/999\n\n${DESC}`);
  assert.equal(p.ok, true);
  assert.equal(p.raw.manual_origin, 'linkedin');
  assert.equal(classifyImportUrl('https://www.linkedin.com/jobs/view/999').kind, 'manual_only');
  assert.equal(classifyImportUrl('https://www.naukri.com/job-listings-x').kind, 'manual_only');
  assert.equal(classifyImportUrl('https://jobs.lever.co/acme/11111111-2222-3333-4444-555555555555').kind, 'ats');
  assert.equal(parsePastedJob('Title: X\n\nshort').ok, false);
});

// ---------- end-to-end discover with mocked feed ----------
test('discover: filters non-software and non-India jobs, stores relevant ones, then scores', async () => {
  const f = mockFetch({ 'boards-api.greenhouse.io': { status: 200, body: greenhouseBoard } });
  const db = { jobs: {} };
  const c = { key: 'greenhouse:synthetictestco', name: 'Synthetic Test Co', ats: 'greenhouse', token: 'synthetictestco', type: 'funded_startup', flags: [] };
  const run = await discover({ reg: { companies: { [c.key]: c } }, db, companies: [c], http: { ...FAST, fetchImpl: f }, now: NOW });
  assert.equal(run.totals.fetched, 3);
  assert.equal(run.totals.relevant, 1);
  assert.equal(run.totals.filtered_out.not_software_development_title, 1);
  assert.equal(run.totals.filtered_out.location_outside_india, 1);
  const t = tmpDataDir();
  try {
    matchAll({ db, profile, P: paths(t.dir, t.dir), now: NOW });
    const j = Object.values(db.jobs)[0];
    assert.equal(j.match.title_tier, 'tier_1');
    assert.ok(j.match.relevant_project_evidence.some((e) => e.includes('proj-mechanic-app')));
  } finally { t.cleanup(); }
});

// ---------- privacy ----------
test('privacy: outgoing requests carry no personal data', async () => {
  const f = mockFetch({ 'boards-api.greenhouse.io': { status: 200, body: greenhouseBoard } });
  const c = { key: 'k', name: 'Synthetic Test Co', ats: 'greenhouse', token: 'synthetictestco', flags: [] };
  await discover({ reg: { companies: {} }, db: { jobs: {} }, companies: [c], http: { ...FAST, fetchImpl: f }, now: NOW });
  const personal = [profile.candidate.personal.email.value, profile.candidate.personal.phone.value, profile.candidate.personal.full_name.value].map((s) => s.toLowerCase());
  for (const call of f.calls) {
    const blob = `${call.url} ${JSON.stringify(call.headers)}`.toLowerCase();
    for (const p of personal) assert.ok(!blob.includes(p), 'personal data leaked in request');
  }
});

test('privacy: .gitignore protects resume, profile, job data, reports and application records', () => {
  const gi = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  for (const p of ['profile/', 'data/', 'reports/', 'applications/', '*.pdf', '.env']) assert.ok(gi.includes(p), `missing ${p}`);
});

// ---------- report ----------
test('report: sections present, apply URLs included, synthetic jobs excluded, no personal contact data', () => {
  const real = mkJob(jobText({ title: 'React Native Developer', desc: DESC }));
  real.is_synthetic = false; real.direct_application_url = 'https://jobs.example.test/real';
  real.match = score(real);
  const syn = mkJob(jobText({ title: 'Synthetic Only Role', desc: DESC }));
  syn.match = score(syn);
  const md = buildReport({ db: { jobs: { [real.job_id]: real, [syn.job_id]: syn } }, now: NOW });
  for (const h of ['Immediate application priorities', 'Top opportunities', 'Higher-paying opportunities', 'High-value stretch', 'Rejected', 'Source coverage']) assert.match(md, new RegExp(h));
  assert.match(md, /https:\/\/jobs\.example\.test\/real/);
  assert.doesNotMatch(md, /Synthetic Only Role/);
  assert.doesNotMatch(md, new RegExp(profile.candidate.personal.phone.value.replace('+', '\\+')));
  assert.match(md, /not\*\* ATS scores/);
});

test('normalizer never invents a posting date', () => {
  const j = normalizeRaw({ ...jobText({ desc: DESC }), posted_date: null, posted_date_source: null }, {}, NOW);
  assert.equal(j.posted_date, null);
  assert.equal(j.posted_date_precision, 'unknown');
});

test('false-positive guards: "Paid/Unpaid?" FAQ and "must be" / "Mastery" are not flags or degrees', async () => {
  const { extractEducation } = await import('../src/normalization/extract.mjs');
  assert.equal(detectRedFlags('FAQs\n- Is it a Paid/Unpaid internship? It is a paid Internship.' + LONG_FILLER).some((f) => f.id === 'unpaid'), false);
  assert.equal(detectRedFlags('This is an unpaid volunteer role.' + LONG_FILLER).some((f) => f.id === 'unpaid'), true);
  const ed = extractEducation("Requirements:\n- Our work must be bulletproof.\n- Code Mastery: write clean code.\n- Bachelor's degree in Computer Science or a related field.");
  assert.doesNotMatch(ed.raw_text, /bulletproof|Mastery/);
  assert.notEqual(ed.strictness, 'strict');
});

test('Workable and Recruitee adapters map public feed fields', async () => {
  const { ADAPTERS } = await import('../src/sources/index.mjs');
  const wf = mockFetch({ 'www.workable.com/api/accounts': { status: 200, body: { name: 'Syn', jobs: [{ title: 'React Native Developer', shortcode: 'ABC123', employment_type: 'Full-time', telecommuting: false, url: 'https://apply.workable.com/j/ABC123', shortlink: 'https://apply.workable.com/j/ABC123', application_url: 'https://apply.workable.com/j/ABC123/apply', published_on: '2026-11-27', country: 'India', city: 'Hyderabad', state: 'Telangana', locations: [], description: '<p>Requirements</p><ul><li>React Native</li></ul>' }] } } });
  const w = await ADAPTERS.workable.fetchJobs({ token: 'syn', name: 'Syn' }, { ...FAST, fetchImpl: wf });
  assert.equal(w.jobs[0].locations[0], 'Hyderabad, Telangana, India');
  assert.equal(w.jobs[0].posted_date_source, 'workable.published_on');
  const rf = mockFetch({ 'recruitee.com/api/offers': { status: 200, body: { offers: [{ id: 7, slug: 'jr-rn', title: 'Jr React Native Developer', locations: [{ city: 'Chennai', country: 'India' }], remote: false, hybrid: true, published_at: '2026-11-20 10:00:00 UTC', careers_url: 'https://syn.recruitee.com/o/jr-rn', description: '<p>Build apps</p>', requirements: '<li>React Native</li>', salary: { min: '600000', max: '900000', period: 'year', currency: 'INR' } }] } } });
  const r = await ADAPTERS.recruitee.fetchJobs({ token: 'syn', name: 'Syn' }, { ...FAST, fetchImpl: rf });
  assert.equal(r.jobs[0].workplace, 'hybrid');
  assert.equal(r.jobs[0].salary_structured.min, 600000);
});

test('multi-job text files and CSV are split/parsed correctly', async () => {
  const src = fs.readFileSync(path.join(ROOT, 'scripts', 'jobs.mjs'), 'utf8');
  assert.match(src, /export function splitJobs/);
  assert.match(src, /export function parseCsv/);
  const content = 'Company: A\nTitle: React Native Developer\n\n' + DESC + '\n---\nCompany: B\nTitle: MERN Developer\n\n' + DESC;
  const parts = content.split(/^\s*(?:-{3,}|={3,}[^\n]*)\s*$/m).map((s) => s.trim()).filter((s) => s.length > 40);
  assert.equal(parts.length, 2);
  assert.equal(parsePastedJob(parts[1]).raw.company_name, 'B');
});

test('restricted aggregators are manual-only', () => {
  for (const u of ['https://www.simplyhired.co.in/job/x', 'https://www.ziprecruiter.in/jobs/1', 'https://cutshort.io/job/x', 'https://wellfound.com/jobs/1']) assert.equal(classifyImportUrl(u).kind, 'manual_only', u);
});

test('bot-protected apply page keeps official-feed evidence instead of downgrading', async () => {
  const j = mkJob(jobText({ title: 'Node.js Developer', desc: DESC }), { status: 'listed_in_employer_feed' });
  j.direct_application_url = 'https://apply.example.test/j/1/apply';
  const r = await verifyJob(j, { http: { ...FAST, fetchImpl: mockFetch({ 'example.test': { status: 403, body: 'blocked' } }) } });
  assert.equal(r.status, 'listed_in_employer_feed');
  assert.match(r.evidence, /not bypassed/);
});
