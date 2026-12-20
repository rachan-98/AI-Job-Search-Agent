// Paths, JSON I/O and profile loading. All personal data stays in profile/ and data/ (gitignored).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Data root can be overridden (tests use a temp dir so synthetic data never mixes with real results). */
export function paths(dataRoot = process.env.JOBS_DATA_DIR || path.join(ROOT, 'data'), reportsRoot = process.env.JOBS_REPORTS_DIR || path.join(ROOT, 'reports')) {
  return {
    profileDir: path.join(ROOT, 'profile'),
    seeds: path.join(ROOT, 'config', 'company-seeds.json'),
    data: dataRoot,
    companies: path.join(dataRoot, 'companies', 'companies.json'),
    jobs: path.join(dataRoot, 'jobs', 'jobs.json'),
    reviews: path.join(dataRoot, 'jobs', 'reviews.json'),
    runs: path.join(dataRoot, 'jobs', 'runs'),
    imports: path.join(dataRoot, 'imports'),
    reports: reportsRoot,
  };
}

export function readJson(file, fallback = undefined) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (fallback !== undefined && (e.code === 'ENOENT')) return structuredClone(fallback);
    throw new Error(`Failed to read JSON ${file}: ${e.message}`);
  }
}

export function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file);
}

export function writeText(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

const PROFILE_FILES = {
  candidate: 'candidate-profile.json',
  skills: 'skills.json',
  preferences: 'preferences.json',
  matching: 'matching-rules.json',
  targetRoles: 'target-roles.json',
  achievements: 'verified-achievements.json',
  searchConfig: 'search-config.json',
  sources: 'source-registry.json',
};

/** Loads profile config. Never sends any of it over the network. */
export function loadProfile(profileDir = paths().profileDir) {
  const out = {};
  for (const [k, f] of Object.entries(PROFILE_FILES)) out[k] = readJson(path.join(profileDir, f));
  return out;
}
