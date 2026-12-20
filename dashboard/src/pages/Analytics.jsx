import { api } from '../api.js';
import { useLoad, Loading, ErrorBox, Stat } from '../components.jsx';

const pct = (v) => (v == null ? '—' : `${v}%`);
function Breakdown({ title, rows }) {
  if (!rows.length) return null;
  return (
    <div className="card"><h3>{title}</h3>
      <table className="table"><thead><tr><th>Group</th><th>Submitted</th><th>Responded</th><th>Interviews</th><th>Response rate</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.key}><td>{r.key}</td><td>{r.submitted}</td><td>{r.responded}</td><td>{r.interviews}</td><td>{pct(r.response_rate)}</td></tr>)}</tbody></table>
    </div>
  );
}

export default function Analytics() {
  const [a, { loading, error, reload }] = useLoad(() => api.get('/api/analytics'));
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const t = a.totals;
  return (
    <section>
      <div className="page-head"><h1>Career analytics</h1><button className="btn small" onClick={reload}>Refresh</button></div>
      <p className="muted">Calculated only from your recorded applications and stored jobs. No estimates or sample data.</p>
      {a.sample_note && <div className="state">{a.sample_note}</div>}
      <div className="stats">
        <Stat label="Submitted" value={t.submitted} /><Stat label="Responses" value={t.responded} hint={pct(a.rates.response_rate)} />
        <Stat label="Interviews" value={t.interviews} hint={pct(a.rates.interview_rate)} /><Stat label="Offers" value={t.offers} />
        <Stat label="Rejections" value={t.rejections} /><Stat label="Follow-ups due" value={t.pending_follow_ups} />
        <Stat label="Messages sent" value={a.outreach.sent} hint={`${a.outreach.drafted} drafted · ${a.outreach.approved} approved`} />
      </div>
      <h2>Recommendations</h2>
      <ul>{a.recommendations.map((r, i) => <li key={i}>{r}</li>)}</ul>
      <Breakdown title="By source" rows={a.by_source} />
      <Breakdown title="By role" rows={a.by_role_category} />
      <Breakdown title="By location" rows={a.by_location} />
      <Breakdown title="By resume version" rows={a.by_resume_version} />
      <div className="grid-2">
        <div className="card"><h3>Published pay — live relevant jobs</h3><ul>{Object.entries(a.published_compensation).map(([k, v]) => <li key={k}>{k}: {v}</li>)}<li>Not published: {a.undisclosed_compensation}</li></ul></div>
        <div className="card"><h3>Missing skills — your suitable target roles ({a.target_roles_considered})</h3><ul>{a.missing_skills.map((s) => <li key={s.key}>{s.key} ({s.count})</li>)}</ul><p className="small muted">Only these drive the skill plan.</p></div>
        <div className="card"><h3>Missing skills — other / ineligible roles</h3><ul>{a.missing_skills_other_roles.map((s) => <li key={s.key}>{s.key} ({s.count})</li>)}</ul><p className="small muted">Shown for context only; not a priority.</p></div>
        <div className="card"><h3>Most common eligibility blockers</h3><ul>{a.eligibility_blockers.map((s) => <li key={s.key}>{s.key} ({s.count})</li>)}</ul><p className="small muted">G-EXP = years of experience, G-EDU = degree, G-CONFIRM = production TypeScript, G-REVIEW = written review.</p></div>
      </div>
      <p className="small muted">Based on {a.relevant_jobs_considered} live jobs scoring 50+. Scores are custom relevance scores, not hiring probabilities.</p>
    </section>
  );
}
