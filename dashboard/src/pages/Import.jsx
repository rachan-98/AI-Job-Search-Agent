import { useState } from 'react';
import { api, fmtDate } from '../api.js';
import { useLoad, Loading, ErrorBox, Empty, ExtLink } from '../components.jsx';

const MODES = [
  ['single', 'One job', 'Paste one job description. Add company and title below (or as "Company:" / "Title:" lines at the top).'],
  ['multi', 'Several jobs', 'Paste several jobs separated by a line containing ---. Each job needs "Company:" and "Title:" lines at the top.'],
  ['csv', 'CSV file', 'Columns: company,title,location,url,description (optional: posted,source). Choose a file or paste CSV text.'],
  ['urls', 'Links / job alerts', 'One URL per line, optionally "URL | Company | Title". Greenhouse/Lever/Ashby/Workable/Recruitee links use official APIs, other public pages respect robots.txt, and LinkedIn/Naukri/Cutshort/Foundit/Indeed/Wellfound/Instahyre links are saved as leads for you to open.'],
];

export default function ImportPage({ notify }) {
  const [mode, setMode] = useState('single');
  const [content, setContent] = useState('');
  const [meta, setMeta] = useState({ company: '', title: '', location: '', url: '', source: '' });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [leads, { loading, error, reload }] = useLoad(() => api.get('/api/leads'));

  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setResult(null);
    try {
      const r = await api.post('/api/import', { mode, content, ...(mode === 'single' ? meta : {}) });
      setResult(r); notify(r.ok ? 'Import finished' : 'Import finished with errors', r.ok ? 'ok' : 'err'); reload();
    } catch (err) { setResult({ ok: false, output: [err.message] }); notify(err.message, 'err'); } finally { setBusy(false); }
  };
  const onFile = (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    if (file.size > 1_500_000) { notify('File too large (max 1.5 MB)', 'err'); return; }
    const r = new FileReader(); r.onload = () => setContent(String(r.result)); r.readAsText(file);
  };
  const setLead = async (url, status) => { try { await api.post('/api/leads/status', { url, status }); reload(); } catch (e) { notify(e.message, 'err'); } };

  return (
    <section>
      <div className="page-head"><h1>Import jobs & leads</h1></div>
      <p className="muted">For platforms that don't allow automated access (LinkedIn, Naukri, Cutshort, Foundit, Indeed, Wellfound, Instahyre), copy the job text yourself and import it here. Imports are normalised, de-duplicated, checked for eligibility and scored against your profile.</p>
      <form className="card" onSubmit={submit}>
        <div role="tablist" className="tabs">
          {MODES.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={mode === k} className={mode === k ? 'tab on' : 'tab'} onClick={() => { setMode(k); setResult(null); }}>{l}</button>)}
        </div>
        <p className="muted small">{MODES.find(([k]) => k === mode)[2]}</p>
        {mode === 'single' && (
          <div className="row wrap">
            {['company', 'title', 'location', 'url', 'source'].map((k) => <label key={k}>{k[0].toUpperCase() + k.slice(1)}{k === 'source' && ' (e.g. linkedin)'}<input value={meta[k]} onChange={(e) => setMeta({ ...meta, [k]: e.target.value })} /></label>)}
          </div>
        )}
        {mode === 'csv' && <label>CSV file<input type="file" accept=".csv,text/csv" onChange={onFile} /></label>}
        <label>{mode === 'urls' ? 'Links' : 'Job text'}<textarea rows={12} value={content} onChange={(e) => setContent(e.target.value)} required /></label>
        <button className="btn primary" disabled={busy || content.trim().length < 10}>{busy ? 'Importing…' : 'Import'}</button>
      </form>
      {result && (
        <div className={`card ${result.ok ? '' : 'error-card'}`}>
          <h2>Import result</h2>
          <pre className="log">{(result.output || []).join('\n') || 'No output'}</pre>
          <a href="#/jobs">View jobs →</a>
        </div>
      )}

      <h2>Manual leads</h2>
      <p className="muted small">Found via web search or link imports on restricted platforms. Not verified by the agent. Open each one yourself; if it's live, paste the text above.</p>
      {loading ? <Loading /> : error ? <ErrorBox error={error} onRetry={reload} /> : !leads.leads.length ? <Empty>No leads.</Empty> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Company / role</th><th>Status</th><th>Added</th><th>Link</th><th>Actions</th></tr></thead>
          <tbody>{leads.leads.map((l) => (
            <tr key={l.url}>
              <td><strong>{l.title || '?'}</strong><div className="muted">{l.company || '?'}</div><div className="muted small">{l.note}</div></td>
              <td>{l.status.replace(/_/g, ' ')}</td><td>{fmtDate(l.added_at)}</td>
              <td><ExtLink href={l.url}>Open ↗</ExtLink></td>
              <td className="actions">
                <button className="btn small" onClick={() => setLead(l.url, 'imported')}>Imported</button>
                <button className="btn small" onClick={() => setLead(l.url, 'not_relevant')}>Not relevant</button>
                <button className="btn small" onClick={() => setLead(l.url, 'reviewed')}>Reviewed</button>
              </td>
            </tr>))}</tbody>
        </table></div>
      )}
    </section>
  );
}
