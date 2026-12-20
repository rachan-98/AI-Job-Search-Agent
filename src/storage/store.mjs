// Local JSON storage with discovery history. All under data/ (gitignored).
import fs from 'node:fs';
import path from 'node:path';
import { readJson, writeJson } from '../config.mjs';
import { findDuplicate, preferOfficial } from '../dedup/dedup.mjs';

const EMPTY_DB = { schema_version: '1.0.0', updated_at: null, jobs: {} };
const ACTIVE = new Set(['verified_active', 'listed_in_employer_feed', 'apparently_active']);
const REFRESH_FIELDS = ['job_title', 'title_normalized', 'job_description', 'location', 'location_class', 'work_mode', 'remote_eligibility', 'employment_type', 'experience_requirement', 'required_skills', 'preferred_skills', 'education_requirement', 'salary', 'posted_date', 'posted_date_precision', 'posted_date_source', 'source_updated_at', 'source_url', 'canonical_url', 'direct_application_url', 'red_flags', 'company_type', 'company_flags', 'company_domains', 'company_website'];

export const loadJobs = (P) => readJson(P.jobs, EMPTY_DB);
export const saveJobs = (P, db) => { db.updated_at = new Date().toISOString(); writeJson(P.jobs, db); };
export const loadReviews = (P) => readJson(P.reviews, { schema_version: '1.0.0', reviews: {} });

/** Insert or refresh jobs. Returns counts. Same job_id = same vacancy seen again (not a duplicate). */
export function upsertJobs(db, incoming, now = new Date()) {
  const res = { new: [], updated: [], duplicates: [], reopened: [] };
  const iso = now.toISOString();
  for (const job of incoming) {
    const ex = db.jobs[job.job_id];
    if (ex) {
      for (const f of REFRESH_FIELDS) ex[f] = job[f];
      ex.last_seen_in_source = job.last_seen_in_source || ex.last_seen_in_source;
      ex.seen_count = (ex.seen_count || 1) + 1;
      if (['closed', 'expired'].includes(ex.verification_status) && job.verification_status === 'listed_in_employer_feed') {
        ex.verification_status = 'listed_in_employer_feed';
        ex.verification_evidence = job.verification_evidence;
        res.reopened.push(ex);
      } else if (ex.verification_status !== 'verified_active') {
        ex.verification_status = job.verification_status === 'unverified' ? ex.verification_status : job.verification_status;
        ex.verification_evidence = job.verification_evidence || ex.verification_evidence;
      } else if (job.verification_status === 'listed_in_employer_feed') {
        ex.verification_evidence = `${job.verification_evidence} (previously verified ${ex.last_verified_date})`;
      }
      res.updated.push(ex);
      continue;
    }
    const pool = Object.values(db.jobs).filter((j) => !j.duplicate_of);
    const d = findDuplicate(job, pool);
    job.first_seen = iso; job.seen_count = 1;
    if (d) {
      const primary = preferOfficial(d.of, job);
      if (primary === d.of) {
        job.duplicate_of = d.of.job_id; job.duplicate_reason = d.reason; job.application_status = 'duplicate';
        job.status_history.push({ status: 'duplicate', at: iso, actor: 'agent', evidence: d.reason, note: `Duplicate of ${d.of.job_id}` });
        d.of.also_seen_at = [...new Set([...(d.of.also_seen_at || []), job.source_url].filter(Boolean))];
      } else {
        d.of.duplicate_of = job.job_id; d.of.duplicate_reason = d.reason; d.of.application_status = 'duplicate';
        job.also_seen_at = [...new Set([d.of.source_url, ...(d.of.also_seen_at || [])].filter(Boolean))];
      }
      res.duplicates.push({ job, of: d.of, reason: d.reason });
    } else res.new.push(job);
    db.jobs[job.job_id] = job;
  }
  return res;
}

/** Jobs previously listed in a company's feed that no longer appear → closed. */
export function markMissingFromFeed(db, companyKey, seenIds, now = new Date()) {
  const closed = [];
  for (const j of Object.values(db.jobs)) {
    if (j.company_key !== companyKey || seenIds.has(j.job_id) || !ACTIVE.has(j.verification_status)) continue;
    if (j.source_platform === 'manual') continue;
    j.verification_status = 'closed';
    j.verification_evidence = `No longer listed in the employer feed at ${now.toISOString()}`;
    if (!['application_submitted', 'interview_scheduled', 'offer_received'].includes(j.application_status)) {
      j.application_status = 'expired';
      j.status_history.push({ status: 'expired', at: now.toISOString(), actor: 'agent', evidence: 'Dropped from employer feed', note: null });
    }
    closed.push(j);
  }
  return closed;
}

export function saveRun(P, run) {
  const file = path.join(P.runs, `run-${run.started_at.replace(/[:.]/g, '-')}.json`);
  writeJson(file, run);
  return file;
}

export function listRuns(P) {
  if (!fs.existsSync(P.runs)) return [];
  return fs.readdirSync(P.runs).filter((f) => f.endsWith('.json')).sort().map((f) => readJson(path.join(P.runs, f)));
}
