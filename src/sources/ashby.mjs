// Ashby public job posting API (read-only). Docs: https://developers.ashbyhq.com/docs/public-job-posting-api (checked 2026-11-29)
import { getJson } from '../util/http.mjs';
import { htmlToText } from '../util/text.mjs';

const BASE = 'https://api.ashbyhq.com/posting-api/job-board';

export function makeAshby() {
  return {
    id: 'ashby',
    async probe(token, http = {}) {
      const r = await getJson(`${BASE}/${encodeURIComponent(token)}`, http);
      if (!r.ok) return { ok: false, error: r.error, status: r.status };
      if (!Array.isArray(r.data?.jobs)) return { ok: false, error: 'unexpected_response_shape' };
      return { ok: true, boardName: null, careersUrl: `https://jobs.ashbyhq.com/${token}` };
    },
    async fetchJobs(company, http = {}) {
      const r = await getJson(`${BASE}/${encodeURIComponent(company.token)}?includeCompensation=true`, { timeoutMs: 45000, ...http });
      if (!r.ok) return { ok: false, error: r.error, status: r.status, jobs: [] };
      if (!Array.isArray(r.data?.jobs)) return { ok: false, error: 'unexpected_response_shape', jobs: [] };
      return { ok: true, jobs: r.data.jobs.filter((j) => j.isListed !== false).map((j) => toRaw(j, company)) };
    },
    parseUrl(url) {
      const m = String(url).match(/jobs\.ashbyhq\.com\/([\w.-]+)\/([0-9a-f-]{36})/i);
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

function salaryFrom(comp) {
  const comps = comp?.summaryComponents || comp?.compensationTiers?.flatMap((t) => t.components || []) || [];
  const s = comps.find((c) => /salary/i.test(c.compensationType || '') && (c.minValue || c.maxValue));
  if (!s) return null;
  const interval = s.interval || '';
  return {
    min: s.minValue ?? null, max: s.maxValue ?? null, currency: s.currencyCode || null,
    period: /month/i.test(interval) ? 'monthly' : /hour/i.test(interval) ? 'hourly' : 'annual',
    raw: comp.compensationTierSummary || comp.scrapeableCompensationSalarySummary || null,
  };
}

function toRaw(j, company) {
  const locs = [j.location, ...(j.secondaryLocations || []).map((l) => l.location)].filter(Boolean);
  const countries = [j.address?.postalAddress?.addressCountry, ...(j.secondaryLocations || []).map((l) => l.address?.addressCountry || l.address?.postalAddress?.addressCountry)].filter(Boolean);
  const wp = { Remote: 'remote', Hybrid: 'hybrid', OnSite: 'onsite' }[j.workplaceType] || (j.isRemote ? 'remote' : null);
  return {
    source_platform: 'ashby',
    source_job_id: j.id,
    company_name: company.name,
    company_token: company.token,
    title: j.title || '',
    locations: [...new Set(locs)],
    countries: [...new Set(countries)],
    workplace: wp,
    employment_type_raw: j.employmentType || null,
    description_text: j.descriptionPlain || htmlToText(j.descriptionHtml || ''),
    departments: [j.department, j.team].filter(Boolean),
    posted_date: j.publishedAt || null,
    posted_date_source: j.publishedAt ? 'ashby.publishedAt (last published)' : null,
    updated_at: null,
    source_url: j.jobUrl || null,
    apply_url: j.applyUrl || j.jobUrl || null,
    salary_structured: salaryFrom(j.compensation),
  };
}
