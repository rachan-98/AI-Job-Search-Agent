import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jobText, LONG_FILLER } from './fixtures/synthetic.mjs';
import { mkJob, score, cand, profile, NOW } from './helpers.mjs';
import { computeExperience, unionMonths, skillWeight } from '../src/matching/candidate.mjs';
import { scoreJob } from '../src/matching/score.mjs';
import { parseSalaryText } from '../src/normalization/extract.mjs';

const RN = 'Requirements:\n- Experience building apps with React Native and Expo\n- JavaScript, REST APIs, Redux\n- Git' + LONG_FILLER;

// ---------- salary ----------
test('missing salary → unknown, excluded from score (not penalized)', () => {
  const m = score(mkJob(jobText({ title: 'React Native Developer', desc: RN })));
  assert.equal(m.score_breakdown.salary_compatibility.points, null);
  assert.ok(m.information_completeness <= 90);
  assert.notEqual(m.category, 'ineligible');
});

for (const [txt, band, bucket] of [
  ['Salary: 8.5 - 9 LPA', 'target_aligned', '8–10 LPA'],
  ['CTC: ₹12,00,000 - ₹14,00,000 per annum', 'excellent', '10–15 LPA'],
  ['Compensation: ₹22L – ₹26L', 'excellent', '20–30 LPA'],
  ['Salary range: 32 - 40 LPA', 'excellent', '30+ LPA'],
]) {
  test(`salary "${txt}" → ${bucket}`, () => {
    const j = mkJob(jobText({ title: 'React Native Developer', desc: RN, salaryText: txt }));
    assert.equal(j.salary.band, band);
    assert.equal(j.salary.bucket, bucket);
    assert.equal(j.salary.provenance, 'employer_confirmed');
    const m = score(j);
    assert.equal(m.score_breakdown.salary_compatibility.points, band === 'excellent' ? 10 : 9);
  });
}

test('higher salary is never treated as unsuitable', () => {
  const lo = score(mkJob(jobText({ title: 'React Native Developer', desc: RN, salaryText: 'Salary: 8.5 - 9 LPA' })));
  const hi = score(mkJob(jobText({ title: 'React Native Developer', desc: RN, salaryText: 'Salary range: 32 - 40 LPA' })));
  assert.ok(hi.overall_match_score >= lo.overall_match_score);
});

test('monthly INR is annualized; USD not converted; funding amounts ignored', () => {
  const m = mkJob(jobText({ desc: RN, salaryText: 'Stipend: ₹50,000 per month' })).salary;
  assert.equal(m.annual_inr_min, 600000);
  assert.match(m.notes, /Annualized/);
  const usd = mkJob(jobText({ desc: RN, salaryText: 'Base salary range: $120k - $150k' })).salary;
  assert.equal(usd.currency, 'USD');
  assert.equal(usd.band, 'unknown');
  assert.equal(parseSalaryText('We raised $50M in Series B funding from great investors.'), null);
});

test('disclosed salary below minimum → G-SAL flag, skip unless approved', () => {
  const m = score(mkJob(jobText({ title: 'React Native Developer', desc: RN, salaryText: 'Salary: 3 - 4 LPA' })));
  assert.equal(m.gate_results['G-SAL'], 'flag');
  assert.equal(m.recommended_decision, 'skip_unless_user_approves');
});

// ---------- experience ----------
test('mandatory experience mismatch → ineligible', () => {
  const m = score(mkJob(jobText({ title: 'Full Stack Developer', desc: 'Requirements:\n- Minimum 4 years of experience with React and Node.js' + LONG_FILLER })));
  assert.equal(m.gate_results['G-EXP'], 'fail');
  assert.equal(m.category, 'ineligible');
});

test('flexible experience requirement → flagged, not rejected', () => {
  const m = score(mkJob(jobText({ title: 'Full Stack Developer', desc: 'Requirements:\n- 2+ years of experience with React and Node.js, or equivalent practical experience' + LONG_FILLER })));
  assert.equal(m.gate_results['G-EXP'], 'flag');
  assert.notEqual(m.category, 'ineligible');
});

test('1+ year of general development experience met only with the (relevant MERN) internship → flagged, unresolved', () => {
  const m = score(mkJob(jobText({ title: 'Full Stack Developer', desc: 'Requirements:\n- 1+ years of software development experience with React and Node.js' + LONG_FILLER })));
  assert.equal(m.gate_results['G-EXP'], 'flag');
  assert.match(m.experience_eligibility, /internship/);
  assert.match(m.gate_notes['G-EXP'], /does not say internships count/);
});

test('1+ year of React Native experience is NOT met by the MERN web internship', () => {
  const m = score(mkJob(jobText({ title: 'React Native Developer', desc: 'Requirements:\n- Minimum 1 year of hands-on experience with React Native' + LONG_FILLER })));
  assert.equal(m.gate_results['G-EXP'], 'fail');
  assert.match(m.gate_notes['G-EXP'], /internship was MERN web development, not React Native/);
  assert.equal(m.category, 'ineligible');
});

test('mandatory front-end tooling (SASS/Stylus, Jade, Grunt/Gulp) is detected as a required gap; "big plus" lines are preferred', () => {
  const j = mkJob(jobText({ title: 'Frontend Engineer', desc: 'Mandatory Qualifications:\n- Proficient in React and JavaScript\n- Experience with common front-end tools like SASS/Stylus, Jade, Grunt/Gulp, etc\n- Machine learning experience is a big plus' + LONG_FILLER }));
  const req = j.required_skills.flatMap((r) => r.ids);
  for (const id of ['css_preprocessor', 'html_templating', 'js_build_tools']) assert.ok(req.includes(id), id);
  assert.ok(!req.includes('ml'), 'ML on a "big plus" line is preferred, not required');
  const m = score(j);
  assert.ok(m.missing_required_skills.some((s) => /CSS preprocessors/.test(s)));
});

test('Senior title is not auto-rejected; mandatory years decide', () => {
  const ok = score(mkJob(jobText({ title: 'Senior React Native Developer', desc: 'Requirements:\n- Experience with React Native, JavaScript and REST APIs' + LONG_FILLER })));
  assert.notEqual(ok.category, 'ineligible');
  const no = score(mkJob(jobText({ title: 'Senior React Native Developer', desc: 'Requirements:\n- 6+ years of experience with React Native' + LONG_FILLER })));
  assert.equal(no.category, 'ineligible');
});

test('overlapping experience dates are not double-counted', () => {
  const c = { experience: [
    { category: 'professional_employment', employment_type: { value: 'full_time' }, start_date: { value: '2025-01' }, end_date: { value: '2025-12' } },
    { category: 'internship', start_date: { value: '2025-06' }, end_date: { value: '2026-06' } },
  ] };
  const e = computeExperience(c, NOW);
  assert.equal(e.practical_months, unionMonths([{ start: new Date(Date.UTC(2025, 0, 1)), end: new Date(Date.UTC(2026, 5, 1)) }]));
  assert.ok(e.overlap_months > 5);
  assert.ok(e.practical_months < e.professional_months + e.internship_months);
});

test('unconfirmed employment type is not verified full-time; confirmed full-time is; unknowns stay unknown', () => {
  const c = structuredClone(profile.candidate);
  c.experience.find((e) => e.category === 'professional_employment').employment_type = { value: null };
  const e = computeExperience(c, NOW);
  assert.equal(e.verified_full_time_months, 0);
  assert.equal(e.professional_type_confirmed_full_time, false);
  // real profile: Q-003 answered "full-time"
  assert.equal(cand.exp.professional_type_confirmed_full_time, true);
  assert.equal(cand.exp.verified_full_time_months, cand.exp.professional_months);
  // Q-002: Team Lead since 2026-08 → leadership counted from August only; overall tenure not double-counted
  assert.ok(cand.exp.leadership_months > 3 && cand.exp.leadership_months < cand.exp.professional_months);
  assert.equal(cand.exp.overlap_confirmed, null);
});

// ---------- education ----------
test('education: CS degree "or equivalent" passes; mandatory B.Tech fails; generic bachelor passes', () => {
  const flex = score(mkJob(jobText({ title: 'React Developer', desc: "Requirements:\n- Bachelor's degree in Computer Science or equivalent practical experience\n- React" + LONG_FILLER })));
  assert.equal(flex.gate_results['G-EDU'], 'pass');
  const strict = score(mkJob(jobText({ title: 'React Developer', desc: 'Requirements:\n- B.Tech in Computer Science is mandatory\n- React' + LONG_FILLER })));
  assert.equal(strict.gate_results['G-EDU'], 'fail');
  const generic = score(mkJob(jobText({ title: 'React Developer', desc: "Requirements:\n- Bachelor's degree\n- React" + LONG_FILLER })));
  assert.equal(generic.gate_results['G-EDU'], 'pass');
  const unclear = score(mkJob(jobText({ title: 'React Developer', desc: "Requirements:\n- Bachelor's degree in Computer Science or related field\n- React" + LONG_FILLER })));
  assert.equal(unclear.gate_results['G-EDU'], 'flag');
});

// ---------- AI-assisted skills ----------
test('AI-assisted skills are not flatly halved; depth demanded matters', () => {
  const working = skillWeight(cand, 'TypeScript', 'working').w;
  const basic = skillWeight(cand, 'TypeScript', 'basic').w;
  const adv = skillWeight(cand, 'TypeScript', 'advanced').w;
  assert.ok(working > 0.5 && working < 0.8, `working=${working}`);
  assert.ok(basic > working && adv < working);
  assert.ok(skillWeight(cand, 'React Native', 'advanced').w > 0.9);
  assert.equal(skillWeight(cand, null).w, 0);
});

test('"JavaScript/TypeScript" counts as one requirement matched by the stronger skill', () => {
  const j = mkJob(jobText({ title: 'Frontend Developer', desc: 'Requirements:\n- Strong JavaScript/TypeScript skills\n- React' + LONG_FILLER }));
  const m = score(j);
  const g = m.skill_details.required.find((x) => x.ids.includes('typescript'));
  assert.ok(g.ids.includes('javascript'));
  assert.equal(g.matched_as, 'JavaScript');
});

test('foreign primary stack → ineligible (G-SKILL)', () => {
  const m = score(mkJob(jobText({ title: 'Java Developer', desc: 'Requirements:\n- 1+ years Java and Spring Boot' + LONG_FILLER })));
  assert.equal(m.gate_results['G-SKILL'], 'fail');
  const ios = score(mkJob(jobText({ title: 'iOS Engineer', desc: 'Requirements:\n- Swift, UIKit' + LONG_FILLER })));
  assert.equal(ios.gate_results['G-SKILL'], 'fail');
});

// ---------- confidence / categories ----------
test('low-confidence match (sparse info) is flagged for manual review, never exceptional', () => {
  const j = mkJob(jobText({ title: 'React Native Developer', desc: 'React Native role.' }), { status: 'listed_in_employer_feed' });
  const m = score(j);
  assert.equal(m.confidence_level, 'low');
  assert.ok(!['exceptional', 'strong', 'good'].includes(m.category));
});

test('exceptional requires completeness ≥ 85 and high confidence', () => {
  const j = mkJob(jobText({ title: 'React Native Developer', desc: 'Entry-level role. Requirements:\n- React Native, Expo, JavaScript, REST APIs for our field service technician app' + LONG_FILLER }), { status: 'listed_in_employer_feed' });
  const m = score(j);
  if (m.overall_match_score >= 90) assert.notEqual(m.category, 'exceptional');
});

test('unverified manual job → verification pending', () => {
  const j = mkJob(jobText({ title: 'React Native Developer', desc: RN, platform: 'manual' }), { status: 'unverified' });
  assert.equal(score(j).category, 'verification_pending');
});

test('high-value stretch: global product company with gaps', () => {
  const j = mkJob(jobText({ title: 'Software Engineer', type: 'global_product', desc: 'Requirements:\n- 2+ years of experience preferred with React, TypeScript and Node.js\n- Experience with GraphQL' + LONG_FILLER }));
  const m = score(j);
  assert.ok(m.high_value_stretch, JSON.stringify(m.gate_results));
  assert.match(m.high_value_stretch.basis, /NOT disclosed/);
});

test('location: non-India remote fails; Hyderabad scores 5', () => {
  const us = score(mkJob(jobText({ desc: RN, location: ['Remote - United States'] })));
  assert.equal(us.gate_results['G-LOC'], 'fail');
  const hyd = score(mkJob(jobText({ desc: RN, location: ['Hyderabad, Telangana'] })));
  assert.equal(hyd.score_breakdown.location_and_work_mode.points, 5);
});

test('scoring weights from matching-rules total 100', () => {
  assert.equal(Object.values(profile.matching.weights).reduce((a, b) => a + b, 0), 100);
});

// ---------- regression tests from the live pilot ----------
import { detectEmploymentType, classifyLocation, isSoftwareRole, extractExperience } from '../src/normalization/extract.mjs';

test('employment type: "internal"/"international" do not mean internship', () => {
  assert.equal(detectEmploymentType(null, 'You will build internal tools for international payments. This is a full-time role.', 'Frontend Engineer'), 'full_time');
  assert.equal(detectEmploymentType(null, 'Great team', 'Software Engineer (UI) - Winter Intern'), 'internship');
  assert.equal(detectEmploymentType('Contract', '', 'Developer'), 'contract');
});

test('location: remote tied to a foreign place is not India-eligible', () => {
  assert.equal(classifyLocation(['Remote - Colombia'], 'remote').remote_scope, 'non_india');
  assert.equal(classifyLocation(['Remote, AMER'], 'remote').remote_scope, 'non_india');
  assert.equal(classifyLocation(['Remote, Global'], 'remote').remote_scope, 'worldwide');
  assert.equal(classifyLocation(['Manila, Philippines', 'New Delhi, India'], 'remote').remote_scope, 'india');
});

test('title filter: non-development disciplines excluded; seniority titles kept for evaluation', () => {
  for (const t of ['Personalized Support Engineer', 'Technical Services Engineer', 'Developer Relations Engineer', 'People Systems Engineer', 'GTM Engineer', 'Analog Layout Engineer', 'Software Development Engineer in Test II']) assert.equal(isSoftwareRole(t), false, t);
  for (const t of ['Senior Software Engineer', 'Founding Engineer', 'Staff Engineer', 'Engineering Manager', 'Lead Engineer - Full Stack (AI)']) assert.equal(isSoftwareRole(t), true, t);
});

test('"or equivalent" on the degree line does not make a 10-year requirement flexible', () => {
  const e = extractExperience("Requirements:\n- 10+ years of experience building UI\n- Bachelor's degree or equivalent experience");
  assert.equal(e.min_years, 10);
  assert.equal(e.strictness, 'strict');
});

test('short bullet lines are content, not headings ("• At least 1 year of full-time experience.")', () => {
  const e = extractExperience("What We're Looking For:\n• At least 1 year of full-time experience.\n• Strong fundamentals in one language.");
  assert.equal(e.min_years, 1);
  assert.equal(e.basis, 'full_time');
});

test('mandatory full-time experience cannot be met with internship time', () => {
  const m = score(mkJob(jobText({ title: 'Software Engineer I', desc: "What We're Looking For:\n• At least 1 year of full-time experience.\n• React and Node.js" + LONG_FILLER })));
  assert.equal(m.gate_results['G-EXP'], 'fail');
  assert.match(m.gate_notes['G-EXP'], /internship time cannot be counted/);
});

test('Claude review can mark ambiguous eligibility (G-REVIEW) with a reason', () => {
  const j = mkJob(jobText({ title: 'Software Engineer (UI) - Intern', desc: RN }));
  const m = score(j, { review: { eligibility: 'ineligible', eligibility_reason: 'Requires currently enrolled 2027 graduates' } });
  assert.equal(m.gate_results['G-REVIEW'], 'fail');
  assert.equal(m.category, 'ineligible');
});

test('curly apostrophes in headings ("What We’re Looking For") are recognised', () => {
  const e = extractExperience('About Us\nWe build things.\nWhat We’re Looking For\n-\n11+ Years experience building backend systems.');
  assert.equal(e.min_years, 11);
});

// ---------- Phase 3B regression tests ----------
test('"Min Experience: 2+ years" value lines are parsed (not mistaken for headings)', () => {
  const e = extractExperience("This role is for one of Weekday's clients\nSalary range: Rs 1000000 - Rs 1300000\n\nMin Experience: 2+ years\nLocation: Faridabad");
  assert.equal(e.min_years, 2);
  assert.equal(e.strictness, 'strict');
});

test('sparse data is not inflated: ranking score ≤ fit on known data when salary/experience are unknown', () => {
  const m = score(mkJob(jobText({ title: 'React Native Developer', desc: 'Requirements:\n- React Native, Expo, JavaScript, REST APIs, Redux' + LONG_FILLER })));
  assert.ok(m.information_completeness < 100);
  assert.ok(m.overall_match_score <= m.fit_on_known_data);
});

test('internships are flagged (G-TYPE) and never ranked above manual review', () => {
  const m = score(mkJob(jobText({ title: 'React Native Intern', desc: 'Requirements:\n- React Native, Expo, JavaScript' + LONG_FILLER })));
  assert.equal(m.gate_results['G-TYPE'], 'flag');
  assert.ok(!['exceptional', 'strong', 'good'].includes(m.category));
});

test('open-question dependencies are surfaced while unanswered', () => {
  const unanswered = { ...cand, confirmations: { full_time: null, intermediaries_ok: null, typescript_production: null } };
  const ts = scoreJob(mkJob(jobText({ title: 'Frontend Engineer', desc: 'Requirements:\n- You have shipped React and TypeScript to production.' + LONG_FILLER })), unanswered);
  assert.ok(ts.depends_on_open_questions.some((q) => q.startsWith('Q-023')));
  const j = mkJob(jobText({ title: 'React Developer', desc: RN, location: ['Remote, Global'] }));
  j.company_flags = ['intermediary'];
  const m = scoreJob(j, unanswered);
  assert.ok(m.depends_on_open_questions.some((q) => q.startsWith('Q-022')));
  assert.ok(m.depends_on_open_questions.some((q) => q.startsWith('Q-006')));
});

test('confirmed answers: no production TypeScript fails G-CONFIRM; intermediaries no longer flag G-FRAUD', () => {
  const ts = score(mkJob(jobText({ title: 'Frontend Engineer', desc: 'Requirements:\n- You have shipped React and TypeScript to production.' + LONG_FILLER })));
  assert.equal(ts.gate_results['G-CONFIRM'], 'fail');
  assert.equal(ts.category, 'ineligible');
  const j = mkJob(jobText({ title: 'React Developer', desc: RN }));
  j.red_flags = [{ id: 'intermediary', level: 'warning', label: 'intermediary' }]; j.company_flags = ['intermediary'];
  const m = score(j);
  assert.equal(m.gate_results['G-FRAUD'], 'pass');
  assert.ok(!m.depends_on_open_questions.some((q) => q.startsWith('Q-022')));
  // AI-assisted TypeScript (without a production requirement) is still accepted at its evidence-based weight
  const ok = score(mkJob(jobText({ title: 'Frontend Engineer', desc: 'Requirements:\n- Familiarity with TypeScript and React' + LONG_FILLER })));
  assert.notEqual(ok.gate_results['G-CONFIRM'], 'fail');
});

test('headings ending in "::" are still headings', () => {
  const e = extractExperience('About Safe\nWe secure things.\nQualifications::\n-\n1–3 years of professional software development experience building backend systems.');
  assert.equal(e.min_years, 1);
  assert.equal(e.basis, 'professional');
});

test('a must-have production-TypeScript sentence is found even after an earlier responsibilities mention', () => {
  const desc = "WHAT YOU'LL DO\n- You will own the Node and TypeScript services for importers.\nWHAT YOU'LL BRING\n- You have shipped Node.js and TypeScript to production.\n- You have built queue systems." + LONG_FILLER;
  const m = score(mkJob(jobText({ title: 'Software Engineer, Backend (Node.js)', desc })));
  assert.equal(m.gate_results['G-CONFIRM'], 'fail');
  const nice = score(mkJob(jobText({ title: 'Software Engineer', desc: 'Requirements:\n- Node.js and React\nNice to have:\n- Experience shipping TypeScript to production' + LONG_FILLER })));
  assert.notEqual(nice.gate_results['G-CONFIRM'], 'fail');
});

test('a written review can downgrade a parser fail to flag (never to pass), and only with a reason', () => {
  const j = mkJob(jobText({ title: 'Full Stack Developer', desc: 'Requirements:\n- Minimum 4 years of experience with React and Node.js' + LONG_FILLER }));
  const noReason = score(j, { review: { downgrade_gate: 'G-EXP' } });
  assert.equal(noReason.gate_results['G-EXP'], 'fail');
  const m = score(j, { review: { downgrade_gate: 'G-EXP', eligibility_reason: 'Line is under "nice to have"' } });
  assert.equal(m.gate_results['G-EXP'], 'flag');
  assert.notEqual(m.category, 'ineligible');
  assert.match(m.gate_notes['G-EXP'], /downgraded to flag after review/);
});

test('regression: "at least one language such as JS, Python, Java or C++" is an alternative, and "is an advantage" is optional', () => {
  const j = mkJob(jobText({ title: 'Software Engineer I', desc: 'Requirements:\n- Proficiency in at least one programming language such as JavaScript, TypeScript, Python, Java or C++.\n- Familiarity with React, Next.js, Node.js or Express.js is a plus.\n- Basic cloud, Docker or deployment knowledge is an advantage.\n- Knowledge of REST APIs and JSON.' + LONG_FILLER }));
  const lang = j.required_skills.find((g) => g.ids.includes('python'));
  assert.ok(lang && lang.ids.includes('javascript'), 'languages form one alternative group');
  const m = score(j);
  assert.notEqual(m.gate_results['G-SKILL'], 'fail');
  assert.ok(!/Mixed stack/.test(m.gate_notes?.['G-SKILL'] || ''), 'no mixed-stack flag');
  assert.ok(!(m.missing_required_skills || []).some((x) => /Python|Java|C\/C\+\+/.test(x)), 'Python/Java/C++ are not individually missing');
  assert.ok(!j.required_skills.some((g) => g.ids.includes('docker')), 'Docker advantage is not required');
  assert.ok(j.preferred_skills.some((g) => g.ids.includes('docker')), 'Docker advantage is preferred');
});
