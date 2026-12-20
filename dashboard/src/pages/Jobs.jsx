import { useState, useMemo } from 'react';
import { api, freshness, go } from '../api.js';
import { useLoad, Loading, ErrorBox, Empty, CategoryBadge, VerifyBadge, ScorePill, Chips, ExtLink } from '../components.jsx';


const LOC = [['hyderabad', 'Hyderabad'], ['remote_india', 'Remote (India)'], ['remote_other', 'Remote (to confirm)'], ['other_india', 'Other Indian cities']];
const ROLE = [['react_native', 'React Native'], ['full_stack', 'Full stack'], ['frontend', 'Frontend'], ['backend', 'Backend'], ['software_engineering', 'Software engineering'], ['ai', 'AI applications'], ['leadership', 'Technical leadership']];
const SAL = [['6-8', '6–8 LPA'], ['8-10', '8–10 LPA'], ['10-15', '10–15 LPA'], ['15-20', '15–20 LPA'], ['20-30', '20–30 LPA'], ['30+', '30+ LPA'], ['undisclosed', 'Undisclosed']];
const DEFAULT = { view: 'suitable', search: '', location: [], role: [], salary: [], score_min: '', exp_max: '', fresh_days: '', employment_type: '', source: '', sort: 'score' };

export default function Jobs() {
  const [f, setF] = useState(() => { try { return { ...DEFAULT, ...JSON.parse(sessionStorage.getItem('jobFilters') || '{}') }; } catch { return DEFAULT; } });
  const set = (k, v) => { const n = { ...f, [k]: v }; setF(n); try { sessionStorage.setItem('jobFilters', JSON.stringify(n)); } catch { /* ignore */ } };
  const qs = useMemo(() => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) { if (Array.isArray(v) ? v.length : v !== '') p.set(k, Array.isArray(v) ? v.join(',') : v); }
    return p.toString();
  }, [f]);
  const [data, { loading, error, reload }] = useLoad(() => api.get(`/api/jobs?${qs}`), [qs]);

  return (
    <section>
      <div className="page-head"><h1>Jobs</h1><span className="muted">{data ? `${data.total} shown` : ''}</span></div>
      <div className="filters card">
        <div className="row wrap">
          <label>Search<input type="search" value={f.search} onChange={(e) => set('search', e.target.value)} placeholder="Company, title, city" /></label>
          <label>Show<select value={f.view} onChange={(e) => set('view', e.target.value)}>
            <option value="strict">Strict profile match (Strong + Stretch)</option><option value="strict_insufficient">Strict: needs full description</option><option value="strict_rejected">Strict: rejected (with reasons)</option><option value="suitable">Suitable (score ≥ 60)</option><option value="eligible">All eligible</option><option value="ineligible">Ineligible / closed</option><option value="all">Everything</option>
          </select></label>
          <label>Min score<input type="number" min="0" max="100" value={f.score_min} onChange={(e) => set('score_min', e.target.value)} /></label>
          <label>Max yrs required<input type="number" min="0" max="20" value={f.exp_max} onChange={(e) => set('exp_max', e.target.value)} /></label>
          <label>Posted within<select value={f.fresh_days} onChange={(e) => set('fresh_days', e.target.value)}>
            <option value="">Any time</option><option value="1">24 hours</option><option value="3">3 days</option><option value="7">7 days</option><option value="14">14 days</option><option value="30">30 days</option>
          </select></label>
          <label>Employment<select value={f.employment_type} onChange={(e) => set('employment_type', e.target.value)}>
            <option value="">Any</option><option value="full_time">Full-time</option><option value="contract">Contract</option><option value="contract_to_hire">Contract-to-hire</option><option value="internship">Internship</option><option value="part_time">Part-time</option><option value="unknown">Not stated</option>
          </select></label>
          <label>Source<select value={f.source} onChange={(e) => set('source', e.target.value)}>
            <option value="">Any</option>{['greenhouse', 'greenhouse_eu', 'lever', 'ashby', 'workable', 'recruitee', 'remotive', 'manual', 'company_career_page'].map((s) => <option key={s} value={s}>{s}</option>)}
          </select></label>
          <label>Sort<select value={f.sort} onChange={(e) => set('sort', e.target.value)}>
            <option value="score">Match score</option><option value="fresh">Freshness</option><option value="salary">Published pay</option><option value="priority">Application priority</option>
          </select></label>
        </div>
        <Chips label="Location" options={LOC} value={f.location} onChange={(v) => set('location', v)} />
        <Chips label="Role" options={ROLE} value={f.role} onChange={(v) => set('role', v)} />
        <Chips label="Published salary (no upper limit)" options={SAL} value={f.salary} onChange={(v) => set('salary', v)} />
        <button className="btn small" onClick={() => { setF(DEFAULT); try { sessionStorage.removeItem('jobFilters'); } catch { /* ignore */ } }}>Reset filters</button>
      </div>

      {loading ? <Loading /> : error ? <ErrorBox error={error} onRetry={reload} /> : !data.jobs.length ? <Empty>No jobs match these filters.</Empty> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Score</th><th>Company / role</th><th>Location</th><th>Exp.</th><th>Type</th><th>Salary</th><th>Status</th><th>Posted</th><th>Source</th><th>Links</th></tr></thead>
            <tbody>
              {data.jobs.map((j) => (
                <tr key={j.job_id} className="clickable" onClick={() => go('job', j.job_id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && go('job', j.job_id)}>
                  <td><ScorePill s={j.score} /><div className="muted small">{j.confidence}</div></td>
                  <td><strong>{j.title}</strong>{j.is_new && <span className="badge new">new</span>}<div className="muted">{j.company}{j.intermediary && ' · via intermediary'}</div>
                    {j.application && <span className="badge app">{j.application.status.replace(/_/g, ' ')}</span>}{j.user_status === 'not_suitable' && <span className="badge cat-ineligible">not suitable (you)</span>}</td>
                  <td>{(j.location || []).join('; ').slice(0, 60) || '—'}<div className="muted small">{j.work_mode}</div></td>
                  <td>{j.experience == null ? '—' : `${j.experience}+ yrs`}<div className="muted small">{j.experience_strictness}</div></td>
                  <td>{j.employment_type.replace(/_/g, ' ')}</td>
                  <td>{j.salary ? <>{j.salary.bucket}<div className="muted small">{j.salary.provenance === 'intermediary_published' ? 'recruiter-published' : j.salary.provenance === 'employer_confirmed' ? 'employer-published' : j.salary.provenance}</div></> : <span className="muted">undisclosed</span>}</td>
                  <td><CategoryBadge c={j.category} /><br /><VerifyBadge v={j.verification} /></td>
                  <td>{freshness(j.posted)}</td>
                  <td className="small">{j.source}</td>
                  <td onClick={(e) => e.stopPropagation()}><ExtLink href={j.apply_url}>Apply page ↗</ExtLink></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
