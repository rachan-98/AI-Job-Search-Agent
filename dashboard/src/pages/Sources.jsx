import { useEffect, useState } from 'react';
import { api, fmtDateTime } from '../api.js';
import { useLoad, Loading, ErrorBox, ExtLink } from '../components.jsx';

const MODES = [
  ['incremental', 'Incremental discovery', 'Searches companies not searched in the last 6 hours, skips unchanged feeds, re-scores, verifies the top 25 and writes a report. Usually 1–3 minutes.'],
  ['remote', 'Remotive (remote jobs)', 'Public Remotive API, 3 queries spaced 35 s apart per its terms. About 1–2 minutes.'],
  ['verify', 'Re-verify top jobs', 'Re-checks application pages for the top 40 jobs.'],
  ['report', 'Re-score & report', 'Recalculates scores with your current profile. Fast, no network.'],
];

export default function Sources({ notify }) {
  const [data, { loading, error, reload }] = useLoad(() => api.get('/api/companies'));
  const [runs, runsState] = useLoad(() => api.get('/api/runs'));
  const [status, setStatus] = useState(null);
  const [filter, setFilter] = useState('');
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let timer; let alive = true;
    const poll = async () => {
      try { const s = await api.get('/api/discovery/status'); if (!alive) return; setStatus(s); if (s.running) timer = setTimeout(poll, 2000); else if (status?.running) { reload(); runsState.reload(); } } catch { /* ignore */ }
    };
    poll();
    return () => { alive = false; clearTimeout(timer); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status?.running]);

  const start = async (mode) => {
    try { await api.post('/api/discovery/run', { mode }); notify('Started'); setStatus({ running: true, log: [] }); } catch (e) { notify(e.message, 'err'); }
  };

  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const companies = data.companies.filter((c) => (showAll || c.verified) && `${c.name} ${c.ats} ${c.token}`.toLowerCase().includes(filter.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <section>
      <div className="page-head"><h1>Companies & sources</h1></div>
      <div className="card">
        <h2>Run discovery</h2>
        <p className="muted small">Uses the existing pipeline. Only one run at a time. It respects rate limits and source restrictions, and never applies anywhere.</p>
        <div className="mode-grid">
          {MODES.map(([k, l, d]) => <div key={k} className="mode"><button className="btn primary" disabled={status?.running} onClick={() => start(k)}>{l}</button><p className="muted small">{d}</p></div>)}
        </div>
        {status && (status.running || status.log?.length > 0) && (
          <div>
            <p role="status">{status.running ? <><span className="spinner" aria-hidden="true" /> Running {status.kind}…</> : `Finished ${fmtDateTime(status.finished_at)} (exit ${status.exit_code})`}</p>
            <pre className="log">{(status.log || []).join('\n')}</pre>
          </div>
        )}
      </div>

      <div className="card">
        <h2>Recent runs</h2>
        {runsState.loading ? <Loading /> : runsState.error ? <ErrorBox error={runsState.error} /> : (
          <div className="table-wrap"><table className="table compact">
            <thead><tr><th>Started</th><th>Companies</th><th>Fetched</th><th>Relevant</th><th>New</th><th>Unchanged feeds</th><th>Failures</th></tr></thead>
            <tbody>{runs.runs.map((r) => <tr key={r.started_at}><td>{fmtDateTime(r.started_at)}</td><td>{r.companies}</td><td>{r.totals.fetched}</td><td>{r.totals.relevant}</td><td>{r.totals.new}</td><td>{r.totals.unchanged_feeds || 0}</td><td className={r.failures.length ? 'warn-text' : ''}>{r.failures.map((f) => `${f.name}: ${f.error}`).join('; ') || '—'}</td></tr>)}</tbody>
          </table></div>
        )}
      </div>

      <div className="card">
        <div className="page-head"><h2>Companies ({companies.length})</h2>
          <div className="row"><input type="search" aria-label="Filter companies" placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} /><label className="inline"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> include boards not found</label></div></div>
        <div className="table-wrap"><table className="table compact">
          <thead><tr><th>Company</th><th>Platform</th><th>Status</th><th>Relevant / total</th><th>Last searched</th><th>Last verified</th><th>Careers page</th></tr></thead>
          <tbody>{companies.map((c) => (
            <tr key={c.key}><td><strong>{c.name}</strong>{c.flags?.includes('intermediary') && <span className="badge">intermediary</span>}<div className="muted small">{c.type} · {(c.domains || []).join(', ')}</div></td>
              <td>{c.ats}</td><td className={c.verified ? '' : 'warn-text'}>{c.probe_status}{c.probe_error ? ` (${c.probe_error})` : ''}</td>
              <td>{c.last_relevant_count ?? '—'} / {c.last_job_count ?? '—'}</td><td>{fmtDateTime(c.last_searched)}</td><td>{fmtDateTime(c.last_verified)}</td><td><ExtLink href={c.careers_page}>Open ↗</ExtLink></td></tr>
          ))}</tbody>
        </table></div>
      </div>

      <div className="card">
        <h2>Sources</h2>
        <div className="table-wrap"><table className="table compact">
          <thead><tr><th>Source</th><th>Access</th><th>Enabled</th><th>Status / restrictions</th></tr></thead>
          <tbody>{data.sources.map((s) => <tr key={s.id}><td><strong>{s.name || s.id}</strong></td><td>{s.access_mode}</td><td>{s.enabled ? 'yes' : 'no'}</td><td className="small">{s.automation_status}{s.findings ? ` — ${s.findings}` : ''}{s.test_result ? ` · Test: ${s.test_result}` : ''}</td></tr>)}</tbody>
        </table></div>
      </div>
    </section>
  );
}
