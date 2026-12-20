// Thin API client. All data comes from the local server; nothing is sent elsewhere.
async function request(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data;
}
export const api = {
  get: (u) => request('GET', u),
  post: (u, b) => request('POST', u, b || {}),
  patch: (u, b) => request('PATCH', u, b || {}),
};

export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
export const daysAgo = (iso) => (iso ? Math.floor((Date.now() - Date.parse(iso)) / 86400000) : null);
export const freshness = (iso) => { const d = daysAgo(iso); if (d == null) return 'unknown'; if (d <= 1) return '≤24h'; if (d <= 3) return '≤3d'; if (d <= 7) return '≤7d'; if (d <= 30) return `${d}d`; return `${d}d (old)`; };
export const inr = (n) => (n == null ? '—' : `₹${Number(n).toLocaleString('en-IN')}`);

export const CATEGORY_LABEL = { exceptional: 'Exceptional', strong: 'Strong', good: 'Good', manual_review: 'Manual review', internship: 'Internship', low_priority: 'Low priority', verification_pending: 'Verify first', ineligible: 'Ineligible', closed: 'Closed' };
export const VERIFY_LABEL = { verified_active: 'Verified active', listed_in_employer_feed: 'In employer feed', apparently_active: 'Apparently active', unverified: 'Unverified', inaccessible: 'Inaccessible', closed: 'Closed', expired: 'Expired' };

/** Hash navigation helper: #/page or #/job/<encoded id>. */
export const go = (page, arg) => { window.location.hash = arg ? `#/${page}/${encodeURIComponent(arg)}` : `#/${page}`; };
