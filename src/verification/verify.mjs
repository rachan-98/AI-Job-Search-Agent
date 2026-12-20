// Verification statuses:
//   verified_active          – listed in the employer's official ATS feed AND the application page loads without closed signals
//   listed_in_employer_feed  – listed in the official feed (strong evidence), application page not yet checked  → "apparently active"
//   apparently_active        – page loads, title present, no closed signals, but no official feed confirmation (manual imports)
//   expired / closed         – closed text, 404/410, Greenhouse error redirect, or dropped from the employer feed
//   inaccessible             – network error, timeout, login wall or block (never bypassed)
//   unverified               – never checked
import { httpGet } from '../util/http.mjs';
import { norm } from '../util/text.mjs';

const CLOSED_TEXT = /(no longer accepting applications|position (?:has been )?(?:filled|closed)|job (?:is )?(?:no longer|not) (?:available|active|open)|this job (?:has )?expired|posting (?:has )?(?:closed|expired)|job not found|this position is closed|the job you are looking for (?:is|was)|page not found)/i;
const ACTIVE_STATUSES = new Set(['verified_active', 'listed_in_employer_feed', 'apparently_active']);
export const isActiveStatus = (s) => ACTIVE_STATUSES.has(s);

export async function verifyJob(job, { http = {}, now = new Date() } = {}) {
  const url = job.direct_application_url || job.source_url;
  if (!url) return { status: 'unverified', evidence: 'No URL to check' };
  const r = await httpGet(url, { accept: 'text/html,application/xhtml+xml', timeoutMs: 20000, minDelayMs: 3000, ...http });
  const at = now.toISOString();
  if (r.error === 'not_found') return { status: 'closed', evidence: `HTTP ${r.status} at ${at}` };
  if (r.error === 'access_denied_or_login_required' || r.error === 'blocked_or_captcha') {
    // Bot protection on the apply page (e.g. Workable) — never bypassed. If the official feed still lists the job, keep that evidence.
    if (['listed_in_employer_feed', 'verified_active'].includes(job.verification_status) && job.last_seen_in_source) {
      return { status: 'listed_in_employer_feed', evidence: `Listed in the employer's official feed (last seen ${job.last_seen_in_source}); application page blocks automated checks (${r.error}) — not bypassed, open it in your browser` };
    }
    return { status: 'inaccessible', evidence: `${r.error} (HTTP ${r.status}) at ${at} — not bypassed` };
  }
  if (!r.ok) return { status: 'inaccessible', evidence: `${r.error || 'error'} at ${at}` };
  if (/[?&]error=true/.test(r.url) || (/greenhouse\.io\/[\w-]+\/?$/.test(r.url) && !/jobs\//.test(r.url))) return { status: 'closed', evidence: `Redirected to job board index (${r.url}) at ${at}` };
  if (CLOSED_TEXT.test(r.text.slice(0, 200000))) return { status: 'expired', evidence: `Page states the job is closed/expired at ${at}` };
  const titleWords = norm(job.job_title).split(' ').filter((w) => w.length > 3).slice(0, 3);
  const pageNorm = norm(r.text.slice(0, 300000));
  // Client-rendered pages (Ashby/Lever) may not contain the title in raw HTML; feed listing is the primary evidence then.
  const titleFound = titleWords.length === 0 || titleWords.every((w) => pageNorm.includes(w));
  const inFeed = ['listed_in_employer_feed', 'verified_active'].includes(job.verification_status) && job.last_seen_in_source;
  if (inFeed) return { status: 'verified_active', evidence: `Listed in employer ATS feed (last seen ${job.last_seen_in_source}); application page HTTP ${r.status}${titleFound ? ', title present' : ''} at ${at}` };
  if (titleFound) return { status: 'apparently_active', evidence: `Page HTTP ${r.status}, title present, no closed signals at ${at}; no official feed confirmation` };
  return { status: 'unverified', evidence: `Page loaded (HTTP ${r.status}) but title not found at ${at}` };
}
