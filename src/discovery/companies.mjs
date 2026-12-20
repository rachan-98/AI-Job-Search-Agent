// Expandable company registry. Seeds (config/company-seeds.json) are probed against public ATS APIs;
// only boards that respond are marked verified. Least-recently-searched companies are searched first.
import { readJson, writeJson } from '../config.mjs';
import { ADAPTERS } from '../sources/index.mjs';
import { httpGet } from '../util/http.mjs';

const EMPTY = { schema_version: '1.0.0', updated_at: null, companies: {} };
export const companyKey = (ats, token) => `${ats}:${token}`;
export const loadCompanies = (P) => readJson(P.companies, EMPTY);
export const saveCompanies = (P, reg) => { reg.updated_at = new Date().toISOString(); writeJson(P.companies, reg); };

export function seedToEntry(s) {
  return {
    key: companyKey(s.ats, s.token), name: s.name, ats: s.ats, token: s.token,
    official_website: s.website || null, website_check: null,
    careers_page: null, recruitment_platform: s.ats,
    type: s.type || 'unknown', domains: s.domains || [], flags: s.flags || [],
    job_categories: [], discovered_via: s.discovered_via || 'manual',
    probe_status: 'untested', probe_error: null, verified: false,
    last_verified: null, last_searched: null, last_job_count: null, last_relevant_count: null, search_count: 0,
  };
}

/** Add unseen seeds to the registry (does not probe). */
export function syncSeeds(P, reg) {
  const seeds = readJson(P.seeds, { seeds: [] }).seeds;
  let added = 0;
  for (const s of seeds) {
    const k = companyKey(s.ats, s.token);
    if (!reg.companies[k]) { reg.companies[k] = seedToEntry(s); added++; }
  }
  return added;
}

export async function probeCompany(entry, http = {}) {
  const a = ADAPTERS[entry.ats];
  if (!a) { entry.probe_status = 'unsupported_ats'; return entry; }
  const r = await a.probe(entry.token, http);
  const now = new Date().toISOString();
  entry.last_verified = now;
  if (r.ok) {
    entry.verified = true; entry.probe_status = 'verified'; entry.probe_error = null;
    entry.careers_page = r.careersUrl;
    if (r.boardName && !entry.board_name) entry.board_name = r.boardName;
  } else {
    entry.verified = false; entry.probe_status = r.error === 'not_found' ? 'board_not_found' : 'error'; entry.probe_error = r.error;
  }
  return entry;
}

/** Reachability check of the official website (agent-knowledge URLs are unverified until this passes). */
export async function checkWebsite(entry, http = {}) {
  if (!entry.official_website) { entry.website_check = { status: 'unknown', at: new Date().toISOString() }; return entry; }
  const r = await httpGet(entry.official_website, { accept: 'text/html', timeoutMs: 15000, retries: 0, ...http });
  entry.website_check = { status: r.ok ? 'reachable' : `unreachable (${r.error || r.status})`, final_url: r.url, at: new Date().toISOString() };
  return entry;
}

/** Companies to search this run: verified, least recently searched first (rotates across sessions). */
export function pickCompanies(reg, { limit = 40, ats = null, keys = null } = {}) {
  let list = Object.values(reg.companies).filter((c) => c.verified);
  if (ats) list = list.filter((c) => c.ats === ats);
  if (keys) list = list.filter((c) => keys.includes(c.key) || keys.includes(c.token));
  return list.sort((a, b) => (a.last_searched || '').localeCompare(b.last_searched || '')).slice(0, limit);
}
