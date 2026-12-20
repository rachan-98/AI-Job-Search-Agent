// Workable public account endpoint (published jobs only, no API key).
// Official doc: https://help.workable.com/hc/en-us/articles/115012771647 ("Using the Workable API to create a careers page"), checked 2026-11-29.
import { getJson } from '../util/http.mjs';
import { htmlToText } from '../util/text.mjs';

const BASE = 'https://www.workable.com/api/accounts';

export function makeWorkable() {
  return {
    id: 'workable',
    async probe(token, http = {}) {
      const r = await getJson(`${BASE}/${encodeURIComponent(token)}`, http);
      if (!r.ok) return { ok: false, error: r.error, status: r.status };
      if (!Array.isArray(r.data?.jobs)) return { ok: false, error: 'unexpected_response_shape' };
      return { ok: true, boardName: r.data.name || null, careersUrl: `https://apply.workable.com/${token}/` };
    },
    async fetchJobs(company, http = {}) {
      const r = await getJson(`${BASE}/${encodeURIComponent(company.token)}?details=true`, { timeoutMs: 45000, ...http });
      if (!r.ok) return { ok: false, error: r.error, status: r.status, jobs: [] };
      if (!Array.isArray(r.data?.jobs)) return { ok: false, error: 'unexpected_response_shape', jobs: [] };
      return { ok: true, jobs: r.data.jobs.map((j) => toRaw(j, company)) };
    },
    parseUrl(url) {
      const m = String(url).match(/apply\.workable\.com\/([\w-]+)\/j\/([0-9A-F]{6,})/i);
      return m ? { token: m[1], jobId: m[2] } : null;
    },
    async fetchOne(token, jobId, http = {}) {
      const res = await this.fetchJobs({ token, name: token }, http);
      if (!res.ok) return res;
      const job = res.jobs.find((j) => j.source_job_id === jobId);
      return job ? { ok: true, job } : { ok: false, error: 'not_found_in_board' };
    },
  };
}

function toRaw(j, company) {
  const locs = [];
  for (const l of j.locations || []) locs.push([l.city, l.region, l.country].filter(Boolean).join(', '));
  if (!locs.length) locs.push([j.city, j.state, j.country].filter(Boolean).join(', '));
  return {
    source_platform: 'workable',
    source_job_id: j.shortcode,
    company_name: company.name,
    company_token: company.token,
    title: j.title || '',
    locations: [...new Set(locs.filter(Boolean))],
    countries: [...new Set([j.country, ...(j.locations || []).map((l) => l.country)].filter(Boolean))],
    workplace: j.telecommuting ? 'remote' : null,
    employment_type_raw: j.employment_type || null,
    description_text: htmlToText(j.description || ''),
    departments: [j.department, j.function].filter(Boolean),
    experience_level: j.experience || null,
    posted_date: j.published_on ? new Date(j.published_on).toISOString() : null,
    posted_date_source: j.published_on ? 'workable.published_on' : null,
    updated_at: null,
    source_url: j.shortlink || j.url || null,
    apply_url: j.application_url || j.url || null,
    salary_structured: null,
  };
}
