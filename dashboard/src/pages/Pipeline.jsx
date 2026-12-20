import { useState } from 'react';
import { api, fmtDate, fmtDateTime, go } from '../api.js';
import { useLoad, Loading, ErrorBox, Empty, ScorePill, ExtLink } from '../components.jsx';
import StatusControl from './StatusControl.jsx';

const STAGES = [
  ['all', 'All', null], ['shortlisted', 'Shortlisted', ['shortlisted']], ['review', 'Under review', ['under_review']], ['approved', 'Approved', ['approved_for_application', 'resume_customization_pending']],
  ['prepared', 'Prepared', ['application_prepared']], ['applied', 'Applied', ['application_submitted', 'follow_up_pending', 'recruiter_contacted']],
  ['responded', 'Recruiter responded', ['recruiter_responded']], ['assessment', 'Assessment', ['assessment_scheduled']], ['interview', 'Interview', ['interview_scheduled', 'interview_completed']],
  ['offer', 'Offer', ['offer_received', 'negotiation', 'offer_accepted']], ['rejected', 'Rejected', ['rejected']], ['closed', 'Withdrawn / closed', ['withdrawn', 'expired', 'not_suitable', 'duplicate']],
];

export default function Pipeline({ notify }) {
  const [stage, setStage] = useState('all');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(null);
  const [data, { loading, error, reload }] = useLoad(() => api.get('/api/applications'));
  const [defs] = useLoad(() => api.get('/api/statuses'));
  if (loading || !defs) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const label = Object.fromEntries(defs.statuses.map((s) => [s.id, s.label]));
  const counts = Object.fromEntries(STAGES.map(([k, , st]) => [k, st ? data.applications.filter((a) => st.includes(a.status)).length : data.applications.length]));
  const list = data.applications.filter((a) => { const st = STAGES.find(([k]) => k === stage)[2]; return (!st || st.includes(a.status)) && `${a.company_name} ${a.job_title}`.toLowerCase().includes(search.toLowerCase()); });

  return (
    <section>
      <div className="page-head"><h1>Applications</h1><input type="search" aria-label="Search applications" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      <div className="stage-tabs" role="tablist">
        {STAGES.map(([k, l]) => <button key={k} role="tab" aria-selected={stage === k} className={stage === k ? 'tab on' : 'tab'} onClick={() => setStage(k)}>{l} <span className="count">{counts[k]}</span></button>)}
      </div>
      {!list.length ? <Empty>No applications here yet. Shortlist jobs from the <a href="#/jobs">Jobs</a> page.</Empty> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Role</th><th>Score</th><th>Status</th><th>Priority</th><th>Follow-up</th><th>Updated</th><th></th></tr></thead>
          <tbody>{list.map((a) => (
            <PipelineRow key={a.application_id} a={a} label={label} defs={defs} open={open === a.application_id} toggle={() => setOpen(open === a.application_id ? null : a.application_id)} notify={notify} reload={reload} />
          ))}</tbody>
        </table></div>
      )}
    </section>
  );
}

function PipelineRow({ a, label, defs, open, toggle, notify, reload }) {
  const [note, setNote] = useState('');
  const [follow, setFollow] = useState(a.follow_up_date || '');
  const [recruiter, setRecruiter] = useState(a.recruiter_contact?.name || '');
  const [interview, setInterview] = useState({ date: '', round: '' });
  const save = async (patch, msg) => { try { await api.patch(`/api/applications/${a.application_id}`, patch); notify(msg); reload(); } catch (e) { notify(e.message, 'err'); } };
  const due = a.follow_up_date && a.follow_up_date <= new Date().toISOString().slice(0, 10);
  return (
    <>
      <tr>
        <td><button className="link" onClick={() => go('job', a.job_id)}><strong>{a.job_title}</strong></button><div className="muted">{a.company_name} · {(a.location || []).join('; ').slice(0, 40)}</div></td>
        <td><ScorePill s={a.match_score} /></td>
        <td>{label[a.status] || a.status}</td>
        <td><select aria-label="Priority" value={a.priority} onChange={(e) => save({ priority: e.target.value }, 'Priority updated')}><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></td>
        <td className={due ? 'warn-text' : ''}>{a.follow_up_date ? fmtDate(a.follow_up_date) : '—'}{due && ' (due)'}</td>
        <td>{fmtDateTime(a.last_updated)}</td>
        <td><button className="btn small" onClick={toggle} aria-expanded={open}>{open ? 'Close' : 'Manage'}</button></td>
      </tr>
      {open && (
        <tr className="expand"><td colSpan={7}>
          <div className="grid-2">
            <div>
              <StatusControl app={a} defs={defs} notify={notify} onChange={reload} />
              <p className="small"><ExtLink href={a.application_url}>Open application page ↗</ExtLink> (opening it does not submit anything)</p>
            </div>
            <div>
              <label>Follow-up date<input type="date" value={follow} onChange={(e) => setFollow(e.target.value)} /></label>
              <button className="btn small" onClick={() => save({ follow_up_date: follow || null }, 'Follow-up saved')}>Save follow-up</button>
              <label>Recruiter (only if publicly available or shared with you)<input value={recruiter} onChange={(e) => setRecruiter(e.target.value)} /></label>
              <button className="btn small" onClick={() => save({ recruiter_contact: recruiter ? { name: recruiter } : null }, 'Recruiter saved')}>Save recruiter</button>
              <div className="row wrap">
                <label>Interview date<input type="date" value={interview.date} onChange={(e) => setInterview({ ...interview, date: e.target.value })} /></label>
                <label>Round<input value={interview.round} onChange={(e) => setInterview({ ...interview, round: e.target.value })} /></label>
              </div>
              <button className="btn small" disabled={!interview.date} onClick={() => save({ interview }, 'Interview added')}>Add interview</button>
              <label>Note<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
              <button className="btn small" disabled={!note.trim()} onClick={() => { save({ note }, 'Note added'); setNote(''); }}>Add note</button>
            </div>
          </div>
          {a.interview_details.length > 0 && <p className="small"><strong>Interviews:</strong> {a.interview_details.map((i) => `${i.date} ${i.round || ''}`).join(' · ')}</p>}
          {a.notes.length > 0 && <ul className="plain small">{a.notes.map((n, i) => <li key={i}>{fmtDateTime(n.at)} — {n.text}</li>)}</ul>}
        </td></tr>
      )}
    </>
  );
}
