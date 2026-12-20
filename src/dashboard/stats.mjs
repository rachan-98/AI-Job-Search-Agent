// Dashboard statistics — computed from real stored data only.
import { salaryLpa } from './query.mjs';

export function computeStats({ db, companies, apps, leads, runs, now = new Date() }) {
  const jobs = Object.values(db.jobs || {}).filter((j) => !j.is_synthetic);
  const active = jobs.filter((j) => !j.duplicate_of && !j.excluded_reason && j.match);
  const cat = (c) => active.filter((j) => j.match.category === c).length;
  const suitable = active.filter((j) => ['exceptional', 'strong', 'good', 'manual_review'].includes(j.match.category) && (j.match.overall_match_score ?? 0) >= 60);
  const A = Object.values(apps.applications || {});
  const st = (...s) => A.filter((a) => s.includes(a.status)).length;
  const everReached = (s) => A.filter((a) => a.status_history.some((h) => h.status === s)).length;
  const today = now.toISOString().slice(0, 10);
  const comp = Object.values(companies.companies || {});
  const lastRun = [...runs].filter((r) => r.companies?.length).at(-1) || null;
  const sourceFailures = lastRun ? Object.entries(lastRun.sources || {}).flatMap(([s, v]) => Object.entries(v.errors || {}).map(([e, n]) => ({ source: s, error: e, count: n }))) : [];
  const leadList = Object.values(leads.leads || {});
  return {
    registered_companies: comp.length,
    verified_company_sources: comp.filter((c) => c.verified).length,
    total_discovered_vacancies: jobs.filter((j) => !j.duplicate_of).length,
    relevant_vacancies: active.length,
    verified_active_vacancies: active.filter((j) => j.verification_status === 'verified_active').length,
    listed_in_employer_feed: active.filter((j) => j.verification_status === 'listed_in_employer_feed').length,
    suitable_opportunities: suitable.length,
    exceptional_matches: cat('exceptional'),
    strong_matches: cat('strong'),
    good_matches: cat('good'),
    manual_review: cat('manual_review'),
    internships: cat('internship'),
    verification_pending: cat('verification_pending'),
    ineligible: cat('ineligible'),
    high_value_stretch: active.filter((j) => j.match.high_value_stretch && !['ineligible', 'closed'].includes(j.match.category)).length,
    published_pay_10_lpa_plus: active.filter((j) => !['ineligible', 'closed'].includes(j.match.category) && (salaryLpa(j) ?? 0) >= 10).length,
    manual_leads: leadList.filter((l) => l.status === 'open_manually' || l.status === 'needs_company_and_title').length,
    applications_total: A.length,
    applications_prepared: everReached('application_prepared'),
    applications_submitted: everReached('application_submitted'),
    recruiter_responses: everReached('recruiter_responded'),
    interviews_scheduled: everReached('interview_scheduled'),
    offers_received: everReached('offer_received'),
    rejections: st('rejected'),
    pending_follow_ups: A.filter((a) => a.follow_up_date && a.follow_up_date <= today && !['rejected', 'withdrawn', 'offer_accepted', 'expired', 'not_suitable', 'duplicate'].includes(a.status)).length,
    latest_run: lastRun ? { started_at: lastRun.started_at, finished_at: lastRun.finished_at, companies: lastRun.companies.length, fetched: lastRun.totals.fetched, relevant: lastRun.totals.relevant, new: lastRun.totals.new } : null,
    source_failures: sourceFailures,
    computed_at: now.toISOString(),
  };
}
