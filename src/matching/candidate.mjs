// Candidate model built from profile files. Experience is computed at run time; overlaps are never double-counted.
const MONTH_MS = 30.4375 * 24 * 3600 * 1000;

const parseYm = (v) => {
  if (!v) return null;
  const m = String(v).match(/^(\d{4})-(\d{2})/);
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)) : null;
};

/** Merge intervals [start,end) and return total months (no double counting). */
export function unionMonths(intervals) {
  const iv = intervals.filter((x) => x.start && x.end && x.end > x.start).sort((a, b) => a.start - b.start);
  let total = 0; let cur = null;
  for (const x of iv) {
    if (!cur) { cur = { ...x }; continue; }
    if (x.start <= cur.end) cur.end = new Date(Math.max(cur.end, x.end));
    else { total += cur.end - cur.start; cur = { ...x }; }
  }
  if (cur) total += cur.end - cur.start;
  return Math.floor((total / MONTH_MS) * 10) / 10;
}

/**
 * Month-precision dates: start = 1st of start month; a past end month counts up to the 1st of that month
 * (conservative — never inflates tenure). Current roles run to `now`.
 */
export function computeExperience(candidate, now = new Date()) {
  const toIv = (e) => ({ start: parseYm(e.start_date?.value), end: e.end_date?.is_current ? now : parseYm(e.end_date?.value) });
  const exps = candidate.experience || [];
  const prof = exps.filter((e) => e.category === 'professional_employment').map(toIv);
  const intern = exps.filter((e) => e.category === 'internship').map(toIv);
  const professional_months = unionMonths(prof);
  const internship_months = unionMonths(intern);
  const practical_months = unionMonths([...prof, ...intern]);
  const overlap_months = Math.max(0, Math.round((professional_months + internship_months - practical_months) * 10) / 10);
  const confirmedFT = exps.filter((e) => e.category === 'professional_employment').every((e) => e.employment_type?.value === 'full_time');
  const leadRole = exps.flatMap((e) => e.roles || []).find((r) => /lead/i.test(r.designation?.value || ''));
  const leadStart = parseYm(leadRole?.start_date?.value);
  return {
    as_of: now.toISOString().slice(0, 10),
    professional_months,
    professional_type_confirmed_full_time: confirmedFT,
    verified_full_time_months: confirmedFT ? professional_months : 0,
    internship_months,
    overlap_months,
    overlap_confirmed: exps.find((e) => e.category === 'internship')?.overlap_with_current_employment?.value ?? null,
    practical_months,
    leadership_months: leadStart ? unionMonths([{ start: leadStart, end: now }]) : null,
    leadership_upper_bound_months: professional_months,
  };
}

export const DEFAULT_SKILL_EVAL = {
  level_base: { strong_practical: 0.95, production_experience: 0.8, practical_working: 0.7, ai_assisted: 0.55, basic_knowledge: 0.35, unverified: 0.15, not_evidenced: 0 },
  modifiers: { production_use: 0.05, project_evidence: 0.03, ai_assisted_understands_and_debugs: 0.1 },
  depth_multiplier: {
    advanced: { strong_practical: 1, production_experience: 0.9, practical_working: 0.85, ai_assisted: 0.75, basic_knowledge: 0.6, unverified: 0.5 },
    working: {},
    basic: { strong_practical: 1.05, production_experience: 1.1, practical_working: 1.15, ai_assisted: 1.25, basic_knowledge: 1.5, unverified: 1.5 },
  },
  thresholds: { possessed: 0.6, partial: 0.3 },
};

export function buildCandidate(profile, now = new Date()) {
  const idx = new Map();
  for (const arr of Object.values(profile.skills.skills || {})) for (const s of arr) idx.set(s.name, s);
  const cfg = profile.matching.skill_evaluation || DEFAULT_SKILL_EVAL;
  const ts = idx.get('TypeScript');
  const omega = (profile.candidate.experience || []).find((e) => e.category === 'professional_employment');
  return {
    // Candidate-confirmed answers that change eligibility (never inferred)
    confirmations: {
      full_time: omega?.employment_type?.value === 'full_time' ? true : null,
      intermediaries_ok: profile.preferences.intermediaries_accepted === true ? true : profile.preferences.intermediaries_accepted === false ? false : null,
      typescript_production: ts?.production === true ? true : ts?.production === false ? false : null,
    },
    skills: idx,
    skillEval: cfg,
    exp: computeExperience(profile.candidate, now),
    education: profile.candidate.education || [],
    prefs: profile.preferences,
    rules: profile.matching,
    roles: profile.targetRoles,
    achievements: profile.achievements,
  };
}

/** Evidence-based skill weight in [0,1]. AI-assisted skills are NOT flatly halved: depth demanded by the employer matters. */
export function skillWeight(cand, profileSkillName, depth = 'working') {
  const def = profileSkillName ? cand.skills.get(profileSkillName) : null;
  const cfg = cand.skillEval;
  if (!def) return { w: 0, level: 'not_evidenced', basis: 'No evidence in resume or candidate confirmations' };
  let w = cfg.level_base[def.level] ?? 0;
  const basis = [`level=${def.level}`];
  if (def.production === true) { w += cfg.modifiers.production_use; basis.push('production use'); }
  if (Array.isArray(def.evidence) && def.evidence.length) { w += cfg.modifiers.project_evidence; basis.push(`evidence: ${def.evidence.join(', ')}`); }
  if (def.level === 'ai_assisted') { w += cfg.modifiers.ai_assisted_understands_and_debugs; basis.push('candidate-confirmed: understands & debugs AI-assisted code'); }
  const mult = cfg.depth_multiplier[depth]?.[def.level] ?? 1;
  if (mult !== 1) basis.push(`employer depth '${depth}' ×${mult}`);
  w = Math.max(0, Math.min(1, w * mult));
  return { w: Math.round(w * 100) / 100, level: def.level, basis: basis.join('; ') };
}
