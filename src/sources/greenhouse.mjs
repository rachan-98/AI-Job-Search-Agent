// Greenhouse Job Board API (public, read-only). Docs: https://docs.greenhouse.io/job-board.html (checked 2026-11-29)
import { getJson } from '../util/http.mjs';
import { htmlToText } from '../util/text.mjs';

// Verified 2026-11-29: boards-api.eu.greenhouse.io does not resolve; the main API host also serves EU-hosted boards.
const base = () => 'https://boards-api.greenhouse.io/v1/boards';

export function makeGreenhouse(region = 'us') {
  const id = region === 'eu' ? 'greenhouse_eu' : 'greenhouse';
  return {
    id,
    async probe(token, http = {}) {
      const r = await getJson(`${base(region)}/${encodeURIComponent(token)}`, http);
      if (!r.ok) return { ok: false, error: r.error, status: r.status };
      return { ok: true, boardName: r.data?.name || null, careersUrl: `https://job-boards${region === 'eu' ? '.eu' : ''}.greenhouse.io/${token}` };
    },
    async fetchJobs(company, http = {}) {
      const r = await getJson(`${base(region)}/${encodeURIComponent(company.token)}/jobs?content=true`, { timeoutMs: 45000, ...http });
      if (!r.ok) return { ok: false, error: r.error, status: r.status, jobs: [] };
      if (!Array.isArray(r.data?.jobs)) return { ok: false, error: 'unexpected_response_shape', jobs: [] };
      return { ok: true, jobs: r.data.jobs.map((j) => toRaw(j, company, id)) };
    },
    parseUrl(url) {
      const m = String(url).match(/greenhouse\.io\/(?:embed\/job_app\?for=)?([\w-]+)\/jobs\/(\d+)/i) || String(url).match(/[?&]for=([\w-]+).*[?&]token=(\d+)/i);
      return m ? { token: m[1], jobId: m[2] } : null;
    },
    async fetchOne(token, jobId, http = {}) {
      const r = await getJson(`${base(region)}/${encodeURIComponent(token)}/jobs/${jobId}`, http);
      if (!r.ok) return { ok: false, error: r.error, status: r.status };
      return { ok: true, job: toRaw(r.data, { token, name: r.data?.company_name || token }, id) };
    },
  };
}

function toRaw(j, company, sourceId) {
  const offices = (j.offices || []).map((o) => o.location || o.name).filter(Boolean);
  const locs = [j.location?.name, ...offices].filter(Boolean);
  return {
    source_platform: sourceId,
    source_job_id: String(j.id),
    company_name: company.name,
    company_token: company.token,
    title: j.title || '',
    locations: [...new Set(locs)],
    workplace: null,
    employment_type_raw: null,
    description_text: htmlToText(j.content || ''),
    departments: (j.departments || []).map((d) => d.name),
    posted_date: j.first_published || null,
    posted_date_source: j.first_published ? 'greenhouse.first_published' : null,
    updated_at: j.updated_at || null,
    source_url: j.absolute_url || null,
    apply_url: j.absolute_url || null,
    salary_structured: null,
  };
}
