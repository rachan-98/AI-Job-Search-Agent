import { useState } from 'react';
import { api, fmtDateTime, inr } from '../api.js';
import { useLoad, Loading, ErrorBox } from '../components.jsx';

const LEVEL_LABEL = { strong_practical: 'Strong practical', production_experience: 'Production experience', practical_working: 'Practical working', ai_assisted: 'AI-assisted', basic_knowledge: 'Basic knowledge', unverified: 'Unverified', not_evidenced: 'Not evidenced' };
const EMP = [['full_time', 'Full-time'], ['contract', 'Contract'], ['contract_to_hire', 'Contract-to-hire'], ['freelance', 'Freelance'], ['part_time', 'Part-time'], ['internship', 'Internship']];

export default function Settings({ notify }) {
  const [p, { loading, error, reload }] = useLoad(() => api.get('/api/profile'));
  const [hist, histState] = useLoad(() => api.get('/api/profile/history'));
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const save = async (section, value, extra = {}) => {
    try { await api.patch('/api/profile', { section, value, ...extra }); notify('Saved. Re-score jobs from Companies & sources → "Re-score & report" to apply.'); reload(); histState.reload(); return true; }
    catch (e) { notify(e.message, 'err'); return false; }
  };
  const x = p.experience;
  return (
    <section>
      <div className="page-head"><h1>Profile & settings</h1></div>
      <div className="card">
        <h2>Experience (read-only)</h2>
        <p className="muted small">Calculated from confirmed dates. These facts can't be edited here, so a settings change can never misrepresent your experience.</p>
        <p>Full-time professional: <strong>{x.professional_months} months</strong>{x.professional_type_confirmed_full_time ? ' (confirmed full-time)' : ''} · Internship: {x.internship_months} months · Practical total: {x.practical_months} months · Leadership: {x.leadership_months ?? 'unknown (promotion date not confirmed)'}</p>
        <p>Education: {p.education.map((e) => `${e.degree}, ${e.institution} (${e.graduation_year})`).join('; ')}</p>
        <p className="small">Confirmed: full-time {String(p.confirmations.full_time)} · intermediaries OK {String(p.confirmations.intermediaries_ok)} · production TypeScript {String(p.confirmations.typescript_production)}</p>
      </div>

      <Compensation c={p.compensation} save={save} />
      <Location loc={p.location} save={save} />
      <div className="card">
        <h2>Employment types</h2>
        <EmploymentTypes value={p.employment_types_accepted} save={save} />
      </div>
      <TargetRoles roles={p.target_roles} save={save} />
      <Skills skills={p.skills} levels={p.skill_levels} save={save} />
      <Questions qs={p.open_questions} save={save} />
      <Keywords kws={p.search.keywords} save={save} />

      <div className="card">
        <h2>Change history</h2>
        {histState.loading ? <Loading /> : !hist?.history.length ? <p className="muted">No changes yet.</p> : (
          <ul className="plain small">{hist.history.map((h, i) => <li key={i}>{fmtDateTime(h.at)} · <strong>{h.section}</strong> · {JSON.stringify(h.after)}{h.reason ? ` · reason: ${h.reason}` : ''}</li>)}</ul>
        )}
      </div>
    </section>
  );
}

function Compensation({ c, save }) {
  const [v, setV] = useState({ minimum_acceptable_ctc: c.minimum_acceptable_ctc, target_ctc: c.target_ctc });
  const [confirm, setConfirm] = useState(false); const [reason, setReason] = useState('');
  const lowering = Number(v.minimum_acceptable_ctc) < c.minimum_acceptable_ctc;
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); save('compensation', { minimum_acceptable_ctc: Number(v.minimum_acceptable_ctc), target_ctc: Number(v.target_ctc) }, { confirm, reason }); }}>
      <h2>Salary</h2>
      <p className="muted small">Current CTC {inr(c.current_ctc)} · no maximum salary ({c.no_maximum ? 'enabled' : 'not set'}). Your minimum is internal and never shared with employers.</p>
      <div className="row wrap">
        <label>Minimum acceptable CTC (₹/year)<input type="number" step="10000" value={v.minimum_acceptable_ctc} onChange={(e) => setV({ ...v, minimum_acceptable_ctc: e.target.value })} /></label>
        <label>Target CTC (₹/year)<input type="number" step="10000" value={v.target_ctc} onChange={(e) => setV({ ...v, target_ctc: e.target.value })} /></label>
      </div>
      {lowering && <div className="warn-box"><label className="inline"><input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /> I want to lower my minimum acceptable CTC</label><label>Reason<input value={reason} onChange={(e) => setReason(e.target.value)} /></label></div>}
      <button className="btn primary">Save salary</button>
    </form>
  );
}

function Location({ loc, save }) {
  const [modes, setModes] = useState(loc.work_modes_accepted); const [reloc, setReloc] = useState(loc.willing_to_relocate);
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); save('location', { work_modes_accepted: modes, willing_to_relocate: reloc }); }}>
      <h2>Location & work mode</h2>
      <p className="small">Priority: {loc.priority_order.map((p) => p.locations.join(', ')).join(' → ')}</p>
      <fieldset className="chips"><legend>Work modes</legend>{['onsite', 'hybrid', 'remote'].map((m) => <label key={m} className={`chip ${modes.includes(m) ? 'on' : ''}`}><input type="checkbox" checked={modes.includes(m)} onChange={() => setModes(modes.includes(m) ? modes.filter((x) => x !== m) : [...modes, m])} />{m}</label>)}</fieldset>
      <label className="inline"><input type="checkbox" checked={reloc} onChange={(e) => setReloc(e.target.checked)} /> Willing to relocate</label>
      <button className="btn primary">Save location</button>
    </form>
  );
}

function EmploymentTypes({ value, save }) {
  const [v, setV] = useState(value);
  return (
    <>
      <fieldset className="chips"><legend>Accepted</legend>{EMP.map(([k, l]) => <label key={k} className={`chip ${v.includes(k) ? 'on' : ''}`}><input type="checkbox" checked={v.includes(k)} onChange={() => setV(v.includes(k) ? v.filter((x) => x !== k) : [...v, k])} />{l}</label>)}</fieldset>
      <p className="muted small">Internships stay a separate, low-priority category regardless.</p>
      <button className="btn primary" onClick={() => save('employment_types', { types: v })}>Save employment types</button>
    </>
  );
}

function TargetRoles({ roles, save }) {
  const [add, setAdd] = useState({ tier: 'tier_1_primary', title: '' });
  const names = { tier_1_primary: 'Tier 1 — primary', tier_2_secondary: 'Tier 2 — secondary', tier_3_selective: 'Tier 3 — selective' };
  return (
    <div className="card">
      <h2>Target roles</h2>
      {Object.entries(roles).map(([tier, list]) => (
        <div key={tier}><h3>{names[tier]}</h3><ul className="tags">{list.map((r) => <li key={r}>{r} <button className="link" aria-label={`Remove ${r}`} onClick={() => save('target_role', { tier, remove: r })}>×</button></li>)}</ul></div>
      ))}
      <form className="row wrap" onSubmit={async (e) => { e.preventDefault(); if (await save('target_role', { tier: add.tier, add: add.title })) setAdd({ ...add, title: '' }); }}>
        <label>Tier<select value={add.tier} onChange={(e) => setAdd({ ...add, tier: e.target.value })}>{Object.entries(names).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label>Role title<input value={add.title} onChange={(e) => setAdd({ ...add, title: e.target.value })} /></label>
        <button className="btn" disabled={add.title.trim().length < 2}>Add role</button>
      </form>
    </div>
  );
}

function Skills({ skills, levels, save }) {
  const [edit, setEdit] = useState(null);
  return (
    <div className="card">
      <h2>Technical skills</h2>
      <p className="muted small">Lowering a level is instant. Raising a level needs confirmation and written evidence. Production use can only be changed with Claude, so the profile never overstates your experience.</p>
      <div className="table-wrap"><table className="table compact">
        <thead><tr><th>Skill</th><th>Category</th><th>Level</th><th>Production</th><th></th></tr></thead>
        <tbody>{skills.map((s) => (
          <tr key={s.name}><td>{s.name}</td><td className="small">{s.category}</td><td>{LEVEL_LABEL[s.level] || s.level}</td><td>{s.production === true ? 'yes' : s.production === false ? 'no' : '—'}</td>
            <td><button className="btn small" onClick={() => setEdit({ name: s.name, level: s.level, from: s.level, confirm: false, reason: '' })}>Change</button></td></tr>
        ))}</tbody>
      </table></div>
      {edit && (
        <form className="edit-box" onSubmit={async (e) => { e.preventDefault(); if (await save('skill_level', { name: edit.name, level: edit.level }, { confirm: edit.confirm, reason: edit.reason })) setEdit(null); }}>
          <h3>{edit.name}</h3>
          <label>New level<select value={edit.level} onChange={(e) => setEdit({ ...edit, level: e.target.value })}>{levels.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}</select></label>
          {levels.indexOf(edit.level) > levels.indexOf(edit.from) && (
            <div className="warn-box"><label className="inline"><input type="checkbox" checked={edit.confirm} onChange={(e) => setEdit({ ...edit, confirm: e.target.checked })} /> I can back this up with real evidence</label>
              <label>Evidence (project, what you built, production or not)<input value={edit.reason} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} /></label></div>
          )}
          <div className="row"><button className="btn primary">Save</button><button type="button" className="btn" onClick={() => setEdit(null)}>Cancel</button></div>
        </form>
      )}
    </div>
  );
}

function Questions({ qs, save }) {
  const [ans, setAns] = useState({});
  const open = qs.filter((q) => q.status !== 'answered'); const done = qs.filter((q) => q.status === 'answered');
  return (
    <div className="card">
      <h2>Open candidate questions ({open.length})</h2>
      <p className="muted small">Answers are recorded but not applied to profile facts automatically. Ask Claude to apply them, so nothing is inferred.</p>
      {open.map((q) => (
        <form key={q.id} className="question" onSubmit={async (e) => { e.preventDefault(); if (await save('open_question', { id: q.id, answer: ans[q.id] })) setAns({ ...ans, [q.id]: '' }); }}>
          <label><span className={`badge p-${q.priority}`}>{q.priority}</span> {q.id}: {q.question}<input value={ans[q.id] || ''} onChange={(e) => setAns({ ...ans, [q.id]: e.target.value })} /></label>
          <button className="btn small" disabled={!(ans[q.id] || '').trim()}>Save answer</button>
        </form>
      ))}
      <details><summary>Answered ({done.length})</summary><ul className="plain small">{done.map((q) => <li key={q.id}><strong>{q.id}</strong> {q.question} → {q.answer}</li>)}</ul></details>
    </div>
  );
}

function Keywords({ kws, save }) {
  const [k, setK] = useState('');
  return (
    <div className="card">
      <h2>Search keywords</h2>
      <ul className="tags">{kws.map((w) => <li key={w}>{w} <button className="link" aria-label={`Remove ${w}`} onClick={() => save('search_keyword', { remove: w })}>×</button></li>)}</ul>
      <form className="row" onSubmit={async (e) => { e.preventDefault(); if (await save('search_keyword', { add: k })) setK(''); }}>
        <label>Add keyword<input value={k} onChange={(e) => setK(e.target.value)} /></label><button className="btn" disabled={k.trim().length < 2}>Add</button>
      </form>
    </div>
  );
}
