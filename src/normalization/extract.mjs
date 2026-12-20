// Deterministic extraction from job text. Anything not found stays null — nothing is guessed.
import { LEXICON } from './lexicon.mjs';
import { sentences } from '../util/text.mjs';

// ---------- Sections (required vs preferred) ----------
const PREF_HEAD = /(nice[- ]to[- ]have|good[- ]to[- ]have|preferred|bonus|plus points?|desirable|would be (?:great|nice)|extra credit|it'?s a plus|brownie points|not required)/i;
const REQ_HEAD = /(requirements?|qualifications?|must[- ]haves?|what you(?:'ll)? (?:need|bring)|you (?:have|bring|should have)|(?:we(?:'re| are) )?looking for|about you|who you are|skills|what we look for|minimum|basic qualifications|you might be a fit|experience)/i;
const OTHER_HEAD = /(about (?:us|the company|the team)|benefits|perks|what we offer|why join|compensation|equal opportunity|our values|life at|how to apply|responsibilit|what you(?:'ll)? do|the role|role overview|day[- ]to[- ]day)/i;

/** Returns [{text, section: 'required'|'preferred'|'responsibilities'|'other'|'unknown'}] */
export function sectionize(text = '') {
  const lines = text.replace(/[‘’ʼ]/g, "'").split('\n').map((l) => l.trim()).filter(Boolean);
  let current = 'unknown';
  const out = [];
  for (const line of lines) {
    // Bullets and sentences ending in "." are content, not headings (e.g. "• At least 1 year of full-time experience.").
    // Lines carrying a value ("Min Experience: 2+ years", "Salary: 10 LPA") are content, not headings.
    const isHeading = line.length <= 90 && !/^\s*(?:[-–•*·▪◦]|\d+[.)])\s*/.test(line) && !/[.!?]$/.test(line) && !/:\s*[^:\s]/.test(line) && !/\d+\s*\+?\s*(?:years?|yrs?|lpa|lakhs?)/i.test(line) && (/:$/.test(line) || line.split(' ').length <= 7);
    if (isHeading) {
      if (PREF_HEAD.test(line)) { current = 'preferred'; continue; }
      if (/responsibilit|what you(?:'ll)? do|the role|day[- ]to[- ]day|your impact|you will/i.test(line)) { current = 'responsibilities'; continue; }
      if (REQ_HEAD.test(line)) { current = 'required'; continue; }
      if (OTHER_HEAD.test(line)) { current = 'other'; continue; }
    }
    for (const s of sentences(line)) {
      // "preferred" alone often qualifies years ("2+ years preferred"), so it does not move skills to preferred.
      const inlinePref = /(nice to have|good to have|(?:is|are|would be|as) an? (?:big |huge )?plus|\ba plus\b|\bbonus\b|preferably|ideally|desirable|preferred (?:skills|qualifications))/i.test(s);
      out.push({ text: s, section: inlinePref && current !== 'other' ? 'preferred' : current });
    }
  }
  return out;
}

// ---------- Skills ----------
const ADV = /(expert|expertise|deep (?:knowledge|understanding|experience)|advanced|extensive|mastery|in[- ]depth|\d+\+?\s*(?:years|yrs))/i;
const BASIC = /(familiar|familiarity|exposure|basic|understanding of|awareness|nice to have|good to have|a plus|bonus)/i;
/** Explicit "at least one of / any of" wording: all technologies on the line are interchangeable. */
const ONE_OF = /\b(?:at least one|any one of|any of|one of)\b/i;
const ALT = /\/| or |any of|such as|e\.g\.|like |one of|similar/i;

/** Extract required & preferred skills with demanded depth. Alternatives within one sentence & family collapse to one requirement. */
export function extractSkills(text = '') {
  const req = new Map();
  const pref = new Map();
  for (const { text: s, section } of sectionize(text)) {
    if (section === 'other') continue;
    const hits = LEXICON.filter((l) => l.re.test(s));
    if (!hits.length) continue;
    const depth = ADV.test(s) ? 'advanced' : BASIC.test(s) ? 'basic' : 'working';
    // A line that itself says "plus / bonus / nice to have / preferred" is preferred even inside a requirements section.
    const softLine = /\b(?:is a )?(?:big |huge |strong )?(?:plus|bonus)\b|nice[- ]to[- ]have|good[- ]to[- ]have|\bdesirable\b|\boptional\b|\b(?:is|are) an? (?:added |big )?advantage\b/i.test(s) && !/\b(must|mandatory|required)\b/i.test(s);
    const target = section === 'preferred' || softLine ? pref : req;
    // group alternatives
    const groups = [];
    if (ONE_OF.test(s)) {
      // "Proficiency in at least one language such as JavaScript, Python, Java or C++": every technology listed is an alternative to the others.
      groups.push(hits);
    } else if (ALT.test(s)) {
      const byFam = new Map();
      for (const h of hits) {
        if (h.family) { if (!byFam.has(h.family)) byFam.set(h.family, []); byFam.get(h.family).push(h); } else groups.push([h]);
      }
      for (const g of byFam.values()) groups.push(g);
    } else hits.forEach((h) => groups.push([h]));
    for (const g of groups) {
      const key = g.map((h) => h.id).sort().join('|');
      const prev = target.get(key);
      const rank = { basic: 0, working: 1, advanced: 2 };
      const ev = s.slice(0, 200);
      if (!prev) { target.set(key, { ids: g.map((h) => h.id), labels: g.map((h) => h.label), depth, evidence: ev, evidence_all: [ev], section }); continue; }
      // Keep every evidence sentence (a must-have may appear after a responsibilities mention); prefer the requirements section.
      if (prev.evidence_all.length < 6 && !prev.evidence_all.includes(ev)) prev.evidence_all.push(ev);
      if (rank[depth] > rank[prev.depth]) prev.depth = depth;
      if (section === 'required' && prev.section !== 'required') { prev.section = 'required'; prev.evidence = ev; }
    }
  }
  // a skill required anywhere shouldn't also be listed as preferred
  for (const k of req.keys()) pref.delete(k);
  return { required: [...req.values()], preferred: [...pref.values()] };
}

// ---------- Experience ----------
const WORDNUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const NUM = '(\\d{1,2}(?:\\.\\d)?|one|two|three|four|five|six|seven|eight|nine|ten)';
const toNum = (x) => (x == null ? null : WORDNUM[x.toLowerCase()] ?? Number(x));
const EXP_PATTERNS = [
  new RegExp(`${NUM}\\s*(?:-|–|—|to)\\s*${NUM}\\s*\\+?\\s*(?:years?|yrs?)`, 'i'),
  new RegExp(`(?:at least|minimum(?: of)?|min\\.?)\\s*${NUM}\\s*\\+?\\s*(?:years?|yrs?)`, 'i'),
  new RegExp(`${NUM}\\s*\\+\\s*(?:years?|yrs?)`, 'i'),
  new RegExp(`${NUM}\\s*(?:years?|yrs?)(?:'|’)?\\s*(?:of\\s+)?(?:\\w+\\s+){0,4}?(?:experience|exp\\b)`, 'i'),
];
const ENTRY = /(fresher|freshers|new grad|recent graduates?|entry[- ]level|graduate (?:engineer|program)|no (?:prior )?experience (?:required|needed)|0\s*(?:-|–|to)\s*1\s*(?:years?|yrs?)|campus hire)/i;
const STRICT_WORDS = /(must|mandatory|minimum|\bmin\b\.?|at least|required|requires|strictly|only candidates)/i;
const PREF_WORDS = /(preferred|ideally|nice to have|good to have|a plus|bonus|desirable)/i;
const FLEX_WORDS = /(or equivalent|equivalent (?:practical )?experience|freshers can apply|experienced freshers|self[- ]taught|demonstrated ability|portfolio of)/i;

export function extractExperience(text = '') {
  const mentions = [];
  for (const { text: s, section } of sectionize(text)) {
    if (section === 'other') continue;
    if (/years? old|\bage\b|years? of age|founded|in business|years? ago|since \d{4}|for over \d+ years/i.test(s)) continue;
    for (const re of EXP_PATTERNS) {
      const m = s.match(re);
      if (!m) continue;
      const a = toNum(m[1]);
      const b = m[2] && re === EXP_PATTERNS[0] ? toNum(m[2]) : null;
      if (a == null || a > 20) break;
      const strictness = PREF_WORDS.test(s) || section === 'preferred' ? 'preferred'
        : FLEX_WORDS.test(s) ? 'flexible'
          : STRICT_WORDS.test(s) || section === 'required' ? 'strict' : 'unknown';
      // basis: does the employer require full-time / professional experience specifically (internships may not count)?
      const basis = /full[- ]time/i.test(s) ? 'full_time' : /professional|industry|post[- ]qualification|work experience/i.test(s) ? 'professional' : 'any';
      mentions.push({ min: a, max: b, strictness, basis, raw: s.slice(0, 220), section });
      break;
    }
  }
  const entry_level = ENTRY.test(text);
  if (!mentions.length) return { raw_text: null, min_years: null, max_years: null, strictness: entry_level ? 'flexible' : 'unknown', entry_level, mentions };
  // Governing requirement: the highest minimum among non-preferred mentions (conservative, avoids overclaiming eligibility).
  const nonPref = mentions.filter((m) => m.strictness !== 'preferred');
  const pool = nonPref.length ? nonPref : mentions;
  const gov = pool.reduce((a, b) => (b.min > a.min ? b : a));
  // Flexibility only counts when stated about experience itself (an "or equivalent" on the degree line doesn't relax years).
  return { raw_text: gov.raw, min_years: gov.min, max_years: gov.max, strictness: gov.strictness, basis: gov.basis, entry_level, mentions };
}

// ---------- Education ----------
// Word boundaries matter: "must be bulletproof" is not a B.E., "Mastery" is not a Master's.
const DEGREE = /(\bb\.?\s?tech\b|\bb\.\s?e\b\.?|\bbachelor'?s?\b|\bmaster'?s?\b(?! of (?:ceremonies|the))|\bm\.?\s?tech\b|\bmca\b|\bbca\b|\bb\.?\s?sc\b|\bdegree\b|graduat(?:e|ion) in)/i;
const CS_FIELD = /(computer science|computer engineering|information technology|\bcs\b|\bcse\b|\bit\b|software engineering|engineering (?:degree|discipline)|technical (?:degree|field|discipline)|\bstem\b|related (?:technical )?field|electronics)/i;
const EDU_FLEX = /(or equivalent|equivalent (?:practical |work )?experience|or relevant experience|or related experience|degree not required|no degree|degree is not|not required|any graduate|any degree|or demonstrable)/i;

export function extractEducation(text = '') {
  const hits = sectionize(text).filter((x) => x.section !== 'other' && DEGREE.test(x.text) && !/benefit|reimburse|tuition/i.test(x.text));
  if (!hits.length) return { raw_text: null, degrees: [], requires_cs: false, strictness: 'unknown', mentioned: false };
  const s = hits.map((h) => h.text).join(' | ');
  const requires_cs = CS_FIELD.test(s);
  let strictness = 'unknown';
  if (EDU_FLEX.test(s)) strictness = 'flexible';
  else if (hits.every((h) => h.section === 'preferred') || PREF_WORDS.test(s)) strictness = 'preferred';
  else if (/(must|mandatory|strictly|only)\b/i.test(s)) strictness = 'strict';
  else if (hits.some((h) => h.section === 'required')) strictness = 'required_listed';
  const degrees = [...new Set((s.match(new RegExp(DEGREE.source, 'gi')) || []).map((d) => d.trim()))];
  return { raw_text: s.slice(0, 300), degrees, requires_cs, strictness, mentioned: true };
}

// ---------- Salary ----------
const UNIT = { l: 1e5, lpa: 1e5, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, cr: 1e7, crore: 1e7, crores: 1e7, k: 1e3, m: 1e6, mn: 1e6 };
// A line qualifies if it names pay OR carries an explicit currency figure (YC pages show only "₹100K - ₹1.5M INR").
const SAL_CTX = /(salary|compensation|ctc|\bpay\b|package|stipend|base|remuneration|lpa|per annum|p\.a\.|annum|range|₹|\binr\b|\brs\.?\s?\d|\busd\b|\$\s?\d)/i;
const PAY_WORD = /salary|compensation|ctc|package|stipend|\bpay\b|remuneration/i;
const NOT_PAY = /raised|funding|valuation|revenue|series [a-e]|customers|users|\barr\b|turnover|transactions|processed|billion|investors?|market (?:is|size)|estimates?|match(?:es)? up to|reimburs|allowance|budget/i;
const UNIT_RE = '(lpa|lakhs?|lacs?|l|cr|crores?|k|mn|m)?(?![a-z])';
const CUR_RE = '(₹|inr|rs\\.?|usd|us\\$|\\$)';
const NUM_RE = '(\\d[\\d.,]*)(?!\\d)'; // never cut a number short ("$121B" must not become $12)
const SEP_RE = '\\s*(?:-|–|—|to)\\s*';
const SAL_PATTERNS = [
  // ₹100K – ₹1.5M · INR 8,00,000 - 12,00,000 · USD 830-1,670/month · $80k–$100k
  { re: new RegExp(`${CUR_RE}\\s*${NUM_RE}\\s*${UNIT_RE}${SEP_RE}(?:₹|inr|rs\\.?|usd|us\\$|\\$)?\\s*${NUM_RE}\\s*${UNIT_RE}`, 'i'), map: (m) => [m[1], m[2], m[3] || m[5], m[4], m[5] || m[3]] },
  // 8 - 12 LPA · 15L – 35L · 15 to 35LPA · 830 - 1,670 USD
  { re: new RegExp(`${NUM_RE}\\s*${UNIT_RE}${SEP_RE}${NUM_RE}\\s*${UNIT_RE}\\s*(inr|usd)?\\b`, 'i'), map: (m) => (m[2] || m[4] || m[5] ? [m[5] || 'inr', m[1], m[2] || m[4], m[3], m[4] || m[2]] : null) },
  // INR 800K · ₹12 LPA · Rs. 50,000 per month · $90k
  { single: true, re: new RegExp(`${CUR_RE}\\s*${NUM_RE}\\s*${UNIT_RE}`, 'i'), map: (m) => [m[1], m[2], m[3], m[2], m[3]] },
  // 12 LPA · 8 lakhs per annum
  { single: true, re: /(\d[\d.]*)\s*(lpa|lakhs?)(?![a-z])/i, map: (m) => ['inr', m[1], m[2], m[1], m[2]] },
];
const toVal = (n, u) => {
  const x = Number(String(n).replace(/,/g, '').replace(/\.$/, ''));
  if (!Number.isFinite(x)) return null;
  return u ? x * (UNIT[u.toLowerCase()] || 1) : x;
};

/** Parse salary from free text. Returns null unless an explicit pay figure exists. Never estimates. */
export function parseSalaryText(text = '') {
  const lines = sentences(text).filter((s) => SAL_CTX.test(s) && /\d/.test(s));
  lines.sort((a, b) => Number(PAY_WORD.test(b)) - Number(PAY_WORD.test(a))); // explicit "salary/CTC" lines first
  for (const s of lines) {
    if (NOT_PAY.test(s)) continue;
    for (const p of SAL_PATTERNS) {
      const m = s.match(p.re);
      const v = m && p.map(m);
      if (!v) continue;
      const [cur, a, ua, b, ub] = v;
      if (p.single && !PAY_WORD.test(s)) continue; // a lone figure counts only on a line that says salary/CTC/compensation
      // Unit-less bare numbers in a range without a currency are not pay (e.g. "1 - 3 years").
      if (!ua && !ub && !/₹|inr|rs|usd|\$/i.test(cur) && !/inr|usd/i.test(m[0])) continue;
      const snip = s.slice(Math.max(0, m.index - 60), m.index + m[0].length + 40).trim();
      const period = /per month|\/\s?mo(?:nth)?\b|monthly|\bpm\b|p\.m\.|per mo\b/i.test(snip) ? 'monthly' : /per hour|\/\s?h(?:ou)?r\b|hourly/i.test(snip) ? 'hourly' : 'annual';
      const component = /stipend/i.test(snip) ? 'stipend' : /variable|incentive|commission|\bote\b|bonus/i.test(snip) ? 'includes_variable' : /\bfixed\b/i.test(snip) ? 'fixed' : /\bctc\b/i.test(snip) ? 'total_annual_ctc' : 'unknown';
      const out = mk(toVal(a, ua), toVal(b, ub), /usd|\$/i.test(cur) ? 'USD' : 'INR', period, snip, component);
      if (out) return out;
    }
  }
  return null;
}

function mk(min, max, currency, period, raw, component = 'unknown') {
  if (min == null && max == null) return null;
  if (min != null && max != null && min > max) [min, max] = [max, min];
  if (currency === 'INR' && period === 'annual' && (max || min) < 50000) return null; // implausible annual INR → likely misparse
  if (currency === 'INR' && period === 'monthly' && (max || min) < 1000) return null;
  if (currency === 'USD' && period === 'annual' && (max || min) < 5000) return null; // e.g. a $2000 benefit, not a salary
  return { min, max, currency, period, raw: raw.slice(0, 200), component };
}

// ---------- Location / work mode / employment type ----------
export const INDIAN_CITIES = ['hyderabad', 'secunderabad', 'bengaluru', 'bangalore', 'pune', 'chennai', 'mumbai', 'navi mumbai', 'thane', 'delhi', 'new delhi', 'gurgaon', 'gurugram', 'noida', 'ncr', 'kolkata', 'ahmedabad', 'jaipur', 'kochi', 'cochin', 'coimbatore', 'indore', 'chandigarh', 'mohali', 'trivandrum', 'thiruvananthapuram', 'mysore', 'mysuru', 'visakhapatnam', 'vizag', 'bhubaneswar', 'nagpur', 'vadodara', 'surat', 'lucknow', 'goa', 'telangana', 'karnataka', 'maharashtra', 'tamil nadu'];
const NON_INDIA = /\b(united states|usa|u\.s\.|us only|us-based|canada|united kingdom|\buk\b|london|europe|emea|germany|france|spain|netherlands|poland|ireland|portugal|latam|latin america|brazil|mexico|americas|north america|australia|new zealand|singapore|japan|philippines|vietnam|indonesia|dubai|uae|israel|san francisco|new york|seattle|austin|toronto|berlin|amsterdam|sydney|melbourne|tokyo|manila)\b/i;

export function classifyLocation(locations = [], workplace = null, text = '', countries = []) {
  const all = locations.join(' | ');
  const l = all.toLowerCase();
  const cities = INDIAN_CITIES.filter((c) => l.includes(c));
  const india = /\bindia\b|\bin\b$/.test(l) || cities.length > 0 || countries.some((c) => /^(india|in|ind)$/i.test(c));
  const remote = workplace === 'remote' || /remote|anywhere|work from home|wfh|distributed/i.test(l);
  const hyderabad = /hyderabad|secunderabad|telangana/.test(l);
  let remote_scope = null;
  // Residue after removing generic words: if a specific non-Indian place remains (e.g. "Remote - Colombia", "Vancouver"), it's not India-eligible.
  const residue = l.replace(/\b(remote|hybrid|anywhere|worldwide|global|home[- ]based|based|on[- ]?site|in[- ]office|office|work from home|wfh|distributed|fully|first|only|time ?zones?|overlap|in|or|and|the|of)\b|[-–—,;|/()]/g, ' ').replace(/\s+/g, ' ').trim();
  const specificForeign = residue.length > 0 && cities.length === 0 && !/\bindia\b|apac|asia/.test(residue);
  if (remote) {
    if (india) remote_scope = 'india';
    else if (NON_INDIA.test(all) || specificForeign || countries.some((c) => c && !/^(india|in)$/i.test(c))) remote_scope = /apac|asia/i.test(all) ? 'apac' : 'non_india';
    else if (/apac|asia/i.test(all)) remote_scope = 'apac';
    else if (/worldwide|global|anywhere/i.test(all)) remote_scope = 'worldwide';
    else remote_scope = /\bindia\b/i.test(text) ? 'india_mentioned_in_description' : 'unspecified';
  }
  const non_india_only = !india && !remote && (NON_INDIA.test(all) || countries.some((c) => c && !/^(india|in)$/i.test(c)) || (all.length > 0 && cities.length === 0));
  return { india, cities, remote, remote_scope, hyderabad, non_india_only, raw: all };
}

export function detectWorkMode(workplace, text = '', locations = []) {
  if (workplace) return workplace;
  const s = `${locations.join(' ')} ${text.slice(0, 4000)}`;
  if (/\bhybrid\b/i.test(s)) return 'hybrid';
  if (/\bremote\b|work from home|wfh/i.test(locations.join(' '))) return 'remote';
  if (/on[- ]?site|in[- ]office|work from office|\bwfo\b/i.test(s)) return 'onsite';
  if (/\bremote\b/i.test(s)) return 'remote_mentioned';
  return 'unknown';
}

/** Employment type from the source field, then the title, then explicit phrases only ("internal"/"international" never match). */
export function detectEmploymentType(raw, text = '', title = '') {
  const classify = (s) => {
    if (/\bintern(?:ship)?s?\b|\btrainee\b|\bapprentice/.test(s)) return 'internship';
    if (/contract[- ]to[- ]hire|\bc2h\b/.test(s)) return 'contract_to_hire';
    if (/\bcontract(?:or|ual)?\b|\btemporary\b|fixed[- ]term/.test(s)) return 'contract';
    if (/freelanc/.test(s)) return 'freelance';
    if (/part[- ]time|parttime/.test(s)) return 'part_time';
    if (/full[- ]?time|permanent|fulltime|\bregular\b/.test(s)) return 'full_time';
    return null;
  };
  const t = classify(String(title).toLowerCase());
  if (t === 'internship') return 'internship'; // "React Native Intern" is an internship even if the feed says Full-time
  if (raw) return classify(String(raw).toLowerCase()) || 'unknown';
  if (t && t !== 'full_time') return t;
  const s = text.slice(0, 5000).toLowerCase();
  if (/(employment type|job type|position type)\s*[:\-]\s*intern|this is an? (?:paid |unpaid )?internship/.test(s)) return 'internship';
  if (/(employment type|job type)\s*[:\-]\s*contract|this is a contract(?:ual)? (?:role|position)|contract (?:role|position|basis)\b/.test(s)) return 'contract';
  if (/\bfull[- ]time\b|\bpermanent (?:role|position)\b/.test(s)) return 'full_time';
  return 'unknown';
}

const SOFTWARE_TITLE = /(engineer|developer|programmer|sde\b|swe\b|software|full[- ]?stack|front[- ]?end|back[- ]?end|mobile|react|node|javascript|web|app(?:lication)? dev|architect|tech(?:nical)? lead|member of technical staff|\bmts\b)/i;
const NON_SOFTWARE_TITLE = /(sales|account (?:executive|manager)|marketing|recruit|talent|\bhr\b|human resources|finance|legal|counsel|designer(?! engineer)|product manager|program manager|project manager|(?<!engineering )\bmanager\b|specialist|data scientist|data analyst|business analyst|analyst|customer|support (?:specialist|executive|associate|engineer)|technical support|services? engineer|solutions? (?:consultant|architect|engineer)|field engineer|developer (?:relations|advocate)|devrel|evangelist|in test\b|sales engineer|pre[- ]?sales|internship program|business (?:systems?|technology)|people systems|\bgtm\b|analytics engineer|layout|analog|vlsi|silicon|\brf\b|data architect|writer|content|operations|ops manager|security engineer|network engineer|hardware|mechanical|electrical|civil|chemical|firmware|embedded|verification engineer|asic|fpga|machine learning|ml engineer|ai researcher|research scientist|data engineer|database administrator|\bdba\b|site reliability|\bsre\b|devops|qa (?:analyst|tester)|manual test|sdet|test engineer|quality engineer|salesforce|sap\b|servicenow|workday|mainframe|director|vice president|\bvp\b|head of)/i;

/** Software-development relevance by title (seniority words are NOT rejected here — eligibility decides). */
export function isSoftwareRole(title = '') {
  if (!SOFTWARE_TITLE.test(title)) return false;
  if (NON_SOFTWARE_TITLE.test(title) && !/(react|node|full[- ]?stack|front[- ]?end|mobile|javascript)/i.test(title)) return false;
  return true;
}
