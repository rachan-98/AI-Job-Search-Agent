import { useState } from 'react';
import { api, fmtDate, fmtDateTime, freshness, go } from '../api.js';
import { useLoad, Loading, ErrorBox, CategoryBadge, VerifyBadge, ScorePill, ExtLink } from '../components.jsx';
import StatusControl from './StatusControl.jsx';

/** Readiness checklist: what must be true before YOU submit. Nothing here submits anything. */
function ReadinessCard({ job, refreshKey }) {
  const [r, st] = useLoad(() => api.get(`/api/jobs/${encodeURIComponent(job.job_id)}/readiness`), [job.job_id, refreshKey]);
  if (st.loading) return <Loading />;
  if (st.error) return <ErrorBox error={st.error} onRetry={st.reload} />;
  return (
    <div className="card">
      <div className="row between"><h2>Application readiness</h2><span className={`badge ${r.ready ? 'cat-strong' : 'cat-manual_review'}`}>{r.ready ? 'Ready for you to apply' : `${r.blocking.length} step(s) left`}</span></div>
      <ul className="plain">{r.items.map((i) => <li key={i.id}>{i.ok ? '✅' : '⬜'} <strong>{i.label}</strong> <span className="muted small">{i.detail}</span></li>)}</ul>
      {r.warnings.length > 0 && <ul className="plain small warn-text">{r.warnings.map((w, k) => <li key={k}>⚠️ {w}</li>)}</ul>}
      <p className="small">When everything is ticked: open the application page, upload the approved resume, use the screening answers, and click Submit yourself. Then record the submission on the package page; a follow-up date is set for 7 days later.</p>
      <a className="btn" href={r.apply_url} target="_blank" rel="noopener noreferrer">Open application page ↗</a>
    </div>
  );
}

/** Application package generation for this job (resume + cover letter + messages + screening answers + reports). */
function PackagePanel({ job, notify }) {
  const [cats] = useLoad(() => api.get(`/api/resume/categories?job_id=${encodeURIComponent(job.job_id)}`), [job.job_id]);
  const [pk, pkState] = useLoad(() => api.get(`/api/packages?job_id=${encodeURIComponent(job.job_id)}`), [job.job_id]);
  const [category, setCategory] = useState('');
  const [busy, setBusy] = useState(false);
  const blocked = ['ineligible', 'closed'].includes(job.match?.category);
  const generate = async () => {
    setBusy(true);
    try { const r = await api.post('/api/packages', { job_id: job.job_id, category: category || cats?.suggested }); notify(`Package ${r.version.version} generated`); pkState.reload(); go('package', r.package_id); }
    catch (e) { notify(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <div className="card">
      <h2>Application package</h2>
      {blocked ? <p className="muted">Not generated: this job is {job.match.category}. Packages are prepared only for eligible jobs.</p> : (
        <>
          <p className="muted small">Generates a tailored, fact-checked resume PDF, editable source, ATS text, cover letter, recruiter and referral messages, screening answers, interview notes and a submission checklist. Nothing is sent or submitted.</p>
          {cats && (
            <div className="row wrap">
              <label>Resume category<select value={category || cats.suggested || ''} onChange={(e) => setCategory(e.target.value)}>{cats.categories.map((c) => <option key={c.id} value={c.id}>{c.label}{c.id === cats.suggested ? ' (suggested)' : ''}</option>)}</select></label>
              <button className="btn primary" disabled={busy} onClick={generate}>{busy ? 'Generating…' : 'Generate application package'}</button>
            </div>
          )}
          {cats && !cats.timeline.resolved && <p className="warn-text small">Resumes are DRAFTS until your previous designation and Team Lead promotion date are confirmed (Q-001/Q-002).</p>}
        </>
      )}
      {pk?.packages?.length > 0 && <ul className="plain">{pk.packages.map((p) => <li key={p.package_id}><a href={`#/package/${p.package_id}`}>{p.versions.length} version(s): latest {p.versions.at(-1).version} ({p.versions.at(-1).draft ? 'draft' : 'final'}{p.versions.some((v) => v.approved) ? ', approved' : ''}{p.versions.some((v) => v.submitted) ? ', submitted' : ''})</a></li>)}</ul>}
    </div>
  );
}

const COMP_LABEL = { technical_skill_alignment: 'Technical skills', experience_and_eligibility: 'Experience & eligibility', relevant_project_experience: 'Project relevance', role_and_responsibility_compatibility: 'Role compatibility', salary_compatibility: 'Salary', location_and_work_mode: 'Location & work mode', career_growth_potential: 'Career growth' };

export default function JobDetail({ arg, notify }) {
  const [d, { loading, error, reload }] = useLoad(() => api.get(`/api/jobs/${encodeURIComponent(arg)}`), [arg]);
  const [statusDefs] = useLoad(() => api.get('/api/statuses'));
  const [note, setNote] = useState('');
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [busy, setBusy] = useState(false);
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const { job: j, review, user_action: ua, application: app, prep_files: prep } = d;
  const m = j.match || {};

  const act = async (action, extra = {}) => {
    setBusy(true);
    try { await api.post(`/api/jobs/${encodeURIComponent(j.job_id)}/action`, { action, note: note || undefined, ...extra }); notify(`Saved: ${action.replace('_', ' ')}`); setNote(''); setConfirmApprove(false); reload(); }
    catch (e) { notify(e.message, 'err'); } finally { setBusy(false); }
  };

  return (
    <section className="detail">
      <button className="link back" onClick={() => go('jobs')}>← Back to jobs</button>
      <div className="page-head">
        <div>
          <h1>{j.job_title}</h1>
          <p className="muted">{j.company_name}{(j.company_flags || []).includes('intermediary') && ' · posted by a recruiting intermediary'} · {(j.location || []).join('; ') || 'location not stated'} · {j.work_mode} · {j.employment_type.replace(/_/g, ' ')}</p>
        </div>
        <div className="head-score"><ScorePill s={m.overall_match_score} /><CategoryBadge c={m.category} /></div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h2>Recommendation</h2>
          <p><strong>{(m.recommended_decision || '').replace(/_/g, ' ')}</strong> — {m.decision_reason}</p>
          {(m.category_notes || []).map((n, i) => <p key={i} className="muted">{n}</p>)}
          {review?.notes && <p><strong>Claude review:</strong> {review.notes}</p>}
          {review?.eligibility_reason && <p className="warn-text"><strong>Eligibility note:</strong> {review.eligibility_reason}</p>}
          {(m.depends_on_open_questions || []).length > 0 && <p className="warn-text">Depends on open questions: {m.depends_on_open_questions.join('; ')}</p>}
          <div className="actions">
            <a className="btn" href={j.source_url} target="_blank" rel="noopener noreferrer">Open original posting ↗</a>
            <a className="btn" href={j.direct_application_url} target="_blank" rel="noopener noreferrer">Open application page ↗</a>
          </div>
          <p className="muted small">Opening a page never submits anything. After you apply yourself, record it under Application status with your confirmation reference.</p>
        </div>

        <div className="card">
          <h2>Your actions</h2>
          {ua?.status === 'not_suitable' && <p className="warn-text">You marked this not suitable: {ua.reason} <button className="link" onClick={() => act('restore')}>Undo</button></p>}
          <label>Note / reason<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note (required for 'Not suitable')" /></label>
          <div className="actions">
            {!app && <button className="btn primary" disabled={busy} onClick={() => act('shortlist')}>Shortlist</button>}
            {(!app || ['shortlisted', 'under_review'].includes(app.status)) && (
              <>
                <label className="inline"><input type="checkbox" checked={confirmApprove} onChange={(e) => setConfirmApprove(e.target.checked)} /> I approve preparing this application</label>
                <button className="btn" disabled={busy || !confirmApprove} onClick={() => act('approve', { confirmed: true })}>Approve for preparation</button>
              </>
            )}
            <button className="btn danger" disabled={busy || !note.trim()} onClick={() => act('not_suitable')}>Mark not suitable</button>
            <button className="btn" disabled={busy || !note.trim()} onClick={() => act('note')}>Add note</button>
          </div>
          {(ua?.notes || []).length > 0 && <ul className="plain small">{ua.notes.map((n, i) => <li key={i}>{fmtDateTime(n.at)} — {n.text}</li>)}</ul>}
          {app && statusDefs && (
            <div className="sub">
              <h3>Application status</h3>
              <StatusControl app={app} defs={statusDefs} notify={notify} onChange={reload} />
            </div>
          )}
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h2>Match breakdown</h2>
          <p className="muted">Ranking score {m.overall_match_score} (fit on known data {m.fit_on_known_data}) · data completeness {m.information_completeness}% · confidence {m.confidence_level}. A custom relevance score, not an ATS score or hiring probability.</p>
          <table className="table compact">
            <tbody>{Object.entries(m.score_breakdown || {}).map(([k, c]) => <tr key={k}><td>{COMP_LABEL[k] || k}</td><td>{c.points == null ? 'unknown' : `${c.points} / ${c.max}`}</td></tr>)}</tbody>
          </table>
          <h3>Eligibility checks</h3>
          <ul className="plain small">{Object.entries(m.gate_results || {}).map(([g, v]) => <li key={g}><span className={`gate g-${v}`}>{v}</span> {g}{m.gate_notes?.[g] ? ` — ${m.gate_notes[g]}` : ''}</li>)}</ul>
        </div>
        <div className="card">
          <h2>Skills & evidence</h2>
          <p><strong>Required skills you have:</strong> {(m.matching_skills || []).join(', ') || '—'}</p>
          <p><strong>Partial (AI-assisted / basic):</strong> {(m.partially_matching_skills || []).join(', ') || '—'}</p>
          <p><strong>Missing required:</strong> {(m.missing_required_skills || []).join(', ') || 'none detected'}</p>
          <p><strong>Preferred you have / missing:</strong> {(m.preferred_skills_possessed || []).join(', ') || '—'} / {(m.missing_preferred_skills || []).join(', ') || '—'}</p>
          <p><strong>Project evidence:</strong></p>
          <ul className="plain small">{(m.relevant_project_evidence || []).map((e, i) => <li key={i}>{e}</li>)}</ul>
          <p><strong>Experience:</strong> {m.experience_eligibility}</p>
          <p><strong>Education:</strong> {m.education_eligibility} · equivalent experience accepted: {m.equivalent_experience_accepted}</p>
          <p><strong>Salary:</strong> {m.salary_alignment}</p>
          <p><strong>Location:</strong> {m.location_alignment} · <strong>Growth:</strong> {m.career_growth_assessment}</p>
        </div>
      </div>

      <div className="card">
        <h2>Source & verification</h2>
        <p><VerifyBadge v={j.verification_status} /> {j.verification_evidence}</p>
        <p className="small">Source: {j.source_platform} · Posted: {j.posted_date ? `${fmtDate(j.posted_date)} (${freshness(j.posted_date)}; ${j.posted_date_source})` : 'unknown'} · First seen: {fmtDate(j.first_seen)} · Last verified: {fmtDate(j.last_verified_date)}</p>
        <p className="small">Published salary: {j.salary?.raw_text ? `${j.salary.raw_text} (${j.salary.provenance})` : 'not disclosed'}</p>
        {(j.red_flags || []).length > 0 && <p className="warn-text small">Flags: {j.red_flags.map((f) => `${f.level}: ${f.label}`).join('; ')}</p>}
        {(j.also_seen_at || []).length > 0 && <p className="small">Also listed at: {j.also_seen_at.map((u) => <span key={u}><ExtLink href={u}>{new URL(u).hostname}</ExtLink> </span>)}</p>}
      </div>

      <ReadinessCard job={j} refreshKey={`${app?.status}|${app?.last_updated}`} />
      <PackagePanel job={j} notify={notify} />

      {prep.length > 0 && (
        <div className="card">
          <h2>Application preparation</h2>
          <ul className="plain">{prep.map((f) => <li key={f.name}><a href={`#/prep/${encodeURIComponent(`${f.dir}/${f.name}`)}`}>{f.title}</a></li>)}</ul>
        </div>
      )}

      <div className="card">
        <h2>Full job description</h2>
        <p className="muted small">Shown as plain text from the employer's posting (untrusted external content; no HTML is rendered).</p>
        <pre className="jd">{j.job_description || 'No description available.'}</pre>
      </div>
    </section>
  );
}
