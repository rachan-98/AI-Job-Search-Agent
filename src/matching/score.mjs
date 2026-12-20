// Deterministic, explainable scoring per profile/matching-rules.json. Not an ATS score, not a hiring probability.
import { LEXICON, JS_STACK_IDS, FOREIGN_IDS } from '../normalization/lexicon.mjs';
import { skillWeight } from './candidate.mjs';
import { isActiveStatus } from '../verification/verify.mjs';
import { strictClassify } from './strict.mjs';

const LEX = new Map(LEXICON.map((l) => [l.id, l]));
const round = (x) => Math.round(x * 10) / 10;

// ---------- title tiers ----------
const T1 = /react[\s-]?native|\bexpo\b|mobile (?:app(?:lication)? )?(?:developer|engineer)|mobile software engineer|\bmern\b|full[\s-]?stack|\bsde[\s-]?(?:i|1)\b|software (?:development )?engineer[\s,-]*(?:i|1)\b|associate software (?:engineer|developer)/i;
const T3 = /\blead\b|founding|\bai\b|\bllm\b|generative|genai|agentic/i;
const T2 = /react|front[\s-]?end|product engineer|software (?:engineer|developer|development engineer)|application developer|javascript|\bnode|web developer|member of technical staff|\bmts\b|\bsde\b|\bswe\b|ui (?:developer|engineer)|\bdeveloper\b|\bengineer\b/i;
const SENIOR = /\b(senior|sr\.?|staff|principal|lead|architect|manager|head|director)\b/i;
const JUNIOR = /\b(junior|jr\.?|associate|entry|graduate|intern|trainee|sde[\s-]?(?:i|1)|engineer[\s-]?(?:i|1))\b/i;

export function titleTier(title = '') {
  if (T1.test(title)) return 'tier_1';
  if (T3.test(title)) return 'tier_3';
  if (T2.test(title)) return 'tier_2';
  return null;
}

function evalGroups(groups, cand) {
  return groups.map((g) => {
    let best = { w: 0, level: 'not_evidenced', basis: '' }; let bestId = g.ids[0];
    for (const id of g.ids) {
      const r = skillWeight(cand, LEX.get(id)?.profile, g.depth);
      if (r.w > best.w) { best = r; bestId = id; }
    }
    return { label: g.labels.join(' / '), matched_as: LEX.get(bestId)?.label, ids: g.ids, depth: g.depth, weight: best.w, level: best.level, basis: best.basis, evidence: g.evidence, evidence_all: g.evidence_all || [g.evidence] };
  });
}

const avg = (a) => (a.length ? a.reduce((s, x) => s + x.weight, 0) / a.length : null);

/**
 * If the years requirement is tied to a domain the internship did not cover, return that domain's label.
 * The internship was MERN web development, so mobile / React Native / native app experience is not covered.
 */
const MOBILE_EXP = /react[\s-]?native|mobile (?:app|application|development|developer)|android|\bios\b|flutter|expo\b/i;
export function internshipDomainMismatch(e, min) {
  const texts = (e.mentions || []).filter((m) => m.min === min).map((m) => m.raw || '');
  if (!texts.length && e.raw_text) texts.push(e.raw_text);
  const t = texts.join(' ');
  if (MOBILE_EXP.test(t)) return /react[\s-]?native/i.test(t) ? 'React Native' : 'mobile app';
  return null;
}

export function scoreJob(job, cand, { review = null, company = null } = {}) {
  const th = cand.skillEval.thresholds;
  const gates = {}; const gateNotes = {};
  const setGate = (k, v, note) => { gates[k] = v; if (note) gateNotes[k] = note; };
  const text = `${job.job_title}\n${job.job_description || ''}`;

  // ---- G-ACTIVE
  const vs = job.verification_status;
  if (['closed', 'expired'].includes(vs)) setGate('G-ACTIVE', 'fail', `Posting ${vs}`);
  else if (isActiveStatus(vs)) setGate('G-ACTIVE', vs === 'verified_active' ? 'pass' : 'flag', vs === 'verified_active' ? null : `Status '${vs}' — application page not yet checked`);
  else setGate('G-ACTIVE', 'flag', `Status '${vs}'`);

  // ---- G-FRAUD
  const confirmed = (job.red_flags || []).filter((f) => f.level === 'confirmed');
  // Intermediary postings are informational once the candidate has confirmed intermediaries are acceptable (Q-022).
  const warnings = (job.red_flags || []).filter((f) => f.level === 'warning' && !(f.id === 'intermediary' && cand.confirmations?.intermediaries_ok));
  setGate('G-FRAUD', confirmed.length ? 'fail' : warnings.length ? 'flag' : 'pass', [...confirmed, ...warnings].map((f) => `${f.level}: ${f.label}`).join('; ') || null);

  // ---- Technical skills (30)
  const req = evalGroups(job.required_skills || [], cand);
  const pref = evalGroups(job.preferred_skills || [], cand);
  let tech = null;
  if (req.length || pref.length) {
    const r = avg(req); const p = avg(pref);
    tech = r == null ? 30 * p : 24 * r + 6 * (p == null ? r : p);
  }

  // ---- G-SKILL (primary stack)
  const reqIds = new Set(req.flatMap((g) => g.ids));
  const titleIds = LEXICON.filter((l) => l.re.test(job.job_title)).map((l) => l.id);
  const jsPresent = [...reqIds, ...titleIds, ...pref.flatMap((g) => g.ids)].some((id) => JS_STACK_IDS.has(id));
  const foreignReq = req.filter((g) => g.ids.every((id) => FOREIGN_IDS.has(id))).map((g) => g.label);
  const foreignTitle = titleIds.filter((id) => FOREIGN_IDS.has(id));
  const nativeTitle = /\b(ios|android)\b/i.test(job.job_title) && !/react[\s-]?native|cross[- ]platform/i.test(job.job_title);
  const mlOnly = reqIds.has('ml') && !jsPresent;
  if ((foreignTitle.length && !titleIds.some((id) => JS_STACK_IDS.has(id))) || nativeTitle || mlOnly) setGate('G-SKILL', 'fail', `Primary stack outside profile (${[...foreignTitle.map((i) => LEX.get(i).label), nativeTitle ? 'native iOS/Android' : null, mlOnly ? 'ML' : null].filter(Boolean).join(', ')})`);
  else if (foreignReq.length && !jsPresent) setGate('G-SKILL', 'fail', `Required stack not in profile: ${foreignReq.join(', ')}`);
  else if (foreignReq.length) setGate('G-SKILL', 'flag', `Mixed stack — also requires: ${foreignReq.join(', ')}`);
  else if (!jsPresent && req.length) setGate('G-SKILL', 'flag', 'No JavaScript/React/Node signal in requirements');
  else setGate('G-SKILL', 'pass');
  const weakMandatory = req.filter((g) => g.weight >= th.partial && g.weight < th.possessed);
  if (gates['G-SKILL'] === 'pass' && weakMandatory.length >= 3) setGate('G-SKILL', 'flag', `Several required skills only at AI-assisted/basic level: ${weakMandatory.map((g) => g.label).join(', ')}`);

  // ---- Experience (20) + G-EXP
  const X = cand.exp; const e = job.experience_requirement || {};
  const prof = X.professional_months / 12; const prac = X.practical_months / 12;
  let expPts = null; let expNote;
  const ftNote = X.professional_type_confirmed_full_time ? '' : ' (employment type not yet confirmed as full-time)';
  if (e.min_years == null) {
    if (e.entry_level || JUNIOR.test(job.job_title)) { expPts = 20; setGate('G-EXP', 'pass'); expNote = 'Entry-level/junior role; no minimum years stated.'; }
    else if (SENIOR.test(job.job_title)) { expPts = null; setGate('G-EXP', 'flag', 'Senior/lead title but no explicit years stated — check responsibilities'); expNote = 'No explicit experience requirement; seniority implied by title only.'; }
    else { expPts = null; setGate('G-EXP', 'pass'); expNote = 'No experience requirement stated (unknown).'; }
  } else {
    const min = e.min_years; const s = e.strictness;
    if (min <= prof) { expPts = 20; setGate('G-EXP', ftNote ? 'flag' : 'pass', ftNote ? `Met by professional tenure${ftNote}` : null); expNote = `Requires ${min}+ yrs; professional experience ≈ ${round(prof)} yrs${ftNote}.`; }
    else if (min <= prac && e.basis === 'full_time' && s === 'strict') {
      expPts = 0; setGate('G-EXP', 'fail', `Requires ${min}+ yrs of FULL-TIME experience (mandatory); internship time cannot be counted (professional ≈ ${round(prof)} yrs)`);
      expNote = `Requires ${min}+ yrs full-time; candidate has ≈ ${round(prof)} yrs professional — internship does not qualify.`;
    } else if (min <= prac && internshipDomainMismatch(e, min)) {
      // The internship (AccioJob, MERN web: React, Node, Express, MongoDB — candidate-profile exp-acciojob) is not mobile/React Native experience.
      const d = internshipDomainMismatch(e, min);
      if (s === 'strict') { expPts = 0; setGate('G-EXP', 'fail', `Requires ${min}+ yrs of ${d} experience (mandatory); the internship was MERN web development, not ${d}, so only ≈ ${round(prof)} yrs full-time counts`); }
      else { expPts = 6; setGate('G-EXP', 'flag', `Requires ${min}+ yrs of ${d} experience (${s}); the internship was MERN web, not ${d} — ≈ ${round(prof)} yrs relevant`); }
      expNote = `Requires ${min}+ yrs of ${d} experience; internship not relevant to that domain.`;
    } else if (min <= prac) {
      expPts = min <= 1 ? (s === 'strict' ? 14 : 16) : (s === 'strict' ? 11 : 13);
      if (e.basis === 'full_time' || e.basis === 'professional') expPts -= 3;
      setGate('G-EXP', 'flag', `Met only when internship is counted (practical ≈ ${round(prac)} yrs incl. internship; professional ≈ ${round(prof)} yrs). The MERN internship is relevant here, but the posting does not say internships count — eligibility unresolved until the employer confirms`);
      expNote = `Requires ${min}+ yrs (${s}); met only including internship — must be disclosed honestly.`;
    } else if (min <= 2) {
      if (s === 'strict') { expPts = 0; setGate('G-EXP', 'fail', `Requires ${min}+ yrs (mandatory); candidate has ≈ ${round(prac)} yrs practical incl. internship`); }
      else { expPts = s === 'unknown' ? 6 : 8; setGate('G-EXP', 'flag', `Requires ${min}+ yrs (${s}); candidate below — stretch`); }
      expNote = `Requires ${min}+ yrs (${s}); candidate ≈ ${round(prof)} yrs professional, ≈ ${round(prac)} yrs incl. internship.`;
    } else {
      if (s === 'strict' || s === 'unknown' || (min >= 4 && s !== 'preferred')) { expPts = 0; setGate('G-EXP', 'fail', `Requires ${min}+ yrs (${s === 'unknown' ? 'not stated as flexible — treated as mandatory' : s === 'flexible' ? 'flexible wording, but far above candidate experience' : 'mandatory'})`); }
      else { expPts = min <= 3 ? 5 : 2; setGate('G-EXP', 'flag', `Requires ${min}+ yrs but marked ${s}`); }
      expNote = `Requires ${min}+ yrs (${s}); candidate ≈ ${round(prac)} yrs incl. internship.`;
    }
  }

  // ---- Education (adjustment) + G-EDU
  const ed = job.education_requirement || {};
  let eduAdj = 0; let eduNote;
  if (!ed.mentioned) { setGate('G-EDU', 'pass'); eduNote = 'No degree requirement stated.'; }
  else if (!ed.requires_cs) { setGate('G-EDU', /master|m\.?\s?tech|mca/i.test(ed.raw_text || '') && !/bachelor|b\.?\s?tech|b\.?e\b|degree/i.test(ed.raw_text || '') ? 'flag' : 'pass'); eduNote = 'Degree mentioned without a CS/IT field restriction — B.Com qualifies as a bachelor\'s degree.'; }
  else if (ed.strictness === 'flexible') { setGate('G-EDU', 'pass'); eduNote = 'CS degree mentioned, but equivalent experience is explicitly accepted.'; }
  else if (ed.strictness === 'preferred') { setGate('G-EDU', 'pass'); eduAdj = -2; eduNote = 'CS degree preferred (not mandatory); candidate holds B.Com.'; }
  else if (ed.strictness === 'strict') { setGate('G-EDU', 'fail', 'CS/engineering degree explicitly mandatory; candidate holds B.Com'); eduNote = 'CS/engineering degree mandatory.'; }
  else { setGate('G-EDU', 'flag', 'CS/related degree listed; strictness unclear (no "or equivalent")'); eduAdj = -3; eduNote = 'CS/related degree listed without "or equivalent" — may be filtered; flag for review.'; }
  if (expPts != null) expPts = Math.max(0, expPts + eduAdj);

  // ---- Salary (10) + G-SAL
  const sal = job.salary || { band: 'unknown' };
  const SAL_PTS = { excellent: 10, target_aligned: 9, acceptable: 6, below_expectation: 0 };
  let salPts = null; let salNote;
  if (sal.band === 'unknown' || sal.provenance === 'estimated_market') { setGate('G-SAL', 'unknown'); salNote = sal.currency && sal.currency !== 'INR' ? `Published in ${sal.currency} (${sal.raw_text}); not converted.` : 'Not disclosed — not penalized.'; }
  else {
    salPts = SAL_PTS[sal.band];
    const contract = ['contract', 'freelance', 'contract_to_hire'].includes(job.employment_type);
    salNote = `${sal.bucket} (${sal.provenance === 'employer_confirmed' ? 'employer-published' : sal.provenance})${contract ? ' — contract pay, not comparable to CTC' : ''}${sal.notes ? `; ${sal.notes}` : ''}`;
    setGate('G-SAL', sal.band === 'below_expectation' ? 'flag' : 'pass', sal.band === 'below_expectation' ? 'Disclosed pay below minimum acceptable CTC' : null);
  }

  // ---- Location (5) + G-LOC
  const lc = job.location_class || {};
  let locPts = null; let locNote;
  if (lc.hyderabad) { locPts = 5; setGate('G-LOC', 'pass'); locNote = 'Hyderabad (primary location).'; }
  else if (lc.remote) {
    if (lc.remote_scope === 'india') { locPts = 5; setGate('G-LOC', 'pass'); locNote = 'Remote, India-eligible.'; }
    else if (lc.remote_scope === 'non_india') { locPts = 0; setGate('G-LOC', 'fail', `Remote restricted outside India (${lc.raw})`); locNote = 'Remote but restricted to non-India regions.'; }
    else { locPts = 4; setGate('G-LOC', 'flag', `Remote (${lc.remote_scope}) — confirm hiring from India`); locNote = `Remote (${lc.remote_scope}); India eligibility to confirm.`; }
  } else if (lc.india) {
    const reloc = /relocation (?:assistance|support|package|bonus)/i.test(job.job_description || '');
    locPts = reloc ? 4 : 3; setGate('G-LOC', 'pass'); locNote = `${(lc.cities || []).join(', ') || 'India'} — relocation required${reloc ? ' (relocation support mentioned)' : ''}.`;
  } else if (lc.non_india_only) { locPts = 0; setGate('G-LOC', 'fail', `Location outside India (${lc.raw})`); locNote = 'Outside India.'; }
  else { setGate('G-LOC', 'flag', 'Location unclear'); locNote = 'Location not stated.'; }

  // ---- G-TYPE: internships are below the candidate's level and usually pay a stipend below the minimum CTC (preferences.json)
  if (job.employment_type === 'internship') setGate('G-TYPE', 'flag', 'Internship — below current professional level; stipend unknown or likely below the 6 LPA minimum');

  // ---- Parser correction: a written review may downgrade ONE parser 'fail' to 'flag' (never to 'pass'), e.g. a preferred line misread as mandatory.
  if (review?.downgrade_gate && gates[review.downgrade_gate] === 'fail' && review.eligibility_reason) setGate(review.downgrade_gate, 'flag', `Parser fail downgraded to flag after review: ${review.eligibility_reason}`);

  // ---- G-REVIEW: Claude's semantic judgment on ambiguous eligibility (recorded with a reason in data/jobs/reviews.json)
  if (review?.eligibility === 'ineligible') setGate('G-REVIEW', 'fail', `Review: ${review.eligibility_reason || 'mandatory requirement not met'}`);
  else if (review?.eligibility === 'flag') setGate('G-REVIEW', 'flag', `Review: ${review.eligibility_reason || 'needs manual check'}`);

  // ---- Open candidate questions that affect this job (never inferred)
  const depends = [];
  if (cand.confirmations?.full_time == null && (/employment type not yet confirmed/.test(gateNotes['G-EXP'] || '') || (e.basis === 'full_time' && gates['G-EXP'] !== 'fail'))) depends.push('Q-003 full-time status');
  // A sentence that mentions TypeScript AND shipping/production, in the requirements (not responsibilities or nice-to-haves).
  const tsProd = req.some((g) => g.ids.includes('typescript') && (g.evidence_all || [g.evidence]).some((e) => /typescript/i.test(e || '') && /production|shipped|\bship\b/i.test(e || '') && !/nice to have|bonus|a plus|preferred/i.test(e || '')));
  const tsProdRequired = tsProd || /TypeScript shipped to production|React \+ TypeScript/i.test(review?.eligibility_reason || '');
  if (tsProdRequired && cand.confirmations?.typescript_production === false) setGate('G-CONFIRM', 'fail', 'Requires TypeScript shipped to production — candidate confirmed they have not (Q-023); TypeScript is AI-assisted only');
  else if (tsProdRequired && cand.confirmations?.typescript_production == null) depends.push('Q-023 TypeScript shipped to production');
  if (cand.confirmations?.intermediaries_ok == null && ((job.company_flags || []).includes('intermediary') || /staffing|intermediary/i.test(review?.eligibility_reason || ''))) depends.push('Q-022 staffing providers / intermediaries');
  if (lc.remote && lc.remote_scope !== 'india') depends.push('Q-006 work authorization / remote eligibility');
  if (cand.exp.leadership_months == null && (/\blead\b|manager|\bhead\b/i.test(job.job_title) || reqIds.has('leadership'))) depends.push('Q-001/Q-002 previous designation & Team Lead promotion date');

  // ---- Role compatibility (10)
  const tier = titleTier(job.job_title);
  let rolePts = { tier_1: 10, tier_2: 7, tier_3: 5 }[tier] ?? (jsPresent ? 6 : 0);
  if (tier && gates['G-SKILL'] === 'flag' && /Mixed|No JavaScript/.test(gateNotes['G-SKILL'] || '')) rolePts = Math.max(3, rolePts - 3);

  // ---- Project relevance (20)
  const ids = new Set([...reqIds, ...pref.flatMap((g) => g.ids), ...titleIds]);
  const t = text.toLowerCase();
  const domainHR = /\b(hrms|hris|human resources?|payroll|attendance|employee (?:management|experience)|workforce|hr[- ]tech|people (?:platform|ops))\b/.test(t);
  const domainField = /(on[- ]demand|field (?:service|workforce)|roadside|mechanic|technician|service providers?|gig workers?|dispatch|bookings?|logistics|delivery partners?|mobility|automotive|vehicles?)/.test(t);
  let projPts = 0; const projEvidence = [];
  const mobile = ids.has('react_native') || ids.has('expo');
  const fe = ids.has('react') || ids.has('nextjs') || ids.has('mern');
  const be = ids.has('node') || ids.has('express') || ids.has('mern');
  if (mobile) { projPts = domainField || domainHR ? 20 : 16; projEvidence.push('proj-mechanic-app (36-screen React Native app, personally implemented)', 'proj-hrms (React Native employee app)'); }
  else if (fe && be) { projPts = domainHR || domainField ? 20 : 16; projEvidence.push('proj-hrms (React portal + Node/Express backend, core modules personally implemented)'); }
  else if (fe) { projPts = domainHR || domainField ? 18 : 16; projEvidence.push('proj-hrms (React admin/HR portal)', 'proj-website (React migration, resume-reported 2s → 0.6s)'); }
  else if (be) { projPts = 11; projEvidence.push('proj-hrms (Node/Express backend)'); }
  else if ([...ids].some((id) => JS_STACK_IDS.has(id))) { projPts = 6; projEvidence.push('JavaScript project work'); }
  if (domainField && !mobile && projPts) projEvidence.push('proj-mechgo (domain: on-demand roadside assistance, led)');
  if (ids.has('llm')) projEvidence.push('proj-aurora (OpenAI-based AI coach, personal project)');
  if (ids.has('leadership') || /lead/i.test(job.job_title)) projEvidence.push('proj-mechgo (led 11-member team; delivered ahead of schedule — resume-reported)');
  let projSource = 'deterministic_heuristic';
  if (review?.project_points != null) { projPts = review.project_points; projSource = 'claude_review'; }

  // ---- Career growth (5)
  const pos = /mentor(?:ship|ing)|learning (?:budget|opportunit)|career (?:growth|development|path)|ownership|own (?:features|the|end[- ]to[- ]end)|greenfield|0[- ]to[- ]1|zero to one|from scratch|fast[- ]growing|well[- ]funded|series [a-e]\b/i.test(job.job_description || '');
  const neg = /maintenance (?:only|role)|legacy (?:system|code)|support role|\bservice bond\b/i.test(job.job_description || '');
  const typeBase = { global_product: 3, mnc: 3, funded_startup: 3, product: 3, non_profit: 2, staffing: 1 }[job.company_type || company?.type];
  let growthPts = typeBase == null && !pos ? null : Math.min(5, (typeBase ?? 2) + (pos ? 2 : 0));
  if (neg) growthPts = Math.min(growthPts ?? 1, 1);

  // ---- Combine
  const comps = {
    technical_skill_alignment: { points: tech == null ? null : round(tech), max: 30 },
    experience_and_eligibility: { points: expPts, max: 20 },
    relevant_project_experience: { points: projPts, max: 20, source: projSource },
    role_and_responsibility_compatibility: { points: rolePts, max: 10 },
    salary_compatibility: { points: salPts, max: 10 },
    location_and_work_mode: { points: locPts, max: 5 },
    career_growth_potential: { points: growthPts, max: 5 },
  };
  const scored = Object.values(comps).filter((c) => c.points != null);
  const completeness = scored.reduce((s, c) => s + c.max, 0);
  const rawPoints = scored.reduce((s, c) => s + c.points, 0);
  // fit_on_known_data: normalized over known components only (inflates when data is sparse) — reported for transparency.
  const fitOnKnown = completeness ? Math.round((100 * rawPoints) / completeness) : null;
  // score (ranking/category): unknown components filled with a NEUTRAL prior instead of being dropped → sparse postings are not inflated.
  const NEUTRAL = cand.rules.unknown_component_prior ?? 0.6;
  const score = completeness ? Math.round(rawPoints + NEUTRAL * (100 - completeness)) : null;

  const descLen = (job.job_description || '').length;
  const confidence = completeness >= 85 && vs === 'verified_active' && descLen >= 1500 && (e.min_years != null || e.entry_level) ? 'high'
    : completeness >= 65 && descLen >= 600 && isActiveStatus(vs) ? 'medium' : 'low';

  // ---- Category & decision
  const failed = Object.entries(gates).filter(([, v]) => v === 'fail').map(([k]) => k);
  const flagged = Object.entries(gates).filter(([, v]) => v === 'flag').map(([k]) => k);
  const band = score == null ? 'low_priority' : score >= 90 ? 'exceptional' : score >= 80 ? 'strong' : score >= 70 ? 'good' : score >= 60 ? 'manual_review' : 'low_priority';
  let category = band;
  const capNotes = [];
  if (category === 'exceptional' && !(completeness >= 85 && confidence === 'high')) { category = 'strong'; capNotes.push(`Capped at Strong: exceptional requires ≥85% data completeness and high confidence (completeness ${completeness}%, confidence ${confidence}).`); }
  if (fitOnKnown != null && score != null && fitOnKnown - score >= 8) capNotes.push(`Fit on known data is ${fitOnKnown}, but only ${completeness}% of scoring data is known; the ranking score ${score} treats unknown fields as neutral.`);
  if (confidence === 'low' && ['exceptional', 'strong', 'good'].includes(category)) { capNotes.push(`Low confidence — moved to manual review (score ${score}).`); category = 'manual_review'; }
  if (gates['G-TYPE'] === 'flag' && !['ineligible', 'closed'].includes(category)) { capNotes.push('Internship: listed separately and never a primary target (preferences).'); category = 'internship'; }
  if (review?.manual_verification && !['ineligible', 'closed'].includes(category)) { capNotes.push(`Needs manual verification: ${review.manual_verification}`); category = 'verification_pending'; }
  if (['unverified', 'inaccessible'].includes(vs)) category = 'verification_pending';
  if (failed.length) category = gates['G-ACTIVE'] === 'fail' ? 'closed' : 'ineligible';

  let decision;
  if (category === 'closed') decision = 'do_not_apply';
  else if (category === 'ineligible') decision = 'do_not_apply';
  else if (category === 'verification_pending') decision = 'verify_first';
  else if (category === 'internship') decision = 'internship_only_if_approved';
  else if (gates['G-SAL'] === 'flag') decision = 'skip_unless_user_approves';
  else if (score >= 80 && confidence !== 'low') decision = flagged.filter((g) => g !== 'G-ACTIVE').length ? 'review_then_apply' : 'recommend_apply';
  else if (score >= 70) decision = 'consider';
  else if (score >= 60) decision = 'manual_review';
  else decision = 'low_priority';

  // ---- High-value stretch
  const salHigh = sal.band === 'excellent' && sal.provenance === 'employer_confirmed';
  const companyHigh = ['global_product', 'mnc'].includes(job.company_type) || (job.company_type === 'funded_startup' && (score ?? 0) >= 60);
  const hardFail = failed.some((g) => ['G-FRAUD', 'G-LOC', 'G-SKILL', 'G-ACTIVE', 'G-EDU', 'G-REVIEW'].includes(g));
  const expFailOnlyMildly = gates['G-EXP'] !== 'fail';
  const hasGaps = flagged.length > 0 || req.some((g) => g.weight < th.possessed) || (score ?? 0) < 80;
  const high_value_stretch = !hardFail && expFailOnlyMildly && (salHigh || companyHigh) && (score ?? 0) >= 55 && hasGaps ? {
    basis: salHigh ? `Employer-published pay ${sal.bucket}` : `${job.company_type === 'funded_startup' ? 'Funded product startup' : 'Established global product company'} (career value). Compensation NOT disclosed — not labelled as high pay.`,
    gaps: [...flagged.map((g) => gateNotes[g] || g), ...req.filter((g) => g.weight < th.possessed).map((g) => `${g.label}: ${g.level}`)].slice(0, 6),
  } : null;

  // ---- Explanation
  const tag = (g) => `${g.matched_as}${g.level === 'ai_assisted' ? ' (AI-assisted)' : g.level === 'basic_knowledge' ? ' (basic)' : g.level === 'unverified' ? ' (unverified)' : ''}`;
  const possessedReq = req.filter((g) => g.weight >= th.possessed);
  const partialReq = req.filter((g) => g.weight >= th.partial && g.weight < th.possessed);
  const missingReq = req.filter((g) => g.weight < th.partial);
  const possessedPref = pref.filter((g) => g.weight >= th.possessed);
  const missingPref = pref.filter((g) => g.weight < th.partial);
  const why = [];
  if (possessedReq.length) why.push(`Meets ${possessedReq.length}/${req.length} detected requirements (${[...new Set(possessedReq.slice(0, 6).map(tag))].join(', ')}).`);
  if (projEvidence.length) why.push(`Project evidence: ${projEvidence[0]}.`);
  if (lc.hyderabad) why.push('Located in Hyderabad.'); else if (lc.remote_scope === 'india') why.push('Remote role open to India.');
  if (e.entry_level || JUNIOR.test(job.job_title)) why.push('Entry/junior level matches current experience band.');

  const result = {
    overall_match_score: score,
    fit_on_known_data: fitOnKnown,
    raw_points: Math.round(rawPoints * 10) / 10,
    classification: { exceptional: 'Exceptional match', strong: 'Strong match', good: 'Good opportunity', manual_review: 'Requires manual review', low_priority: 'Low priority' }[band],
    category,
    category_notes: capNotes,
    score_breakdown: comps,
    information_completeness: completeness,
    confidence_level: confidence,
    gate_results: gates,
    gate_notes: gateNotes,
    title_tier: tier,
    seniority_title: SENIOR.test(job.job_title),
    matching_skills: [...new Set(possessedReq.map(tag))],
    partially_matching_skills: partialReq.map((g) => `${g.matched_as} (${g.level}, weight ${g.weight})`),
    missing_required_skills: missingReq.map((g) => g.label),
    preferred_skills_possessed: [...new Set(possessedPref.map(tag))],
    missing_preferred_skills: missingPref.map((g) => g.label),
    skill_details: { required: req, preferred: pref },
    relevant_project_evidence: projEvidence,
    experience_eligibility: expNote,
    education_eligibility: eduNote,
    equivalent_experience_accepted: ed.strictness === 'flexible' || e.strictness === 'flexible' ? 'Yes (stated in posting)' : 'Not stated',
    salary_alignment: salNote,
    location_alignment: locNote,
    career_growth_assessment: growthPts == null ? 'Insufficient information' : `${growthPts}/5${pos ? ' (growth/ownership signals in posting)' : ''}${neg ? ' (negative signals)' : ''}`,
    why_suitable: why,
    high_value_stretch,
    depends_on_open_questions: depends,
    recommended_decision: decision,
    decision_reason: failed.length ? `Failed: ${failed.map((g) => gateNotes[g] || g).join('; ')}` : flagged.length ? `Review: ${flagged.map((g) => gateNotes[g] || g).join('; ')}` : `Score ${score}, ${confidence} confidence`,
    review_notes: review?.notes || null,
    scored_at: new Date().toISOString(),
    rules_version: cand.rules.schema_version,
  };
  // Strict Profile Matching Mode (deterministic layer; mandatory gates take precedence over the score).
  result.strict = strictClassify(job, result);
  return result;
}
