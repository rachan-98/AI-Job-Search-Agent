// Orchestration: discover → filter → store/dedup → match → verify → re-match. Deterministic steps only.
import { ADAPTERS } from '../sources/index.mjs';
import { normalizeRaw } from '../normalization/normalize.mjs';
import { isSoftwareRole, classifyLocation } from '../normalization/extract.mjs';
import { sha1 } from '../util/text.mjs';
import { upsertJobs, markMissingFromFeed, loadReviews } from '../storage/store.mjs';
import { buildCandidate } from '../matching/candidate.mjs';
import { scoreJob } from '../matching/score.mjs';
import { verifyJob } from '../verification/verify.mjs';

/** Relevance pre-filter: software role + India / remote-possible location. Everything else is counted, not stored. */
export function relevance(job) {
  if (!isSoftwareRole(job.job_title)) return { relevant: false, reason: 'not_software_development_title' };
  const lc = job.location_class;
  if (lc.india) return { relevant: true };
  if (lc.remote && lc.remote_scope !== 'non_india') return { relevant: true };
  if (!job.location?.length) return { relevant: true, note: 'location_unknown' };
  return { relevant: false, reason: lc.remote ? 'remote_non_india' : 'location_outside_india' };
}

/** Cheap pre-check on raw data so irrelevant postings are never fully parsed. */
export function quickRelevant(raw) {
  if (!isSoftwareRole(raw.title || '')) return { relevant: false, reason: 'not_software_development_title' };
  const lc = classifyLocation(raw.locations || [], raw.workplace, '', raw.countries || []);
  if (lc.india || (lc.remote && lc.remote_scope !== 'non_india') || !(raw.locations || []).length) return { relevant: true };
  return { relevant: false, reason: lc.remote ? 'remote_non_india' : 'location_outside_india' };
}

export async function discover({ reg, db, companies, http = {}, now = new Date(), log = () => {} }) {
  const run = { started_at: now.toISOString(), companies: [], totals: { fetched: 0, relevant: 0, new: 0, updated: 0, duplicates: 0, closed_from_feed: 0, unchanged_feeds: 0, filtered_out: {} }, sources: {} };
  // Different ATS hosts run concurrently; requests to the same host stay sequential (per-host throttle in http.mjs).
  const groups = new Map();
  for (const c of companies) { if (!groups.has(c.ats)) groups.set(c.ats, []); groups.get(c.ats).push(c); }
  await Promise.all([...groups.values()].map(async (group) => { for (const c of group) await discoverOne(c); }));
  run.finished_at = new Date().toISOString();
  return run;

  async function discoverOne(c) {
    const a = ADAPTERS[c.ats];
    const src = (run.sources[c.ats] ||= { attempted: 0, ok: 0, failed: 0, errors: {} });
    src.attempted++;
    const res = await a.fetchJobs(c, http);
    c.last_searched = new Date().toISOString(); c.search_count = (c.search_count || 0) + 1;
    if (!res.ok) {
      src.failed++; src.errors[res.error] = (src.errors[res.error] || 0) + 1;
      run.companies.push({ key: c.key, name: c.name, ok: false, error: res.error });
      log(`  ✗ ${c.name} (${c.ats}): ${res.error}`);
      return;
    }
    src.ok++;
    // Unchanged feed → skip re-parsing; just refresh last-seen timestamps.
    const feedHash = sha1(JSON.stringify(res.jobs.map((r) => [r.source_job_id, r.title, r.updated_at, r.posted_date, (r.description_text || '').length, r.locations])));
    if (c.last_feed_hash === feedHash && !http.forceParse) {
      for (const j of Object.values(db.jobs)) if (j.company_key === c.key && !['closed', 'expired'].includes(j.verification_status)) j.last_seen_in_source = now.toISOString();
      run.totals.fetched += res.jobs.length; run.totals.unchanged_feeds++;
      run.companies.push({ key: c.key, name: c.name, ok: true, fetched: res.jobs.length, unchanged: true });
      log(`  = ${c.name} (${c.ats}): ${res.jobs.length} jobs, feed unchanged`);
      return;
    }
    c.last_feed_hash = feedHash;
    const recs = [];
    for (const r of res.jobs) {
      const q = quickRelevant(r);
      if (q.relevant) recs.push(normalizeRaw(r, c, now));
      else {
        run.totals.filtered_out[q.reason] = (run.totals.filtered_out[q.reason] || 0) + 1;
        const id = `${r.source_platform}:${r.company_token}:${r.source_job_id}`;
        if (db.jobs[id]) db.jobs[id].excluded_reason = q.reason;
      }
    }
    const allIds = new Set(res.jobs.map((r) => `${r.source_platform}:${r.company_token}:${r.source_job_id}`));
    const relevant = [];
    for (const j of recs) {
      const rel = relevance(j);
      if (rel.relevant) { relevant.push(j); if (db.jobs[j.job_id]) delete db.jobs[j.job_id].excluded_reason; }
      else {
        run.totals.filtered_out[rel.reason] = (run.totals.filtered_out[rel.reason] || 0) + 1;
        if (db.jobs[j.job_id]) db.jobs[j.job_id].excluded_reason = rel.reason; // still listed, but no longer relevant under current rules
      }
    }
    const up = upsertJobs(db, relevant, now);
    const closed = markMissingFromFeed(db, c.key, allIds, now);
    c.last_job_count = res.jobs.length; c.last_relevant_count = relevant.length;
    c.job_categories = [...new Set(relevant.flatMap((j) => j.departments || []))].slice(0, 10);
    run.totals.fetched += res.jobs.length; run.totals.relevant += relevant.length;
    run.totals.new += up.new.length; run.totals.updated += up.updated.length; run.totals.duplicates += up.duplicates.length; run.totals.closed_from_feed += closed.length;
    run.companies.push({ key: c.key, name: c.name, ok: true, fetched: res.jobs.length, relevant: relevant.length, new: up.new.length, duplicates: up.duplicates.length, closed: closed.length });
    log(`  ✓ ${c.name} (${c.ats}): ${res.jobs.length} jobs, ${relevant.length} relevant, ${up.new.length} new`);
  }
}

export function matchAll({ db, profile, P, now = new Date(), companiesReg = null }) {
  const cand = buildCandidate(profile, now);
  const reviews = loadReviews(P).reviews;
  let n = 0;
  for (const j of Object.values(db.jobs)) {
    if (!j.excluded_reason && j.location_class) { const rel = relevance(j); if (!rel.relevant) j.excluded_reason = rel.reason; }
    if (j.duplicate_of || j.excluded_reason) { if (j.excluded_reason) j.match = null; continue; }
    j.match = scoreJob(j, cand, { review: reviews[j.job_id], company: companiesReg?.companies?.[j.company_key] });
    j.gate_results = j.match.gate_results;
    n++;
  }
  return { scored: n, experience: cand.exp };
}

/** Verify application pages for the most promising active jobs (bounded, polite). */
export async function verifyTop({ db, limit = 40, http = {}, log = () => {}, force = false, now = new Date() }) {
  const order = { exceptional: 0, strong: 1, good: 2, manual_review: 3, internship: 4, verification_pending: 5, low_priority: 6 };
  const cands = Object.values(db.jobs)
    .filter((j) => !j.duplicate_of && j.match && !['ineligible', 'closed'].includes(j.match.category))
    .filter((j) => force || !j.last_verified_date || (now - new Date(j.last_verified_date)) > 3 * 86400000)
    .sort((a, b) => (order[a.match.category] - order[b.match.category]) || (b.match.overall_match_score - a.match.overall_match_score))
    .slice(0, limit);
  const out = { checked: 0, byStatus: {} };
  for (const j of cands) {
    const v = await verifyJob(j, { http, now });
    j.verification_status = v.status; j.verification_evidence = v.evidence; j.last_verified_date = now.toISOString();
    if (v.status === 'verified_active' && j.application_status === 'discovered') {
      j.application_status = 'verified';
      j.status_history.push({ status: 'verified', at: now.toISOString(), actor: 'agent', evidence: v.evidence, note: null });
    }
    out.checked++; out.byStatus[v.status] = (out.byStatus[v.status] || 0) + 1;
    log(`  ${v.status.padEnd(24)} ${j.company_name} — ${j.job_title}`);
  }
  return out;
}
