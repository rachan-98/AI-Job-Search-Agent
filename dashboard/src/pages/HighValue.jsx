import { api, go } from '../api.js';
import { useLoad, Loading, ErrorBox, Empty, ScorePill, CategoryBadge } from '../components.jsx';

const GROUPS = [
  ['strong', 'Strong & exceptional matches'], ['pay_8', 'Published pay ≥ 8 LPA'], ['pay_10', 'Published pay ≥ 10 LPA'], ['pay_15', 'Published pay ≥ 15 LPA'],
  ['pay_20', 'Published pay ≥ 20 LPA'], ['pay_30', 'Published pay ≥ 30 LPA'], ['undisclosed_high_value', 'High-value companies — pay undisclosed'],
  ['leadership', 'Selective technical leadership'], ['stretch', 'Promising stretch opportunities'],
];

export default function HighValue() {
  const [d, { loading, error, reload }] = useLoad(() => api.get('/api/high-value'));
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <section>
      <div className="page-head"><h1>High-value opportunities</h1></div>
      <p className="muted">{d.note} Only eligible roles are shown.</p>
      {GROUPS.map(([k, label]) => (
        <div className="card" key={k}>
          <h2>{label} <span className="count">{d[k].length}</span></h2>
          {!d[k].length ? <Empty>None right now.</Empty> : (
            <ul className="job-list">{d[k].map((j) => (
              <li key={j.job_id}><button className="link" onClick={() => go('job', j.job_id)}><ScorePill s={j.score} /> <strong>{j.title}</strong> — {j.company}</button>
                <CategoryBadge c={j.category} /> <span className="muted small">{(j.location || []).join('; ').slice(0, 50)} · {j.salary ? `${j.salary.bucket} (${j.salary.provenance === 'intermediary_published' ? 'recruiter-published' : 'employer-published'})` : 'pay not disclosed'}</span></li>
            ))}</ul>
          )}
        </div>
      ))}
    </section>
  );
}
