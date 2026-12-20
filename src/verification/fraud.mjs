// Fraud / job-quality signals. 'confirmed' = explicit problematic text in the posting itself.
// 'warning' = unverified warning sign that needs manual review. Nothing here proves fraud on its own.
const CONFIRMED = [
  { id: 'fee_request', re: /(registration|application|training|placement|processing|onboarding|security|interview)\s*(?:fee|fees|charges?)\b(?!\s*(?:waived|reimburs|not))|pay(?:ing)?\s+(?:a\s+)?(?:fee|deposit|amount)\s+(?:to|for|before)\s+(?:join|apply|registration|training|the interview)/i, label: 'Asks candidate to pay a fee' },
  { id: 'deposit', re: /refundable deposit|security deposit/i, label: 'Requires a deposit' },
  { id: 'sensitive_financial', re: /(share|send|provide)\s+(?:your\s+)?(otp|bank (?:account )?password|card details|cvv|upi pin)/i, label: 'Requests sensitive financial information' },
  { id: 'paid_training_hiring', re: /(pay (?:for|after) (?:the )?(?:training|course|placement)|training (?:cum|and|\+) placement program(?:me)?.*(?:fee|pay)|income share agreement|\bisa\b.*(?:placement|training))/i, label: 'Paid training disguised as hiring' },
];
const WARNING = [
  { id: 'bond', re: /service (?:bond|agreement)|\bbond\b (?:of|for) \d|lock[- ]in period|penalty (?:if|on) (?:leaving|resign)/i, label: 'Employment bond / lock-in mentioned' },
  { id: 'unpaid', re: /(?<!paid\s?\/\s?)\bunpaid\b(?!\s*(?:internship)?\s*\?)|without (?:pay|stipend|salary)|no stipend|volunteer basis/i, label: 'Unpaid work mentioned', unless: /\b(?:it is|this is) a paid\b|\bpaid internship\b/i },
  { id: 'commission_only', re: /commission[- ](?:only|based)|performance[- ]based pay only/i, label: 'Commission-only pay' },
  { id: 'informal_channel', re: /(?:whatsapp|telegram)\s*(?:only|us|at|number|:)|contact (?:us )?on (?:whatsapp|telegram)/i, label: 'Recruitment via informal messaging channel' },
  { id: 'guaranteed', re: /(guaranteed|100%)\s+(?:job|placement|selection)/i, label: 'Guaranteed job/placement claim' },
  { id: 'id_docs_early', re: /(send|share|upload)\s+(?:your\s+)?(aadhaa?r|pan card|passport)\b/i, label: 'Requests identity documents up front' },
  { id: 'pressure', re: /(join (?:immediately|today) or|offer (?:valid|expires) (?:only )?(?:today|in 24 hours))/i, label: 'High-pressure decision deadline' },
];

export function detectRedFlags(text = '', { intermediary = false } = {}) {
  const flags = [];
  for (const f of CONFIRMED) { const m = text.match(f.re); if (m) flags.push({ id: f.id, level: 'confirmed', label: f.label, evidence: m[0].slice(0, 120) }); }
  for (const f of WARNING) { const m = text.match(f.re); if (m && !(f.unless && f.unless.test(text))) flags.push({ id: f.id, level: 'warning', label: f.label, evidence: m[0].slice(0, 120) }); }
  if (text.replace(/\s+/g, ' ').length < 400) flags.push({ id: 'sparse_description', level: 'warning', label: 'Very short job description', evidence: null });
  if (intermediary) flags.push({ id: 'intermediary', level: 'warning', label: 'Posted by a recruiting intermediary; actual employer may be undisclosed', evidence: null });
  return flags;
}
