import { useState } from 'react';
import { api, fmtDateTime } from '../api.js';

/** Status changes limited to allowed transitions; approval & evidence enforced (also enforced by the server). */
export default function StatusControl({ app, defs, notify, onChange, compact = false }) {
  const byId = Object.fromEntries(defs.statuses.map((s) => [s.id, s]));
  const next = byId[app.status]?.next || [];
  const [to, setTo] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [evidence, setEvidence] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const t = byId[to];

  const save = async () => {
    setBusy(true);
    try {
      await api.patch(`/api/applications/${app.application_id}`, { status: to, confirmed, evidence: evidence || undefined, status_note: reason || undefined });
      notify(`Status → ${t.label}`); setTo(''); setConfirmed(false); setEvidence(''); setReason(''); onChange();
    } catch (e) { notify(e.message, 'err'); } finally { setBusy(false); }
  };

  return (
    <div className="status-control">
      <p>Current: <strong>{byId[app.status]?.label || app.status}</strong>{app.submitted_at && ` · submitted ${fmtDateTime(app.submitted_at)}`}</p>
      {next.length ? (
        <div className="row wrap">
          <label>Move to<select value={to} onChange={(e) => { setTo(e.target.value); setConfirmed(false); }}>
            <option value="">Choose…</option>{next.map((n) => <option key={n} value={n}>{byId[n]?.label || n}</option>)}
          </select></label>
          {t?.requires_user_approval && <label className="inline"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> I confirm this ({t.label}) myself</label>}
          {t?.requires_evidence && <label>Evidence (confirmation email / reference)<input value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="e.g. Greenhouse confirmation email, 29 Nov" /></label>}
          {to && <label>Note{t?.requires_field === 'decision_reason' ? ' (required)' : ''}<input value={reason} onChange={(e) => setReason(e.target.value)} /></label>}
          <button className="btn primary" disabled={!to || busy || (t?.requires_user_approval && !confirmed) || (t?.requires_evidence && evidence.trim().length < 5)} onClick={save}>Update status</button>
        </div>
      ) : <p className="muted">Final status — no further changes.</p>}
      {!compact && (
        <>
          <button className="link" onClick={() => setShowHistory((s) => !s)}>{showHistory ? 'Hide' : 'Show'} history ({app.status_history.length})</button>
          {showHistory && <ol className="history">{app.status_history.map((h, i) => <li key={i}><strong>{byId[h.status]?.label || h.status}</strong> · {fmtDateTime(h.at)} · {h.actor}{h.evidence ? ` · evidence: ${h.evidence}` : ''}{h.note ? ` · ${h.note}` : ''}</li>)}</ol>}
        </>
      )}
    </div>
  );
}
