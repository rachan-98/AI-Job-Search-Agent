// Local dashboard server (node:http, no framework). Binds to 127.0.0.1. Reuses the existing CLI/pipeline.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ROOT, paths, readJson, writeJson, loadProfile } from '../config.mjs';
import { loadJobs, listRuns } from '../storage/store.mjs';
import { loadCompanies } from '../discovery/companies.mjs';
import { filterJobs, jobRow, salaryLpa } from '../dashboard/query.mjs';
import { computeStats } from '../dashboard/stats.mjs';
import { buildCandidate } from '../matching/candidate.mjs';
import { loadApps, saveApps, createApplication, transition, updateApplication, TrackerError } from '../tracking/applications.mjs';
import * as PKG from '../resume/package.mjs';
import * as RB from '../resume/builder.mjs';
import { extractPdfText } from '../resume/render.mjs';
import { readiness, followUpDate } from '../tracking/readiness.mjs';
import * as OUT from '../tracking/outreach.mjs';
import { computeAnalytics, recommendations } from '../dashboard/analytics.mjs';
import { buildDaily } from '../daily/daily.mjs';
import { buildInterviewPrep } from '../interview/prep.mjs';

const LEVELS = ['not_evidenced', 'unverified', 'basic_knowledge', 'ai_assisted', 'practical_working', 'production_experience', 'strong_practical'];
const WORK_MODES = ['onsite', 'hybrid', 'remote'];
const EMP_TYPES = ['full_time', 'contract', 'contract_to_hire', 'freelance', 'part_time', 'internship'];
const TIERS = ['tier_1_primary', 'tier_2_secondary', 'tier_3_selective'];

class HttpError extends Error { constructor(status, message, extra = {}) { super(message); this.status = status; Object.assign(this, extra); } }

const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

export function createDashboardServer(opts = {}) {
  const P = paths(opts.dataDir, opts.reportsDir);
  const profileDir = opts.profileDir || path.join(ROOT, 'profile');
  const prepRoot = opts.prepRoot || path.join(ROOT, 'applications');
  const staticDir = opts.staticDir || path.join(ROOT, 'dashboard', 'dist');
  const runner = opts.runner || defaultRunner;
  const lockFile = path.join(P.data, '.writer.lock');
  const actionsFile = path.join(P.data, 'jobs', 'user-actions.json');
  const leadsFile = path.join(P.data, 'jobs', 'leads.json');
  const historyFile = path.join(P.data, 'profile-history.json');
  const job = { running: false, kind: null, log: [], started_at: null, finished_at: null, exit_code: null, token: null };

  const profile = () => loadProfile(profileDir);
  const statuses = () => readJson(path.join(profileDir, 'application-statuses.json'));
  const userActions = () => readJson(actionsFile, { actions: {} }).actions;
  const saveUserActions = (a) => writeJson(actionsFile, { schema_version: '1.0.0', actions: a });

  // ---------- writer lock (shared with the CLI via JOBS_LOCK_OWNER) ----------
  function acquire(kind) {
    if (job.running) throw new HttpError(409, `A ${job.kind} is already running — wait for it to finish`);
    const cur = readJson(lockFile, null);
    if (cur && cur.pid !== process.pid && pidAlive(cur.pid)) throw new HttpError(409, 'Another process is writing the job store (a CLI command may be running)');
    job.token = crypto.randomUUID();
    writeJson(lockFile, { pid: process.pid, token: job.token, kind, at: new Date().toISOString() });
    Object.assign(job, { running: true, kind, log: [], started_at: new Date().toISOString(), finished_at: null, exit_code: null });
  }
  function release(code) {
    Object.assign(job, { running: false, finished_at: new Date().toISOString(), exit_code: code });
    try { fs.rmSync(lockFile, { force: true }); } catch { /* ignore */ }
  }
  const childEnv = () => ({ ...process.env, JOBS_DATA_DIR: P.data, JOBS_REPORTS_DIR: P.reports, JOBS_LOCK_OWNER: job.token });

  // ---------- helpers ----------
  const send = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
    res.end(JSON.stringify(body));
  };
  const readBody = (req, limit = 2_000_000) => new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new HttpError(413, 'Request body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { if (!chunks.length) return resolve({}); try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (typeof v !== 'object' || Array.isArray(v) || v === null) reject(new HttpError(400, 'Body must be a JSON object')); else resolve(v); } catch { reject(new HttpError(400, 'Invalid JSON')); } });
    req.on('error', reject);
  });
  const db = () => loadJobs(P);
  const appsStore = () => loadApps(P);

  // ---------- handlers ----------
  const routes = [];
  const on = (method, pattern, fn) => routes.push({ method, re: new RegExp(`^${pattern}$`), fn });

  on('GET', '/api/health', () => ({ ok: true, time: new Date().toISOString() }));
  on('GET', '/api/stats', () => computeStats({ db: db(), companies: loadCompanies(P), apps: appsStore(), leads: readJson(leadsFile, { leads: {} }), runs: listRuns(P) }));
  on('GET', '/api/statuses', () => statuses());

  on('GET', '/api/jobs', ({ query }) => {
    const multi = (k) => (query.get(k) ? query.get(k).split(',').filter(Boolean) : []);
    const q = { view: query.get('view') || 'eligible', search: query.get('search') || '', location: multi('location'), role: multi('role'), salary: multi('salary'), score_min: query.get('score_min'), exp_max: query.get('exp_max'), fresh_days: query.get('fresh_days'), employment_type: query.get('employment_type') || '', source: query.get('source') || '', category: query.get('category') || '', sort: query.get('sort') || 'score' };
    const ua = userActions(); const apps = appsStore().applications;
    const list = filterJobs(Object.values(db().jobs), q, { userActions: ua, applications: apps });
    const limit = Math.min(Number(query.get('limit')) || 300, 1000);
    const lastReport = readJson(path.join(P.data, 'jobs', 'meta.json'), { last_report_at: null }).last_report_at;
    return { total: list.length, jobs: list.slice(0, limit).map((j) => ({ ...jobRow(j, { userActions: ua, applications: apps }), is_new: Boolean(lastReport && j.first_seen > lastReport) })) };
  });

  on('GET', '/api/jobs/(?<id>[^/]+)', ({ params }) => {
    const j = db().jobs[decodeURIComponent(params.id)];
    if (!j) throw new HttpError(404, 'Job not found');
    const reviews = readJson(P.reviews, { reviews: {} }).reviews;
    const app = Object.values(appsStore().applications).find((a) => a.job_id === j.job_id) || null;
    const prep = listPrep().flatMap((d) => d.files.map((f) => ({ ...f, dir: d.dir }))).filter((f) => f.company_slug && j.company_normalized?.replace(/\s+/g, '').includes(f.company_slug));
    return { job: j, review: reviews[j.job_id] || null, user_action: userActions()[j.job_id] || null, application: app, prep_files: prep };
  });

  on('POST', '/api/jobs/(?<id>[^/]+)/action', async ({ params, body }) => {
    const id = decodeURIComponent(params.id);
    const j = db().jobs[id];
    if (!j) throw new HttpError(404, 'Job not found');
    const defs = statuses(); const store = appsStore(); const ua = userActions();
    const existing = Object.values(store.applications).find((a) => a.job_id === id);
    const note = body.note ? String(body.note).slice(0, 2000) : null;
    switch (body.action) {
      case 'shortlist': {
        const app = createApplication(store, j, defs, { status: 'shortlisted', note });
        saveApps(P, store); return { application: app };
      }
      case 'approve': {
        if (body.confirmed !== true) throw new HttpError(400, 'Approval needs explicit confirmation');
        let app = existing;
        if (!app) app = createApplication(store, j, defs, { status: 'approved_for_application', confirmed: true, note });
        else {
          if (app.status === 'shortlisted') transition(store, app.application_id, defs, { to: 'under_review' });
          transition(store, app.application_id, defs, { to: 'approved_for_application', confirmed: true, note });
        }
        saveApps(P, store); return { application: app };
      }
      case 'not_suitable': {
        if (!note) throw new HttpError(400, 'Please give a reason');
        ua[id] = { ...(ua[id] || {}), status: 'not_suitable', reason: note, at: new Date().toISOString() };
        saveUserActions(ua);
        if (existing && (defs.statuses.find((s) => s.id === existing.status)?.next || []).includes('not_suitable')) { transition(store, existing.application_id, defs, { to: 'not_suitable', note }); saveApps(P, store); }
        return { user_action: ua[id] };
      }
      case 'restore': { if (ua[id]) { delete ua[id].status; saveUserActions(ua); } return { user_action: ua[id] || null }; }
      case 'note': {
        if (!note) throw new HttpError(400, 'Note is empty');
        ua[id] = { ...(ua[id] || {}), notes: [...(ua[id]?.notes || []), { at: new Date().toISOString(), text: note }] };
        saveUserActions(ua); return { user_action: ua[id] };
      }
      default: throw new HttpError(400, 'Unknown action');
    }
  });

  on('GET', '/api/applications', ({ query }) => {
    let list = Object.values(appsStore().applications);
    if (query.get('status')) list = list.filter((a) => a.status === query.get('status'));
    if (query.get('search')) { const s = query.get('search').toLowerCase(); list = list.filter((a) => `${a.company_name} ${a.job_title}`.toLowerCase().includes(s)); }
    list.sort((a, b) => b.last_updated.localeCompare(a.last_updated));
    return { applications: list };
  });
  on('POST', '/api/applications', async ({ body }) => {
    const j = db().jobs[body.job_id];
    if (!j) throw new HttpError(404, 'Job not found');
    const store = appsStore();
    const app = createApplication(store, j, statuses(), { status: body.status || 'shortlisted', confirmed: body.confirmed === true, note: body.note, priority: body.priority });
    saveApps(P, store); return { application: app };
  });
  on('PATCH', '/api/applications/(?<id>[^/]+)', async ({ params, body }) => {
    const store = appsStore(); const id = params.id;
    const { status, confirmed, evidence, status_note, ...fields } = body;
    if (status) transition(store, id, statuses(), { to: status, confirmed: confirmed === true, evidence, note: status_note });
    if (Object.keys(fields).length) updateApplication(store, id, fields);
    saveApps(P, store); return { application: store.applications[id] };
  });

  on('GET', '/api/leads', () => ({ leads: Object.values(readJson(leadsFile, { leads: {} }).leads) }));
  on('POST', '/api/leads/status', async ({ body }) => {
    const L = readJson(leadsFile, { leads: {} });
    if (!L.leads[body.url]) throw new HttpError(404, 'Lead not found');
    if (!['open_manually', 'reviewed', 'imported', 'not_relevant'].includes(body.status)) throw new HttpError(400, 'Invalid lead status');
    L.leads[body.url].status = body.status; L.leads[body.url].updated_at = new Date().toISOString();
    writeJson(leadsFile, L); return { lead: L.leads[body.url] };
  });

  on('GET', '/api/companies', () => {
    const reg = loadCompanies(P);
    const sources = readJson(path.join(profileDir, 'source-registry.json')).sources.map((s) => ({ id: s.id, name: s.name, access_mode: s.access_mode, enabled: s.enabled, automation_status: s.automation_status, test_result: s.test_result || null, findings: s.phase3b_findings || null }));
    return { companies: Object.values(reg.companies).map(({ last_feed_hash, ...c }) => c), sources };
  });
  on('GET', '/api/runs', () => ({ runs: listRuns(P).slice(-15).reverse().map((r) => ({ started_at: r.started_at, finished_at: r.finished_at, companies: r.companies.length, totals: r.totals, sources: r.sources, failures: r.companies.filter((c) => !c.ok) })) }));

  // ---------- discovery (reuses scripts/jobs.mjs) ----------
  const PLANS = {
    incremental: [['discover', '--limit', '40'], ['match'], ['verify', '--limit', '25'], ['report']],
    remote: [['discover:remote'], ['match'], ['report']],
    verify: [['verify', '--limit', '40'], ['match'], ['report']],
    report: [['match'], ['report']],
  };
  on('POST', '/api/discovery/run', async ({ body }) => {
    const plan = PLANS[body.mode];
    if (!plan) throw new HttpError(400, `mode must be one of: ${Object.keys(PLANS).join(', ')}`);
    acquire(`discovery (${body.mode})`);
    runner(plan, { env: childEnv(), log: (l) => { job.log.push(l); if (job.log.length > 500) job.log.shift(); } }).then((code) => release(code), (e) => { job.log.push(`Error: ${e.message}`); release(1); });
    return { started: true, kind: job.kind };
  });
  on('GET', '/api/discovery/status', () => ({ running: job.running, kind: job.kind, started_at: job.started_at, finished_at: job.finished_at, exit_code: job.exit_code, log: job.log.slice(-200) }));

  // ---------- manual import (reuses CLI import commands) ----------
  on('POST', '/api/import', async ({ body }) => {
    const modes = { single: ['import', 'txt'], multi: ['import:multi', 'txt'], csv: ['import:csv', 'csv'], urls: ['import:urls', 'txt'] };
    const m = modes[body.mode];
    if (!m) throw new HttpError(400, 'mode must be single, multi, csv or urls');
    const content = String(body.content || '');
    if (content.trim().length < 10) throw new HttpError(400, 'Nothing to import');
    if (content.length > 1_500_000) throw new HttpError(413, 'Import too large');
    acquire(`import (${body.mode})`);
    try {
      const file = path.join(P.imports, `ui-${Date.now()}.${m[1]}`);
      fs.mkdirSync(P.imports, { recursive: true });
      fs.writeFileSync(file, content);
      const args = [m[0], '--file', file];
      if (body.mode === 'single') for (const k of ['url', 'company', 'title', 'location', 'source']) if (body[k]) args.push(`--${k}`, String(body[k]).slice(0, 300));
      const out = [];
      const code = await runner([args], { env: childEnv(), log: (l) => out.push(l) });
      release(code);
      return { ok: code === 0, exit_code: code, output: out };
    } catch (e) { release(1); throw e; }
  });

  // ---------- high-value ----------
  on('GET', '/api/high-value', () => {
    const ua = userActions(); const apps = appsStore().applications;
    const eligible = filterJobs(Object.values(db().jobs), { view: 'eligible' }, { userActions: ua, applications: apps });
    const row = (j) => jobRow(j, { userActions: ua, applications: apps });
    const pay = (n) => eligible.filter((j) => (salaryLpa(j) ?? -1) >= n).map(row);
    return {
      strong: eligible.filter((j) => ['exceptional', 'strong'].includes(j.match.category)).map(row),
      pay_8: pay(8), pay_10: pay(10), pay_15: pay(15), pay_20: pay(20), pay_30: pay(30),
      undisclosed_high_value: eligible.filter((j) => j.match.high_value_stretch && salaryLpa(j) == null).map(row),
      leadership: eligible.filter((j) => /\blead\b|manager|\bhead\b|founding/i.test(j.job_title)).map(row),
      stretch: eligible.filter((j) => j.match.high_value_stretch).map(row),
      note: 'Pay thresholds use only published compensation (employer- or recruiter-published, labelled). Undisclosed pay is never assumed.',
    };
  });

  // ---------- application preparation files (read-only, whitelisted) ----------
  function listPrep() {
    if (!fs.existsSync(prepRoot)) return [];
    return fs.readdirSync(prepRoot, { withFileTypes: true }).filter((d) => d.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(d.name)).map((d) => ({
      dir: d.name,
      files: fs.readdirSync(path.join(prepRoot, d.name)).filter((f) => /^[\w.-]+\.md$/.test(f)).map((f) => {
        const first = fs.readFileSync(path.join(prepRoot, d.name, f), 'utf8').split('\n')[0].replace(/^#\s*/, '');
        const m = f.match(/^\d+-([a-z0-9]+)-/);
        return { name: f, title: first.slice(0, 160), company_slug: m ? m[1] : null };
      }),
    })).sort((a, b) => b.dir.localeCompare(a.dir));
  }
  on('GET', '/api/prep', () => ({ dirs: listPrep() }));
  on('GET', '/api/prep/file', ({ query }) => {
    const dir = query.get('dir') || ''; const name = query.get('name') || '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dir) || !/^[\w.-]+\.md$/.test(name) || name.includes('..')) throw new HttpError(400, 'Invalid file reference');
    const full = path.resolve(prepRoot, dir, name);
    if (!full.startsWith(path.resolve(prepRoot) + path.sep) || !fs.existsSync(full)) throw new HttpError(404, 'File not found');
    return { dir, name, content: fs.readFileSync(full, 'utf8') };
  });

  // ---------- Phase 5: resumes & application packages ----------
  const pkgRoots = { packages: opts.packagesRoot || PKG.PACKAGES_ROOT, resumes: opts.resumesRoot || PKG.RESUMES_ROOT };
  const rootFor = (id) => (id.startsWith('category-') ? pkgRoots.resumes : pkgRoots.packages);
  let generating = false;
  const guardGen = async (fn) => {
    if (generating) throw new HttpError(409, 'A document is already being generated — please wait');
    generating = true;
    try { return await fn(); } catch (e) {
      if (['timeline_unresolved', 'validation_failed', 'draft', 'approval_required', 'evidence_required', 'not_approved', 'duplicate', 'invalid'].includes(e.code)) throw new HttpError(400, e.message);
      if (e.code === 'not_found') throw new HttpError(404, e.message);
      throw e;
    } finally { generating = false; }
  };
  const pkgErr = (fn) => { try { return fn(); } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(e.code === 'not_found' ? 404 : 400, e.message); } };

  on('GET', '/api/resume/categories', ({ query }) => {
    const cfg = RB.loadResumeConfig(profileDir);
    const job = query.get('job_id') ? db().jobs[query.get('job_id')] : null;
    return { categories: cfg.cats.categories.map((c) => ({ id: c.id, label: c.label, headline: c.headline, qualification: c.qualification || null, warning: c.warning || null })), timeline: RB.timelineStatus(cfg), suggested: job ? PKG.suggestCategory(job) : null };
  });
  on('GET', '/api/jobs/(?<id>[^/]+)/readiness', ({ params }) => {
    const j = db().jobs[decodeURIComponent(params.id)];
    if (!j) throw new HttpError(404, 'Job not found');
    const app = Object.values(appsStore().applications).find((a) => a.job_id === j.job_id) || null;
    const manifests = PKG.listPackages(pkgRoots.packages).filter((m) => m.job_id === j.job_id);
    return readiness({ job: j, app, manifests, pkgRoot: pkgRoots.packages, review: readJson(P.reviews, { reviews: {} }).reviews[j.job_id] });
  });
  // ---------- outreach, referrals, follow-ups, action center (nothing is ever sent from here) ----------
  on('GET', '/api/outreach', () => { const o = OUT.loadOutreach(P); return { contacts: Object.values(o.contacts), communications: Object.values(o.communications).sort((a, b) => b.created_at.localeCompare(a.created_at)) }; });
  on('POST', '/api/outreach/contacts', async ({ body }) => { const o = OUT.loadOutreach(P); const c = OUT.addContact(o, body); OUT.saveOutreach(P, o); return { contact: c }; });
  on('POST', '/api/outreach/communications', async ({ body }) => { const o = OUT.loadOutreach(P); const c = OUT.addCommunication(o, body); OUT.saveOutreach(P, o); return { communication: c }; });
  on('PATCH', '/api/outreach/communications/(?<id>[a-z0-9_]+)', async ({ params, body }) => {
    const o = OUT.loadOutreach(P);
    if (body.body != null || body.subject != null) OUT.editDraft(o, params.id, body);
    if (body.status) OUT.setCommStatus(o, params.id, { to: body.status, confirmed: body.confirmed === true, evidence: body.evidence, note: body.note, response_summary: body.response_summary });
    OUT.saveOutreach(P, o); return { communication: o.communications[params.id] };
  });
  on('GET', '/api/action-center', () => OUT.actionCenter({ jobs: db().jobs, apps: appsStore(), store: OUT.loadOutreach(P), leads: readJson(leadsFile, { leads: {} }).leads, packages: PKG.listPackages(pkgRoots.packages), today: todayIST() }));
  on('POST', '/api/alerts/extract', async ({ body }) => { const t = String(body.content || ''); if (t.length > 1_500_000) throw new HttpError(413, 'Too large'); return { links: OUT.extractJobLinks(t) }; });
  // ---------- Phase 8: daily queue, analytics, interview prep (read-only except writing a prep note) ----------
  const todayIST = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  on('GET', '/api/daily', () => { const d = buildDaily({ P, profileDir, jobs: db().jobs, today: todayIST() }); return { queue: d.queue, readiness: d.readiness, high_value: d.high_value }; });
  on('GET', '/api/analytics', () => { const an = computeAnalytics({ apps: appsStore(), jobs: db().jobs, outreach: OUT.loadOutreach(P), today: todayIST() }); return { ...an, recommendations: recommendations(an) }; });
  on('POST', '/api/interview-prep', async ({ body }) => {
    const j = db().jobs[body.job_id];
    if (!j) throw new HttpError(404, 'Job not found');
    const md = buildInterviewPrep({ job: j, knowledge: readJson(path.join(profileDir, 'resume-knowledge.json')), skills: readJson(path.join(profileDir, 'skills.json')), prefs: readJson(path.join(profileDir, 'preferences.json')), today: todayIST() });
    const dir = path.join(prepRoot, todayIST()); fs.mkdirSync(dir, { recursive: true });
    const slug = j.company_name.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 20) || 'company';
    const existing = fs.readdirSync(dir).find((x) => x.endsWith(`-${slug}-interview-prep.md`));
    const name = existing || `${String(fs.readdirSync(dir).filter((x) => /^\d+-/.test(x)).length + 1).padStart(2, '0')}-${slug}-interview-prep.md`;
    fs.writeFileSync(path.join(dir, name), md);
    return { dir: todayIST(), name };
  });
  on('GET', '/api/resume/original-text', () => {
    const x = extractPdfText(path.join(profileDir, 'resume.pdf'));
    if (!x.ok) throw new HttpError(500, 'Could not read the original resume');
    return { text: x.text, pages: x.pages, note: 'Read-only text extracted from your original resume (the file is never modified).' };
  });
  on('POST', '/api/resumes', async ({ body }) => guardGen(async () => {
    const cfg = RB.loadResumeConfig(profileDir);
    if (!cfg.cats.categories.some((c) => c.id === body.category)) throw new HttpError(400, 'Unknown category');
    const r = await PKG.generatePackage({ category: body.category, final: body.final === true, acceptTimeline: body.accept_timeline === true, root: pkgRoots.resumes, profileDir });
    return { package_id: r.manifest.package_id, version: r.entry };
  }));
  on('POST', '/api/packages', async ({ body }) => guardGen(async () => {
    const job = db().jobs[body.job_id];
    if (!job) throw new HttpError(404, 'Job not found');
    if (['ineligible', 'closed'].includes(job.match?.category) && body.allow_ineligible !== true) throw new HttpError(400, `This job is ${job.match.category} (${job.match.decision_reason}). Packages are not generated for ineligible jobs unless you explicitly ask.`);
    const cfg = RB.loadResumeConfig(profileDir);
    if (body.category && !cfg.cats.categories.some((c) => c.id === body.category)) throw new HttpError(400, 'Unknown category');
    const store = appsStore();
    const app = Object.values(store.applications).find((a) => a.job_id === job.job_id) || null;
    const r = await PKG.generatePackage({ job, category: body.category || null, application: app, final: body.final === true, acceptTimeline: body.accept_timeline === true, root: pkgRoots.packages, profileDir });
    if (app) { updateApplication(store, app.application_id, { resume_version: `${r.manifest.package_id}/${r.entry.version}`, cover_letter_version: `${r.manifest.package_id}/${r.entry.version}` }); saveApps(P, store); }
    return { package_id: r.manifest.package_id, version: r.entry };
  }));
  on('GET', '/api/packages', ({ query }) => {
    const all = [...PKG.listPackages(pkgRoots.packages), ...PKG.listPackages(pkgRoots.resumes)];
    return { packages: query.get('job_id') ? all.filter((m) => m.job_id === query.get('job_id')) : all };
  });
  on('GET', '/api/packages/(?<id>[a-z0-9-]+)', ({ params }) => pkgErr(() => PKG.loadManifest(params.id, rootFor(params.id))));
  on('POST', '/api/packages/(?<id>[a-z0-9-]+)/approve', async ({ params, body }) => guardGen(async () => {
    const root = rootFor(params.id); const m = PKG.loadManifest(params.id, root);
    const v = PKG.approveVersion(m, body.version, { confirmed: body.confirmed === true });
    PKG.saveManifest(m, root);
    const store = appsStore(); const app = m.job_id ? Object.values(store.applications).find((a) => a.job_id === m.job_id) : null;
    if (app) {
      updateApplication(store, app.application_id, { resume_version: `${m.package_id}/${v.version}`, cover_letter_version: `${m.package_id}/${v.version}` });
      if (['approved_for_application', 'resume_customization_pending'].includes(app.status)) transition(store, app.application_id, statuses(), { to: 'application_prepared', note: `Package ${m.package_id}/${v.version} approved` });
      saveApps(P, store);
    }
    return { version: v, application: app };
  }));
  on('POST', '/api/packages/(?<id>[a-z0-9-]+)/submitted', async ({ params, body }) => guardGen(async () => {
    const root = rootFor(params.id); const m = PKG.loadManifest(params.id, root);
    const store = appsStore(); const app = m.job_id ? Object.values(store.applications).find((a) => a.job_id === m.job_id) : null;
    if (!app) throw new HttpError(400, 'Track this job first (Shortlist → Approve) so the submission is linked to an application record');
    const ver = m.versions.find((x) => x.version === body.version);
    if (!ver?.approved) throw new HttpError(400, 'Only an approved version can be recorded as submitted');
    // Validate the tracker transition BEFORE locking the package version.
    transition(structuredClone(store), app.application_id, statuses(), { to: 'application_submitted', confirmed: body.confirmed === true, evidence: body.evidence });
    const v = PKG.recordSubmission(m, body.version, { confirmed: body.confirmed === true, evidence: body.evidence });
    transition(store, app.application_id, statuses(), { to: 'application_submitted', confirmed: true, evidence: body.evidence, note: `Submitted resume ${m.package_id}/${v.version}` });
    updateApplication(store, app.application_id, { resume_version: `${m.package_id}/${v.version} (submitted)`, cover_letter_version: `${m.package_id}/${v.version} (submitted)`, follow_up_date: store.applications[app.application_id].follow_up_date || followUpDate() });
    PKG.saveManifest(m, root); saveApps(P, store);
    return { version: v, application: store.applications[app.application_id] };
  }));

  // ---------- profile & settings ----------
  on('GET', '/api/profile', () => {
    const p = profile(); const c = buildCandidate(p);
    return {
      experience: c.exp,
      confirmations: c.confirmations,
      education: p.candidate.education.map((e) => ({ degree: e.degree, institution: e.institution, graduation_year: e.graduation_year })),
      compensation: { current_ctc: p.preferences.compensation.current_ctc, minimum_acceptable_ctc: p.preferences.compensation.minimum_acceptable_ctc, target_ctc: p.preferences.compensation.target_ctc, no_maximum: p.preferences.compensation.no_maximum === true },
      location: p.preferences.location, employment_types_accepted: p.preferences.employment_types_accepted,
      intermediaries_accepted: p.preferences.intermediaries_accepted ?? null,
      target_roles: Object.fromEntries(Object.entries(p.targetRoles.tiers).map(([k, t]) => [k, t.roles.map((r) => r.title)])),
      skills: Object.entries(p.skills.skills).flatMap(([cat, arr]) => arr.map((s) => ({ category: cat, name: s.name, level: s.level, production: s.production ?? null, independent: s.independent ?? null, source: s.source }))),
      skill_levels: LEVELS,
      open_questions: readJson(path.join(profileDir, 'open-questions.json')).questions,
      search: { keywords: p.searchConfig.keywords.responsibility_variations || [], locations: p.searchConfig.locations },
    };
  });
  on('GET', '/api/profile/history', () => ({ history: readJson(historyFile, { history: [] }).history.slice(-100).reverse() }));
  on('PATCH', '/api/profile', async ({ body }) => applyProfileChange(body));

  function record(section, before, after, reason) {
    const h = readJson(historyFile, { history: [] });
    h.history.push({ at: new Date().toISOString(), section, before, after, reason: reason || null, actor: 'user (dashboard)' });
    writeJson(historyFile, h);
  }
  function applyProfileChange({ section, value = {}, confirm = false, reason = '' }) {
    const f = (n) => path.join(profileDir, n);
    switch (section) {
      case 'compensation': {
        const pr = readJson(f('preferences.json')); const c = pr.compensation;
        const next = { minimum_acceptable_ctc: Number(value.minimum_acceptable_ctc ?? c.minimum_acceptable_ctc), target_ctc: Number(value.target_ctc ?? c.target_ctc) };
        for (const [k, v] of Object.entries(next)) if (!Number.isInteger(v) || v < 100000 || v > 100000000) throw new HttpError(400, `${k} must be a whole rupee amount between 1,00,000 and 10,00,00,000`);
        if (next.target_ctc < next.minimum_acceptable_ctc) throw new HttpError(400, 'Target CTC cannot be below the minimum');
        if (next.minimum_acceptable_ctc < c.minimum_acceptable_ctc && !(confirm && reason.trim().length >= 5)) throw new HttpError(400, 'Lowering the minimum acceptable CTC requires explicit confirmation and a reason');
        const before = { minimum_acceptable_ctc: c.minimum_acceptable_ctc, target_ctc: c.target_ctc };
        Object.assign(c, next); writeJson(f('preferences.json'), pr); record(section, before, next, reason); return { ok: true, compensation: next };
      }
      case 'location': {
        const pr = readJson(f('preferences.json')); const before = structuredClone(pr.location);
        if (value.willing_to_relocate !== undefined) { if (typeof value.willing_to_relocate !== 'boolean') throw new HttpError(400, 'willing_to_relocate must be true/false'); pr.location.willing_to_relocate = value.willing_to_relocate; }
        if (value.work_modes_accepted !== undefined) {
          if (!Array.isArray(value.work_modes_accepted) || !value.work_modes_accepted.length || value.work_modes_accepted.some((m) => !WORK_MODES.includes(m))) throw new HttpError(400, `work_modes_accepted must be a non-empty subset of ${WORK_MODES.join(', ')}`);
          pr.location.work_modes_accepted = [...new Set(value.work_modes_accepted)];
        }
        writeJson(f('preferences.json'), pr); record(section, before, pr.location, reason); return { ok: true, location: pr.location };
      }
      case 'employment_types': {
        if (!Array.isArray(value.types) || !value.types.length || value.types.some((t) => !EMP_TYPES.includes(t))) throw new HttpError(400, `types must be a non-empty subset of ${EMP_TYPES.join(', ')}`);
        const pr = readJson(f('preferences.json')); const before = pr.employment_types_accepted;
        pr.employment_types_accepted = [...new Set(value.types)]; writeJson(f('preferences.json'), pr); record(section, before, pr.employment_types_accepted, reason); return { ok: true };
      }
      case 'target_role': {
        if (!TIERS.includes(value.tier)) throw new HttpError(400, 'Invalid tier');
        const tr = readJson(f('target-roles.json')); const roles = tr.tiers[value.tier].roles;
        const title = String(value.add || value.remove || '').trim();
        if (title.length < 2 || title.length > 80) throw new HttpError(400, 'Role title must be 2–80 characters');
        if (value.add) { if (roles.some((r) => r.title.toLowerCase() === title.toLowerCase())) throw new HttpError(409, 'Role already listed'); roles.push({ title, indicative_fit: null, reason: 'Added by candidate via dashboard' }); }
        else { const i = roles.findIndex((r) => r.title === title); if (i < 0) throw new HttpError(404, 'Role not found'); roles.splice(i, 1); }
        writeJson(f('target-roles.json'), tr); record(section, null, { tier: value.tier, add: value.add || null, remove: value.remove || null }, reason); return { ok: true };
      }
      case 'skill_level': {
        if (!LEVELS.includes(value.level)) throw new HttpError(400, 'Invalid level');
        const sk = readJson(f('skills.json'));
        const s = Object.values(sk.skills).flat().find((x) => x.name === value.name);
        if (!s) throw new HttpError(404, 'Skill not found');
        const up = LEVELS.indexOf(value.level) > LEVELS.indexOf(s.level);
        // Guard against accidental misrepresentation: upgrades need confirmation and written evidence.
        if (up && !(confirm && reason.trim().length >= 15)) throw new HttpError(400, 'Raising a skill level requires confirmation and evidence (at least 15 characters) so the profile never overstates your experience');
        const before = s.level; s.level = value.level; s.level_changed = { from: before, at: new Date().toISOString(), evidence: reason || null };
        writeJson(f('skills.json'), sk); record(section, { name: s.name, level: before }, { name: s.name, level: s.level }, reason); return { ok: true };
      }
      case 'open_question': {
        const oq = readJson(f('open-questions.json')); const q = oq.questions.find((x) => x.id === value.id);
        if (!q) throw new HttpError(404, 'Question not found');
        const ans = String(value.answer || '').trim();
        if (ans.length < 2 || ans.length > 1000) throw new HttpError(400, 'Answer must be 2–1000 characters');
        const before = { status: q.status, answer: q.answer || null };
        q.status = 'answered'; q.answer = ans; q.answered_on = new Date().toISOString().slice(0, 10); q.note = 'Answered in dashboard. Ask Claude to apply it to the candidate profile (facts are never changed automatically).';
        writeJson(f('open-questions.json'), oq); record(section, before, { id: q.id, answer: ans }, reason); return { ok: true, question: q };
      }
      case 'search_keyword': {
        const sc = readJson(f('search-config.json')); const list = (sc.keywords.responsibility_variations ||= []);
        const kw = String(value.add || value.remove || '').trim();
        if (kw.length < 2 || kw.length > 80) throw new HttpError(400, 'Keyword must be 2–80 characters');
        if (value.add) { if (!list.includes(kw)) list.push(kw); } else { const i = list.indexOf(kw); if (i >= 0) list.splice(i, 1); }
        writeJson(f('search-config.json'), sc); record(section, null, { add: value.add || null, remove: value.remove || null }, reason); return { ok: true };
      }
      default: throw new HttpError(400, 'Unknown settings section');
    }
  }

  // ---------- static files (built dashboard only) ----------
  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2' };
  function serveStatic(res, pathname) {
    const root = path.resolve(staticDir);
    let rel = decodeURIComponent(pathname).replace(/^\/+/, '');
    if (rel.includes('\0')) { res.writeHead(400); return res.end('Bad request'); }
    let full = path.resolve(root, rel || 'index.html');
    if (!full.startsWith(root + path.sep) && full !== root) { res.writeHead(403); return res.end('Forbidden'); }
    if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) full = path.join(root, 'index.html');
    if (!fs.existsSync(full)) { res.writeHead(503, { 'Content-Type': 'text/plain' }); return res.end('Dashboard not built. Run: npm run dashboard:build'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'" });
    fs.createReadStream(full).pipe(res);
  }

  // Package files: whitelisted names only (listed in the manifest), served from the package version folder.
  async function servePackageFile(res, id, version, name, download) {
    const root = rootFor(id);
    const m = PKG.loadManifest(id, root);
    const full = PKG.packageFilePath(m, version, name, root);
    if (!fs.existsSync(full)) throw new HttpError(404, 'File not found');
    const ext = path.extname(full).toLowerCase();
    const type = ext === '.pdf' ? 'application/pdf' : 'text/plain; charset=utf-8'; // HTML source is shown as text, never executed
    const headers = { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'self'", 'Referrer-Policy': 'no-referrer' };
    if (download || ext === '.html') headers['Content-Disposition'] = `attachment; filename="${name.replace(/[^\w.-]/g, '_')}"`;
    else headers['Content-Disposition'] = `inline; filename="${name.replace(/[^\w.-]/g, '_')}"`;
    res.writeHead(200, headers);
    fs.createReadStream(full).pipe(res);
  }

  // ---------- request handling ----------
  const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
  const server = http.createServer(async (req, res) => {
    try {
      // DNS-rebinding / cross-site protection: only local hosts and origins.
      if (!LOCAL.test(req.headers.host || '')) throw new HttpError(403, 'Forbidden host');
      if (req.headers.origin && !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.origin)) throw new HttpError(403, 'Forbidden origin');
      const url = new URL(req.url, 'http://localhost');
      if (!url.pathname.startsWith('/api/')) { if (req.method !== 'GET') throw new HttpError(405, 'Method not allowed'); return serveStatic(res, url.pathname); }
      if (['POST', 'PATCH'].includes(req.method) && !/application\/json/i.test(req.headers['content-type'] || '')) throw new HttpError(415, 'Content-Type must be application/json');
      const fm = req.method === 'GET' && url.pathname.match(/^\/api\/packages\/([a-z0-9-]{3,90})\/(v\d{1,3})\/file$/);
      if (fm) {
        try { return await servePackageFile(res, fm[1], fm[2], url.searchParams.get('name') || '', url.searchParams.get('download') === '1'); }
        catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(e.code === 'not_found' ? 404 : 400, e.message); }
      }
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = url.pathname.match(r.re);
        if (!m) continue;
        const body = ['POST', 'PATCH'].includes(req.method) ? await readBody(req) : {};
        const out = await r.fn({ params: m.groups || {}, query: url.searchParams, body });
        return send(res, 200, out);
      }
      throw new HttpError(404, 'Not found');
    } catch (e) {
      if (e instanceof OUT.OutreachError) return send(res, e.code === 'not_found' ? 404 : e.code === 'duplicate' ? 409 : 400, { error: e.message, code: e.code });
      if (e instanceof TrackerError) return send(res, e.code === 'not_found' ? 404 : e.code === 'duplicate' ? 409 : 400, { error: e.message, code: e.code, existing_id: e.existing_id });
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      console.error(e);
      return send(res, 500, { error: 'Internal error' });
    }
  });
  return { server, P, job };
}

/** Runs CLI steps sequentially: node scripts/jobs.mjs <args>. Resolves with the exit code. */
export function defaultRunner(steps, { env, log }) {
  return steps.reduce((p, args) => p.then((code) => {
    if (code !== 0) return code;
    return new Promise((resolve) => {
      log(`$ jobs ${args.map((a) => (a.includes(path.sep) ? path.basename(a) : a)).join(' ')}`);
      const child = spawn(process.execPath, [path.join(ROOT, 'scripts', 'jobs.mjs'), ...args], { cwd: ROOT, env, windowsHide: true });
      const timer = setTimeout(() => { log('Timed out after 15 minutes'); child.kill(); }, 15 * 60 * 1000);
      const onData = (d) => String(d).split(/\r?\n/).filter(Boolean).forEach(log);
      child.stdout.on('data', onData); child.stderr.on('data', onData);
      child.on('close', (c) => { clearTimeout(timer); resolve(c ?? 1); });
      child.on('error', (e) => { clearTimeout(timer); log(`Error: ${e.message}`); resolve(1); });
    });
  }), Promise.resolve(0));
}

// CLI entry: node src/server/server.mjs [--port 4310] — binds to 127.0.0.1 only.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--port');
  const port = Number(i > 0 ? process.argv[i + 1] : process.env.DASHBOARD_PORT || 4310);
  const { server } = createDashboardServer();
  server.listen(port, '127.0.0.1', () => console.log(`Job Search Dashboard running at http://localhost:${port}  (local only — press Ctrl+C to stop)`));
}
