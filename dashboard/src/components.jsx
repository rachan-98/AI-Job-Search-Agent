import { useEffect, useState, useCallback } from 'react';
import { CATEGORY_LABEL, VERIFY_LABEL } from './api.js';

/** Load data with loading/error state; returns [data, {loading, error, reload}]. */
export function useLoad(fn, deps = []) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: null }));
    fn().then((data) => setState({ data, loading: false, error: null }), (e) => setState({ data: null, loading: false, error: e.message }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { load(); }, [load]);
  return [state.data, { loading: state.loading, error: state.error, reload: load }];
}

export const Loading = ({ label = 'Loading…' }) => <div className="state" role="status" aria-live="polite"><span className="spinner" aria-hidden="true" />{label}</div>;
export const ErrorBox = ({ error, onRetry }) => <div className="state error" role="alert">⚠️ {error} {onRetry && <button className="btn small" onClick={onRetry}>Retry</button>}</div>;
export const Empty = ({ children }) => <div className="state empty">{children}</div>;

export const CategoryBadge = ({ c }) => <span className={`badge cat-${c}`}>{CATEGORY_LABEL[c] || c || '—'}</span>;
export const VerifyBadge = ({ v }) => <span className={`badge v-${v}`}>{VERIFY_LABEL[v] || v || '—'}</span>;
export const ScorePill = ({ s }) => <span className={`score ${s >= 80 ? 'hi' : s >= 70 ? 'mid' : s >= 60 ? 'lo' : 'none'}`}>{s ?? '–'}</span>;

export function Stat({ label, value, hint, tone }) {
  return (
    <div className={`stat ${tone || ''}`}>
      <div className="stat-value">{value ?? '—'}</div>
      <div className="stat-label">{label}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

export function CopyButton({ text, label = 'Copy' }) {
  const [done, setDone] = useState(false);
  return (
    <button className="btn small" type="button" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch { setDone(false); alertFallback(text); }
    }}>{done ? 'Copied ✓' : label}</button>
  );
}
function alertFallback(text) {
  // Clipboard blocked: select text in a temporary textarea so the user can copy manually.
  const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); } finally { document.body.removeChild(ta); }
}

export function Chips({ options, value, onChange, label }) {
  return (
    <fieldset className="chips">
      <legend>{label}</legend>
      {options.map(([k, l]) => (
        <label key={k} className={`chip ${value.includes(k) ? 'on' : ''}`}>
          <input type="checkbox" checked={value.includes(k)} onChange={() => onChange(value.includes(k) ? value.filter((x) => x !== k) : [...value, k])} />
          {l}
        </label>
      ))}
    </fieldset>
  );
}

export function Toast({ msg, onClose }) {
  useEffect(() => { if (msg) { const t = setTimeout(onClose, 4000); return () => clearTimeout(t); } return undefined; }, [msg, onClose]);
  if (!msg) return null;
  return <div className={`toast ${msg.type || ''}`} role="status">{msg.text}<button className="link" onClick={onClose} aria-label="Dismiss">×</button></div>;
}

export const ExtLink = ({ href, children }) => (href ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <span className="muted">—</span>);
