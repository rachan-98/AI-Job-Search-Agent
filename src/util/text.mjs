import crypto from 'node:crypto';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', bull: '•', middot: '·', rupee: '₹' };

export function decodeEntities(s = '') {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

/** HTML → readable plain text that keeps list items and headings on their own lines. */
export function htmlToText(html = '') {
  let s = decodeEntities(String(html)); // Greenhouse double-escapes HTML
  s = s.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|h[1-6]|li|ul|ol|tr|section)>/gi, '\n')
    .replace(/<(br|hr)\s*\/?>/gi, '\n')
    .replace(/<h[1-6][^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  s = decodeEntities(s);
  return s.split('\n').map((l) => l.replace(/[ \t ]+/g, ' ').trim()).filter((l, i, a) => l || (a[i - 1] && a[i - 1] !== '')).join('\n').trim();
}

export const norm = (s = '') => String(s).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

const LEGAL = /\b(private limited|pvt|ltd|limited|inc|llc|llp|corp|corporation|technologies|technology|labs|software|solutions|co)\b/g;
export const normCompany = (s = '') => norm(s).replace(LEGAL, ' ').replace(/\s+/g, ' ').trim();

export const normTitle = (s = '') => norm(s)
  .replace(/\b(sr|snr)\b/g, 'senior').replace(/\bjr\b/g, 'junior')
  .replace(/\bfull ?stack\b/g, 'fullstack').replace(/\bfront ?end\b/g, 'frontend').replace(/\bback ?end\b/g, 'backend')
  .replace(/\bsde\b/g, 'software development engineer')
  .replace(/\s+/g, ' ').trim();

export function shingles(text, k = 3) {
  const w = norm(text).split(' ').filter(Boolean);
  const set = new Set();
  for (let i = 0; i + k <= w.length; i++) set.add(w.slice(i, i + k).join(' '));
  return set;
}

export function jaccard(a, b) {
  if (!a.size && !b.size) return 1;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

export const textSimilarity = (a = '', b = '') => jaccard(shingles(a), shingles(b));

export const sha1 = (s) => crypto.createHash('sha1').update(String(s)).digest('hex');

const TRACKING = /^(utm_.*|ref|refs|src|source|trk|gh_src|lever-source|lever-origin|ashby_jid|gclid|fbclid)$/i;
export function canonicalUrl(u) {
  if (!u) return null;
  try {
    const url = new URL(u);
    url.hash = '';
    url.protocol = 'https:';
    url.hostname = url.hostname.toLowerCase();
    for (const k of [...url.searchParams.keys()]) if (TRACKING.test(k)) url.searchParams.delete(k);
    let s = url.toString();
    s = s.replace(/\/apply\/?$/, '').replace(/\/+$/, '');
    return s;
  } catch {
    return null;
  }
}

/** Split text into sentences/lines for local context analysis. */
export function sentences(text = '') {
  return text.split(/\n+|(?<=[.;!?])\s+(?=[A-Z])/).map((s) => s.trim()).filter(Boolean);
}
