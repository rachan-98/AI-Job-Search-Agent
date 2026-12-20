import { useState } from 'react';
import { api, fmtDateTime, go } from '../api.js';
import { useLoad, Loading, ErrorBox, CopyButton } from '../components.jsx';

const REPORT_LABEL = { customization_report: 'Customization report', requirements_coverage: 'Requirement coverage & ATS', cover_letter: 'Cover letter', messages: 'Recruiter / referral messages', screening_answers: 'Screening answers', interview_prep: 'Interview prep', submission_checklist: 'Submission checklist' };
export const fileUrl = (id, v, name, download) => `/api/packages/${id}/${v}/file?name=${encodeURIComponent(name)}${download ? '&download=1' : ''}`;

/** Split Markdown into ## sections for copying. Rendered as plain text (no HTML). */
export function mdSections(md) {
  const out = []; let cur = { title: 'Overview', body: [] };
  for (const line of md.split('\n')) { if (/^##\s/.test(line)) { out.push(cur); cur = { title: line.replace(/^##\s*/, ''), body: [] }; } else if (!/^#\s/.test(line)) cur.body.push(line); }
  out.push(cur);
  return out.map((s) => ({ ...s, text: s.body.join('\n').trim() })).filter((s) => s.text);
}

function TextDoc({ id, version, name }) {
  const [txt, st] = useLoad(() => fetch(fileUrl(id, version, name)).then((r) => { if (!r.ok) throw new Error('Could not load file'); return r.text(); }), [id, version, name]);
  if (st.loading) return <Loading />;
  if (st.error) return <ErrorBox error={st.error} />;
  return (
    <div>
      <div className="row between"><span className="muted small">{name}</span><CopyButton text={txt} label="Copy all" /></div>
      {mdSections(txt).map((s, i) => <div key={i} className="prep-section"><div className="row between"><h3>{s.title}</h3><CopyButton text={s.text.replace(/\*\*/g, '').replace(/^_|_$/gm, '')} /></div><pre className="prep-text">{s.text}</pre></div>)}
    </div>
  );
}

export default function PackageView({ arg, notify }) {
  const id = arg;
  const [m, { loading, error, reload }] = useLoad(() => api.get(`/api/packages/${id}`), [id]);
  const [cats] = useLoad(() => api.get(`/api/resume/categories${m?.job_id ? `?job_id=${encodeURIComponent(m.job_id)}` : ''}`), [m?.job_id]);
  const [sel, setSel] = useState(null);
  const [tab, setTab] = useState('pdf');
  const [busy, setBusy] = useState(false);
  const [opt, setOpt] = useState({ category: '', final: false, accept: false, approve: false, submitConfirm: false, evidence: '' });
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const v = m.versions.find((x) => x.version === sel) || m.versions[m.versions.length - 1];
  const isCategory = id.startsWith('category-');
  const run = async (fn, okMsg) => { setBusy(true); try { await fn(); notify(okMsg); reload(); } catch (e) { notify(e.message, 'err'); } finally { setBusy(false); } };
  const regenerate = () => run(() => (isCategory
    ? api.post('/api/resumes', { category: v.category, final: opt.final, accept_timeline: opt.accept })
    : api.post('/api/packages', { job_id: m.job_id, category: opt.category || v.category, final: opt.final, accept_timeline: opt.accept })).then((r) => setSel(r.version.version)), 'New version generated');
  const timelineOpen = cats && !cats.timeline.resolved;

  return (
    <section>
      <button className="link back" onClick={() => go(m.job_id ? 'job' : 'resumes', m.job_id || undefined)}>← Back</button>
      <div className="page-head"><div><h1>{m.company ? `${m.company} — ` : ''}{m.title}</h1><p className="muted">Package {m.package_id}{m.application_url && <> · <a href={m.application_url} target="_blank" rel="noopener noreferrer">Application page ↗</a></>}</p></div></div>

      <div className="card">
        <h2>Versions</h2>
        <div className="row wrap">{m.versions.map((x) => (
          <button key={x.version} className={`tab ${x.version === v.version ? 'on' : ''}`} onClick={() => setSel(x.version)}>
            {x.version} · {x.category}{x.draft ? ' · draft' : ' · final'}{x.approved ? ' · ✓ approved' : ''}{x.submitted ? ' · ✓ submitted' : ''}
          </button>))}</div>
        <p className="small">Created {fmtDateTime(v.created_at)} · {v.pages} page(s) · keyword alignment {v.scores.keyword_alignment_pct ?? '–'}% · formatting {v.scores.formatting_pct}% · job match {v.scores.job_match ?? '–'} <span className="muted">(internal checks, not an employer ATS score)</span></p>
        {v.draft && <p className="warn-text small">DRAFT: the employment timeline (previous designation / Team Lead promotion date) is unconfirmed. Drafts are watermarked and cannot be approved.</p>}
        {v.validation?.warnings?.length > 0 && <ul className="plain small warn-text">{v.validation.warnings.map((w, i) => <li key={i}>⚠️ {w}</li>)}</ul>}
        {v.submitted && <p className="small">Submitted {fmtDateTime(v.submitted.at)} · evidence: {v.submitted.evidence} · this version is locked.</p>}
        <div className="actions">
          <a className="btn" href={fileUrl(id, v.version, v.files.pdf, true)}>Download PDF</a>
          <a className="btn" href={fileUrl(id, v.version, v.files.source_html, true)}>Download editable source (HTML)</a>
          <a className="btn" href={fileUrl(id, v.version, v.files.ats_text)} target="_blank" rel="noopener noreferrer">ATS plain text ↗</a>
        </div>
      </div>

      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'pdf'} className={tab === 'pdf' ? 'tab on' : 'tab'} onClick={() => setTab('pdf')}>Preview</button>
        {Object.entries(v.reports).map(([k, name]) => <button key={k} role="tab" aria-selected={tab === name} className={tab === name ? 'tab on' : 'tab'} onClick={() => setTab(name)}>{REPORT_LABEL[k] || k}</button>)}
      </div>
      <div className="card">
        {tab === 'pdf' ? <iframe title="Resume preview" className="pdf-frame" src={fileUrl(id, v.version, v.files.pdf)} /> : <TextDoc id={id} version={v.version} name={tab} />}
      </div>

      <div className="grid-2">
        <div className="card">
          <h2>Regenerate</h2>
          <p className="muted small">Creates a new version. Earlier versions, and especially submitted ones, are never overwritten.</p>
          {cats && !isCategory && <label>Resume category<select value={opt.category || v.category} onChange={(e) => setOpt({ ...opt, category: e.target.value })}>{cats.categories.map((c) => <option key={c.id} value={c.id}>{c.label}{c.id === cats.suggested ? ' (suggested)' : ''}</option>)}</select></label>}
          <label className="inline"><input type="checkbox" checked={opt.final} onChange={(e) => setOpt({ ...opt, final: e.target.checked })} /> Final version (no DRAFT banner)</label>
          {opt.final && timelineOpen && <label className="inline warn-box"><input type="checkbox" checked={opt.accept} onChange={(e) => setOpt({ ...opt, accept: e.target.checked })} /> I confirm the resume-reported title "Team Lead (Full Stack Developer), Jul 2026 – Present" is acceptable to submit as is</label>}
          <button className="btn primary" disabled={busy || (opt.final && timelineOpen && !opt.accept)} onClick={regenerate}>{busy ? 'Generating…' : 'Generate new version'}</button>
        </div>
        {!isCategory && (
          <div className="card">
            <h2>Approve & record submission</h2>
            {!v.approved ? (
              <>
                <label className="inline"><input type="checkbox" checked={opt.approve} onChange={(e) => setOpt({ ...opt, approve: e.target.checked })} /> I reviewed this version and approve it as ready for submission</label>
                <button className="btn primary" disabled={busy || v.draft || !opt.approve} onClick={() => run(() => api.post(`/api/packages/${id}/approve`, { version: v.version, confirmed: true }), 'Version approved')}>Approve {v.version}</button>
                {v.draft && <p className="muted small">Generate a final version first.</p>}
              </>
            ) : !v.submitted ? (
              <>
                <p className="small">Approved {fmtDateTime(v.approved.at)}. Apply yourself on the employer's page, then record it here.</p>
                <label>Evidence (confirmation email / reference)<input value={opt.evidence} onChange={(e) => setOpt({ ...opt, evidence: e.target.value })} /></label>
                <label className="inline"><input type="checkbox" checked={opt.submitConfirm} onChange={(e) => setOpt({ ...opt, submitConfirm: e.target.checked })} /> I submitted this application myself using {v.version}</label>
                <button className="btn primary" disabled={busy || !opt.submitConfirm || opt.evidence.trim().length < 5} onClick={() => run(() => api.post(`/api/packages/${id}/submitted`, { version: v.version, confirmed: true, evidence: opt.evidence }), 'Submission recorded')}>Record submission</button>
              </>
            ) : <p>✓ Submitted and locked.</p>}
          </div>
        )}
      </div>
    </section>
  );
}
