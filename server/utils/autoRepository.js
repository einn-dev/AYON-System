const supabase = require('../config/supabase');
const { personName } = require('./names');
const { TYPE_LABEL } = require('./terms');
const { putFile } = require('./proposalFiles');
const { proposalNamer } = require('./fileNames');
const { form005Pdf } = require('./form005Pdf');

/* ─────────────────────────────────────────────────────────────
   Which file the Repository shows for each approved submission.
   The research itself, not the request letter or the CV:
     Research Spotlight (no form)       → its Main Proposal Document (the paper)
     Form 005 Internally Funded         → a PDF of the filled-in MSIRC Form 005 (form005Pdf.js),
                                          until the Terminal Report replaces it
     Form 001 Travel Subsidy            → Full Manuscript
     Form 003 Oral Presentation         → Presentation Article
     Form 002 Publication Incentive     → Published Article
     Form 004 Publication Incentive     → Copy of the Book or Chapter
     Form 008 Travel Subsidy (no paper) → its Request Letter (the main document)
   The labels match the document names in grantForms.js. If that document is
   missing, the main document is used, as before.
   ───────────────────────────────────────────────────────────── */
const REPOSITORY_DOC = {
  '001': 'Full Manuscript',
  '003': 'Presentation Article',
  '002': 'Published Article',
  '004': 'Copy of the Book or Chapter',
};

const repositoryFile = async (p) => {
  if (p.form_no === '005') {
    /* (15) Submitted by: the Project Leader's latest signature in AYON, else the owner and the submission date */
    const { data: sig } = await supabase.from('proposal_signatures')
      .select('signer_name, signed_at').eq('proposal_id', p.proposal_id).eq('signer_role', 'researcher')
      .order('signed_at', { ascending: false }).limit(1);
    let submittedBy = sig && sig[0] ? { name: sig[0].signer_name, signed_at: sig[0].signed_at } : null;
    if (!submittedBy) {
      const { data: owner } = await supabase.from('users')
        .select('first_name, middle_name, last_name').eq('user_id', p.user_id).maybeSingle();
      submittedBy = { name: personName(owner), signed_at: p.submitted_at };
    }
    const buffer = await form005Pdf({
      title: p.title, form_data: p.form_data, submittedBy, approvedAt: p.decided_at || p.updated_at,
    });
    /* its standard AYON name: repository/2026/IFR-0162/IFR-2026-0162_Tocalo_Form-005.pdf */
    const names = await proposalNamer(p, 'repository');
    const stored = await putFile(
      { buffer, size: buffer.length, mimetype: 'application/pdf', originalname: 'Form-005.pdf' },
      'repository',
      { folder: names.folder, name: names.name('Form 005', 'pdf') },
    );
    return stored.file_path;
  }
  const label = REPOSITORY_DOC[p.form_no];
  if (label) {
    const { data, error } = await supabase.from('proposal_files')
      .select('file_path').eq('proposal_id', p.proposal_id).eq('label', label)
      .order('file_id', { ascending: false }).limit(1);
    if (error) throw error;
    if (data && data[0] && data[0].file_path) return data[0].file_path;
  }
  return p.file_path || null;
};

/* the file to show, without ever failing the approval: on a problem, the main document */
const fileForRepository = async (p) => {
  try { return await repositoryFile(p); }
  catch (err) {
    console.error('Research Repository: could not prepare its file, using the main document:', err.message || err);
    return p.file_path || null;
  }
};

/* ─────────────────────────────────────────────────────────────
   Every approved submission goes into the Research Repository by itself,
   as PRIVATE. The researcher who owns it (or the Administrator) decides
   whether it becomes public.
     Private: the owner, the college offices of their college, the MSIRC
              offices and the Administrator can see it. Other researchers cannot.
   Called once, when a submission gets its final approval.
   Never throws: a problem here must not undo the approval.
   ───────────────────────────────────────────────────────────── */
const storeApproved = async (proposalId) => {
  try {
    const { data: existing } = await supabase
      .from('repository').select('repo_id').eq('proposal_id', proposalId).maybeSingle();
    if (existing) return;

    const { data: p, error } = await supabase
      .from('research_proposals')
      .select('proposal_id, user_id, title, description, file_path, proposal_type, status, form_no, form_data, created_at, submitted_at, decided_at, updated_at')
      .eq('proposal_id', proposalId)
      .maybeSingle();
    if (error) throw error;
    if (!p || p.status !== 'approved') return;

    const { data: owner } = await supabase
      .from('users').select('first_name, middle_name, last_name, college, department')
      .eq('user_id', p.user_id).maybeSingle();

    const { error: insErr } = await supabase.from('repository').insert({
      proposal_id: p.proposal_id,
      title:       p.title,
      abstract:    p.description || null,
      author:      personName(owner) || null,
      college:     owner?.college || null,
      department:  owner?.department || null,
      file_path:   await fileForRepository(p),
      access_type: 'private',
      source_type: 'proposal',
    });
    if (insErr) throw insErr;

    await supabase.from('notifications').insert({
      user_id:     p.user_id,
      proposal_id: p.proposal_id,
      notif_type:  'approval',
      title:       'Stored in the Research Repository',
      message:     `Your ${TYPE_LABEL[p.proposal_type] || 'research'} "${p.title}" is now in the Research Repository as Private. `
                 + 'Only you, your college offices and MSIRC can see it. To share it with every researcher, '
                 + 'open Research Repository and choose Make Public.',
    });
  } catch (err) {
    console.error('Could not store the approved submission in the Research Repository:', err.message || err);
  }
};

module.exports = { storeApproved, fileForRepository, REPOSITORY_DOC };