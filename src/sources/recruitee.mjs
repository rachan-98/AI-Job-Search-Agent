// Recruitee Careers Site API: published offers, no authentication (security: []).
// Docs: https://docs.recruitee.com/reference/offers (checked 2026-11-29)
import { getJson } from '../util/http.mjs';
import { htmlToText } from '../util/text.mjs';

const url = (t) => `https://${encodeURIComponent(t)}.recruitee.com/api/offers/`;

export function makeRecruitee() {
  return {
    id: 'recruitee',
    async probe(token, http = {}) {
      const r = await getJson(url(token), http);
      if (!r.ok) return { ok: false, error: r.error, status: r.status };
      if (!Array.isArray(r.data?.offers)) return { ok: false, error: 'unexpected_response_shape' };
      return { ok: true, boardName: null, careersUrl: `https://${token}.recruitee.com/` };
    },
    async fetchJobs(company, http = {}) {
      const r = await getJson(url(company.token), { timeoutMs: 45000, ...http });
      if (!r.ok) return { ok: false, error: r.error, status: r.status, jobs: [] };
      if (!Array.isArray(r.data?.offers)) return { ok: false, error: 'unexpected_response_shape', jobs: [] };
      return { ok: true, jobs: r.data.offers.map((o) => toRaw(o, company)) };
    },
    parseUrl(u) {
      const m = String(u).match(/([\w-]+)\.recruitee\.com\/o\/([\w-]+)/i);
      return m ? { token: m[1], jobId: m[2] } : null;
    },
    async fetchOne(token, slug, http = {}) {
      const res = await this.fetchJobs({ token, name: token }, http);
      if (!res.ok) return res;
      const job = res.jobs.find((j) => j.slug === slug || j.source_job_id === slug);
      return job ? { ok: true, job } : { ok: false, error: 'not_found_in_board' };
    },
  };
}

function toRaw(o, company) {
  const locs = (o.locations || []).map((l) => [l.city, l.state, l.country].filter(Boolean).join(', ')).filter(Boolean);
  const sal = o.salary && (o.salary.min || o.salary.max) ? {
    min: Number(o.salary.min) || null, max: Number(o.salary.max) || null, currency: o.salary.currency || null,
    period: /month/i.test(o.salary.period || '') ? 'monthly' : /hour/i.test(o.salary.period || '') ? 'hourly' : 'annual',
    raw: `${o.salary.currency || ''} ${o.salary.min || ''}–${o.salary.max || ''} ${o.salary.period || ''}`.trim(),
  } : null;
  return {
    source_platform: 'recruitee', source_job_id: String(o.id), slug: o.slug,
    company_name: company.name, company_token: company.token,
    title: o.title || '', locations: locs.length ? locs : [o.location].filter(Boolean),
    countries: (o.locations || []).map((l) => l.country).filter(Boolean),
    workplace: o.remote ? 'remote' : o.hybrid ? 'hybrid' : o.on_site ? 'onsite' : null,
    employment_type_raw: o.employment_type_code || null,
    description_text: [htmlToText(o.description || ''), 'Requirements:', htmlToText(o.requirements || '')].join('\n'),
    departments: [o.department].filter(Boolean),
    posted_date: o.published_at ? new Date(o.published_at.replace(' ', 'T').replace(/ UTC$/, 'Z')).toISOString() : null,
    posted_date_source: o.published_at ? 'recruitee.published_at' : null,
    updated_at: null, source_url: o.careers_url || null, apply_url: o.careers_apply_url || o.careers_url || null,
    salary_structured: sal,
  };
}
