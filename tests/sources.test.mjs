import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADAPTERS } from '../src/sources/index.mjs';
import { getJson } from '../src/util/http.mjs';
import { greenhouseBoard, leverPostings, ashbyBoard, mockFetch } from './fixtures/synthetic.mjs';
import { FAST } from './helpers.mjs';

const company = { key: 'x', name: 'Synthetic Test Co', token: 'synthetictestco' };

test('greenhouse: valid response is parsed and HTML decoded', async () => {
  const f = mockFetch({ 'boards-api.greenhouse.io': { status: 200, body: greenhouseBoard } });
  const r = await ADAPTERS.greenhouse.fetchJobs(company, { ...FAST, fetchImpl: f });
  assert.equal(r.ok, true);
  assert.equal(r.jobs.length, 3);
  assert.match(r.jobs[0].description_text, /React Native and Expo/);
  assert.doesNotMatch(r.jobs[0].description_text, /&lt;|<li>/);
  assert.equal(r.jobs[0].posted_date, '2026-11-27T10:00:00Z');
});

test('lever: salaryRange and workplaceType are mapped', async () => {
  const f = mockFetch({ 'api.lever.co': { status: 200, body: leverPostings } });
  const r = await ADAPTERS.lever.fetchJobs(company, { ...FAST, fetchImpl: f });
  assert.equal(r.ok, true);
  assert.equal(r.jobs[0].workplace, 'remote');
  assert.equal(r.jobs[0].salary_structured.min, 900000);
  assert.match(r.jobs[0].posted_date_source, /undocumented/);
});

test('ashby: compensation components are mapped', async () => {
  const f = mockFetch({ 'api.ashbyhq.com': { status: 200, body: ashbyBoard } });
  const r = await ADAPTERS.ashby.fetchJobs(company, { ...FAST, fetchImpl: f });
  assert.equal(r.jobs[0].salary_structured.max, 4500000);
  assert.equal(r.jobs[0].workplace, 'hybrid');
});

test('invalid JSON response is reported, not thrown', async () => {
  const f = mockFetch({ 'api.lever.co': { status: 200, body: '<html>oops' } });
  const r = await ADAPTERS.lever.fetchJobs(company, { ...FAST, fetchImpl: f });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'invalid_json');
});

test('unexpected response shape is reported', async () => {
  const f = mockFetch({ 'boards-api.greenhouse.io': { status: 200, body: { nope: true } } });
  const r = await ADAPTERS.greenhouse.fetchJobs(company, { ...FAST, fetchImpl: f });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'unexpected_response_shape');
});

test('404 board → not_found without retry', async () => {
  const f = mockFetch({ 'api.ashbyhq.com': { status: 404, body: '{}' } });
  const r = await ADAPTERS.ashby.probe('missing', { ...FAST, fetchImpl: f });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'not_found');
  assert.equal(f.calls.length, 1);
});

test('network timeout → timeout error after retries', async () => {
  const f = mockFetch({ 'example.test': { throws: 'TimeoutError' } });
  const r = await getJson('https://example.test/x', { ...FAST, fetchImpl: f });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'timeout');
  assert.equal(f.calls.length, 2);
});

test('5xx is retried then succeeds', async () => {
  const f = mockFetch({ 'retry.test': (n) => (n === 1 ? { status: 503, body: '' } : { status: 200, body: { ok: 1 } }) });
  const r = await getJson('https://retry.test/x', { ...FAST, fetchImpl: f });
  assert.equal(r.ok, true);
  assert.equal(f.calls.length, 2);
});

test('401/403 (login wall) is not retried or bypassed', async () => {
  const f = mockFetch({ 'login.test': { status: 403, body: 'denied' } });
  const r = await getJson('https://login.test/x', { ...FAST, fetchImpl: f });
  assert.equal(r.error, 'access_denied_or_login_required');
  assert.equal(f.calls.length, 1);
});
