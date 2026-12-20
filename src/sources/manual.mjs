// Manual import for platforms where automated collection is not used (LinkedIn, Naukri, Indeed, ...).
// The candidate pastes the job text into a file; we parse it locally. Nothing is fetched from restricted sites.
import { adapterForUrl, MANUAL_ONLY_HOSTS } from './index.mjs';

/**
 * Parse a pasted job file. Optional header lines at the top (case-insensitive):
 *   URL: ...   Company: ...   Title: ...   Location: ...   Source: linkedin   Posted: 2026-11-28   Apply: ...
 * followed by a blank line and the job description.
 */
export function parsePastedJob(content, overrides = {}) {
  const lines = String(content).replace(/\r/g, '').split('\n');
  const meta = {};
  let i = 0;
  for (; i < lines.length; i++) {
    const m = lines[i].match(/^\s*(url|company|title|location|source|posted|apply|work mode|employment type)\s*:\s*(.+)$/i);
    if (!m) break;
    meta[m[1].toLowerCase()] = m[2].trim();
  }
  const description = lines.slice(i).join('\n').trim();
  const o = { ...meta, ...Object.fromEntries(Object.entries(overrides).filter(([, v]) => v)) };
  const missing = ['company', 'title'].filter((k) => !o[k]);
  if (missing.length) return { ok: false, error: `Missing required field(s): ${missing.join(', ')} (add "Company:" / "Title:" lines at the top or pass --company/--title)` };
  if (description.length < 100) return { ok: false, error: 'Job description is too short (paste the full text).' };
  const posted = o.posted && !Number.isNaN(Date.parse(o.posted)) ? new Date(o.posted).toISOString() : null;
  return {
    ok: true,
    raw: {
      source_platform: 'manual',
      manual_origin: (o.source || guessOrigin(o.url) || 'unknown').toLowerCase(),
      source_job_id: null,
      company_name: o.company,
      company_token: null,
      title: o.title,
      locations: o.location ? o.location.split(/;|\|/).map((s) => s.trim()) : [],
      workplace: /remote/i.test(o['work mode'] || '') ? 'remote' : /hybrid/i.test(o['work mode'] || '') ? 'hybrid' : /on-?site|office/i.test(o['work mode'] || '') ? 'onsite' : null,
      employment_type_raw: o['employment type'] || null,
      description_text: description,
      posted_date: posted,
      posted_date_source: posted ? 'user_supplied' : null,
      source_url: o.url || null,
      apply_url: o.apply || o.url || null,
      salary_structured: null,
    },
  };
}

function guessOrigin(url = '') {
  const m = String(url).match(/(linkedin|naukri|indeed|wellfound|instahyre|cutshort|hirist|foundit|glassdoor|workatastartup|ycombinator)/i);
  return m ? m[1] : null;
}

/** For an ATS URL (Greenhouse/Lever/Ashby) we can resolve via the public API; restricted platforms need pasted text. */
export function classifyImportUrl(url) {
  if (MANUAL_ONLY_HOSTS.some((re) => re.test(url))) return { kind: 'manual_only' };
  const a = adapterForUrl(url);
  if (a) return { kind: 'ats', ...a };
  return { kind: 'other' };
}
