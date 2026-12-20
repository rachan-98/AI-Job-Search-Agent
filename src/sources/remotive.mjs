// Remotive public remote-jobs API (search source, not per company).
// Docs: https://github.com/remotive-io/remote-jobs-api (checked 2026-11-29).
// Terms honoured: ≤ 2 requests/minute (we use 35 s spacing, ≤ 3 queries per run), link back + attribute "Remotive",
// data is 24 h delayed, never re-published to other job boards (reports are private).
import { getJson } from '../util/http.mjs';
import { htmlToText } from '../util/text.mjs';

export const REMOTIVE_QUERIES = ['react native', 'react', 'node'];
const INDIA_OK = /india|worldwide|anywhere|asia|apac|global|\bist\b/i;

export async function searchRemotive(query, http = {}) {
  const r = await getJson(`https://remotive.com/api/remote-jobs?category=software-dev&search=${encodeURIComponent(query)}&limit=100`, { minDelayMs: 35000, timeoutMs: 45000, ...http });
  if (!r.ok) return { ok: false, error: r.error, jobs: [] };
  if (!Array.isArray(r.data?.jobs)) return { ok: false, error: 'unexpected_response_shape', jobs: [] };
  const jobs = r.data.jobs
    .filter((j) => INDIA_OK.test(j.candidate_required_location || ''))
    .map((j) => ({
      source_platform: 'remotive', source_job_id: String(j.id),
      company_name: j.company_name, company_token: `remotive-${String(j.company_name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      title: j.title || '', locations: [`Remote - ${j.candidate_required_location || 'unspecified'}`], workplace: 'remote',
      countries: /india/i.test(j.candidate_required_location || '') ? ['India'] : [],
      employment_type_raw: j.job_type || null,
      description_text: `${htmlToText(j.description || '')}\n\nSalary (as listed on Remotive): ${j.salary || 'not listed'}`,
      departments: [j.category].filter(Boolean),
      posted_date: j.publication_date ? new Date(j.publication_date).toISOString() : null,
      posted_date_source: j.publication_date ? 'remotive.publication_date (24h delayed feed)' : null,
      updated_at: null, source_url: j.url, apply_url: j.url, attribution: 'Source: Remotive (remotive.com)',
      salary_structured: null,
    }));
  return { ok: true, jobs, total: r.data.jobs.length };
}
