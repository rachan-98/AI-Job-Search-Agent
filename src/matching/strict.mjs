// Strict Profile Matching Mode: deterministic, explainable classification layered ON TOP of the existing scoring/gates.
// Mandatory eligibility always wins over the numeric score. No LLM, no network. Never changes job/application records.
// Classes: strong | stretch | insufficient | reject
import { LEXICON, JS_STACK_IDS } from '../normalization/lexicon.mjs';

export const STRICT_VERSION = '1.0';
const CANDIDATE_GRAD_YEAR = 2024; // B.Com, Osmania University

const PRIMARY_IDS = new Set(['javascript', 'react', 'react_native', 'expo', 'node', 'express', 'mongodb', 'rest', 'redux', 'auth', 'git', 'mern']);
const CORE_IDS = new Set(['javascript', 'react', 'react_native', 'expo', 'node', 'express', 'mern']);
const AI_IDS = new Set(['llm', 'ai_coding', 'mcp']);
const AI_RE = /claude code|chatgpt|\bcursor\b|copilot|\bmcp\b|coding agents?|ai[- ](?:native|assisted|first)|agentic|llm|openai|anthropic|ai api/i;

// Technologies the candidate does NOT have (primary-stack level). Used only to detect MANDATORY requirements.
const UNSUPPORTED = [
  ['Java/Spring Boot', /\bjava\b(?!\s*script)|\bspring(?:\s*boot)?\b|\bhibernate\b|\bj2ee\b/i],
  ['Angular', /\bangular(?:js)?\b/i],
  ['C#/.NET', /\bc#|\.net\b|\bdotnet\b|\basp\.net\b/i],
  ['Python/FastAPI/Django', /\bpython\b|\bfastapi\b|\bdjango\b|\bflask\b/i],
  ['PHP/Laravel', /\bphp\b|\blaravel\b/i],
  ['Kubernetes', /\bkubernetes\b|\bk8s\b/i],
  ['Terraform', /\bterraform\b/i],
  ['Advanced ML engineering', /machine learning engineer|\bml engineer|deep learning|model training|\bpytorch\b|\btensorflow\b|\bmlops\b|computer vision|\bnlp engineer/i],
  ['Native Android/iOS (Kotlin/Swift)', /\bkotlin\b|\bswift(?:ui)?\b|objective[- ]c/i],
  ['Go/Rust/Ruby/Scala', /\bgolang\b|\bruby on rails\b|\brust\b|\bscala\b/i],
];
const WRONG_TITLE = /\b(devops|site reliability|\bsre\b|data scientist|data engineer|machine learning|\bml\b|ml engineer|cloud engineer|platform engineer|qa engineer|sdet|test engineer|security engineer|network engineer|embedded|firmware|sap\b|salesforce|data analyst)\b/i;
const SENIOR_TITLE = /\b(senior|sr\.?|staff|principal|architect|manager|head of|director|vp)\b/i;
const JUNIOR_TITLE = /\b(junior|jr\.?|associate|entry|graduate|fresher|trainee|sde[\s-]?(?:i|1)|engineer[\s-]?(?:i|1)|software engineer i\b)\b/i;

const SECTION_OPT = /^\s*(?:[-*•#]*\s*)?(?:nice[- ]to[- ]have|good[- ]to[- ]have|preferred|bonus|optional|plus|desirable|added advantage|advantage)\b/i;
const SECTION_REQ = /^\s*(?:[-*•#]*\s*)?(?:requirements?|must[- ]have|mandatory|qualifications?|what (?:you(?:'|’)ll|you will|we(?:'|’)re looking for)|required|skills? required|key skills|eligibility|who you are)\b/i;
const NON_MANDATORY = /\b(optional|preferred|nice to have|good to have|bonus|a plus|is a plus|plus point|desirable|added advantage|an advantage|familiar(?:ity)?|exposure|awareness|stack[- ]agnostic|technology[- ]agnostic|language[- ]agnostic|such as|e\.g\.?|for example|including|includes?|currently use|our stack|wider|some of|any of|one of|willing to learn|ability to learn|or similar|or equivalent|like)\b/i;
const MANDATORY_MARK = /\b(must|mandatory|required|requires?|proficien\w+|strong|expert\w*|hands[- ]on|solid|deep|extensive|minimum|at least|\d+\+?\s*(?:years?|yrs?))\b/i;

const lexMatch = (text) => LEXICON.filter((l) => l.re.test(text)).map((l) => l.id);

/** Lines of the description, each tagged with the section type in force ('req' | 'opt' | null). */
function taggedLines(text) {
  let section = null; const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue;
    const isHeading = line.length < 80 && /[:：]?\s*$/.test(line) && !/^[-*•]/.test(line) && !/[.;]$/.test(line);
    if (isHeading && SECTION_OPT.test(line)) { section = 'opt'; continue; }
    if (isHeading && SECTION_REQ.test(line)) { section = 'req'; continue; }
    if (isHeading && /^(responsibilities|about|what you|benefits|perks|why|how to apply|application)/i.test(line)) { section = null; continue; }
    out.push({ line, section });
  }
  return out;
}

/** Which unsupported technologies are explicitly MANDATORY (not optional, preferred, wider-stack or an alternative to a supported tech)? */
export function mandatoryUnsupported(title, description) {
  const found = new Map();
  for (const [label, re] of UNSUPPORTED) {
    // Title names the primary stack (e.g. "Java Developer") unless a supported JS technology is in the title as well.
    if (re.test(title || '') && !lexMatch(title).some((id) => JS_STACK_IDS.has(id))) found.set(label, `in the job title`);
  }
  for (const { line, section } of taggedLines(description)) {
    for (const [label, re] of UNSUPPORTED) {
      if (found.has(label) || !re.test(line)) continue;
      if (section === 'opt' || NON_MANDATORY.test(line)) continue;
      const jsInLine = lexMatch(line).some((id) => JS_STACK_IDS.has(id));
      if (jsInLine && /\b(or|\/|either|alternatively|and\/or)\b/i.test(line)) continue; // alternative to a supported technology
      if (section === 'req' || MANDATORY_MARK.test(line)) found.set(label, line.slice(0, 140));
    }
  }
  return [...found].map(([label, evidence]) => ({ label, evidence }));
}

/** Graduation-year restriction that excludes 2024. */
export function graduationRestriction(text) {
  const s = String(text || '');
  const ctx = /(?:batch|pass[- ]?outs?|graduat\w*|class of|freshers?|passed out)/i;
  const years = [];
  for (const m of s.matchAll(/[^\n.]{0,80}\b(20[12]\d)\b(?:\s*(?:,|&|and|or|\/|-|–|to)\s*(20[12]\d)\b)*[^\n.]{0,60}/g)) {
    const seg = m[0];
    if (!ctx.test(seg)) continue;
    const ys = [...seg.matchAll(/\b(20[12]\d)\b/g)].map((x) => Number(x[1]));
    if (!ys.length) continue;
    const orEarlier = /(or|and) (earlier|before|prior)|and below|or below|before \d{4}|up to \d{4}/i.test(seg);
    const orLater = /(or|and) (later|after|above)|onwards|and above/i.test(seg);
    const lo = Math.min(...ys), hi = Math.max(...ys);
    const includes = ys.includes(CANDIDATE_GRAD_YEAR) || (lo <= CANDIDATE_GRAD_YEAR && hi >= CANDIDATE_GRAD_YEAR && /(-|–|to)/.test(seg)) || (orEarlier && hi >= CANDIDATE_GRAD_YEAR) || (orLater && lo <= CANDIDATE_GRAD_YEAR);
    years.push({ seg: seg.trim().slice(0, 120), ys, includes });
  }
  if (!years.length) return null;
  if (years.some((y) => y.includes)) return null;
  return years[0];
}

/** Mandatory technical degree without any equivalency provision. */
export function technicalDegreeOnly(text) {
  const s = String(text || '');
  const equiv = /(or equivalent|equivalent (?:practical |work )?experience|or relevant experience|or related experience|any (?:bachelor|graduate|degree|discipline|stream)|degree not (?:required|mandatory)|no degree|without a degree|degree is not)/i;
  if (equiv.test(s)) return null;
  const tech = /\b(b\.?\s?tech|b\.?\s?e\b\.?|m\.?\s?tech|bca|mca|bachelor'?s? (?:degree )?(?:in|of) (?:computer|engineering|it\b|information)|computer science (?:degree|engineering)|engineering degree|cs\/it)/i;
  const strong = /(only|mandatory|must|required|compulsory|strictly)/i;
  for (const raw of s.split(/\r?\n|(?<=[.;])\s+/)) {
    if (tech.test(raw) && strong.test(raw) && !/\b(preferred|optional|nice to have|plus)\b/i.test(raw)) return raw.trim().slice(0, 140);
  }
  return null;
}

const daysSince = (iso, now) => (iso ? Math.max(0, Math.round((now - Date.parse(iso)) / 86400000)) : null);

/**
 * job: normalized + scored job (job.match present). Returns the strict classification; pure function of the job record.
 * Order: hard evidence-based rejects → insufficient information → relevance → unresolved flags (stretch) → strong.
 */
export function strictClassify(job, match = job.match, { now = new Date() } = {}) {
  const title = job.job_title || ''; const desc = job.job_description || '';
  const text = `${title}\n${desc}`;
  const gates = match?.gate_results || {}; const notes = match?.gate_notes || {};
  const reject = []; const flags = []; const info = [];

  // --- Mandatory eligibility (evidence-based). A high numeric score never overrides these.
  const unsupported = mandatoryUnsupported(title, desc);
  for (const u of unsupported) reject.push({ gate: 'SKILL', reason: `Mandatory unsupported technology: ${u.label} (${u.evidence})` });
  if (WRONG_TITLE.test(title) && !lexMatch(title).some((id) => JS_STACK_IDS.has(id))) reject.push({ gate: 'SKILL', reason: `Role outside primary stack (${title})` });
  if (SENIOR_TITLE.test(title) && !JUNIOR_TITLE.test(title)) reject.push({ gate: 'EXP', reason: `Senior-level title (${title})` });
  if (gates['G-EXP'] === 'fail') reject.push({ gate: 'EXP', reason: notes['G-EXP'] || 'Mandatory experience minimum exceeds actual experience' });
  if (gates['G-EDU'] === 'fail') reject.push({ gate: 'EDU', reason: notes['G-EDU'] || 'Mandatory technical degree' });
  const deg = technicalDegreeOnly(text);
  if (deg && gates['G-EDU'] !== 'fail') reject.push({ gate: 'EDU', reason: `Technical degree mandatory without equivalency (${deg})` });
  const grad = graduationRestriction(text);
  if (grad) reject.push({ gate: 'EDU', reason: `Graduation-year restriction excludes ${CANDIDATE_GRAD_YEAR} (${grad.seg})` });
  for (const g of ['G-LOC', 'G-FRAUD']) if (gates[g] === 'fail') reject.push({ gate: g.slice(2), reason: notes[g] || `${g} failed` });
  if (['closed', 'expired'].includes(job.verification_status) || gates['G-ACTIVE'] === 'fail') reject.push({ gate: 'ACTIVE', reason: notes['G-ACTIVE'] || 'Posting closed' });
  if (gates['G-SKILL'] === 'fail' && !unsupported.length) reject.push({ gate: 'SKILL', reason: notes['G-SKILL'] || 'Primary stack outside profile' });

  // --- Signals
  const ids = new Set([...lexMatch(text), ...(match?.skill_details?.required || []).flatMap((g) => g.ids), ...(match?.skill_details?.preferred || []).flatMap((g) => g.ids)]);
  const primaryHits = [...ids].filter((i) => PRIMARY_IDS.has(i));
  const jsSignal = [...ids].some((i) => JS_STACK_IDS.has(i));
  const aiNative = [...ids].some((i) => AI_IDS.has(i)) || AI_RE.test(text);
  const descLen = desc.replace(/\s+/g, ' ').trim().length;
  const e = job.experience_requirement || {};
  const hasExp = e.min_years != null || e.entry_level || JUNIOR_TITLE.test(title);
  const incomplete = descLen < 350 || (!(match?.skill_details?.required || []).length && !jsSignal);

  let cls; const reasons = [];
  if (reject.length) { cls = 'reject'; reasons.push(...reject.map((r) => r.reason)); }
  else if (incomplete) { cls = 'insufficient'; reasons.push(descLen < 350 ? 'Job description missing or too short to verify mandatory requirements' : 'No requirements could be extracted'); }
  else if (!jsSignal) { cls = 'reject'; reject.push({ gate: 'SKILL', reason: 'No primary technical match (no JavaScript/React/Node/React Native signal)' }); reasons.push(reject[0].reason); }
  else {
    // Unresolved or genuinely flexible requirements → Selective Stretch
    if (gates['G-EXP'] === 'flag') flags.push(notes['G-EXP'] || 'Experience requirement unresolved (internship eligibility)');
    if (gates['G-EDU'] === 'flag') flags.push(notes['G-EDU'] || 'Degree requirement unclear');
    if (gates['G-LOC'] === 'flag') flags.push(notes['G-LOC'] || 'Location needs checking');
    if (gates['G-FRAUD'] === 'flag') flags.push(notes['G-FRAUD'] || 'Posting warnings');
    if (gates['G-TYPE'] === 'flag') flags.push(notes['G-TYPE'] || 'Internship-type role');
    if (gates['G-SAL'] === 'flag') flags.push(notes['G-SAL'] || 'Published pay below target');
    if (gates['G-SKILL'] === 'flag' && /Several required skills only at AI-assisted\/basic level/.test(notes['G-SKILL'] || '')) flags.push(notes['G-SKILL']);
    if (!primaryHits.some((i) => CORE_IDS.has(i))) flags.push('Weak primary technical match (no JavaScript/React/Node/React Native/Expo in requirements)');
    if (!hasExp) info.push('No experience requirement stated');
    if (flags.length) { cls = 'stretch'; reasons.push(...flags); }
    else { cls = 'strong'; reasons.push(`Primary stack matched (${primaryHits.slice(0, 6).join(', ')}); no mandatory gate failed or unresolved`); }
  }

  // --- Ranking helpers
  const age = daysSince(job.posted_date || job.discovery_date, now);
  const fresh = age == null ? 0 : age <= 3 ? 10 : age <= 7 ? 7 : age <= 14 ? 4 : age <= 30 ? 1 : 0;
  const expBand = e.min_years == null ? (e.entry_level || JUNIOR_TITLE.test(title) ? 5 : 0) : e.min_years <= 2 ? 5 : e.min_years <= 3 ? 2 : -3;
  const rank = Math.round(((match?.overall_match_score ?? 0) + Math.min(primaryHits.length, 6) * 1.5 + (aiNative ? 5 : 0) + fresh + expBand) * 10) / 10;

  const internshipAmbiguous = flags.some((f) => /internship/i.test(f));
  const gaps = [...new Set([...(match?.missing_required_skills || []), ...unsupported.map((u) => u.label)])];
  return {
    version: STRICT_VERSION, class: cls,
    label: { strong: 'Strong Match', stretch: 'Selective Stretch', insufficient: 'Insufficient Information', reject: 'Reject' }[cls],
    reasons, rejection_reasons: cls === 'reject' ? reasons : [], flags, info,
    primary_hits: primaryHits, ai_native: aiNative, skill_gaps: gaps,
    internship_ambiguous: internshipAmbiguous, mandatory_unsupported: unsupported.map((u) => u.label),
    freshness_days: age, rank_score: rank,
  };
}

const PRIOR_APPLIED = new Set(['application_submitted', 'recruiter_contacted', 'follow_up_pending', 'recruiter_responded', 'assessment_scheduled', 'interview_scheduled', 'interview_completed', 'offer_received', 'negotiation', 'offer_accepted', 'offer_declined', 'rejected', 'withdrawn']);

/**
 * Daily strict shortlist from stored jobs: Strong first, then the most promising Selective Stretches.
 * Rejected, duplicate and previously-applied vacancies are excluded. A rejected job re-appears automatically only when
 * a re-import/re-match changes its classification (requirements materially changed).
 */
export function strictShortlist(jobs, apps = {}, { top = 15, stretchMax = 5, now = new Date() } = {}) {
  const applied = new Set(Object.values(apps.applications || apps).filter((a) => PRIOR_APPLIED.has(a.status)).map((a) => a.job_id));
  const rows = []; const counts = { strong: 0, stretch: 0, insufficient: 0, reject: 0, excluded_applied: 0 };
  for (const j of Object.values(jobs)) {
    if (j.duplicate_of) continue;
    const s = j.match?.strict || (j.match ? strictClassify(j, j.match, { now }) : null);
    if (!s) continue;
    if (applied.has(j.job_id)) { counts.excluded_applied++; continue; }
    counts[s.class]++;
    if (s.class === 'strong' || s.class === 'stretch') rows.push({ job: j, strict: s });
  }
  const order = { strong: 0, stretch: 1 };
  rows.sort((a, b) => order[a.strict.class] - order[b.strict.class] || b.strict.rank_score - a.strict.rank_score);
  const strong = rows.filter((r) => r.strict.class === 'strong').slice(0, top);
  const stretch = rows.filter((r) => r.strict.class === 'stretch' && (r.job.match?.overall_match_score ?? 0) >= 60).slice(0, stretchMax);
  return { strong, stretch, counts };
}

export function shortlistLines({ strong, stretch, counts }) {
  const fmt = (r) => {
    const j = r.job; const s = r.strict;
    const sal = j.salary?.raw_text ? j.salary.raw_text : 'not disclosed';
    const L = [`- **${j.company_name} — ${j.job_title}** (${j.location?.join?.(', ') || 'location n/a'}; rank ${s.rank_score}, score ${j.match?.overall_match_score ?? 'n/a'})`,
      `  - Apply: ${j.direct_application_url || j.source_url} · Salary: ${sal} · Verification: ${j.verification_status}${s.freshness_days != null ? ` · ${s.freshness_days} d old` : ''}`,
      `  - Mandatory/primary match: ${s.primary_hits.join(', ') || 'n/a'}${s.ai_native ? ' · AI-native role' : ''}`,
      `  - Skill gaps: ${s.skill_gaps.length ? s.skill_gaps.join(', ') : 'none detected'}`];
    if (s.class === 'stretch') L.push(`  - Why stretch: ${s.flags.join('; ')}`);
    return L.join('\n');
  };
  return [`Strict Profile Matching: ${counts.strong} strong · ${counts.stretch} stretch · ${counts.insufficient} need full description · ${counts.reject} rejected (not shown)`, '',
    '### Strong Matches', ...(strong.length ? strong.map(fmt) : ['- None today.']), '',
    '### Most promising Selective Stretches', ...(stretch.length ? stretch.map(fmt) : ['- None today.'])];
}
