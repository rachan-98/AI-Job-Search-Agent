// Duplicate detection. Order: same source+id → same canonical URL → same company+title+location with similar description
// → cross-source same company + very similar title + overlapping location + similar description.
// Distinct openings (different location, or materially different description) are preserved.
import { jaccard, norm, normTitle, shingles } from '../util/text.mjs';

const OFFICIAL = new Set(['greenhouse', 'greenhouse_eu', 'lever', 'lever_eu', 'ashby', 'workable', 'recruitee', 'company_career_page']);
const locKey = (j) => (j.location_class?.cities?.length ? [...new Set(j.location_class.cities.map((c) => (c === 'bangalore' ? 'bengaluru' : c === 'gurugram' ? 'gurgaon' : c)))].sort().join(',') : norm((j.location || []).join(' ')));
const titleTokens = (t) => new Set(normTitle(t).split(' ').filter(Boolean));

export function findDuplicate(job, existing) {
  const jSh = shingles(job.job_description || '');
  for (const e of existing) {
    if (e.job_id === job.job_id) continue;
    if (e.source_platform === job.source_platform && e.source_job_id && e.source_job_id === job.source_job_id && e.company_normalized === job.company_normalized) return { of: e, reason: 'same_source_job_id' };
    if (job.canonical_url && e.canonical_url === job.canonical_url) return { of: e, reason: 'same_canonical_url' };
    if (e.company_normalized !== job.company_normalized) continue;
    const sameTitle = e.title_normalized === job.title_normalized;
    const sameLoc = locKey(e) === locKey(job);
    const sim = jaccard(jSh, shingles(e.job_description || ''));
    if (sameTitle && sameLoc && e.source_platform === job.source_platform && sim >= 0.9) return { of: e, reason: `same_company_title_location_desc_sim_${sim.toFixed(2)}` };
    if (e.source_platform !== job.source_platform) {
      const tSim = jaccard(titleTokens(e.job_title), titleTokens(job.job_title));
      const locOverlap = sameLoc || (job.location_class?.cities || []).some((c) => (e.location_class?.cities || []).includes(c)) || (job.location_class?.remote && e.location_class?.remote);
      if (tSim >= 0.8 && locOverlap && (sim >= 0.6 || (!job.job_description || !e.job_description))) return { of: e, reason: `cross_source_title_sim_${tSim.toFixed(2)}_desc_sim_${sim.toFixed(2)}` };
    }
  }
  return null;
}

/** Prefer official employer/ATS record as primary. Returns which record should be primary. */
export function preferOfficial(a, b) {
  const ao = OFFICIAL.has(a.source_platform); const bo = OFFICIAL.has(b.source_platform);
  if (ao && !bo) return a;
  if (bo && !ao) return b;
  return a; // keep the earlier record
}

/** Dedup a list in place against itself. Returns { kept, duplicates: [{job, of, reason}] }. */
export function dedupeAll(jobs) {
  const kept = []; const duplicates = [];
  for (const j of jobs) {
    const d = findDuplicate(j, kept);
    if (!d) { kept.push(j); continue; }
    const primary = preferOfficial(d.of, j);
    if (primary === j) { // swap: new one is official
      kept[kept.indexOf(d.of)] = j;
      j.also_seen_at = [...(j.also_seen_at || []), d.of.source_url, ...(d.of.also_seen_at || [])];
      duplicates.push({ job: d.of, of: j, reason: d.reason });
    } else {
      d.of.also_seen_at = [...new Set([...(d.of.also_seen_at || []), j.source_url])];
      duplicates.push({ job: j, of: d.of, reason: d.reason });
    }
  }
  return { kept, duplicates };
}
