// Single public job page import (company career pages, Workable/Trakstar/Kula pages, YC company pages, VC job boards).
// Rules: refuse restricted platforms, honour robots.txt (User-agent: *), one polite GET per page, no login, no bypassing.
import { httpGet } from '../util/http.mjs';
import { htmlToText } from '../util/text.mjs';
import { MANUAL_ONLY_HOSTS } from './index.mjs';

const robotsCache = new Map();

export async function robotsAllows(url, http = {}) {
  const u = new URL(url);
  if (!robotsCache.has(u.origin)) {
    const r = await httpGet(`${u.origin}/robots.txt`, { accept: 'text/plain', retries: 0, timeoutMs: 10000, ...http });
    const rules = [];
    if (r.ok) {
      let applies = false;
      for (const raw of r.text.split('\n')) {
        const line = raw.replace(/#.*/, '').trim();
        const m = line.match(/^(user-agent|disallow|allow)\s*:\s*(.*)$/i);
        if (!m) continue;
        const k = m[1].toLowerCase(); const v = m[2].trim();
        if (k === 'user-agent') applies = v === '*';
        else if (applies) rules.push({ type: k, path: v });
      }
    }
    robotsCache.set(u.origin, rules);
  }
  const rules = robotsCache.get(u.origin);
  const p = u.pathname + u.search;
  const match = (r) => r.path && p.startsWith(r.path.replace(/\*.*$/, ''));
  const allow = rules.filter((r) => r.type === 'allow' && match(r)).map((r) => r.path.length);
  const dis = rules.filter((r) => r.type === 'disallow' && match(r)).map((r) => r.path.length);
  if (!dis.length) return true;
  return Math.max(0, ...allow) >= Math.max(...dis);
}

/** Fetch a public job page and return a raw record for normalizeRaw (source_platform 'company_career_page'). */
export async function fetchJobPage(url, { company, title, location, http = {} } = {}) {
  if (MANUAL_ONLY_HOSTS.some((re) => re.test(url))) return { ok: false, error: 'restricted_platform_manual_import_only' };
  if (!(await robotsAllows(url, http))) return { ok: false, error: 'disallowed_by_robots_txt' };
  const r = await httpGet(url, { accept: 'text/html,text/markdown,text/plain', timeoutMs: 20000, ...http });
  if (!r.ok) return { ok: false, error: r.error || `http_${r.status}` };
  const text = /^\s*</.test(r.text) ? htmlToText(r.text.replace(/<(nav|header|footer)[\s\S]*?<\/\1>/gi, ' ')) : r.text;
  const pageTitle = (r.text.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || '').trim();
  if (text.replace(/\s+/g, ' ').length < 300) return { ok: false, error: 'page_has_too_little_text (likely client-rendered; paste the text with `import --file`)' };
  return {
    ok: true,
    final_url: r.url,
    raw: {
      source_platform: 'company_career_page', source_job_id: null,
      company_name: company, company_token: null, title: title || pageTitle,
      locations: location ? String(location).split(/;|\|/).map((s) => s.trim()) : [],
      workplace: null, employment_type_raw: null,
      description_text: text.slice(0, 20000), posted_date: null, posted_date_source: null,
      source_url: url, apply_url: url, salary_structured: null,
    },
  };
}
