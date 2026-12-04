/* ─────────────────────────────────────────────────────────────
   AYON standard terms (server side), the same words the screens use.
   Used in notification messages, emails and reports.
   Only labels live here; the values saved in the database never change.
   ───────────────────────────────────────────────────────────── */

const ROLE_LABEL = {
  /* the same names as client/src/utils/terms.js: keep the two lists the same */
  researcher:           'Researcher',
  research_coordinator: 'College Research Coordinator',
  chairperson:          'College Chairperson',
  college_dean:         'College Dean',
  msric_staff:          'MSIRC Staff',
  special_assistant:    'MSIRC Special Assistant',
  msric_director:       'MSIRC Director',
  ovcred:               'VCRED',
  admin:                'Administrator',
};

const STATUS_LABEL = {
  draft:           'Draft',
  for_endorsement: 'For College Endorsement',
  submitted:       'For Validation',
  under_review:    'For MSIRC Director Review',
  endorsed:        'For VCRED Approval',
  returned:        'Returned for Revision',
  approved:        'Approved',
  rejected:        'Rejected',
};

const TYPE_LABEL = {
  research_spotlight:    'Research Spotlight',
  internally_funded:     'Internally Funded Research',
  externally_funded:     'Externally Funded Research',
  travel_subsidy:        'Travel Subsidy',
  oral_presentation:     'Oral Presentation',
  publication_incentive: 'Publication Incentive',
  travel_oral:           'Travel Subsidy / Oral Presentation',   // older records, before the two were split
};

/* My Research and Grants and Incentives (the Researcher's two pages) */
/* externally funded research is not submitted here: it goes to External Research (Repository only) */
const RESEARCH_TYPES  = ['research_spotlight', 'internally_funded'];
const GRANT_TYPES     = ['travel_subsidy', 'oral_presentation', 'publication_incentive'];
const SUBMIT_TYPES    = [...RESEARCH_TYPES, ...GRANT_TYPES];

/* "proposal" for research, "application" for a grant or incentive (in messages) */
const wordFor = (p) => {
  const app = GRANT_TYPES.includes(p && p.proposal_type) || (p && p.proposal_type) === 'travel_oral';
  return app ? { p: 'application', P: 'Application' } : { p: 'proposal', P: 'Proposal' };
};

const statusLabel = (s) => STATUS_LABEL[s] || String(s || '').replace(/_/g, ' ');
const typeLabel   = (t) => TYPE_LABEL[t] || String(t || '').replace(/_/g, ' ');
const roleLabel   = (r) => ROLE_LABEL[r] || String(r || '').replace(/_/g, ' ');

module.exports = {
  ROLE_LABEL, STATUS_LABEL, TYPE_LABEL, statusLabel, typeLabel, roleLabel,
  RESEARCH_TYPES, GRANT_TYPES, SUBMIT_TYPES, wordFor,
};