const supabase = require('../config/supabase');
const { formOf } = require('./grantForms');

/* ─────────────────────────────────────────────────────────────
   AYON file naming convention.
   Every document uploaded to AYON gets a standard name, built from its record:

     [Code]-[Year]-[No.]_[Surname]_[Document].[ext]
     IFR-2026-0162_Tocalo_Curriculum-Vitae.pdf

   The same name is shown on the screens and used when the file is downloaded.
   A document that replaces a returned one gets _v2, _v3 ... :
     IFR-2026-0162_Tocalo_Curriculum-Vitae_v2.pdf
   A second document with the same label in one record gets -2, -3 ... :
     EXT-2026-0017_Tocalo_Photo-Documentation-2.pdf

   In Supabase Storage each record has its own folder:
     proposals/2026/IFR-0162/        documents of a proposal or application
     terminal-reports/2026/IFR-0162/ its terminal report
     repository/2026/IFR-0162/       the Form 005 PDF made for the Repository
     external/2026/EXT-0017/         documents of an externally funded research
   Only new uploads are named this way; older files keep their names.
   ───────────────────────────────────────────────────────────── */

/* the code of each MSIRC form, and of each type when there is no form */
const FORM_CODE = {
  SPOT:  'SPOT',   // Research Spotlight
  '005': 'IFR',    // Internally Funded Research
  '001': 'TGR',    // Travel Grant for Research Dissemination (presenting a paper)
  '008': 'TAC',    // Travel Authority for Conference Attendance
  '003': 'OPI',    // International Presentation Cash Incentive
  '002': 'JPI',    // Journal Publication Incentive
  '004': 'BPI',    // Book and Book Chapter Publication Incentive
};
const TYPE_CODE = {
  research_spotlight:    'SPOT',
  internally_funded:     'IFR',
  travel_subsidy:        'TGR',
  oral_presentation:     'OPI',
  publication_incentive: 'JPI',
  travel_oral:           'TSO',   // older records, before Travel Subsidy and Oral Presentation were split
  externally_funded:     'EXT',
};

/* long document labels, shortened so the names stay readable */
const SHORT = {
  'Main Proposal Document':                          'Research-Proposal',
  'Curriculum Vitae of Proponent(s)':                'Curriculum-Vitae',
  'Research Ethics, Biosafety or IACUC Clearance':   'Ethics-Clearance',
  'Ethics Clearance (REC, IACUC or IBC)':            'Ethics-Clearance',
  'Invitation Letter or Proof of Registration':      'Invitation-or-Proof-of-Registration',
  'Official Call or Announcement of the Conference': 'Conference-Call',
  'Certificate of Recognition from the Conference':  'Certificate-of-Recognition',
  'Special Order (S.O.)':                            'Special-Order',
  'Photo Documentation at the Conference':           'Photo-Documentation',
  'Consent or Waiver of Co-authors':                 'Co-author-Consent',
  'Copy of the Book or Chapter':                     'Book-or-Chapter-Copy',
  'CHED and DepEd Recognition or ISBN Record':       'CHED-DepEd-or-ISBN-Record',
  'Certification That Schools Use the Book':         'School-Use-Certification',
};

/* "Dela Cruz, Ñino!" → "Dela-Cruz-Nino" (letters, digits and hyphens only) */
const slug = (text, max = 40) => String(text || '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  .slice(0, max).replace(/-+$/, '');

const docPart = (label) => {
  const clean = String(label || '').replace(/\s+/g, ' ').trim();
  return SHORT[clean] || slug(clean) || 'Document';
};

const pad = (n) => String(Number(n) || 0).padStart(4, '0');

const yearOf = (date) => {
  const y = new Date(date || Date.now()).getFullYear();
  return Number.isFinite(y) ? y : new Date().getFullYear();
};

/* "report.final.PDF" → "pdf" */
const extOf = (name) => {
  const m = String(name || '').match(/\.([A-Za-z0-9]{1,5})$/);
  return m ? m[1].toLowerCase() : 'pdf';
};

/* "…_Curriculum-Vitae_v3.pdf" → 3; a name without _vN counts as 1 */
const versionOf = (name) => {
  const m = String(name || '').match(/_v(\d+)\.[A-Za-z0-9]{1,5}$/);
  return m ? Number(m[1]) : 1;
};

const codeOf = (p) => FORM_CODE[p && p.form_no] || TYPE_CODE[p && p.proposal_type] || 'DOC';

const surnameOf = async (userId) => {
  if (!userId) return '';
  try {
    const { data } = await supabase.from('users').select('last_name').eq('user_id', userId).maybeSingle();
    return (data && data.last_name) || '';
  } catch {
    return '';
  }
};

/* The names of one record.
     folder          where its files go in Storage
     name(label, ext, { version, taken })
                     the file name; taken is a Set of names already used in the record
                     (lower case), so two files never get the same name            */
const recordNamer = async ({ code, id, createdAt, userId, folder }) => {
  const year   = yearOf(createdAt);
  const prefix = `${code}-${year}-${pad(id)}_${slug(await surnameOf(userId), 30) || 'Researcher'}`;
  return {
    folder: `${folder}/${year}/${code}-${pad(id)}`,
    name: (label, ext, { version = 1, taken } = {}) => {
      const base = `${prefix}_${docPart(label)}`;
      const v    = version > 1 ? `_v${version}` : '';
      let n = 1;
      let out = `${base}${v}.${ext}`;
      while (taken && taken.has(out.toLowerCase())) {
        n += 1;
        out = `${base}-${n}${v}.${ext}`;
      }
      if (taken) taken.add(out.toLowerCase());
      return out;
    },
  };
};

/* The names of a proposal or application (p: proposal_id, proposal_type, form_no, created_at, user_id).
   mainLabel: what its main document is called (an MSIRC form names its own). */
const proposalNamer = async (p, folder = 'proposals') => {
  const namer = await recordNamer({
    code: codeOf(p), id: p.proposal_id, createdAt: p.created_at, userId: p.user_id, folder,
  });
  const form = formOf(p);
  return { ...namer, mainLabel: form ? form.docs[0].label : 'Main Proposal Document' };
};

module.exports = { recordNamer, proposalNamer, codeOf, extOf, versionOf, docPart, slug };