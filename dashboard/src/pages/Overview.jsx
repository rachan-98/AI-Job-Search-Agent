import { api, fmtDateTime } from '../api.js';
import { useLoad, Loading, ErrorBox, Stat } from '../components.jsx';

export default function Overview() {
  const [s, { loading, error, reload }] = useLoad(() => api.get('/api/stats'));
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <section>
      <div className="page-head"><h1>Overview</h1><button className="btn" onClick={reload}>Refresh</button></div>

      <h2>Discovery</h2>
      <div className="stats">
        <Stat label="Registered companies" value={s.registered_companies} />
        <Stat label="Verified company sources" value={s.verified_company_sources} />
        <Stat label="Discovered vacancies" value={s.total_discovered_vacancies} hint={`${s.relevant_vacancies} relevant to your profile`} />
        <Stat label="Verified active" value={s.verified_active_vacancies} hint={`${s.listed_in_employer_feed} more listed in employer feeds`} />
        <Stat label="Manual leads" value={s.manual_leads} hint="open these yourself" />
      </div>

      <h2>Matches</h2>
      <div className="stats">
        <Stat label="Suitable opportunities" value={s.suitable_opportunities} tone="accent" hint="score ≥ 60, eligible" />
        <Stat label="Exceptional" value={s.exceptional_matches} />
        <Stat label="Strong" value={s.strong_matches} />
        <Stat label="Good" value={s.good_matches} />
        <Stat label="Manual review" value={s.manual_review} />
        <Stat label="High-value stretch" value={s.high_value_stretch} />
        <Stat label="Published pay ≥ 10 LPA" value={s.published_pay_10_lpa_plus} hint="eligible roles only" />
        <Stat label="Internships" value={s.internships} hint="listed separately" />
        <Stat label="Verify first" value={s.verification_pending} />
      </div>

      <h2>Applications</h2>
      <div className="stats">
        <Stat label="Tracked" value={s.applications_total} />
        <Stat label="Prepared" value={s.applications_prepared} />
        <Stat label="Submitted" value={s.applications_submitted} tone="accent" />
        <Stat label="Recruiter responses" value={s.recruiter_responses} />
        <Stat label="Interviews" value={s.interviews_scheduled} />
        <Stat label="Offers" value={s.offers_received} />
        <Stat label="Rejections" value={s.rejections} />
        <Stat label="Follow-ups due" value={s.pending_follow_ups} tone={s.pending_follow_ups ? 'warn' : ''} />
      </div>

      <h2>Latest discovery run</h2>
      {s.latest_run ? (
        <div className="card">
          <p>{fmtDateTime(s.latest_run.started_at)} · {s.latest_run.companies} companies · {s.latest_run.fetched.toLocaleString('en-IN')} postings fetched · {s.latest_run.relevant} relevant · {s.latest_run.new} new</p>
          {s.source_failures.length ? (
            <ul className="plain">{s.source_failures.map((f, i) => <li key={i} className="warn-text">⚠️ {f.source}: {f.error} ×{f.count}</li>)}</ul>
          ) : <p className="muted">No source failures in the latest run.</p>}
          <a className="btn" href="#/sources">Run discovery →</a>
        </div>
      ) : <p className="muted">No discovery run yet. <a href="#/sources">Run one</a>.</p>}
    </section>
  );
}
