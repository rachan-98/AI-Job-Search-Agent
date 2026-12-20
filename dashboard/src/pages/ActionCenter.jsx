import { useState } from 'react';
import { api, fmtDate, go } from '../api.js';
import { useLoad, Loading, ErrorBox, Empty, CopyButton, ScorePill, ExtLink } from '../components.jsx';

const Elig = ({ e }) => (!e || e.status === 'eligible' ? null : <span className="badge" title={e.reasons.join(' · ')}>{e.status === 'conditional' ? (e.acknowledged ? 'conditional (acknowledged)' : 'clarify eligibility') : e.status}</span>);
const KIND = { connection_request: 'LinkedIn connection note', recruiter_message: 'Recruiter message', referral_request: 'Referral request', application_email: 'Application email', founder_outreach: 'Founder outreach', consultancy_intro: 'Consultancy intro', follow_up: 'Follow-up', recruiter_reply: 'Reply to recruiter', speculative_inquiry: 'Speculative inquiry (no advertised vacancy)' };
const FU = { upcoming: 'Upcoming', due_today: 'Due today', overdue: 'Overdue', response_received: 'Replied — no follow-up needed', limit_reached: 'Follow-up limit reached' };

function Message({ c, contact, onChange, notify }) {
  const [evidence, setEvidence] = useState('');
  const act = async (body) => { try { await api.patch(`/api/outreach/communications/${c.comm_id}`, body); notify('Updated'); onChange(); } catch (e) { notify(e.message, 'error'); } };
  return (
    <article className="card">
      <div className="page-head"><h3>{KIND[c.kind] || c.kind}{c.company ? ` — ${c.company}` : ''}</h3><span className="badge">{c.status}</span></div>
      {contact && <p className="small">To: {contact.name}{contact.designation ? `, ${contact.designation}` : ''} · <ExtLink href={contact.profile_url || contact.evidence_url}>profile / evidence</ExtLink></p>}
      {c.not_before && <p className="small muted">Not before {c.not_before}</p>}
      {c.subject && <p className="small"><strong>Subject:</strong> {c.subject}</p>}
      <pre className="prep-text">{c.body}</pre>
      <div className="row">
        <CopyButton text={c.body} />
        {c.status === 'drafted' && <button className="btn small" onClick={() => act({ status: 'approved', confirmed: true })}>I approve this text</button>}
        {c.status === 'approved' && <>
          <input aria-label="Where and when you sent it" placeholder="Where/when you sent it (required)" value={evidence} onChange={(e) => setEvidence(e.target.value)} />
          <button className="btn small" disabled={evidence.trim().length < 10} onClick={() => act({ status: 'sent', confirmed: true, evidence })}>I sent it myself</button>
        </>}
        {c.status === 'sent' && <button className="btn small" onClick={() => act({ status: 'no_response' })}>No response</button>}
        {['drafted', 'approved'].includes(c.status) && <button className="btn small ghost" onClick={() => act({ status: 'withdrawn' })}>Discard</button>}
      </div>
    </article>
  );
}

export default function ActionCenter({ notify }) {
  const [d, { loading, error, reload }] = useLoad(() => Promise.all([api.get('/api/action-center'), api.get('/api/outreach'), api.get('/api/daily'), api.get('/api/applications')]));
  const [alertText, setAlertText] = useState(''); const [links, setLinks] = useState(null);
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const [ac, out, daily, appsRes] = d;
  const prep = async (jobId) => { try { const r = await api.post('/api/interview-prep', { job_id: jobId }); notify('Interview prep ready'); window.location.hash = `#/prep/${encodeURIComponent(`${r.dir}/${r.name}`)}`; } catch (e) { notify(e.message, 'error'); } }; const contacts = Object.fromEntries(out.contacts.map((c) => [c.contact_id, c]));
  const extract = async () => { try { setLinks((await api.post('/api/alerts/extract', { content: alertText })).links); } catch (e) { notify(e.message, 'error'); } };
  const importLinks = async () => { try { const r = await api.post('/api/import', { mode: 'urls', content: links.map((l) => l.url).join('\n') }); notify(r.ok ? 'Imported — restricted sites become manual leads' : 'Import finished with errors', r.ok ? 'ok' : 'error'); setLinks(null); setAlertText(''); reload(); } catch (e) { notify(e.message, 'error'); } };
  const Jobs = ({ list }) => (!list.length ? <Empty>None.</Empty> : <table className="table"><tbody>{list.map((j) => <tr key={j.job_id}><td><ScorePill s={j.score} /></td><td><a href="#" onClick={(e) => { e.preventDefault(); go('job', j.job_id); }}>{j.title}</a><div className="small muted">{j.company}{j.salary ? ` · ${j.salary}` : ''} <Elig e={j.eligibility} /></div>{j.eligibility?.status === 'conditional' && <div className="small">{j.eligibility.reasons.slice(0, 2).join(' · ')}</div>}</td></tr>)}</tbody></table>);
  return (
    <section>
      <div className="page-head"><h1>Action center — {fmtDate(ac.today)}</h1><button className="btn small" onClick={reload}>Refresh</button></div>
      <p className="muted">Today's work, most interview-productive first. Nothing is sent or submitted from here: you send messages and submit applications yourself, then record them.</p>

      <h2>Today's queue</h2>
      {!daily.queue.length ? <Empty>Nothing urgent.</Empty> : <ol>{daily.queue.map((q, i) => <li key={i}>{q}</li>)}</ol>}
      {daily.readiness.checks.filter((c) => !c.ok).map((c) => <p key={c.id} className="small">⚠ {c.id}: {c.detail}</p>)}

      <h2>Follow-ups</h2>
      {!ac.follow_ups.length ? <Empty>No submitted applications awaiting follow-up.</Empty> : <table className="table"><tbody>{ac.follow_ups.map((f) => <tr key={f.application_id}><td>{f.company} — {f.title}</td><td>Submitted {fmtDate(f.submitted_at)}</td><td>Follow up {f.follow_up_date}</td><td><span className="badge">{FU[f.state]}</span></td></tr>)}</tbody></table>}

      <h2>Responses & interviews</h2>
      {!ac.responses_and_interviews.length ? <Empty>None recorded yet.</Empty> : <ul>{ac.responses_and_interviews.map((a) => <li key={a.application_id}>{a.company} — {a.title}: {a.status}</li>)}</ul>}

      <h2>Ready to apply</h2>
      {!ac.ready_to_apply.length ? <Empty>No prepared applications waiting.</Empty> : <ul>{ac.ready_to_apply.map((a) => <li key={a.application_id}>{a.company} — {a.title} ({a.status}) <Elig e={a.eligibility} /></li>)}</ul>}
      {ac.resumes_to_approve.length > 0 && <p className="small">Resumes awaiting your approval: {ac.resumes_to_approve.map((p) => <a key={p.package_id} href={`#/package/${p.package_id}`}>{p.company} </a>)}</p>}

      <h2>Messages to review ({ac.messages_to_review.length}) · approved, not yet sent ({ac.approved_not_sent.length}) · awaiting reply ({ac.awaiting_response.length})</h2>
      {[...ac.messages_to_review, ...ac.approved_not_sent, ...ac.awaiting_response].map((c) => <Message key={c.comm_id} c={c} contact={contacts[c.contact_id]} onChange={reload} notify={notify} />)}
      {!out.communications.length && <Empty>No drafts yet.</Empty>}

      <h2>Interview preparation</h2>
      <p className="small muted">Generates a job-specific prep note from the posting and your verified profile (opens in Interview & prep notes).</p>
      {!appsRes.applications.length ? <Empty>No tracked applications.</Empty> : <ul>{appsRes.applications.map((a) => <li key={a.application_id}>{a.company_name} — {a.job_title} <span className="small muted">({a.status})</span> <button className="btn small" onClick={() => prep(a.job_id)}>Prepare for interview</button></li>)}</ul>}

      <h2>Strong matches not yet tracked</h2><Jobs list={ac.strong_untracked} />
      <h2>Needs eligibility clarification</h2><Jobs list={ac.eligibility_clarification} />
      <h2>Verify first</h2><Jobs list={ac.verify_first} />
      <h2>Manual leads (restricted platforms — open yourself)</h2>
      {!ac.manual_leads.length ? <Empty>None.</Empty> : <ul>{ac.manual_leads.map((l) => <li key={l.url}><ExtLink href={l.url}>{l.title || l.url}</ExtLink> <span className="small muted">{l.status}</span></li>)}</ul>}

      <h2>Contacts ({out.contacts.length})</h2>
      {!out.contacts.length ? <Empty>No contacts recorded.</Empty> : <table className="table"><tbody>{out.contacts.map((c) => <tr key={c.contact_id}><td>{c.name}<div className="small muted">{c.designation}</div></td><td>{c.company}</td><td className="small">{c.evidence}</td><td><ExtLink href={c.profile_url || c.evidence_url}>source</ExtLink></td></tr>)}</tbody></table>}

      <h2>Import a job-alert email</h2>
      <p className="small muted">Paste the text of a job-alert email (LinkedIn, Naukri, Indeed…). Only links are extracted; restricted-platform links become manual leads, never scraped.</p>
      <textarea aria-label="Job alert email text" rows={6} value={alertText} onChange={(e) => setAlertText(e.target.value)} />
      <div className="row"><button className="btn small" disabled={alertText.trim().length < 10} onClick={extract}>Extract links</button>
        {links && <button className="btn small" disabled={!links.length} onClick={importLinks}>Import {links.length} link(s)</button>}</div>
      {links && <ul className="small">{links.map((l) => <li key={l.url}>{l.host}: {l.url}</li>)}</ul>}
    </section>
  );
}
