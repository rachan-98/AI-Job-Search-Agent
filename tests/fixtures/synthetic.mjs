// SYNTHETIC TEST DATA ONLY — fictional companies and jobs. Never presented as real vacancies.
export const SYN = 'SYNTHETIC';

export const greenhouseBoard = {
  jobs: [
    {
      id: 1001, title: 'React Native Developer', updated_at: '2026-11-27T10:00:00Z', first_published: '2026-11-27T10:00:00Z',
      location: { name: 'Hyderabad, India' }, absolute_url: 'https://job-boards.greenhouse.io/synthetictestco/jobs/1001',
      content: '&lt;p&gt;Build our field service app for technicians.&lt;/p&gt;&lt;h3&gt;Requirements&lt;/h3&gt;&lt;ul&gt;&lt;li&gt;1-3 years of experience building mobile apps with React Native and Expo&lt;/li&gt;&lt;li&gt;Strong JavaScript and REST API integration&lt;/li&gt;&lt;li&gt;Experience with Redux&lt;/li&gt;&lt;/ul&gt;&lt;h3&gt;Nice to have&lt;/h3&gt;&lt;ul&gt;&lt;li&gt;Familiarity with TypeScript&lt;/li&gt;&lt;li&gt;Push notifications&lt;/li&gt;&lt;/ul&gt;',
    },
    {
      id: 1002, title: 'Account Executive', updated_at: '2026-11-27T10:00:00Z', location: { name: 'Hyderabad, India' },
      absolute_url: 'https://job-boards.greenhouse.io/synthetictestco/jobs/1002', content: 'Sales role',
    },
    {
      id: 1003, title: 'Full Stack Engineer', updated_at: '2026-11-20T10:00:00Z', location: { name: 'San Francisco, CA' },
      absolute_url: 'https://job-boards.greenhouse.io/synthetictestco/jobs/1003', content: 'React and Node',
    },
  ],
  meta: { total: 3 },
};

export const leverPostings = [
  {
    id: '11111111-2222-3333-4444-555555555555', text: 'MERN Stack Developer', createdAt: Date.parse('2026-11-28T08:00:00Z'),
    categories: { location: 'Remote - India', commitment: 'Full-time', team: 'Engineering' }, workplaceType: 'remote',
    descriptionPlain: 'We build an HRMS platform with attendance and payroll modules.',
    lists: [{ text: 'Requirements', content: '<li>2+ years of experience with React, Node.js, Express and MongoDB</li><li>JWT authentication</li>' }],
    hostedUrl: 'https://jobs.lever.co/synthetic/11111111-2222-3333-4444-555555555555',
    applyUrl: 'https://jobs.lever.co/synthetic/11111111-2222-3333-4444-555555555555/apply',
    salaryRange: { currency: 'INR', interval: 'per-year-salary', min: 900000, max: 1400000 },
  },
];

export const ashbyBoard = {
  jobs: [
    {
      id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', title: 'Senior Software Engineer, Frontend', isListed: true, isRemote: false, workplaceType: 'Hybrid',
      employmentType: 'FullTime', location: 'Bengaluru, India', publishedAt: '2026-11-25T00:00:00Z',
      jobUrl: 'https://jobs.ashbyhq.com/synthetic/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', applyUrl: 'https://jobs.ashbyhq.com/synthetic/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/application',
      descriptionPlain: 'Requirements:\n- 5+ years of professional experience with React and TypeScript\n- Expert TypeScript skills',
      compensation: { compensationTierSummary: '₹30L – ₹45L', summaryComponents: [{ compensationType: 'Salary', interval: '1 YEAR', currencyCode: 'INR', minValue: 3000000, maxValue: 4500000 }] },
    },
  ],
};

/** Minimal synthetic job record builder for scoring tests. */
export function jobText({ title = 'Software Engineer', desc, location = ['Hyderabad, India'], type = 'funded_startup', salaryText = '', platform = 'greenhouse' } = {}) {
  return {
    source_platform: platform, source_job_id: String(Math.random()).slice(2, 10), company_name: 'Synthetic Test Co', company_token: 'synthetictestco',
    title, locations: location, workplace: null, employment_type_raw: 'Full-time',
    description_text: `${desc}\n${salaryText}`, posted_date: '2026-11-27T00:00:00Z', posted_date_source: 'test',
    source_url: `https://job-boards.greenhouse.io/synthetictestco/jobs/${Math.floor(Math.random() * 1e6)}`, apply_url: null, salary_structured: null, is_synthetic: true,
    _companyType: type,
  };
}

export const LONG_FILLER = '\nAbout the role: You will own features end to end, collaborate with product and design, write clean maintainable code, participate in code reviews and improve app performance. '.repeat(14);

/** Mock fetch: map URL substrings → response spec { status, body, throws }. Records requested URLs & headers. */
export function mockFetch(routes) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url, headers: init.headers || {} });
    const key = Object.keys(routes).find((k) => url.includes(k));
    const spec = key ? routes[key] : { status: 404, body: '{"error":"not found"}' };
    const s = typeof spec === 'function' ? spec(calls.length) : spec;
    if (s.throws) { const e = new Error(s.throws); e.name = s.throws; throw e; }
    const body = typeof s.body === 'string' ? s.body : JSON.stringify(s.body);
    return { ok: s.status >= 200 && s.status < 300, status: s.status, url: s.finalUrl || url, text: async () => body };
  };
  fn.calls = calls;
  return fn;
}
