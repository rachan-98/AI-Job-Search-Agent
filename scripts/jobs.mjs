#!/usr/bin/env node
// CLI for the job search agent. Run `node scripts/jobs.mjs help`.
import fs from 'node:fs';
import path from 'node:path';
import { paths, loadProfile, readJson, writeJson, writeText } from '../src/config.mjs';
import { loadCompanies, saveCompanies, syncSeeds, probeCompany, checkWebsite, pickCompanies, seedToEntry, companyKey } from '../src/discovery/companies.mjs';
import { discover, matchAll, verifyTop } from '../src/discovery/pipeline.mjs';
import { loadJobs, saveJobs, upsertJobs, saveRun, listRuns, loadReviews } from '../src/storage/store.mjs';
import { dedupeAll } from '../src/dedup/dedup.mjs';
import { buildReport, rankJobs, freshnessLabel } from '../src/reports/report.mjs';
import { companyKey as _ck } from '../src/discovery/companies.mjs';
import { parsePastedJob, classifyImportUrl } from '../src/sources/manual.mjs';
import { normalizeRaw, buildSalary } from '../src/normalization/normalize.mjs';
import { extractSkills, extractExperience } from '../src/normalization/extract.mjs';
import { verifyJob } from '../src/verification/verify.mjs';
import { buildDaily } from '../src/daily/daily.mjs';
import { strictShortlist, shortlistLines } from '../src/matching/strict.mjs';
import { buildInterviewPrep } from '../src/interview/prep.mjs';
import { computeAnalytics, recommendations } from '../src/dashboard/analytics.mjs';
import { loadApps } from '../src/tracking/applications.mjs';
import { loadOutreach } from '../src/tracking/outreach.mjs';

const P = paths();
const [, , cmd = 'help', ...rest] = process.argv;
const args = parseArgs(rest);
const log = (...a) => console.log(...a);

function parseArgs(a) {
  const o = { _: [] };
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith('--')) { const k = a[i].slice(2); const v = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true; o[k] = v; } else o._.push(a[i]);
  }
  return o;
}
const metaFile = path.join(P.data, 'jobs', 'meta.json');
const leadsFile = path.join(P.data, 'jobs', 'leads.json');
const loadMeta = () => readJson(metaFile, { last_report_at: null });

async function cmdCompaniesSync() {
  const reg = loadCompanies(P); const n = syncSeeds(P, reg); saveCompanies(P, reg);
  log(`Added ${n} new seed(s). Registry size: ${Object.keys(reg.companies).length}.`);
}

async function cmdCompaniesDiscover() {
  const reg = loadCompanies(P); syncSeeds(P, reg);
  const limit = Number(args.limit || 100);
  const todo = Object.values(reg.companies).filter((c) => args.retry ? c.probe_status !== 'verified' : c.probe_status === 'untested').slice(0, limit);
  log(`Probing ${todo.length} company board(s) via public ATS APIs…`);
  for (const c of todo) { await probeCompany(c); log(`  ${c.probe_status.padEnd(16)} ${c.name} (${c.ats}:${c.token})${c.probe_error ? ` — ${c.probe_error}` : ''}`); saveCompanies(P, reg); }
  const v = Object.values(reg.companies).filter((c) => c.verified).length;
  log(`Verified boards in registry: ${v}/${Object.keys(reg.companies).length}`);
}

async function cmdCompaniesAdd() {
  if (!args.ats || !args.token || !args.name) throw new Error('Usage: companies:add --ats <greenhouse|greenhouse_eu|lever|lever_eu|ashby> --token <board> --name "Company" [--website URL] [--type funded_startup] [--domains hr-tech,saas]');
  const reg = loadCompanies(P);
  const e = seedToEntry({ name: args.name, ats: args.ats, token: args.token, website: args.website, type: args.type, domains: args.domains ? String(args.domains).split(',') : [], discovered_via: `manual:${new Date().toISOString().slice(0, 10)}` });
  await probeCompany(e);
  reg.companies[e.key] = { ...(reg.companies[e.key] || {}), ...e };
  saveCompanies(P, reg);
  log(`${e.name}: ${e.probe_status}${e.probe_error ? ` (${e.probe_error})` : ''} → ${e.careers_page || '—'}`);
}

function cmdCompaniesList() {
  const reg = loadCompanies(P);
  const rows = Object.values(reg.companies).filter((c) => args.all || c.verified).sort((a, b) => a.name.localeCompare(b.name));
  for (const c of rows) log(`${c.probe_status.padEnd(16)} ${c.name.padEnd(28)} ${c.ats.padEnd(13)} relevant=${String(c.last_relevant_count ?? '-').padEnd(4)} searched=${c.last_searched?.slice(0, 16) || 'never'}  ${c.careers_page || ''}`);
  log(`${rows.length} shown (${args.all ? 'all' : 'verified only; --all for everything'})`);
}

async function cmdCompaniesVerifySites() {
  const reg = loadCompanies(P);
  const todo = Object.values(reg.companies).filter((c) => c.verified && (!c.website_check || args.force)).slice(0, Number(args.limit || 100));
  for (const c of todo) { await checkWebsite(c); log(`  ${c.website_check.status.padEnd(28)} ${c.name} ${c.official_website || ''}`); }
  saveCompanies(P, reg);
}

async function cmdDiscover() {
  const reg = loadCompanies(P); syncSeeds(P, reg);
  const db = loadJobs(P);
  const maxAgeH = Number(args['max-age'] ?? 6);
  const fresh = (c) => !args.force && c.last_searched && (Date.now() - Date.parse(c.last_searched)) < maxAgeH * 3600e3;
  const companies = pickCompanies(reg, { limit: Number(args.limit || 40), ats: args.ats || null, keys: args.company ? String(args.company).split(',') : null }).filter((c) => !fresh(c));
  if (!companies.length) { log('No companies due for search (searched within --max-age hours; use --force), or none verified (run companies:discover).'); return null; }
  log(`Searching ${companies.length} companies…`);
  const run = await discover({ reg, db, companies, log, http: { forceParse: Boolean(args['force-parse']) } });
  saveJobs(P, db); saveCompanies(P, reg);
  const f = saveRun(P, run);
  log(`Fetched ${run.totals.fetched}, relevant ${run.totals.relevant}, new ${run.totals.new}, duplicates ${run.totals.duplicates}, closed ${run.totals.closed_from_feed}. Run log: ${path.relative(process.cwd(), f)}`);
  return run;
}

async function cmdImport() {
  if (!args.file) throw new Error('Usage: import --file <pasted-job.txt> [--url URL] [--company X] [--title Y] [--location "Hyderabad"] [--source linkedin]');
  const content = fs.readFileSync(args.file, 'utf8');
  const parsed = parsePastedJob(content, { url: args.url, company: args.company, title: args.title, location: args.location, source: args.source });
  if (!parsed.ok) throw new Error(parsed.error);
  const job = normalizeRaw(parsed.raw, { key: null }, new Date());
  job.manual_origin = parsed.raw.manual_origin;
  const db = loadJobs(P);
  const up = upsertJobs(db, [job]);
  if (job.direct_application_url && !args['no-verify'] && classifyImportUrl(job.direct_application_url).kind !== 'manual_only') {
    const v = await verifyJob(job); job.verification_status = v.status; job.verification_evidence = v.evidence; job.last_verified_date = new Date().toISOString();
  } else if (job.direct_application_url) {
    job.verification_evidence = 'Restricted platform — not fetched automatically. Open the link yourself to confirm it is active.';
  }
  matchAll({ db, profile: loadProfile(), P });
  saveJobs(P, db);
  const m = db.jobs[job.job_id].match;
  log(up.duplicates.length ? `Duplicate of ${up.duplicates[0].of.job_id} (${up.duplicates[0].reason})` : `Imported ${job.job_id}`);
  log(`Score ${m.overall_match_score} · ${m.category} · ${m.confidence_level} confidence · ${m.recommended_decision} — ${m.decision_reason}`);
}

/** Split a text file into multiple jobs: separate jobs with a line of --- or ===. */
export function splitJobs(content) {
  return String(content).replace(/\r/g, '').split(/^\s*(?:-{3,}|={3,}[^\n]*)\s*$/m).map((s) => s.trim()).filter((s) => s.length > 40);
}

async function importParsed(list, origin) {
  const db = loadJobs(P); const out = [];
  for (const p of list) {
    if (!p.ok) { out.push({ error: p.error }); continue; }
    const job = normalizeRaw(p.raw, { key: null }, new Date());
    job.manual_origin = p.raw.manual_origin || origin;
    if (job.direct_application_url && classifyImportUrl(job.direct_application_url).kind === 'manual_only') job.verification_evidence = 'Restricted platform — not fetched automatically. Open the link yourself to confirm it is active.';
    const up = upsertJobs(db, [job]);
    out.push({ id: job.job_id, dup: up.duplicates[0]?.of?.job_id || null, title: `${job.company_name} — ${job.job_title}` });
  }
  matchAll({ db, profile: loadProfile(), P, companiesReg: loadCompanies(P) }); saveJobs(P, db);
  for (const o of out) {
    if (o.error) { log(`  ✗ ${o.error}`); continue; }
    const m = db.jobs[o.dup || o.id].match;
    log(`  ${o.dup ? 'DUPLICATE of ' + o.dup : 'imported'} · ${o.title} → ${m?.overall_match_score ?? '–'} ${m?.category ?? ''} · ${m?.recommended_decision ?? ''}`);
  }
}

async function cmdImportMulti() {
  if (!args.file) throw new Error('Usage: import:multi --file jobs.txt   (separate jobs with a line containing ---)');
  const parts = splitJobs(fs.readFileSync(args.file, 'utf8'));
  log(`Found ${parts.length} job(s) in ${args.file}`);
  await importParsed(parts.map((c) => parsePastedJob(c, { source: args.source })), args.source || 'manual');
}

/** Minimal RFC-4180 CSV parser (quotes, commas, newlines in quotes). */
export function parseCsv(text) {
  const rows = []; let row = []; let f = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some((x) => x.trim()));
  const keys = (head || []).map((h) => h.trim().toLowerCase());
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] || '').trim()])));
}

async function cmdImportCsv() {
  if (!args.file) throw new Error('Usage: import:csv --file jobs.csv   (columns: company,title,location,url,description[,posted,source,work mode,employment type])');
  const rows = parseCsv(fs.readFileSync(args.file, 'utf8'));
  log(`Found ${rows.length} row(s)`);
  const parsed = rows.map((r) => {
    const header = ['company', 'title', 'location', 'url', 'source', 'posted', 'work mode', 'employment type'].filter((k) => r[k]).map((k) => `${k}: ${r[k]}`).join('\n');
    return parsePastedJob(`${header}\n\n${r.description || ''}`);
  });
  await importParsed(parsed, 'csv');
}

/** A file of URLs: ATS links are imported via public APIs, public pages via import:page rules, restricted platforms become leads. */
async function cmdImportUrls() {
  if (!args.file) throw new Error('Usage: import:urls --file urls.txt   (one URL per line; optional "| Company | Title" after the URL)');
  const lines = fs.readFileSync(args.file, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  const { fetchJobPage } = await import('../src/sources/page.mjs');
  const leads = readJson(leadsFile, { leads: {} });
  const db = loadJobs(P); const reg = loadCompanies(P);
  for (const line of lines) {
    const [url, company, title] = line.split('|').map((s) => s.trim());
    const c = classifyImportUrl(url);
    if (c.kind === 'manual_only') { leads.leads[url] = { url, company: company || null, title: title || null, added_at: new Date().toISOString(), status: 'open_manually', note: 'Restricted platform: open in your browser, then paste the text into a file and run import --file' }; log(`  lead (manual) ${url}`); continue; }
    if (c.kind === 'ats') {
      const r = await c.adapter.fetchOne(c.token, c.jobId);
      if (!r.ok) { log(`  ✗ ${url}: ${r.error} (closed or removed?)`); continue; }
      const key = companyKey(c.adapter.id, c.token);
      const comp = reg.companies[key] || { key, name: company || r.job.company_name, type: 'unknown' };
      r.job.company_name = comp.name; const job = normalizeRaw(r.job, comp); upsertJobs(db, [job]); log(`  ✓ ${comp.name} — ${job.job_title} (via ${c.adapter.id} API)`); continue;
    }
    if (!company || !title) { leads.leads[url] = { url, company: company || null, title: title || null, added_at: new Date().toISOString(), status: 'needs_company_and_title', note: 'Add "| Company | Title" after the URL to import this public page' }; log(`  lead (needs company/title) ${url}`); continue; }
    const r = await fetchJobPage(url, { company, title });
    if (!r.ok) { leads.leads[url] = { url, company, title, added_at: new Date().toISOString(), status: r.error, note: 'Could not import automatically' }; log(`  ✗ ${url}: ${r.error}`); continue; }
    const job = normalizeRaw(r.raw, { key: null }); const v = await verifyJob(job);
    job.verification_status = v.status; job.verification_evidence = v.evidence; job.last_verified_date = new Date().toISOString();
    upsertJobs(db, [job]); log(`  ✓ ${company} — ${title} [${v.status}]`);
  }
  writeJson(leadsFile, leads);
  matchAll({ db, profile: loadProfile(), P, companiesReg: reg }); saveJobs(P, db);
}

function cmdLeads() {
  const leads = readJson(leadsFile, { leads: {} }).leads;
  const list = Object.values(leads);
  if (!list.length) { log('No leads.'); return; }
  for (const l of list) log(`${l.status.padEnd(26)} ${(l.company || '?')} — ${(l.title || '?')}  ${l.url}`);
}

async function cmdDiscoverRemote() {
  const { searchRemotive, REMOTIVE_QUERIES } = await import('../src/sources/remotive.mjs');
  const db = loadJobs(P); const now = new Date(); let n = 0; let rel = 0;
  const { relevance } = await import('../src/discovery/pipeline.mjs');
  for (const q of (args.query ? [args.query] : REMOTIVE_QUERIES)) {
    const r = await searchRemotive(q);
    if (!r.ok) { log(`  ✗ Remotive "${q}": ${r.error}`); continue; }
    const recs = r.jobs.map((raw) => normalizeRaw(raw, { key: `remotive:${raw.company_token}`, type: 'unknown' }, now)).filter((j) => relevance(j).relevant);
    const up = upsertJobs(db, recs, now); n += up.new.length; rel += recs.length;
    log(`  ✓ Remotive "${q}": ${r.total} results, ${r.jobs.length} India/worldwide-eligible, ${recs.length} relevant, ${up.new.length} new`);
  }
  matchAll({ db, profile: loadProfile(), P, companiesReg: loadCompanies(P) }); saveJobs(P, db);
  log(`Remotive: ${rel} relevant, ${n} new. (Source: Remotive — links point back to remotive.com as required by its API terms.)`);
}

// ---------- Phase 5: resumes & application packages ----------
async function cmdResumeCategories() {
  const { loadResumeConfig } = await import('../src/resume/builder.mjs');
  for (const c of loadResumeConfig().cats.categories) log(`${c.id.padEnd(14)} ${c.label}${c.qualification ? '  (where qualified)' : ''}`);
}

async function cmdResumeBuild() {
  const { generatePackage } = await import('../src/resume/package.mjs');
  const cats = args.category === 'all' ? (await import('../src/resume/builder.mjs')).loadResumeConfig().cats.categories.map((c) => c.id) : [args.category || 'full_stack'];
  for (const category of cats) {
    const r = await generatePackage({ category, final: Boolean(args.final), acceptTimeline: Boolean(args['accept-timeline']) });
    log(`${category}: ${r.entry.version} ${r.entry.draft ? 'DRAFT' : 'FINAL'} · ${r.entry.pages} page(s) · formatting ${r.entry.scores.formatting_pct}% → ${path.relative(process.cwd(), path.join(r.dir, r.entry.files.pdf))}`);
  }
}

async function cmdPackageCreate() {
  if (!args.job) throw new Error('Usage: package:create --job <job_id> [--category react_native] [--final --accept-timeline] [--allow-ineligible]');
  const { generatePackage } = await import('../src/resume/package.mjs');
  const { loadApps, saveApps, updateApplication } = await import('../src/tracking/applications.mjs');
  const db = loadJobs(P); const job = db.jobs[args.job];
  if (!job) throw new Error('Job not found');
  if (['ineligible', 'closed'].includes(job.match?.category) && !args['allow-ineligible']) throw new Error(`Job is ${job.match.category}: ${job.match.decision_reason}. Pass --allow-ineligible only if you explicitly want a package.`);
  const store = loadApps(P);
  const app = Object.values(store.applications).find((a) => a.job_id === job.job_id) || null;
  const r = await generatePackage({ job, category: args.category, application: app, final: Boolean(args.final), acceptTimeline: Boolean(args['accept-timeline']) });
  if (app) { updateApplication(store, app.application_id, { resume_version: `${r.manifest.package_id}/${r.entry.version}`, cover_letter_version: `${r.manifest.package_id}/${r.entry.version}` }); saveApps(P, store); }
  log(`${job.company_name} — ${job.job_title.trim()}: ${r.entry.version} ${r.entry.draft ? 'DRAFT' : 'FINAL'} (${r.entry.category}) · ${r.entry.pages} page(s)`);
  log(`  keyword alignment ${r.entry.scores.keyword_alignment_pct}% · formatting ${r.entry.scores.formatting_pct}% · job match ${r.entry.scores.job_match}`);
  log(`  ${path.relative(process.cwd(), r.dir)}`);
}

async function cmdPackageList() {
  const { listPackages } = await import('../src/resume/package.mjs');
  for (const m of listPackages()) log(`${m.package_id}\n  ${m.company} — ${m.title} · ${m.versions.map((v) => `${v.version}${v.draft ? '(draft)' : ''}${v.approved ? '✓approved' : ''}${v.submitted ? '✓submitted' : ''}`).join(', ')}`);
}

async function cmdImportUrl() {
  const url = args._[0];
  if (!url) throw new Error('Usage: import:url <greenhouse|lever|ashby job URL>');
  const c = classifyImportUrl(url);
  if (c.kind === 'manual_only') { log('This platform is manual-import only (no automated fetching). Copy the job text into a file and run:\n  node scripts/jobs.mjs import --file job.txt --url "<url>"'); return; }
  if (c.kind !== 'ats') { log('Unsupported URL. Paste the job text into a file and use `import --file`.'); return; }
  const r = await c.adapter.fetchOne(c.token, c.jobId);
  if (!r.ok) throw new Error(`Could not fetch via public API: ${r.error}`);
  const reg = loadCompanies(P);
  const key = companyKey(c.adapter.id, c.token);
  const company = reg.companies[key] || { key, name: args.company || r.job.company_name, type: 'unknown' };
  r.job.company_name = company.name;
  const job = normalizeRaw(r.job, company);
  const db = loadJobs(P); upsertJobs(db, [job]); matchAll({ db, profile: loadProfile(), P }); saveJobs(P, db);
  const m = db.jobs[job.job_id].match;
  log(`Imported ${job.job_id}: score ${m.overall_match_score} · ${m.category} · ${m.recommended_decision}`);
}

async function cmdImportPage() {
  const url = args._[0];
  if (!url || !args.company || !args.title) throw new Error('Usage: import:page <public job page URL> --company "X" --title "Y" [--location "Hyderabad"] [--posted YYYY-MM-DD]');
  const { fetchJobPage } = await import('../src/sources/page.mjs');
  const r = await fetchJobPage(url, { company: args.company, title: args.title, location: args.location });
  if (!r.ok) throw new Error(r.error);
  if (args.posted) { r.raw.posted_date = new Date(args.posted).toISOString(); r.raw.posted_date_source = 'stated on posting page (entered manually)'; }
  const job = normalizeRaw(r.raw, { key: null, type: args.type || null });
  const v = await verifyJob(job);
  job.verification_status = v.status; job.verification_evidence = v.evidence; job.last_verified_date = new Date().toISOString();
  const db = loadJobs(P); const up = upsertJobs(db, [job]); matchAll({ db, profile: loadProfile(), P }); saveJobs(P, db);
  const m = db.jobs[job.job_id].match;
  log(up.duplicates.length ? `Duplicate of ${up.duplicates[0].of.job_id}` : `Imported ${job.job_id} [${v.status}]`);
  log(`Score ${m.overall_match_score} · ${m.category} · ${m.confidence_level} · ${m.recommended_decision} — ${m.decision_reason}`);
}

async function cmdVerify() {
  const db = loadJobs(P);
  const r = await verifyTop({ db, limit: Number(args.limit || 40), force: Boolean(args.force), log });
  matchAll({ db, profile: loadProfile(), P, companiesReg: loadCompanies(P) });
  saveJobs(P, db);
  log(`Checked ${r.checked}: ${JSON.stringify(r.byStatus)}`);
}

function cmdDedup() {
  const db = loadJobs(P);
  const active = Object.values(db.jobs).filter((j) => !j.duplicate_of);
  const { duplicates } = dedupeAll(active);
  for (const d of duplicates) { d.job.duplicate_of = d.of.job_id; d.job.duplicate_reason = d.reason; d.job.application_status = 'duplicate'; }
  saveJobs(P, db);
  log(`Found ${duplicates.length} additional duplicate(s). Total marked duplicates: ${Object.values(db.jobs).filter((j) => j.duplicate_of).length}.`);
}

function cmdMatch() {
  const db = loadJobs(P);
  const r = matchAll({ db, profile: loadProfile(), P, companiesReg: loadCompanies(P) });
  saveJobs(P, db);
  log(`Scored ${r.scored} job(s). Experience basis: ${JSON.stringify(r.experience)}`);
}

function cmdReport() {
  const db = loadJobs(P); const runs = listRuns(P); const meta = loadMeta();
  const profile = loadProfile();
  const r = matchAll({ db, profile, P, companiesReg: loadCompanies(P) }); saveJobs(P, db);
  const now = new Date();
  const leads = Object.values(readJson(leadsFile, { leads: {} }).leads).filter((l) => !/^(not_found|disallowed)/.test(l.status));
  const md = buildReport({ db, run: runs.filter((x) => x.companies.length > 2).at(-1) || runs.at(-1) || null, runs, registry: loadCompanies(P), now, lastReportAt: args.since || meta.last_report_at, experience: r.experience, topN: Number(args.top || 25), leads });
  const file = path.join(P.reports, `job-report-${now.toISOString().slice(0, 10)}.md`);
  writeText(file, md); writeText(path.join(P.reports, 'latest.md'), md);
  writeJson(metaFile, { ...meta, last_report_at: now.toISOString() });
  log(`Report written: ${path.relative(process.cwd(), file)} (also reports/latest.md)`);
}

function cmdHighValue() {
  const db = loadJobs(P);
  const jobs = rankJobs(Object.values(db.jobs)).filter((j) => j.match.category !== 'closed');
  const pay = jobs.filter((j) => ['employer_confirmed', 'intermediary_published'].includes(j.salary?.provenance) && (j.salary.annual_inr_min ?? j.salary.annual_inr_max ?? 0) >= 1000000);
  log('Employer-published ≥ 10 LPA:'); pay.forEach((j) => log(`  ${j.salary.bucket.padEnd(10)} ${j.match.overall_match_score} ${j.company_name} — ${j.job_title}  ${j.direct_application_url}`));
  if (!pay.length) log('  (none — salaries are mostly undisclosed; nothing is assumed)');
  log('\nHigh-value stretch:'); jobs.filter((j) => j.match.high_value_stretch).slice(0, 20).forEach((j) => log(`  ${j.match.overall_match_score} ${j.company_name} — ${j.job_title} [${j.match.high_value_stretch.basis}] ${j.direct_application_url}`));
}

function cmdHistory() {
  const runs = listRuns(P);
  if (!runs.length) { log('No runs yet.'); return; }
  for (const r of runs) log(`${r.started_at}  companies=${r.companies.length} fetched=${r.totals.fetched} relevant=${r.totals.relevant} new=${r.totals.new} dup=${r.totals.duplicates} closed=${r.totals.closed_from_feed}`);
  const db = loadJobs(P);
  const top = rankJobs(Object.values(db.jobs)).filter((j) => !['closed', 'ineligible'].includes(j.match.category)).slice(0, Number(args.top || 15));
  log('\nCurrent top jobs (first seen → seen count):');
  for (const j of top) log(`  ${String(j.match.overall_match_score).padStart(3)} ${j.match.category.padEnd(20)} ${j.company_name} — ${j.job_title} | first seen ${j.first_seen?.slice(0, 10)} ×${j.seen_count} | ${freshnessLabel(j, new Date())}`);
}

function cmdShow() {
  const db = loadJobs(P); const id = args._[0];
  const j = db.jobs[id] || rankJobs(Object.values(db.jobs))[Number(id) - 1];
  if (!j) throw new Error('Job not found. Use a job_id or a rank number from `history`.');
  const { job_description, ...rest } = j;
  log(JSON.stringify({ ...rest, match: { ...j.match, skill_details: undefined } }, null, 2));
  if (args.desc) log(`\n--- Description ---\n${job_description}`);
}

/** Prints compact info for top jobs lacking a Claude semantic review (to be reviewed in a Claude Code session). */
function cmdReviewPending() {
  const db = loadJobs(P); const reviews = loadReviews(P).reviews;
  const jobs = rankJobs(Object.values(db.jobs)).filter((j) => !['closed', 'ineligible'].includes(j.match.category) && !reviews[j.job_id]).slice(0, Number(args.limit || 10));
  for (const j of jobs) {
    log(`\n=== ${j.job_id}\n${j.company_name} — ${j.job_title} | ${j.location.join('; ')} | score ${j.match.overall_match_score} | exp: ${j.experience_requirement.raw_text || 'n/a'}`);
    log(j.job_description.slice(0, Number(args.chars || 1800)));
  }
}

function cmdReviewSet() {
  if (!args.job) throw new Error('Usage: review:set --job <job_id> [--points 0-20] [--eligibility ineligible|flag] [--downgrade-gate G-EXP --reason "..."] --notes "..."');
  if (args['downgrade-gate'] && !args.reason) throw new Error('--downgrade-gate needs --reason (why the parser was wrong)');
  const rv = loadReviews(P);
  rv.reviews[args.job] = { project_points: args.points != null && args.points !== true ? Number(args.points) : null, eligibility: args.eligibility || null, eligibility_reason: args.reason || null, downgrade_gate: args['downgrade-gate'] && /^G-[A-Z]+$/.test(args['downgrade-gate']) ? args['downgrade-gate'] : null, notes: args.notes || null, reviewer: 'claude', reviewed_at: new Date().toISOString() };
  writeJson(P.reviews, rv); log(`Saved review for ${args.job}`);
}

async function cmdRun() {
  await cmdCompaniesDiscover();
  const run = await cmdDiscover();
  if (!args['no-remote']) await cmdDiscoverRemote();
  if (!run && args['no-remote']) return;
  cmdMatch();
  await cmdVerify();
  cmdReport();
}


// ---------- Phase 8: daily workflow, interview prep, analytics (read-mostly; never submit or send) ----------
const todayIST = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
async function cmdDaily() {
  if (!args['no-discover']) { log('Step 1–4: incremental discovery, verification and matching…'); await cmdRun(); }
  const today = todayIST();
  const d = buildDaily({ P, profileDir: P.profileDir, jobs: loadJobs(P).jobs, today });
  const file = path.join(P.reports, `daily-${today}.md`);
  writeText(file, d.markdown);
  log(`
=== Today's actions (${today}) ===`);
  d.queue.forEach((q, i) => log(`${i + 1}. ${q}`));
  if (!d.queue.length) log('Nothing urgent.');
  for (const c of d.readiness.checks.filter((x) => !x.ok)) log(`⚠ ${c.id}: ${c.detail}`);
  log(`
Full daily report: ${path.relative(process.cwd(), file)}`);
}
function cmdShortlist() {
  const db = loadJobs(P); const apps = loadApps(P);
  const r = strictShortlist(db.jobs, apps, { top: Number(args.top) || 15 });
  shortlistLines(r).forEach((l) => log(l));
  if (args.rejected) {
    log('\n### Rejected (reasons)');
    for (const j of Object.values(db.jobs)) if (j.match?.strict?.class === 'reject' && !j.duplicate_of) log(`- ${j.company_name} — ${j.job_title}: ${j.match.strict.reasons.join('; ').slice(0, 220)}`);
  }
}
function cmdInterviewPrep() {
  if (!args.job) throw new Error('Usage: interview:prep --job <job_id>');
  const job = loadJobs(P).jobs[args.job];
  if (!job) throw new Error('Job not found');
  const md = buildInterviewPrep({ job, knowledge: readJson(path.join(P.profileDir, 'resume-knowledge.json')), skills: readJson(path.join(P.profileDir, 'skills.json')), prefs: readJson(path.join(P.profileDir, 'preferences.json')), today: todayIST() });
  const dir = path.join(path.dirname(P.data), 'applications', todayIST());
  fs.mkdirSync(dir, { recursive: true });
  const slug = job.company_name.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 20) || 'company';
  const existing = fs.readdirSync(dir).find((x) => x.endsWith(`-${slug}-interview-prep.md`));
  const n = String(fs.readdirSync(dir).filter((x) => /^\d+-/.test(x)).length + 1).padStart(2, '0');
  const file = path.join(dir, existing || `${n}-${slug}-interview-prep.md`);
  writeText(file, md); log(`Interview prep written: ${path.relative(process.cwd(), file)} (also in Dashboard → Preparation notes)`);
}
function cmdAnalytics() {
  const an = computeAnalytics({ apps: loadApps(P), jobs: loadJobs(P).jobs, outreach: loadOutreach(P), today: todayIST() });
  log(JSON.stringify({ totals: an.totals, rates: an.rates, outreach: an.outreach, sample_note: an.sample_note, published_compensation: an.published_compensation, undisclosed_compensation: an.undisclosed_compensation, missing_skills_target_roles: an.missing_skills.slice(0, 5), missing_skills_other_roles: an.missing_skills_other_roles.slice(0, 5), target_roles_considered: an.target_roles_considered, eligibility_blockers: an.eligibility_blockers }, null, 2));
  for (const r of recommendations(an)) log('• ' + r);
}

/** Offline maintenance: re-extract skills, experience and (missing) salary from stored descriptions. No network. */
function cmdReparse() {
  const db = loadJobs(P); let skills = 0; let salary = 0;
  for (const j of Object.values(db.jobs)) {
    const desc = j.job_description || '';
    const sk = extractSkills(`${j.job_title}
${desc}`);
    if (JSON.stringify(sk.required) !== JSON.stringify(j.required_skills) || JSON.stringify(sk.preferred) !== JSON.stringify(j.preferred_skills)) { j.required_skills = sk.required; j.preferred_skills = sk.preferred; skills++; }
    j.experience_requirement = extractExperience(desc);
    const old = j.salary || {};
    const fresh = buildSalary(null, desc, old.provenance && old.provenance !== 'unknown' ? old.provenance : 'unknown');
    if (fresh.min != null && old.min == null) { j.salary = fresh; salary++; }
    else if (fresh.min != null && fresh.min === old.min && fresh.max === old.max && fresh.raw_text !== old.raw_text) { j.salary = { ...old, raw_text: fresh.raw_text, component_type: old.component_type !== 'unknown' ? old.component_type : fresh.component_type }; }
  }
  saveJobs(P, db);
  log(`Re-parsed ${Object.keys(db.jobs).length} stored jobs: skills changed on ${skills}, salary newly found on ${salary}. Run 'match' to re-score.`);
}

const HELP = `AI Job Search Agent — commands (run from the project root):
  node scripts/jobs.mjs daily [--no-discover]       Daily workflow: readiness → incremental discovery → match → verify → today's action queue (reports/daily-<date>.md)
  node scripts/jobs.mjs shortlist [--top 15] [--rejected]  Strict Profile Matching shortlist (Strong + top Stretch; --rejected lists rejection reasons)
  node scripts/jobs.mjs interview:prep --job <id>   Job-specific interview preparation (applications/<date>/NN-<company>-interview-prep.md)
  node scripts/jobs.mjs analytics                   Career analytics from actual records
  node scripts/jobs.mjs reparse                     Offline: re-extract skills/experience/missing salary from stored descriptions (then run match)
  node scripts/jobs.mjs run [--limit 40]            Full pipeline: probe new seeds → discover → match → verify → report
  node scripts/jobs.mjs companies:discover          Probe untested seed companies' public ATS boards (--retry for failed)
  node scripts/jobs.mjs companies:add --ats lever --token acme --name "Acme" [--website URL --type funded_startup]
  node scripts/jobs.mjs companies:list [--all]       Show the company registry
  node scripts/jobs.mjs companies:verify-sites       Check official websites are reachable
  node scripts/jobs.mjs discover [--limit 40] [--ats lever] [--company token1,token2]
  node scripts/jobs.mjs import --file job.txt [--url URL --company X --title Y --location L --source linkedin]
  node scripts/jobs.mjs import:url <greenhouse/lever/ashby/workable/recruitee job URL>
  node scripts/jobs.mjs import:multi --file jobs.txt      Many pasted jobs in one file (separate with a line of ---)
  node scripts/jobs.mjs import:csv --file jobs.csv        CSV: company,title,location,url,description[,posted,source]
  node scripts/jobs.mjs import:urls --file urls.txt       One URL per line (optional | Company | Title); restricted sites become leads
  node scripts/jobs.mjs leads                             Links you still need to open manually
  node scripts/jobs.mjs discover:remote [--query "react native"]   Remotive public API (remote roles open to India/worldwide)
  node scripts/jobs.mjs import:page <public job page URL> --company X --title Y [--location L --posted YYYY-MM-DD]
  node scripts/jobs.mjs verify [--limit 40] [--force]   Check application pages of top jobs
  node scripts/jobs.mjs dedup                        Re-run duplicate detection over stored jobs
  node scripts/jobs.mjs match                        Re-score all stored jobs
  node scripts/jobs.mjs report [--top 25]            Write reports/job-report-YYYY-MM-DD.md and reports/latest.md
  node scripts/jobs.mjs high-value                   Employer-published ≥10 LPA + high-value stretch roles
  node scripts/jobs.mjs history [--top 15]           Previous runs + current top jobs
  node scripts/jobs.mjs show <job_id|rank> [--desc]  Full record for one job
  node scripts/jobs.mjs review:pending [--limit 10]  Top jobs awaiting Claude's semantic review
  node scripts/jobs.mjs review:set --job <id> --points 0-20 --notes "..."
  node scripts/jobs.mjs resume:categories            List the 11 resume categories
  node scripts/jobs.mjs resume:build --category react_native|all [--final --accept-timeline]
  node scripts/jobs.mjs package:create --job <job_id> [--category frontend] [--final --accept-timeline]
  node scripts/jobs.mjs package:list                 Application packages and versions
  node scripts/jobs.mjs gmail:ingest --file msgs.json   Gmail messages fetched by Claude → alert leads + recruitment updates (dedup by message & vacancy)
  node scripts/jobs.mjs gmail:status                Last Gmail check, next search date, pending email updates
  node scripts/jobs.mjs gmail:fail --error "..."     Record that the Gmail connector was unavailable (keeps the last successful check)
  node scripts/jobs.mjs gmail:defer --id <msg> --reason "..."   Keep an unprocessed email in the persistent retry queue
  node scripts/jobs.mjs gmail:dismiss --id <msg> --note "..." [--verdict not_relevant|suspected_scam|confirmed_by_candidate|other]
  npm test                                           Run the test suite (synthetic fixtures only)`;

// ---- Gmail (data comes from Claude's Gmail connector; this CLI never contacts Gmail) ----
async function cmdGmailIngest() {
  if (!args.file) throw new Error('Usage: gmail:ingest --file messages.json   (array or {messages:[...]} of {id,date,sender,subject,snippet,plaintextBody|jobs})');
  const G = await import('../src/tracking/gmail.mjs');
  const raw = JSON.parse(fs.readFileSync(args.file, 'utf8'));
  const messages = Array.isArray(raw) ? raw : raw.messages || [];
  const state = G.loadGmail(P); const leads = readJson(leadsFile, { leads: {} }); const db = loadJobs(P);
  const sum = G.ingestMessages({ state, jobs: db.jobs, leads: leads.leads, apps: loadApps(P), messages });
  if (!args.partial) G.recordCheck(state, { ok: true }); // --partial: limited run, keep the incremental window
  writeJson(leadsFile, leads); G.saveGmail(P, state);
  log(`Gmail ingest: ${sum.messages} new message(s), ${sum.already_processed} already processed, ${sum.excluded} excluded (unrelated/sensitive/newsletter).`);
  log(`  Alerts: ${sum.alerts} · vacancies found: ${sum.vacancies} · new leads: ${sum.new_leads.length} (${sum.new_leads.filter((l) => l.title_relevant).length} relevant) · duplicates: ${sum.duplicates.length}`);
  for (const l of sum.new_leads.filter((x) => x.title_relevant)) log(`  + [${l.source_platform}] ${l.company} — ${l.title} (${l.location || '?'})${l.salary_text ? ' · ' + l.salary_text : ''}  ${l.url}`);
  for (const d of sum.duplicates) log(`  = duplicate: ${d.company} — ${d.title} (${d.of.type} ${d.of.reason})`);
  for (const u of [...sum.updates, ...sum.suspicious]) log(`  ! ${u.kind}: ${u.subject} — ${u.sender}${u.possible_application_id ? ' [maybe ' + u.possible_application_id + ']' : ''}`);
}
async function cmdGmailFail() {
  const G = await import('../src/tracking/gmail.mjs'); const state = G.loadGmail(P);
  G.recordCheck(state, { ok: false, error: args.error || 'Gmail connector unavailable' }); G.saveGmail(P, state);
  log(`Recorded Gmail check failure: ${state.last_error}. Last successful check: ${state.last_successful_check || 'never'}.`);
}
async function cmdGmailStatus() {
  const G = await import('../src/tracking/gmail.mjs'); const s = G.loadGmail(P); const p = G.pendingUpdates(s);
  log(`Last Gmail check: ${s.last_check || 'never'} (${s.last_check_status || '—'})${s.last_error ? ' — ' + s.last_error : ''}`);
  log(`Last successful check: ${s.last_successful_check || 'never'} → next search: after:${(s.last_successful_check || new Date(Date.now() - 7 * 864e5).toISOString()).slice(0, 10).replace(/-/g, '/')}`);
  log(`Processed messages: ${Object.keys(s.processed).length} · pending updates: ${p.length} · retry queue: ${Object.keys(s.retry).length}`);
  for (const r of Object.values(s.retry)) log(`  RETRY ${r.id}  ${r.date || ''}  ${r.sender || ''}  ${r.subject || ''} — ${r.reason} (attempts ${r.attempts})`);
  for (const u of p) log(`  ${u.message_id}  ${u.kind.padEnd(24)} ${u.date || ''}  ${u.subject}`);
}
async function cmdGmailDefer() {
  if (!args.id || !args.reason) throw new Error('Usage: gmail:defer --id <message_id> --reason "..." [--subject "..." --sender x@y --date ISO]');
  const G = await import('../src/tracking/gmail.mjs'); const s = G.loadGmail(P);
  const r = G.deferMessage(s, { id: args.id, reason: args.reason, subject: args.subject || null, sender: args.sender || null, date: args.date || null }); G.saveGmail(P, s);
  log(`Kept ${r.id} in the retry queue (attempt ${r.attempts}): ${r.reason}. It is NOT marked processed.`);
}
async function cmdGmailDismiss() {
  if (!args.id || !args.note) throw new Error('Usage: gmail:dismiss --id <message_id> --note "..." [--verdict not_relevant|suspected_scam|confirmed_by_candidate|other]');
  const G = await import('../src/tracking/gmail.mjs'); const s = G.loadGmail(P); const u = s.updates[args.id];
  if (!u) throw new Error('No such pending update.');
  const V = ['not_relevant', 'suspected_scam', 'confirmed_by_candidate', 'other']; if (args.verdict && !V.includes(args.verdict)) throw new Error(`--verdict must be one of ${V.join(', ')}`);
  u.status = 'reviewed'; u.review_verdict = args.verdict || 'other'; u.review_note = String(args.note).slice(0, 300); u.reviewed_at = new Date().toISOString(); G.saveGmail(P, s);
  log(`Marked ${args.id} reviewed. Application statuses were not changed.`);
}

const COMMANDS = {
  help: () => log(HELP), run: cmdRun, discover: cmdDiscover, import: cmdImport, 'import:url': cmdImportUrl, 'import:page': cmdImportPage, 'import:multi': cmdImportMulti, 'import:csv': cmdImportCsv, 'import:urls': cmdImportUrls, leads: cmdLeads, 'resume:categories': cmdResumeCategories, 'resume:build': cmdResumeBuild, 'package:create': cmdPackageCreate, 'package:list': cmdPackageList, 'discover:remote': cmdDiscoverRemote, verify: cmdVerify, dedup: cmdDedup,
  match: cmdMatch, report: cmdReport, 'high-value': cmdHighValue, history: cmdHistory, show: cmdShow,
  'companies:sync': cmdCompaniesSync, 'companies:discover': cmdCompaniesDiscover, 'companies:add': cmdCompaniesAdd,
  'companies:list': cmdCompaniesList, 'companies:verify-sites': cmdCompaniesVerifySites,
  'review:pending': cmdReviewPending, 'review:set': cmdReviewSet,
  daily: cmdDaily, shortlist: cmdShortlist, 'interview:prep': cmdInterviewPrep, analytics: cmdAnalytics, reparse: cmdReparse,
  'gmail:ingest': cmdGmailIngest, 'gmail:fail': cmdGmailFail, 'gmail:status': cmdGmailStatus, 'gmail:dismiss': cmdGmailDismiss, 'gmail:defer': cmdGmailDefer,
};

// Writer lock shared with the dashboard server: refuse to write while another process owns the job store.
const WRITE_CMDS = new Set(['daily', 'reparse', 'run', 'discover', 'discover:remote', 'import', 'import:url', 'import:page', 'import:multi', 'import:csv', 'import:urls', 'verify', 'dedup', 'match', 'report', 'review:set', 'companies:discover', 'companies:add', 'companies:verify-sites', 'gmail:ingest', 'gmail:fail', 'gmail:dismiss', 'gmail:defer']);
if (WRITE_CMDS.has(cmd)) {
  const lock = readJson(path.join(P.data, '.writer.lock'), null);
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  if (lock && lock.token !== process.env.JOBS_LOCK_OWNER && lock.pid !== process.pid && alive(lock.pid)) {
    console.error(`Another process is updating the job store (${lock.kind}, started ${lock.at}). Try again when it finishes.`);
    process.exit(1);
  }
}

const fn = COMMANDS[cmd];
if (!fn) { console.error(`Unknown command '${cmd}'.\n`); log(HELP); process.exit(1); }
try { await fn(); } catch (e) { console.error(`Error: ${e.message}`); process.exitCode = 1; }
