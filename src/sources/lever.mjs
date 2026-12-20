// Lever Postings API (public, read-only; only published postings). Docs: https://github.com/lever/postings-api (checked 2026-11-29)
import { getJson } from '../util/http.mjs';
import { htmlToText } from '../util/text.mjs';

const base = (region) => (region === 'eu' ? 'https://api.eu.lever.co/v0/postings' : 'https://api.lever.co/v0/postings');

export function makeLever(region = 'us') {
  const id = region === 'eu' ? 'lever_eu' : 'lever';
  return {
    id,
    async probe(token, http = {}) {
      const r = await getJson(`${base(region)}/${encodeURIComponent(token)}?mode=json&limit=1`, http);
      if (!r.ok) return { ok: false, error: r.error, status: r.status };
      if (!Array.isArray(r.data)) return { ok: false, error: 'unexpected_response_shape' };
      return { ok: true, boardName: null, careersUrl: `https://jobs${region === 'eu' ? '.eu' : ''}.lever.co/${token}` };
    },
    async fetchJobs(company, http = {}) {
      const r = await getJson(`${base(region)}/${encodeURIComponent(company.token)}?mode=json`, { timeoutMs: 45000, ...http });
      if (!r.ok) return { ok: false, error: r.error, status: r.status, jobs: [] };
      if (!Array.isArray(r.data)) return { ok: false, error: 'unexpected_response_shape', jobs: [] };
      return { ok: true, jobs: r.data.map((j) => toRaw(j, company, id)) };
    },
    parseUrl(url) {
      const m = String(url).match(/jobs\.(?:eu\.)?lever\.co\/([\w.-]+)\/([0-9a-f-]{36})/i);
      return m ? { token: m[1], jobId: m[2] } : null;
    },
    async fetchOne(token, jobId, http = {}) {
      const r = await getJson(`${base(region)}/${encodeURIComponent(token)}/${jobId}?mode=json`, http);
      if (!r.ok) return { ok: false, error: r.error, status: r.status };
      return { ok: true, job: toRaw(r.data, { token, name: token }, id) };
    },
  };
}

function toRaw(j, company, sourceId) {
  const lists = (j.lists || []).map((l) => `\n${l.text}:\n${htmlToText(l.content || '')}`).join('\n');
  const desc = [j.descriptionPlain || htmlToText(j.description || ''), lists, j.additionalPlain || htmlToText(j.additional || '')].filter(Boolean).join('\n');
  const c = j.categories || {};
  const locs = [...new Set([c.location, ...(c.allLocations || [])].filter(Boolean))];
  const wp = { remote: 'remote', hybrid: 'hybrid', 'on-site': 'onsite' }[j.workplaceType] || null;
  const sr = j.salaryRange;
  return {
    source_platform: sourceId,
    source_job_id: j.id,
    company_name: company.name,
    company_token: company.token,
    title: j.text || '',
    locations: locs,
    country: j.country || null,
    workplace: wp,
    employment_type_raw: c.commitment || null,
    description_text: desc.trim(),
    departments: [c.department, c.team].filter(Boolean),
    // createdAt is present in responses but not in Lever's documented field list → recorded with its source label.
    posted_date: Number.isFinite(j.createdAt) ? new Date(j.createdAt).toISOString() : null,
    posted_date_source: Number.isFinite(j.createdAt) ? 'lever.createdAt (undocumented field)' : null,
    updated_at: null,
    source_url: j.hostedUrl || null,
    apply_url: j.applyUrl || j.hostedUrl || null,
    salary_structured: sr && (sr.min || sr.max) ? {
      min: sr.min ?? null, max: sr.max ?? null, currency: sr.currency || null,
      period: /month/i.test(sr.interval || '') ? 'monthly' : /hour/i.test(sr.interval || '') ? 'hourly' : 'annual',
      raw: `${sr.currency} ${sr.min}–${sr.max} ${sr.interval || ''}`.trim(),
    } : null,
  };
}
