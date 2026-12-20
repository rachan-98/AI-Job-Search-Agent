import { api } from '../api.js';
import { useLoad, Loading, ErrorBox, Empty, CopyButton } from '../components.jsx';

/** Split a Markdown prep file into sections (## headings) so each can be copied separately. Rendered as plain text. */
function sections(md) {
  const out = []; let cur = { title: 'Overview', body: [] };
  for (const line of md.split('\n')) {
    if (/^##\s/.test(line)) { out.push(cur); cur = { title: line.replace(/^##\s*/, ''), body: [] }; } else if (!/^#\s/.test(line)) cur.body.push(line);
  }
  out.push(cur);
  return out.map((s) => ({ ...s, text: s.body.join('\n').trim() })).filter((s) => s.text);
}
const clean = (t) => t.replace(/^> ?/gm, '').replace(/\*\*/g, '');

export default function Prep({ arg }) {
  const [data, { loading, error, reload }] = useLoad(() => api.get('/api/prep'));
  const sel = arg || null;
  const [file, fileState] = useLoad(() => (sel ? api.get(`/api/prep/file?dir=${encodeURIComponent(sel.split('/')[0])}&name=${encodeURIComponent(sel.split('/')[1])}`) : Promise.resolve(null)), [sel]);
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <section>
      <div className="page-head"><h1>Application preparation</h1></div>
      <p className="muted">Prepared materials for roles you're considering. Your original resume is never modified. Copy what you need. You submit applications yourself.</p>
      <div className="grid-side">
        <nav className="card file-list" aria-label="Preparation files">
          {!data.dirs.length ? <Empty>No preparation files yet.</Empty> : data.dirs.map((d) => (
            <div key={d.dir}><h3>{d.dir}</h3><ul className="plain">{d.files.map((f) => {
              const key = `${d.dir}/${f.name}`;
              return <li key={key}><a className={sel === key ? 'active' : ''} href={`#/prep/${encodeURIComponent(key)}`}>{f.title}</a></li>;
            })}</ul></div>
          ))}
        </nav>
        <div>
          {!sel ? <Empty>Select a file.</Empty> : fileState.loading ? <Loading /> : fileState.error ? <ErrorBox error={fileState.error} /> : (
            <article className="card prep">
              <div className="page-head"><h2>{file.content.split('\n')[0].replace(/^#\s*/, '')}</h2><CopyButton text={file.content} label="Copy all" /></div>
              <p className="muted small">applications/{file.dir}/{file.name}</p>
              {sections(file.content).map((s, i) => (
                <div key={i} className="prep-section">
                  <div className="row between"><h3>{s.title}</h3><CopyButton text={clean(s.text)} /></div>
                  <pre className="prep-text">{s.text}</pre>
                </div>
              ))}
            </article>
          )}
        </div>
      </div>
    </section>
  );
}
