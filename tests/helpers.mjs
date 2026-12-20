import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadProfile } from '../src/config.mjs';
import { buildCandidate } from '../src/matching/candidate.mjs';
import { normalizeRaw } from '../src/normalization/normalize.mjs';
import { scoreJob } from '../src/matching/score.mjs';

export const NOW = new Date('2026-11-29T12:00:00Z');
export const profile = loadProfile();
export const cand = buildCandidate(profile, NOW);
export const FAST = { minDelayMs: 0, retries: 1 };

export function mkJob(raw, { status = 'verified_active' } = {}) {
  const j = normalizeRaw(raw, { key: 'test:synthetic', type: raw._companyType || 'funded_startup' }, NOW);
  j.verification_status = status;
  j.last_seen_in_source = NOW.toISOString();
  return j;
}
export const score = (j, opts) => scoreJob(j, cand, opts);

export function tmpDataDir() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'jobs-test-'));
  return { dir: d, cleanup: () => fs.rmSync(d, { recursive: true, force: true }) };
}
