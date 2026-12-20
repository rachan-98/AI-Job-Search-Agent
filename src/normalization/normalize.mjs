// Raw adapter output → job record (profile/job-record-schema.json). Deterministic; unknowns stay null.
import { canonicalUrl, normCompany, normTitle, sha1 } from '../util/text.mjs';
import { classifyLocation, detectEmploymentType, detectWorkMode, extractEducation, extractExperience, extractSkills, parseSalaryText } from './extract.mjs';
import { detectRedFlags } from '../verification/fraud.mjs';

const MAX_DESC = 20000;

export function salaryBand(annualInr) {
  if (annualInr == null) return 'unknown';
  if (annualInr >= 1000000) return 'excellent';
  if (annualInr >= 800000) return 'target_aligned';
  if (annualInr >= 600000) return 'acceptable';
  return 'below_expectation';
}

export function salaryBucket(annualInr) {
  if (annualInr == null) return null;
  const l = annualInr / 1e5;
  if (l >= 30) return '30+ LPA';
  if (l >= 20) return '20–30 LPA';
  if (l >= 15) return '15–20 LPA';
  if (l >= 10) return '10–15 LPA';
  if (l >= 8) return '8–10 LPA';
  if (l >= 6) return '6–8 LPA';
  return '<6 LPA';
}

/** Build the salary object; provenance depends on whether the employer published it. */
export function buildSalary(structured, text, provenance) {
  const s = structured || parseSalaryText(text);
  if (!s) return { raw_text: null, currency: null, min: null, max: null, period: null, component_type: 'unknown', provenance: 'unknown', band: 'unknown', annual_inr_min: null, annual_inr_max: null, bucket: null, notes: 'Not disclosed' };
  let aMin = null; let aMax = null; let notes = null;
  if (s.currency === 'INR') {
    const mult = s.period === 'monthly' ? 12 : s.period === 'annual' ? 1 : null;
    if (mult) { aMin = s.min != null ? s.min * mult : null; aMax = s.max != null ? s.max * mult : aMin; }
    if (s.period === 'monthly') notes = 'Annualized from monthly figure (×12).';
    if (s.period === 'hourly') notes = 'Hourly rate — not comparable to CTC.';
  } else if (s.currency) {
    notes = `Published in ${s.currency}; not converted to INR (no exchange-rate assumption).`;
  }
  const mid = aMin != null && aMax != null ? (aMin + aMax) / 2 : aMin ?? aMax;
  const isStipend = /stipend/i.test(s.raw || '');
  return {
    raw_text: s.raw || null, currency: s.currency, min: s.min, max: s.max, period: s.period,
    component_type: isStipend ? 'stipend' : s.component && s.component !== 'unknown' ? s.component : /ctc/i.test(s.raw || '') ? 'total_annual_ctc' : 'unknown',
    provenance, band: salaryBand(mid), band_of_minimum: salaryBand(aMin), annual_inr_min: aMin, annual_inr_max: aMax,
    bucket: salaryBucket(mid), notes,
  };
}

export function normalizeRaw(raw, company = {}, now = new Date()) {
  const desc = (raw.description_text || '').slice(0, MAX_DESC);
  const loc = classifyLocation(raw.locations || [], raw.workplace, desc, raw.countries || []);
  const isAts = ['greenhouse', 'greenhouse_eu', 'lever', 'lever_eu', 'ashby', 'workable', 'recruitee'].includes(raw.source_platform);
  const isAggregator = raw.source_platform === 'remotive';
  const intermediary = (company.flags || []).includes('intermediary');
  const provenance = isAts && intermediary ? 'intermediary_published' : isAts ? 'employer_confirmed' : raw.source_platform === 'manual' ? 'job_board_listed' : 'unknown';
  const apply = raw.apply_url || raw.source_url || null;
  const id = raw.source_job_id
    ? `${raw.source_platform}:${raw.company_token || normCompany(raw.company_name)}:${raw.source_job_id}`
    : `${raw.source_platform}:${sha1(canonicalUrl(raw.source_url) || `${raw.company_name}|${raw.title}|${desc.slice(0, 500)}`).slice(0, 16)}`;
  const skills = extractSkills(`${raw.title}\n${desc}`);
  return {
    job_id: id,
    source_job_id: raw.source_job_id || null,
    company_name: raw.company_name,
    company_normalized: normCompany(raw.company_name),
    company_key: company.key || null,
    company_type: company.type || null,
    company_flags: company.flags || [],
    company_domains: company.domains || [],
    company_website: company.website || null,
    job_title: raw.title,
    title_normalized: normTitle(raw.title),
    job_description: desc,
    departments: raw.departments || [],
    location: raw.locations || [],
    location_class: loc,
    work_mode: detectWorkMode(raw.workplace, desc, raw.locations || []),
    remote_eligibility: loc.remote ? loc.remote_scope : null,
    employment_type: detectEmploymentType(raw.employment_type_raw, desc, raw.title),
    experience_requirement: extractExperience(desc),
    required_skills: skills.required,
    preferred_skills: skills.preferred,
    education_requirement: extractEducation(desc),
    salary: buildSalary(raw.salary_structured, desc, provenance),
    posted_date: raw.posted_date || null,
    posted_date_precision: raw.posted_date ? 'exact' : 'unknown',
    posted_date_source: raw.posted_date_source || null,
    source_updated_at: raw.updated_at || null,
    discovery_date: now.toISOString(),
    last_seen_in_source: isAts ? now.toISOString() : null,
    last_verified_date: null,
    application_deadline: null,
    source_platform: raw.source_platform,
    source_url: raw.source_url || apply,
    canonical_url: canonicalUrl(apply),
    direct_application_url: apply,
    recruiter: null,
    verification_status: isAts ? 'listed_in_employer_feed' : isAggregator ? 'apparently_active' : 'unverified',
    verification_evidence: isAts ? `Listed in ${raw.source_platform} public board feed for '${raw.company_token}' at ${now.toISOString()}` : isAggregator ? `Listed on Remotive (24h-delayed public API) at ${now.toISOString()}; confirm on the employer's page. ${raw.attribution || ''}` : null,
    red_flags: detectRedFlags(`${raw.title}\n${desc}`, { intermediary: (company.flags || []).includes('intermediary') }),
    gate_results: null,
    match: null,
    application_status: 'discovered',
    status_history: [{ status: 'discovered', at: now.toISOString(), actor: 'agent', evidence: raw.source_url || null, note: null }],
    duplicate_of: null,
    also_seen_at: [],
    notes: null,
    is_synthetic: Boolean(raw.is_synthetic),
  };
}
