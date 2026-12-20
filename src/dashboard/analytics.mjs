// Career analytics computed only from stored records. Rates are withheld (null) when the sample is too small.
export const MIN_SAMPLE = 5;

const SUBMITTED_OR_LATER = new Set(['application_submitted', 'recruiter_contacted', 'follow_up_pending', 'recruiter_responded', 'assessment_scheduled', 'interview_scheduled', 'interview_completed', 'offer_received', 'negotiation', 'offer_accepted', 'rejected']);
const RESPONDED = new Set(['recruiter_responded', 'assessment_scheduled', 'interview_scheduled', 'interview_completed', 'offer_received', 'negotiation', 'offer_accepted', 'rejected']);
const INTERVIEW = new Set(['interview_scheduled', 'interview_completed', 'offer_received', 'negotiation', 'offer_accepted']);
const OFFER = new Set(['offer_received', 'negotiation', 'offer_accepted']);
const ACTIVE = new Set(['verified_active', 'listed_in_employer_feed', 'apparently_active']);

const everReached = (a, set) => set.has(a.status) || (a.status_history || []).some((h) => set.has(h.status));
const rate = (num, den) => (den >= MIN_SAMPLE ? Math.round((num / den) * 100) : null);
const tally = (list, key) => list.reduce((m, x) => { const k = key(x) || 'unknown'; m[k] = (m[k] || 0) + 1; return m; }, {});
const top = (obj, n = 8) => Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ({ key: k, count: v }));

export function computeAnalytics({ apps, jobs = {}, outreach = { communications: {} }, today = new Date().toISOString().slice(0, 10) }) {
  const all = Object.values(apps.applications || {});
  const submitted = all.filter((a) => everReached(a, SUBMITTED_OR_LATER));
  const responded = submitted.filter((a) => everReached(a, RESPONDED));
  const interviews = submitted.filter((a) => everReached(a, INTERVIEW));
  const offers = submitted.filter((a) => everReached(a, OFFER));
  const rejections = submitted.filter((a) => a.status === 'rejected');
  const jobOf = (a) => jobs[a.job_id] || {};
  const breakdown = (key) => {
    const groups = {};
    for (const a of submitted) { const k = key(a) || 'unknown'; (groups[k] ||= { submitted: 0, responded: 0, interviews: 0 }); groups[k].submitted++; if (everReached(a, RESPONDED)) groups[k].responded++; if (everReached(a, INTERVIEW)) groups[k].interviews++; }
    return Object.entries(groups).map(([k, v]) => ({ key: k, ...v, response_rate: rate(v.responded, v.submitted) }));
  };
  const relevant = Object.values(jobs).filter((j) => ACTIVE.has(j.verification_status) && !j.duplicate_of && j.match && j.match.category !== 'closed' && (j.match.overall_match_score ?? 0) >= 50);
  // Suitable target roles: Tier 1/2 titles that are not ineligible, closed, internships or low priority. Skill gaps are prioritised from these only.
  const TARGET_CATS = new Set(['exceptional', 'strong', 'good', 'manual_review', 'verification_pending']);
  const target = relevant.filter((j) => ['tier_1', 'tier_2'].includes(j.match.title_tier) && TARGET_CATS.has(j.match.category));
  const other = relevant.filter((j) => !target.includes(j));
  const comms = Object.values(outreach.communications || {});
  const sentComms = comms.filter((c) => ['sent', 'response_received', 'no_response'].includes(c.status));
  const pendingFollowUps = submitted.filter((a) => a.follow_up_date && a.follow_up_date <= today && !everReached(a, RESPONDED)).length;
  return {
    as_of: today,
    sample_note: submitted.length < MIN_SAMPLE ? `Only ${submitted.length} submitted application(s): rates are not shown until at least ${MIN_SAMPLE} exist. Draw no conclusions yet.` : null,
    totals: { tracked: all.length, submitted: submitted.length, responded: responded.length, interviews: interviews.length, offers: offers.length, rejections: rejections.length, pending_follow_ups: pendingFollowUps },
    rates: { response_rate: rate(responded.length, submitted.length), interview_rate: rate(interviews.length, submitted.length), offer_rate: rate(offers.length, submitted.length) },
    outreach: { drafted: comms.filter((c) => c.status === 'drafted').length, approved: comms.filter((c) => c.status === 'approved').length, sent: sentComms.length, replies: comms.filter((c) => c.status === 'response_received').length, reply_rate: rate(comms.filter((c) => c.status === 'response_received').length, sentComms.length) },
    by_source: breakdown((a) => jobOf(a).source_platform),
    by_role_category: breakdown((a) => jobOf(a).match?.title_tier || jobOf(a).title_normalized),
    by_location: breakdown((a) => (jobOf(a).location || [])[0]),
    by_resume_version: breakdown((a) => (a.resume_version || '').split(' ')[0] || null),
    published_compensation: tally(relevant.filter((j) => j.salary?.bucket), (j) => j.salary.bucket),
    undisclosed_compensation: relevant.filter((j) => !j.salary?.bucket).length,
    missing_skills: top(tally(target.flatMap((j) => j.match.missing_required_skills || []), (s) => s)),
    missing_skills_other_roles: top(tally(other.flatMap((j) => j.match.missing_required_skills || []), (s) => s)),
    target_roles_considered: target.length,
    eligibility_blockers: top(tally(relevant.flatMap((j) => Object.entries(j.match.gate_results || {}).filter(([, v]) => v === 'fail').map(([g]) => g)), (g) => g)),
    relevant_jobs_considered: relevant.length,
  };
}

/** Practical recommendations, only where the data supports them. */
export function recommendations(an) {
  const out = [];
  const blk = Object.fromEntries(an.eligibility_blockers.map((b) => [b.key, b.count]));
  if ((blk['G-EXP'] || 0) >= 5) out.push(`Experience requirements block ${blk['G-EXP']} relevant jobs: prioritise postings that say 0–2 years, "freshers/1+ years" or don't state years, and keep internship dates visible on the resume.`);
  if ((blk['G-EDU'] || 0) >= 3) out.push(`Degree requirements block ${blk['G-EDU']} jobs: skip postings that say "B.Tech/B.E. only"; prefer startups and product companies that state skills-based hiring.`);
  const ms = an.missing_skills.slice(0, 3).map((s) => `${s.key} (${s.count})`);
  if (ms.length && an.target_roles_considered >= 10) out.push(`Skills missing from your suitable target roles (${an.target_roles_considered} roles): ${ms.join(', ')}. Practise these first (skill plan); don't claim them until evidenced.`);
  else if (ms.length) out.push(`Tentative (only ${an.target_roles_considered} suitable target roles so far — too few to rank): gaps seen were ${ms.join(', ')}. Keep following the skill plan rather than chasing these.`);
  if (an.undisclosed_compensation > 0) out.push(`${an.undisclosed_compensation} relevant job(s) don't publish pay: ask for the range early in recruiter conversations instead of quoting first.`);
  if (an.sample_note) out.push('Submit more applications before comparing sources, locations or resume versions.');
  return out;
}
