const express  = require('express');
const { researcherPlaceMissing, PLACE_MISSING } = require('../utils/colleges');
const router   = express.Router();
const multer   = require('multer');
const supabase = require('../config/supabase');
const { contentProblem, keyFromPath } = require('../utils/proposalFiles');
const { recordNamer, extOf } = require('../utils/fileNames');
const { notifyUser } = require('../utils/notify');
const { notifyStaff } = require('../utils/roleNotify');
const { personName } = require('../utils/names');
const { logAudit } = require('../utils/audit');
const { verifyToken, authorizeRoles } = require('../middleware/authMiddleware');

/* ─────────────────────────────────────────────────────────────
   External Research: externally funded research, for the Repository only.
   No office chain: once every required field is filled in, it is stored in
   the Research Repository, always PRIVATE. Who can see it:
     the researcher          their own        GET /my
     College Chairperson, Research   their college    GET /college
       College Coordinator, College Dean
     MSIRC offices + Admin   all              GET /
   Other researchers cannot see or search it.
   The fields follow OVCRED's "Externally Funded Projects" report: title,
   project leader, members, funder, amount and the SDGs hit, plus the abstract,
   the project dates, the research document and up to 4 supporting documents
   (add_external_ovcred_fields.sql).
   ───────────────────────────────────────────────────────────── */

const MAX_MB    = 10;
const MAX_SUPPORTING = 4;
const LABEL_MAX = 60;
const ABSTRACT_WORDS = 300;
const COLLEGE_ROLES  = ['chairperson', 'research_coordinator', 'college_dean'];
const OFFICE_ROLES   = ['admin', 'msric_staff', 'special_assistant', 'msric_director', 'ovcred'];

const upload = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: MAX_MB * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['application/pdf', 'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
    allowed.includes(file.mimetype) ? cb(null, true)
      : cb(new Error('Only PDF, DOC or DOCX files are allowed.'));
  },
});

/* a bad or too-large file answers 400 with a clear message, not a server error */
const uploadFiles = (req, res, next) => upload.fields([
  { name: 'file', maxCount: 1 },
  { name: 'supporting', maxCount: MAX_SUPPORTING },
])(req, res, (err) => {
  if (!err) return next();
  const msg = err.code === 'LIMIT_FILE_SIZE' ? `Each document must be ${MAX_MB} MB or smaller.`
    : err.code === 'LIMIT_UNEXPECTED_FILE' ? `You can attach at most ${MAX_SUPPORTING} supporting documents.`
    : (err.message || 'The document could not be read.');
  return res.status(400).json({ message: msg });
});

/* "13,14,15" or [13, 14, 15] → [13, 14, 15]: the SDG numbers, 1 to 17 */
const sdgsOf = (v) => [...new Set((Array.isArray(v) ? v : String(v || '').split(','))
  .map((x) => parseInt(String(x).trim(), 10)).filter((n) => n >= 1 && n <= 17))].sort((a, b) => a - b);

/* labels of the supporting documents, in the order of the files */
const labelsOf = (v) => {
  try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a.map((x) => clean(x, LABEL_MAX)) : []; } catch { return []; }
};

/* puts one file in storage under its standard AYON name (fileNames.js) and gives back its public link:
     external/2026/EXT-0017/EXT-2026-0017_Tocalo_Memorandum-of-Agreement.pdf */
const store = async (file, target) => {
  const ext = extOf(file.originalname).replace(/[^a-z0-9]/g, '') || 'pdf';
  const name = target.namer.name(target.label, ext, { taken: target.taken });
  let key = `${target.namer.folder}/${name}`;
  let { error } = await supabase.storage.from(process.env.SUPABASE_BUCKET)
    .upload(key, file.buffer, { contentType: file.mimetype, upsert: false });
  if (error && /exist|duplicate/i.test(String(error.message))) {
    key = `${target.namer.folder}/${name.replace(/\.[a-z0-9]+$/i, '')}-${Math.random().toString(36).slice(2, 6)}.${ext}`;
    ({ error } = await supabase.storage.from(process.env.SUPABASE_BUCKET)
      .upload(key, file.buffer, { contentType: file.mimetype, upsert: false }));
  }
  if (error) throw error;
  const { data } = supabase.storage.from(process.env.SUPABASE_BUCKET).getPublicUrl(key);
  return { url: data?.publicUrl || key, name };
};

/* the main document of an externally funded research (the same words as the screen) */
const EXT_MAIN = 'Research Document';

/* removes files already uploaded when saving fails (best effort) */
const removeUploaded = async (urls) => {
  const keys = (urls || []).map(keyFromPath).filter(Boolean);
  if (!keys.length) return;
  try { await supabase.storage.from(process.env.SUPABASE_BUCKET).remove(keys); }
  catch (e) { console.error('External research: could not remove uploaded files:', e.message || e); }
};

const clean   = (v, max) => String(v ?? '').trim().slice(0, max);
const wordsIn = (s) => (String(s || '').trim().match(/\S+/g) || []).length;
const isDate  = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/* What is missing or wrong, or '' (the same rules as the page) */
const problemOf = (f, file, supporting, labels) => {
  if (!f.title)           return 'Title of the project is required.';
  if (!f.project_leader)  return 'Project leader is required.';
  if (!f.researchers)     return 'Project members are required (write "None" if you worked alone).';
  if (!f.external_agency) return 'Funder is required.';
  if (!(Number(f.funding_amount) > 0)) return 'Funding amount is required (more than ₱0).';
  if (!f.sdgs.length)     return 'Add at least one Sustainable Development Goal.';
  if (!f.description)     return 'Abstract is required.';
  if (wordsIn(f.description) > ABSTRACT_WORDS) return `The abstract must be ${ABSTRACT_WORDS} words or fewer.`;
  if (!isDate(f.start_date)) return 'Start date is required.';
  if (!isDate(f.end_date))   return 'End date is required.';
  if (f.end_date < f.start_date) return 'The end date must be on or after the start date.';
  if (!file) return 'The research document is required (PDF or Word).';
  if (supporting.length > MAX_SUPPORTING) return `You can attach at most ${MAX_SUPPORTING} supporting documents.`;
  if (supporting.some((x, i) => !labels[i])) return 'Each supporting document needs a label.';
  for (const x of [file, ...supporting]) { const bad = contentProblem(x); if (bad) return bad; }
  return '';
};

/* ── POST upload externally funded research (researcher) ──
   Every field is required. Stored in the Repository, private. */
router.post('/', verifyToken, authorizeRoles('researcher'), uploadFiles, async (req, res) => {
  const b = req.body || {};
  const f = {
    title:           clean(b.title, 255),
    project_leader:  clean(b.project_leader, 255),
    researchers:     clean(b.researchers, 1000),
    external_agency: clean(b.external_agency, 255),
    funding_amount:  clean(b.funding_amount, 20),
    sdgs:            sdgsOf(b.sdgs),
    description:     clean(b.description, 5000),
    start_date:      clean(b.start_date, 10),
    end_date:        clean(b.end_date, 10),
  };
  const main       = (req.files?.file || [])[0];
  const supporting = req.files?.supporting || [];
  const labels     = labelsOf(b.supporting_labels);
  const problem = problemOf(f, main, supporting, labels);
  if (problem) return res.status(400).json({ message: problem });

  try {
    /* stored under the researcher's college, which decides which college offices see it */
    const { data: meX, error: meErr } = await supabase.from('users').select('college, department').eq('user_id', req.user.user_id).maybeSingle();
    if (meErr) throw meErr;
    if (researcherPlaceMissing(meX)) return res.status(400).json(PLACE_MISSING);

    /* the record is saved first, so its number can name the files (EXT-2026-0017_...);
       if an upload fails, the record is removed again and nothing is left half-way */
    const now = new Date().toISOString();
    const { data: row, error } = await supabase
      .from('externally_funded')
      .insert({
        user_id:         req.user.user_id,
        title:           f.title,
        project_leader:  f.project_leader,
        external_agency: f.external_agency,
        researchers:     f.researchers,
        sdgs:            f.sdgs,
        description:     f.description,
        keywords:        null,
        file_path:       null,
        funding_amount:  Number(f.funding_amount),
        start_date:      f.start_date,
        end_date:        f.end_date,
      })
      .select('external_id')
      .single();
    if (error) throw error;

    const namer = await recordNamer({ code: 'EXT', id: row.external_id, createdAt: now, userId: req.user.user_id, folder: 'external' });
    const taken = new Set();
    const uploaded = [];
    let file_path;
    const extra = [];
    try {
      const m = await store(main, { namer, label: EXT_MAIN, taken });
      uploaded.push(m.url);
      file_path = m.url;
      for (let i = 0; i < supporting.length; i += 1) {
        const s = await store(supporting[i], { namer, label: labels[i], taken });
        uploaded.push(s.url);
        extra.push({ label: labels[i], file_name: s.name, file_size: supporting[i].size, file_path: s.url });
      }
      const { error: pathErr } = await supabase.from('externally_funded')
        .update({ file_path }).eq('external_id', row.external_id);
      if (pathErr) throw pathErr;
      if (extra.length) {
        const { error: fErr } = await supabase.from('external_files')
          .insert(extra.map((x) => ({ ...x, external_id: row.external_id })));
        if (fErr) throw fErr;
      }
    } catch (upErr) {
      await removeUploaded(uploaded);
      await supabase.from('externally_funded').delete().eq('external_id', row.external_id);
      throw upErr;
    }

    const { data: user } = await supabase
      .from('users')
      .select('first_name, middle_name, last_name, college, department')
      .eq('user_id', req.user.user_id)
      .single();

    /* always private: only the researcher, their college and the offices see it */
    const { error: repoErr } = await supabase.from('repository').insert({
      external_id: row.external_id,
      title:       f.title,
      abstract:    f.description,
      author:      [f.project_leader, /^none$/i.test(f.researchers) ? '' : f.researchers].filter(Boolean).join('; ')
                     || (user ? personName(user) : null),
      college:     user?.college    || null,
      department:  user?.department || null,
      keywords:    null,
      file_path,
      access_type: 'private',
      source_type: 'external',
    });
    if (repoErr) console.error('External research: repository insert failed:', repoErr.message || repoErr);

    await notifyStaff({
      title:   'New research in the Repository',
      message: `"${f.title}" (externally funded)${user ? ` by ${personName(user)}` : ''} was added to the Research Repository as private.`,
    });

    await notifyUser({
      user_id:    req.user.user_id,
      notif_type: 'submission',
      title:      'External Research Stored',
      message:    `Your externally funded research "${f.title}" was stored in the Research Repository. It is private: only you, your college and the MSIRC offices can see it.`,
    });

    await logAudit(req, {
      action:     'external_uploaded',
      targetType: 'external',
      targetId:   row.external_id,
      targetName: f.title,
      details:    { agency: f.external_agency || null, files: 1 + extra.length },
    });

    return res.status(201).json({
      message:     'External research stored in the Research Repository (private).',
      external_id: row.external_id,
    });
  } catch (err) {
    console.error('External upload error:', err);
    return res.status(500).json({ message: 'Server error.' });
  }
});

/* the supporting documents of each item, as "files" */
const withFiles = async (items) => {
  const ids = (items || []).map((e) => e.external_id);
  if (!ids.length) return items || [];
  const { data, error } = await supabase.from('external_files')
    .select('file_id, external_id, label, file_name, file_path, file_size').in('external_id', ids);
  if (error) { console.error('External files:', error.message || error); return items; }
  const by = {};
  (data || []).forEach((f) => { (by[f.external_id] = by[f.external_id] || []).push(f); });
  return items.map((e) => ({ ...e, files: (by[e.external_id] || []).sort((a, b) => a.file_id - b.file_id) }));
};

/* the researcher's name, college and department on each item */
const withOwners = async (items) => {
  const ids = [...new Set((items || []).map((e) => e.user_id))];
  if (!ids.length) return [];
  const { data: us, error } = await supabase
    .from('users').select('user_id, first_name, middle_name, last_name, college, department').in('user_id', ids);
  if (error) throw error;
  const by = {};
  (us || []).forEach((u) => { by[u.user_id] = u; });
  return items.map((e) => {
    const u = by[e.user_id] || {};
    return {
      ...e,
      first_name: u.first_name, middle_name: u.middle_name, last_name: u.last_name,
      college: u.college || null, department: u.department || null,
    };
  });
};

/* ── GET my external research (researcher) ── */
router.get('/my', verifyToken, authorizeRoles('researcher'), async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('externally_funded')
      .select('*')
      .eq('user_id', req.user.user_id)
      .order('uploaded_at', { ascending: false });
    if (error) throw error;
    /* Public or Private, from its Research Repository item (the researcher can change it there) */
    const ids = (data || []).map((e) => e.external_id);
    const access = {};
    if (ids.length) {
      const { data: reps } = await supabase.from('repository').select('external_id, access_type').in('external_id', ids);
      (reps || []).forEach((r) => { access[r.external_id] = r.access_type; });
    }
    const items = (await withFiles(data || [])).map((e) => ({ ...e, access_type: access[e.external_id] || 'private' }));
    return res.status(200).json({ items });
  } catch (err) {
    return res.status(500).json({ message: 'Server error.' });
  }
});

/* ── GET external research of my college (College Chairperson, College Coordinator, College Dean) ── */
router.get('/college', verifyToken, authorizeRoles(...COLLEGE_ROLES), async (req, res) => {
  try {
    const { data: me, error: meErr } = await supabase
      .from('users').select('college').eq('user_id', req.user.user_id).maybeSingle();
    if (meErr) throw meErr;
    if (!me?.college) return res.status(200).json({ items: [], college: null });

    const { data: people, error: pErr } = await supabase
      .from('users').select('user_id').eq('college', me.college);
    if (pErr) throw pErr;
    const ids = (people || []).map((u) => u.user_id);
    if (!ids.length) return res.status(200).json({ items: [], college: me.college });

    const { data, error } = await supabase
      .from('externally_funded')
      .select('*')
      .in('user_id', ids)
      .order('uploaded_at', { ascending: false });
    if (error) throw error;
    return res.status(200).json({ items: await withFiles(await withOwners(data || [])), college: me.college });
  } catch (err) {
    console.error('External research (college) error:', err);
    return res.status(500).json({ message: 'Server error.' });
  }
});

/* ── GET all external research (MSIRC offices and Admin) ── */
router.get('/', verifyToken, authorizeRoles(...OFFICE_ROLES), async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('externally_funded')
      .select('*')
      .order('uploaded_at', { ascending: false });
    if (error) throw error;
    return res.status(200).json({ items: await withFiles(await withOwners(data || [])) });
  } catch (err) {
    console.error('External research (all) error:', err);
    return res.status(500).json({ message: 'Server error.' });
  }
});

module.exports = router;