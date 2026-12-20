// Job-specific interview preparation and salary guidance. Uses only stored job text, the resume knowledge base
// and skills.json. Architecture details not in the knowledge base are marked "CONFIRM". No live-assessment help.

const lpa = (n) => `${(n / 100000).toFixed(n % 100000 ? 1 : 0)} LPA`;

// Topic → [question, what a good answer covers]. Practise answering aloud and in code, without AI.
export const QUESTION_BANK = {
  javascript: [['Explain closures with a real use case.', 'Lexical scope, a function keeping access to outer variables; e.g. a counter or memoised function.'], ['What is the difference between == and ===, and null vs undefined?', 'Type coercion rules; intentional absence vs not assigned.'], ['How does `this` behave in arrow functions vs regular functions?', 'Arrow functions take `this` from the enclosing scope; regular functions from the call site.'], ['Explain the event loop: call stack, microtasks, macrotasks.', 'Promises/microtasks run before timers; why setTimeout(0) runs after a resolved promise.']],
  async: [['Promise.all vs Promise.allSettled vs Promise.race — when would you use each?', 'Fail-fast vs collect all results vs first to settle.'], ['How do you handle errors with async/await?', 'try/catch, rethrowing, centralised error middleware on the server.'], ['How would you run 5 API calls in parallel but limit to 2 at a time?', 'A small concurrency pool or batching; write it without a library.']],
  react: [['When does a component re-render, and how do you prevent unnecessary re-renders?', 'State/props/context changes; React.memo, useMemo, useCallback, splitting state.'], ['useEffect dependency array: what goes wrong if it is incomplete?', 'Stale closures, missed updates, infinite loops; cleanup functions.'], ['Controlled vs uncontrolled inputs?', 'React state as source of truth vs DOM refs.'], ['How do you structure a form with validation?', 'State or a form library, schema validation (Joi/Zod), showing errors.']],
  react_native: [['How is React Native different from React for web?', 'Native components instead of DOM, styling with StyleSheet/Flexbox, platform APIs, the JS thread vs UI thread.'], ['How do you render a long list efficiently?', 'FlatList, keyExtractor, getItemLayout, avoiding inline functions, pagination.'], ['How did you handle navigation in your apps?', 'React Navigation / Expo Router stacks and tabs, auth vs app stacks, passing params.'], ['How do you store data locally and keep a user logged in?', 'AsyncStorage (or secure storage for tokens), restoring session on launch.'], ['What do you check when an app works in Expo Go but fails in a release build?', 'Environment variables, native modules, permissions, build profiles, logs.']],
  expo: [['What does Expo give you over bare React Native, and what are the limits?', 'Managed workflow, EAS builds, SDK modules; native code needs a dev build/config plugins.'], ['How did you request and use location permissions?', 'Expo Location: foreground permission flow, handling denial, accuracy.']],
  state: [['When would you use Redux Toolkit vs Context API vs local state?', 'Global shared state with many updates vs simple shared values vs component state.'], ['What is a slice and a thunk in Redux Toolkit?', 'Reducers + actions in one place; async logic dispatching actions.']],
  rest: [['Design REST endpoints for leave requests (create, approve, list).', 'Resources, verbs, status codes, pagination, filtering, role checks.'], ['How do you handle API errors and loading states in the client?', 'Consistent error shape, retries where safe, user-facing messages.']],
  node: [['Why is Node.js good for I/O-heavy APIs, and when is it not?', 'Non-blocking I/O on a single thread; CPU-heavy work blocks the loop.'], ['How do you structure an Express app?', 'Routes, controllers, services, middleware, central error handler, config.'], ['What does Express middleware do? Write a logging middleware.', '(req, res, next); order matters.']],
  mongodb: [['How would you model employees, attendance and leave in MongoDB?', 'Collections, references vs embedding, indexes on employeeId/date.'], ['What is an index and how do you find a slow query?', 'B-tree indexes, explain(), compound index order.'], ['Embedding vs referencing — how do you decide?', 'Access patterns, document growth, 16 MB limit.']],
  auth: [['Walk through JWT login with roles (Admin/HR/Employee).', 'Hash with bcrypt, issue signed token with role, verify in middleware, check role per route, expiry.'], ['Where should a mobile app store tokens, and how do you handle expiry?', 'Secure storage, refresh flow or re-login, never in logs.'], ['How do you prevent one employee from reading another\'s data?', 'Authorisation checks on the server using the token\'s user id, not client input.']],
  git: [['Describe your branching and code-review workflow for 11 developers.', 'Feature branches, PR reviews, merge strategy, resolving conflicts.'], ['How do you undo a bad commit that is already pushed?', 'git revert vs reset; never rewrite shared history.']],
  debugging: [['A screen crashes only on some Android devices. How do you investigate?', 'Reproduce, device logs (adb logcat), error boundaries, isolate recent changes.'], ['An API returns 500 in production but works locally. Steps?', 'Logs, env/config differences, database state, add tracing, reproduce with same data.']],
  deployment: [['How did you release the HRMS mobile app and the web portal?', 'APK distribution; web hosting — CONFIRM exact hosting and build steps before saying them.']],
  typescript: [['What does TypeScript add over JavaScript? Type a function that fetches a user.', 'Static types, interfaces, generics basics. Be honest: AI-assisted use only, not in production.']],
  sql: [['Write a query: employees with more than 3 leave requests this month.', 'GROUP BY, HAVING, WHERE on dates, JOIN. Be honest: basic knowledge.']],
  dsa: [['Reverse a string / check a palindrome / find duplicates in an array.', 'Loops, hash maps, two pointers; state time complexity.'], ['What is Big-O of looking up a key in an object vs searching an array?', 'O(1) average vs O(n).']],
  testing: [['How would you test a login API?', 'Unit vs integration tests, success/failure cases, mocking the DB. Be honest: AI-assisted use only.']],
  system_design: [['Design a simple attendance system with GPS check-in.', 'Client, API, DB, geofence validation on the server, offline handling, scaling basics.'], ['How would you add caching or rate limiting to an API?', 'In-memory/Redis cache, TTL, invalidation; token bucket. Redis: not yet used — say so.']],
};
const ALWAYS = ['javascript', 'async', 'react', 'rest', 'node', 'auth', 'git', 'debugging', 'dsa'];
const SKILL_TOPIC = { react_native: 'react_native', expo: 'expo', redux: 'state', react: 'react', node: 'node', express: 'node', mongodb: 'mongodb', typescript: 'typescript', sql: 'sql', postgres: 'sql', mysql: 'sql', testing: 'testing', jest: 'testing', system_design: 'system_design', redis: 'system_design', aws: 'deployment', ci_cd: 'deployment', docker: 'deployment', javascript: 'javascript' };

export const AI_WORKFLOW_QUESTIONS = [
  ['How do you use AI tools in your development work?', 'Be specific: Claude Code/Cursor/Copilot for scaffolding and boilerplate; you define the approach, review every change, run it, and debug. Say plainly that you are slower without AI and that you are practising independent coding.'],
  ['Tell me about a time AI-generated code was wrong. How did you notice?', 'Use a real example you remember (CONFIRM): what broke, how you traced it (logs, reading the code, tests), what you changed.'],
  ['How do you make sure AI-written code is production-ready?', 'Read and understand it, check edge cases and auth, test manually and with tests where they exist, review for security (secrets, validation), keep the architecture consistent.'],
  ['Without AI, how would you write this function? (expect a live exercise)', 'Practise small exercises without AI weekly so you can do this calmly.'],
];

export const BEHAVIORAL = ['Tell me about yourself (60–90 seconds): internship → full-time → Team Lead.', 'Why are you looking for a change? (use your confirmed reason)', 'Describe a deadline you met under pressure (MechGo delivered ahead of schedule — CONFIRM what made that possible).', 'A disagreement with a teammate or client and how you resolved it (CONFIRM a real example).', 'Something you built that failed or needed rework, and what you learned (CONFIRM).'];
export const LEADERSHIP = ['How do you assign work across 4 frontend, 5 backend and 2 full-stack developers?', 'How do you run code reviews, and what do you reject?', 'How do you handle a developer who is stuck or missing deadlines?', 'How do you integrate frontend and backend work without breaking each other?'];
export const ASK_THEM = ['What would my first 90 days look like, and what does success look like?', 'How big is the mobile/frontend team and who would I work with daily?', 'How do you review and ship code (code review, testing, release process)?', 'How do you use AI tools in the team today?', 'What is the compensation structure (fixed, variable, ESOPs) and the interview timeline?'];

function candidateSkillIndex(skills) {
  const idx = {};
  for (const list of Object.values(skills.skills)) for (const s of list) idx[s.name.toLowerCase()] = s;
  return idx;
}

/** Salary guidance from PUBLISHED data and the candidate's target only. Never uses or prints the private minimum. */
export function salaryGuidance(job, prefs) {
  const comp = prefs.compensation || prefs.salary; const t = comp.target_ctc; const cur = comp.current_ctc; const s = job.salary || {};
  const lines = [`Current CTC (disclose only if asked): ${lpa(cur)}. Target: ${lpa(t)} or higher — the target is not a ceiling.`];
  if (s.annual_inr_min && s.annual_inr_max && (!s.currency || s.currency === 'INR')) {
    const mid = Math.round((s.annual_inr_min + s.annual_inr_max) / 2 / 50000) * 50000;
    lines.push(`Published range: ${lpa(s.annual_inr_min)}–${lpa(s.annual_inr_max)} (${s.component_type && s.component_type !== 'unknown' ? s.component_type : 'fixed vs total not stated — ask'}).`);
    if (s.annual_inr_max < t) lines.push(`The whole published range is below your target. Ask whether the range is flexible before investing time.`);
    else if (s.annual_inr_min >= t) lines.push(`The range starts at or above your target. Given your experience (≈5 months full-time + 12-month internship), a realistic opening ask is around the lower-middle of the range (≈${lpa(Math.max(s.annual_inr_min, Math.round((s.annual_inr_min + mid) / 2 / 50000) * 50000))}); aim higher if interviews go well or you bring leadership scope.`);
    else lines.push(`Your target sits inside the published range. Ask for at least ${lpa(Math.max(t, mid))} if the role matches your React Native/full stack work; justify with shipped products, not years.`);
  } else if (s.currency && s.currency !== 'INR') {
    lines.push(`Pay is published in ${s.currency} (${s.raw_text || 'see posting'}). Compare as monthly gross; check employer of record (employee vs contractor), taxes, transfer fees and benefits before comparing with Indian CTC.`);
  } else {
    lines.push('Pay not published: ask the recruiter for the budgeted range first. If pressed, say you are targeting 8 LPA or higher depending on the role scope.');
  }
  lines.push('Clarify: fixed vs variable, total CTC vs take-home, bonus, ESOP vesting, benefits, notice period. Contract pay is compared separately from CTC.');
  lines.push('Never accept, negotiate or commit in writing until you have reviewed the written offer.');
  return lines;
}

export function buildInterviewPrep({ job, knowledge, skills, prefs, today = new Date().toISOString().slice(0, 10) }) {
  const m = job.match || {};
  const idx = candidateSkillIndex(skills);
  const reqIds = [...new Set((job.required_skills || []).flatMap((r) => r.ids))];
  const topics = [...new Set([...ALWAYS, ...reqIds.map((id) => SKILL_TOPIC[id]).filter(Boolean)])];
  const tags = new Set(reqIds.concat(reqIds.includes('react_native') ? ['mobile'] : [], reqIds.includes('node') ? ['backend'] : []));
  const projects = knowledge.projects.filter((p) => p.context === 'professional' || p.bullets.some((b) => b.tags?.some((t) => tags.has(t))));
  const level = (name) => { const s = idx[name.toLowerCase()]; return s ? s.level : null; };
  const gaps = [...(m.missing_required_skills || []), ...(m.partially_matching_skills || [])];
  const L = [];
  L.push(`# Interview prep — ${job.company_name}: ${job.job_title}`, '', `Prepared ${today} from the stored job posting and your verified profile. Items marked **CONFIRM** need your own memory or evidence before you say them. This is preparation only; never use help during a live assessment.`, '');
  L.push('## Company and role (verified facts only)', `- Company: ${job.company_name}`, `- Location: ${(job.location || []).join('; ') || 'not stated'} · Work mode: ${job.work_mode || 'not stated'}`, `- Posting: ${job.direct_application_url || job.source_url}`, `- Published pay: ${job.salary?.annual_inr_min ? `${lpa(job.salary.annual_inr_min)}–${lpa(job.salary.annual_inr_max)}` : job.salary?.raw_text && job.salary?.currency !== 'INR' ? job.salary.raw_text : 'not published'}`, '- Research before the interview yourself: product, customers, funding stage, recent news (from the company site, not guesses).', '');
  L.push('## Job description analysis', `- Match score: ${m.overall_match_score ?? '—'} (custom relevance score, not a hiring probability) · category: ${m.category || '—'}`, `- Experience: ${job.experience_requirement?.raw_text ? job.experience_requirement.raw_text.replace(/\s+/g, ' ').slice(0, 200) : 'not stated'}`, `- Your experience: ≈5 months full-time (Jul 2026–present) + 12-month internship. Say this plainly; don't round up.`, ...Object.entries(m.gate_notes || {}).map(([g, n]) => `- ${g}: ${n}`), '');
  L.push('## Required skills vs your evidence', '| Skill | Your level |', '|---|---|');
  for (const s of m.matching_skills || []) L.push(`| ${s} | ${/AI-assisted/.test(s) ? 'AI-assisted only — say so' : 'evidenced'} |`);
  for (const s of gaps) L.push(`| ${s} | gap / basic — prepare and be honest |`);
  L.push('');
  L.push('## Your projects — talking points (from the knowledge base)');
  for (const p of projects) {
    L.push(`### ${p.name} (${p.status || 'status n/a'})`, `Stack: ${p.stack || 'CONFIRM'}`);
    for (const b of p.bullets) L.push(`- ${b.text} _(ownership: ${b.ownership})_`);
    L.push('- Be ready to explain: architecture and data flow (**CONFIRM** — not recorded in the knowledge base), why this stack, the hardest bug and how you found it (**CONFIRM**), what you personally wrote vs what the team wrote, and how AI tools helped.', '');
  }
  L.push('## Likely technical questions (practise answers aloud, then in code without AI)');
  for (const t of topics) { const qs = QUESTION_BANK[t]; if (!qs) continue; L.push(`### ${t.replace(/_/g, ' ')}`); for (const [q, a] of qs) L.push(`- **${q}** — covers: ${a}`); }
  L.push('', '## Coding practice (do these without AI, timed 20–30 min each)', '- Implement debounce and throttle.', '- Fetch a paginated API and render a list with loading/error states (React or React Native).', '- Write an Express route with validation, auth middleware and error handling.', '- Group an array of attendance records by employee and date.', '- Two-sum, valid parentheses, merge two sorted arrays — explain complexity.', '');
  L.push('## Debugging scenarios', ...QUESTION_BANK.debugging.map(([q, a]) => `- ${q} — ${a}`), '');
  L.push('## AI-assisted development questions', ...AI_WORKFLOW_QUESTIONS.map(([q, a]) => `- **${q}** — ${a}`), '');
  L.push('## Behavioural', ...BEHAVIORAL.map((q) => `- ${q}`), '');
  if (level('Technical team leadership (11 developers)')) L.push('## Leadership', ...LEADERSHIP.map((q) => `- ${q}`), '');
  L.push('## Questions to ask them', ...ASK_THEM.map((q) => `- ${q}`), '');
  L.push('## Areas needing extra preparation', ...(gaps.length ? gaps.map((g) => `- ${g}`) : ['- None flagged by the matcher; still revise the core topics above.']), '');
  L.push('## Salary guidance', ...salaryGuidance(job, prefs).map((x) => `- ${x}`), '');
  return L.join('\n');
}
