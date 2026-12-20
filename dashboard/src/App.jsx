import { useEffect, useState, useCallback } from 'react';
import { Toast } from './components.jsx';
import Overview from './pages/Overview.jsx';
import Jobs from './pages/Jobs.jsx';
import JobDetail from './pages/JobDetail.jsx';
import ImportPage from './pages/Import.jsx';
import Pipeline from './pages/Pipeline.jsx';
import Prep from './pages/Prep.jsx';
import Sources from './pages/Sources.jsx';
import HighValue from './pages/HighValue.jsx';
import Settings from './pages/Settings.jsx';
import Resumes from './pages/Resumes.jsx';
import PackageView from './pages/PackageView.jsx';
import ActionCenter from './pages/ActionCenter.jsx';
import Analytics from './pages/Analytics.jsx';

const NAV = [
  ['overview', 'Overview', '◧'], ['actions', 'Action center', '✓'], ['jobs', 'Jobs', '☰'], ['high-value', 'High-value', '★'], ['pipeline', 'Applications', '⇢'],
  ['resumes', 'Resumes & packages', '▤'], ['prep', 'Interview & prep notes', '✎'], ['analytics', 'Career analytics', '▲'], ['import', 'Import & leads', '⤓'], ['sources', 'Companies & sources', '⌂'], ['settings', 'Profile & settings', '⚙'],
];

/** Minimal hash router: #/page or #/job/<encoded id>. */
function useRoute() {
  const parse = () => { const h = window.location.hash.replace(/^#\/?/, ''); const [page, ...rest] = h.split('/'); return { page: page || 'overview', arg: rest.length ? decodeURIComponent(rest.join('/')) : null }; };
  const [route, setRoute] = useState(parse);
  useEffect(() => { const f = () => setRoute(parse()); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  return route;
}


export default function App() {
  const { page, arg } = useRoute();
  const [toast, setToast] = useState(null);
  const [menu, setMenu] = useState(false);
  const notify = useCallback((text, type = 'ok') => setToast({ text, type }), []);
  useEffect(() => { setMenu(false); window.scrollTo(0, 0); }, [page, arg]);
  const props = { notify, arg };
  const Page = { overview: Overview, jobs: Jobs, job: JobDetail, import: ImportPage, pipeline: Pipeline, prep: Prep, sources: Sources, 'high-value': HighValue, settings: Settings, resumes: Resumes, package: PackageView, actions: ActionCenter, analytics: Analytics }[page] || Overview;
  return (
    <div className="layout">
      <a className="skip" href="#main">Skip to content</a>
      <aside className={`sidebar ${menu ? 'open' : ''}`}>
        <div className="brand">Job Search<span>local dashboard</span></div>
        <nav aria-label="Main">
          {NAV.map(([k, label, icon]) => (
            <a key={k} href={`#/${k}`} className={page === k || (k === 'jobs' && page === 'job') || (k === 'resumes' && page === 'package') ? 'active' : ''} aria-current={page === k ? 'page' : undefined}>
              <span aria-hidden="true">{icon}</span>{label}
            </a>
          ))}
        </nav>
        <p className="sidebar-note">Runs only on this computer. Nothing is submitted or sent without your action.</p>
      </aside>
      <div className="main-wrap">
        <header className="topbar">
          <button className="btn small menu-btn" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-label="Toggle navigation">☰</button>
          <span className="topbar-title">{NAV.find(([k]) => k === page)?.[1] || (page === 'job' ? 'Job details' : page === 'package' ? 'Application package' : 'Overview')}</span>
        </header>
        <main id="main" tabIndex={-1}><Page {...props} /></main>
      </div>
      <Toast msg={toast} onClose={() => setToast(null)} />
    </div>
  );
}
