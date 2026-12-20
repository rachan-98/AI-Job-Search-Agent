// Pure job filtering / sorting for the dashboard (testable, no I/O).
const SUITABLE = new Set(['exceptional', 'strong', 'good', 'manual_review']);
export const SALARY_BUCKETS = ['6-8', '8-10', '10-15', '15-20', '20-30', '30+', 'undisclosed'];
const BUCKET_RANGE = { '6-8': [6, 8], '8-10': [8, 10], '10-15': [10, 15], '15-20': [15, 20], '20-30': [20, 30], '30+': [30, Infinity] };

const ids = (j) => new Set([...(j.match?.skill_details?.required || []), ...(j.match?.skill_details?.preferred || [])].flatMap((g) => g.ids));
/** Annual INR used for salary filters: midpoint of the published range (min if only min). null = undisclosed / non-INR. */
export const salaryLpa = (j) => {
  const s = j.salary || {};
  const a = s.annual_inr_min; const b = s.annual_inr_max;
  if (a == null && b == null) return null;
  return ((a ?? b) + (b ?? a)) / 2 / 1e5;
};
const days = (iso, now) => (iso ? (now - Date.parse(iso)) / 86400000 : null);

export const ROLE_TESTS = {
  react_native: (j) => ids(j).has('react_native') || ids(j).has('expo') || /react[\s-]?native|\bmobile\b/i.test(j.job_title),
  full_stack: (j) => { const s = ids(j); return /full[\s-]?stack|mern|mean/i.test(j.job_title) || ((s.has('react') || s.has('nextjs')) && (s.has('node') || s.has('express'))); },
  frontend: (j) => /front[\s-]?end|\bui\b|react(?![\s-]?native)/i.test(j.job_title),
  backend: (j) => /back[\s-]?end|node|api|platform/i.test(j.job_title),
  software_engineering: (j) => /engineer|developer|sde|swe/i.test(j.job_title),
  ai: (j) => ids(j).has('llm') || /\bai\b|llm|genai|agent/i.test(j.job_title),
  leadership: (j) => /\blead\b|manager|\bhead\b|founding|principal|staff/i.test(j.job_title),
};
export const LOCATION_TESTS = {
  hyderabad: (j) => Boolean(j.location_class?.hyderabad),
  remote_india: (j) => Boolean(j.location_class?.remote) && ['india', 'india_mentioned_in_description'].includes(j.location_class?.remote_scope),
  remote_other: (j) => Boolean(j.location_class?.remote) && !['india', 'india_mentioned_in_description', 'non_india'].includes(j.location_class?.remote_scope),
  other_india: (j) => Boolean(j.location_class?.india) && !j.location_class?.hyderabad && !j.location_class?.remote,
};

/**
 * q: { view: all|eligible|suitable|leads-excluded, search, location[], role[], salary[], score_min, exp_max, fresh_days, employment_type, source, category, sort, actions }
 * Salary filtering has NO upper limit by default: '30+' is open-ended and multiple buckets are OR-ed.
 */
export function filterJobs(jobs, q = {}, { now = new Date(), userActions = {}, applications = {} } = {}) {
  const appByJob = new Map(Object.values(applications).map((a) => [a.job_id, a]));
  let list = jobs.filter((j) => !j.duplicate_of && !j.excluded_reason && j.match && !j.is_synthetic);
  const view = q.view || 'eligible';
  if (view === 'eligible') list = list.filter((j) => !['ineligible', 'closed'].includes(j.match.category));
  if (view === 'suitable') list = list.filter((j) => SUITABLE.has(j.match.category) && (j.match.overall_match_score ?? 0) >= 60);
  if (view === 'strict') list = list.filter((j) => ['strong', 'stretch'].includes(j.match.strict?.class));
  if (view === 'strict_rejected') list = list.filter((j) => j.match.strict?.class === 'reject');
  if (view === 'strict_insufficient') list = list.filter((j) => j.match.strict?.class === 'insufficient');
  if (q.strict_class) list = list.filter((j) => j.match.strict?.class === q.strict_class);
  if (view === 'ineligible') list = list.filter((j) => ['ineligible', 'closed'].includes(j.match.category));
  if (q.category) list = list.filter((j) => j.match.category === q.category);
  if (q.hide_not_suitable !== false) list = list.filter((j) => userActions[j.job_id]?.status !== 'not_suitable' || view === 'all');
  if (q.search) {
    const s = String(q.search).toLowerCase();
    list = list.filter((j) => `${j.company_name} ${j.job_title} ${(j.location || []).join(' ')}`.toLowerCase().includes(s));
  }
  const loc = [].concat(q.location || []).filter(Boolean);
  if (loc.length) list = list.filter((j) => loc.some((l) => LOCATION_TESTS[l]?.(j)));
  const role = [].concat(q.role || []).filter(Boolean);
  if (role.length) list = list.filter((j) => role.some((r) => ROLE_TESTS[r]?.(j)));
  const sal = [].concat(q.salary || []).filter(Boolean);
  if (sal.length) {
    list = list.filter((j) => {
      const v = salaryLpa(j);
      return sal.some((b) => (b === 'undisclosed' ? v == null : b.startsWith('gte') ? v != null && v >= Number(b.slice(3)) : v != null && v >= BUCKET_RANGE[b][0] && v < BUCKET_RANGE[b][1]));
    });
  }
  if (q.score_min != null && q.score_min !== '') list = list.filter((j) => (j.match.overall_match_score ?? 0) >= Number(q.score_min));
  if (q.exp_max != null && q.exp_max !== '') list = list.filter((j) => j.experience_requirement?.min_years == null || j.experience_requirement.min_years <= Number(q.exp_max));
  if (q.fresh_days) list = list.filter((j) => { const d = days(j.posted_date, now); return d != null && d <= Number(q.fresh_days); });
  if (q.employment_type) list = list.filter((j) => j.employment_type === q.employment_type);
  if (q.source) list = list.filter((j) => j.source_platform === q.source);
  const prio = { high: 0, medium: 1, low: 2 };
  const sorters = {
    score: (a, b) => (b.match.overall_match_score ?? 0) - (a.match.overall_match_score ?? 0),
    fresh: (a, b) => (Date.parse(b.posted_date || 0) || 0) - (Date.parse(a.posted_date || 0) || 0),
    salary: (a, b) => (salaryLpa(b) ?? -1) - (salaryLpa(a) ?? -1),
    priority: (a, b) => (prio[appByJob.get(a.job_id)?.priority] ?? 3) - (prio[appByJob.get(b.job_id)?.priority] ?? 3) || (b.match.overall_match_score ?? 0) - (a.match.overall_match_score ?? 0),
  };
  list.sort(sorters[q.sort] || sorters.score);
  return list;
}

/** Compact row for list views (no full description). */
export function jobRow(j, { userActions = {}, applications = {} } = {}) {
  const app = Object.values(applications).find((a) => a.job_id === j.job_id);
  return {
    job_id: j.job_id, company: j.company_name, title: j.job_title, location: j.location, work_mode: j.work_mode,
    employment_type: j.employment_type, experience: j.experience_requirement?.min_years ?? null, experience_strictness: j.experience_requirement?.strictness ?? null,
    salary: j.salary?.bucket ? { bucket: j.salary.bucket, text: j.salary.raw_text, provenance: j.salary.provenance, lpa: salaryLpa(j) } : null,
    score: j.match?.overall_match_score ?? null, category: j.match?.category ?? null, confidence: j.match?.confidence_level ?? null,
    strict_class: j.match?.strict?.class ?? null, strict_label: j.match?.strict?.label ?? null, strict_reasons: j.match?.strict?.reasons ?? [], strict_rank: j.match?.strict?.rank_score ?? null,
    decision: j.match?.recommended_decision ?? null, posted: j.posted_date, verification: j.verification_status, source: j.source_platform,
    apply_url: j.direct_application_url, source_url: j.source_url, is_new: false, user_status: userActions[j.job_id]?.status || null,
    application: app ? { id: app.application_id, status: app.status, priority: app.priority } : null,
    intermediary: (j.company_flags || []).includes('intermediary'),
  };
}
