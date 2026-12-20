// Polite HTTP client: per-host throttling, timeouts, limited retries, no personal data in requests.
export const USER_AGENT = 'PersonalJobSearchAgent/0.3 (read-only; respects rate limits)';

const hostChains = new Map();
const hostLast = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function scheduleForHost(host, minDelayMs, fn) {
  const prev = hostChains.get(host) || Promise.resolve();
  const next = prev.then(async () => {
    const wait = (hostLast.get(host) || 0) + minDelayMs - Date.now();
    if (wait > 0) await sleep(wait);
    hostLast.set(host, Date.now());
    return fn();
  });
  hostChains.set(host, next.catch(() => {}));
  return next;
}

/**
 * GET a URL. Never throws; returns { ok, status, url, text, error }.
 * Stops (no retry) on 401/403 (login wall / access denied) and on CAPTCHA-like pages.
 */
export async function httpGet(url, opts = {}) {
  const {
    timeoutMs = 20000, retries = 1, minDelayMs = 3000, accept = 'application/json',
    fetchImpl = globalThis.fetch,
  } = opts;
  let host;
  try { host = new URL(url).host; } catch { return { ok: false, status: 0, url, text: '', error: 'invalid_url' }; }

  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await scheduleForHost(host, minDelayMs, async () => {
      try {
        const r = await fetchImpl(url, {
          headers: { 'User-Agent': USER_AGENT, Accept: accept },
          signal: AbortSignal.timeout(timeoutMs),
          redirect: 'follow',
        });
        const text = await r.text();
        return { ok: r.ok, status: r.status, url: r.url || url, text };
      } catch (e) {
        const timeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
        return { ok: false, status: 0, url, text: '', error: timeout ? 'timeout' : `network_error: ${e?.message || e}` };
      }
    });
    if (res.ok) {
      if (/captcha|cf-chl|are you a robot|access denied/i.test(res.text.slice(0, 3000)) && !accept.includes('json')) {
        return { ...res, ok: false, error: 'blocked_or_captcha' };
      }
      return res;
    }
    if ([401, 403].includes(res.status)) return { ...res, error: 'access_denied_or_login_required' };
    if (res.status === 404 || res.status === 410) return { ...res, error: 'not_found' };
    const retryable = res.status === 0 || res.status === 429 || res.status >= 500;
    if (!retryable || attempt === retries) return { ...res, error: res.error || `http_${res.status}` };
    await sleep(res.status === 429 ? 10000 : 2000 * (attempt + 1));
  }
}

export async function getJson(url, opts = {}) {
  const r = await httpGet(url, { ...opts, accept: 'application/json' });
  if (!r.ok) return { ...r, data: null };
  try {
    return { ...r, data: JSON.parse(r.text) };
  } catch {
    return { ...r, ok: false, data: null, error: 'invalid_json' };
  }
}
