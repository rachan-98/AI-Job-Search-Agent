import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LONG_FILLER, jobText } from './fixtures/synthetic.mjs';
import { mkJob, score } from './helpers.mjs';
import { strictClassify, strictShortlist, mandatoryUnsupported, graduationRestriction } from '../src/matching/strict.mjs';

const classify = (title, desc, opts) => {
  const j = mkJob(jobText({ title, desc: desc + (opts?.short ? '' : LONG_FILLER) }));
  j.match = score(j);
  return { j, s: j.match.strict };
};

test('strict: Java/Spring mandatory → Reject', () => {
  const { s } = classify('Full Stack Engineer', 'Requirements:\n- 2+ years of Java and Spring Boot\n- React');
  assert.equal(s.class, 'reject'); assert.ok(s.mandatory_unsupported.includes('Java/Spring Boot'));
});
test('strict: other unsupported mandatory primary technologies → Reject', () => {
  for (const t of ['Angular', 'C#/.NET', 'PHP/Laravel', 'Kubernetes', 'Terraform']) {
    const line = { Angular: 'Strong Angular experience', 'C#/.NET': 'Hands-on C# and .NET Core', 'PHP/Laravel': 'Must know PHP and Laravel', Kubernetes: 'Must have Kubernetes experience', Terraform: 'Required: Terraform' }[t];
    const { s } = classify('Software Engineer', `Requirements:\n- ${line}\n- JavaScript`);
    assert.equal(s.class, 'reject', t);
  }
});
test('strict: Python optional / alternative / wider stack alongside Node.js → not rejected', () => {
  for (const d of ['Requirements:\n- Node.js, React, MongoDB\nNice to have:\n- Python', 'Requirements:\n- Node.js or Python backend experience\n- React', 'Requirements:\n- Node.js, React\n- Stack agnostic: current technologies include Python, .NET, Node.js and TypeScript']) {
    const { s } = classify('Full Stack Engineer', d);
    assert.notEqual(s.class, 'reject', d);
    assert.deepEqual(s.mandatory_unsupported, []);
  }
});
test('strict: B.Tech only → Reject; equivalent practical experience → considered', () => {
  assert.equal(classify('Software Engineer', 'Requirements:\n- Node.js and React\n- B.Tech in Computer Science only').s.class, 'reject');
  assert.notEqual(classify('Software Engineer', 'Requirements:\n- Node.js and React\n- B.Tech CS or equivalent practical experience').s.class, 'reject');
  assert.notEqual(classify('Software Engineer', 'Requirements:\n- Node.js and React\n- Any bachelor degree').s.class, 'reject');
});
test('strict: graduation-year restriction excluding 2024 → Reject; including 2024 → ok', () => {
  assert.equal(classify('Software Engineer', 'Requirements:\n- Node.js, React\n- 2025 and 2026 graduates only').s.class, 'reject');
  assert.ok(graduationRestriction('Batch of 2025 / 2026 pass-outs only'));
  assert.equal(graduationRestriction('2023, 2024 or 2025 graduates'), null);
  assert.equal(graduationRestriction('2024 graduates and earlier'), null);
});
test('strict: strict 3+ years professional experience → Reject', () => {
  assert.equal(classify('Software Engineer', 'Requirements:\n- Node.js, React\n- 3+ years of professional experience (mandatory)').s.class, 'reject');
});
test('strict: senior-level title → Reject', () => {
  assert.equal(classify('Senior Software Engineer', 'Requirements:\n- Node.js, React, MongoDB').s.class, 'reject');
});
test('strict: ambiguous internship eligibility → Selective Stretch', () => {
  const { s } = classify('Software Engineer', 'Requirements:\n- Node.js, React\n- 1-3 years building software');
  assert.equal(s.class, 'stretch'); assert.ok(s.internship_ambiguous);
});
test('strict: HapiVet-style AI-native Node.js/React role → shortlisted (strong or stretch), never reject', () => {
  const d = 'Responsibilities:\n- Use Claude Code and AI coding agents as the primary daily development workflow.\n- Own production features.\nRequirements:\n- 1-3 years building and shipping software, ideally at an Indian startup.\n- Strong fundamentals in data modeling, SQL, APIs, authentication.\n- Stack agnostic: current technologies include Python, .NET, Node.js, React and TypeScript.\n- Daily experience using AI coding agents.';
  const { j, s } = classify('Junior Full Stack Engineer (AI-Native)', d);
  assert.ok(['strong', 'stretch'].includes(s.class), s.class); assert.ok(s.ai_native);
  const r = strictShortlist({ [j.job_id]: j }, { applications: {} });
  assert.equal(r.strong.length + r.stretch.length, 1);
});
test('strict: incomplete description → Insufficient Information', () => {
  assert.equal(classify('Full Stack Engineer', 'We are hiring.', { short: true }).s.class, 'insufficient');
});
test('strict: mandatory gate precedence over a high score; undisclosed salary never rejects', () => {
  const { j, s } = classify('Full Stack Engineer', 'Requirements:\n- Java Spring Boot\n- React, Node.js, MongoDB, REST APIs, Git\nSalary: 40 LPA');
  assert.equal(s.class, 'reject');
  const ok = classify('Full Stack Engineer', 'Requirements:\n- Node.js, React, MongoDB, REST APIs');
  assert.notEqual(ok.s.class, 'reject'); assert.equal(ok.j.salary?.annual_inr_max ?? null, null);
});
test('strict: shortlist excludes rejected, duplicate and previously applied jobs; strong before stretch', () => {
  const a = classify('Full Stack Engineer', 'Requirements:\n- Node.js, React, MongoDB, REST APIs').j;
  const b = classify('Software Engineer', 'Requirements:\n- Node.js, React\n- 1-3 years building software').j;
  const c = classify('Full Stack Engineer', 'Requirements:\n- Java Spring Boot').j;
  b.job_id = 'b'; c.job_id = 'c'; a.job_id = 'a';
  const r = strictShortlist({ a, b, c }, { applications: { x: { job_id: 'a', status: 'application_submitted' } } });
  assert.equal(r.strong.length, 0); assert.equal(r.counts.excluded_applied, 1); assert.equal(r.counts.reject, 1);
  const r2 = strictShortlist({ a, b, c }, { applications: {} });
  assert.deepEqual(r2.strong.map((x) => x.job.job_id), ['a']);
});
test('strict: skill labels untouched (TypeScript/Docker stay AI-assisted)', () => {
  assert.deepEqual(mandatoryUnsupported('Software Engineer', 'Requirements:\n- TypeScript, Docker, Node.js'), []);
});
