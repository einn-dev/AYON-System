const supabase = require('../config/supabase');
const { proposalNamer, extOf, versionOf } = require('./fileNames');

/* ─────────────────────────────────────────────────────────────
   The documents of a proposal (table proposal_files).
   Every proposal has at most one Main Proposal Document and up to
   MAX_SUPPORTING supporting documents, each with a label.
   research_proposals.file_path always holds the main document too,
   so older screens that only know file_path keep working.
   ───────────────────────────────────────────────────────────── */

const MAX_MB          = 10;
/* Form 003 asks for 10 supporting documents (MSIRC's checklist), so the limit is 10.
   My Research (no form) still offers only 4 on the screen. */
const MAX_SUPPORTING  = 10;
const MAX_FILES       = 1 + MAX_SUPPORTING;
const LABEL_MAX       = 60;
const MAIN_LABEL      = 'Main Proposal Document';

/* the labels the form offers; "Other" lets the researcher type their own */
const SUPPORTING_LABELS = [
  'Line-Item Budget', 'Endorsement Letter', 'Curriculum Vitae',
  'Ethics Clearance', 'Certificate of Acceptance',
];

const ALLOWED_MIME = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];

const bucket = () => supabase.storage.from(process.env.SUPABASE_BUCKET);

/* "Line-Item Budget", "  my label " → trimmed text, or '' */
const cleanLabel = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

/* The labels sent with the supporting files: a JSON array, or one plain text */
const readLabels = (raw) => {
  if (raw === undefined || raw === null || raw === '') return [];
  if (Array.isArray(raw)) return raw.map(cleanLabel);
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.map(cleanLabel) : [cleanLabel(v)];
  } catch {
    return [cleanLabel(raw)];
  }
};

/* A list of file ids to remove: JSON array or "1,2,3" */
const readIds = (raw) => {
  if (raw === undefined || raw === null || raw === '') return [];
  let list = raw;
  if (!Array.isArray(list)) {
    try { list = JSON.parse(raw); } catch { list = String(raw).split(','); }
  }
  return [...new Set([].concat(list).map(Number).filter(n => Number.isInteger(n) && n > 0))];
};

/* Is the file really a PDF or a Word document? The type the browser sends can be faked,
   so the first bytes of the file are checked too. Returns '' or the problem. */
const PDF  = Buffer.from('%PDF-');
const ZIP  = Buffer.from([0x50, 0x4b, 0x03, 0x04]);                          // .docx
const OLE  = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);  // .doc
const contentProblem = (f) => {
  const buf  = f?.buffer;
  const name = String(f?.originalname || 'the file');
  if (!buf || !buf.length) return `"${name}" is empty.`;
  const starts = (sig) => buf.length >= sig.length && buf.subarray(0, sig.length).equals(sig);
  const isPdf = buf.subarray(0, 1024).indexOf(PDF) !== -1;               // a few PDFs have bytes before %PDF-
  const ok = isPdf || starts(ZIP) || starts(OLE);
  return ok ? '' : `"${name}" is not a real PDF, DOC or DOCX file.`;
};

/* The new files in the request: { main, supporting: [{ file, label }] }, or { error } */
const readUpload = (req) => {
  const files      = req.files || {};
  const main       = (files.file || [])[0] || null;
  const supporting = files.supporting || [];
  const labels     = readLabels((req.body || {}).supporting_labels);

  if (supporting.length > MAX_SUPPORTING) {
    return { error: `You can attach at most ${MAX_SUPPORTING} supporting documents.` };
  }
  for (const f of [main, ...supporting].filter(Boolean)) {
    const bad = contentProblem(f);
    if (bad) return { error: bad };
  }
  const list = [];
  for (let i = 0; i < supporting.length; i += 1) {
    const label = labels[i] || '';
    if (!label) return { error: `Please give supporting document ${i + 1} a label (for example "Line-Item Budget").` };
    if (label.length > LABEL_MAX) return { error: `A document label must be ${LABEL_MAX} characters or fewer.` };
    list.push({ file: supporting[i], label });
  }
  return { main, supporting: list };
};

/* the original file name, safe to show (multer gives it as latin1) */
const originalName = (f) => {
  let name = String(f?.originalname || 'document');
  try { name = Buffer.from(name, 'latin1').toString('utf8'); } catch { /* keep it */ }
  return name.replace(/[\\/]/g, '_').slice(0, 255);
};

/* Puts one file in Supabase Storage. Returns { file_path, storage_key, ... }
   target (optional): { folder, name } from fileNames.js, the standard AYON name.
   Without it the file gets a random name in folder (older callers). */
const isTaken = (error) => /exist|duplicate/i.test(String(error && error.message))
  || String(error && (error.statusCode || error.status)) === '409';
const putFile = async (f, folder = 'proposals', target = null) => {
  const ext = extOf(originalName(f)).replace(/[^a-z0-9]/g, '').slice(0, 5) || 'pdf';
  let key = target
    ? `${target.folder}/${target.name}`
    : `${folder}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  let { error } = await bucket().upload(key, f.buffer, { contentType: f.mimetype, upsert: false });
  /* the same name is still in Storage (an older copy not removed yet): a short random
     tail keeps the Storage key unique, the name shown stays the standard one */
  if (error && target && isTaken(error)) {
    key = `${target.folder}/${target.name.replace(/(\.[a-z0-9]+)$/i, '')}-${Math.random().toString(36).slice(2, 6)}.${extOf(target.name)}`;
    ({ error } = await bucket().upload(key, f.buffer, { contentType: f.mimetype, upsert: false }));
  }
  if (error) throw error;
  const { data } = bucket().getPublicUrl(key);
  return {
    file_path:   data?.publicUrl || key,
    storage_key: key,
    file_name:   target ? target.name : originalName(f),
    file_size:   f.size || (f.buffer ? f.buffer.length : null),
    mime_type:   f.mimetype || null,
  };
};

/* Files in the demo/ folder are shared by many demo records (every demo document opens
   demo/sample.pdf), so AYON never deletes them; remove-demo-data-later.sql handles demo data. */
const SHARED_FOLDER = 'demo/';

/* Deletes files from Storage. Best effort: never throws. */
const removeKeys = async (keys) => {
  const list = [...new Set((keys || []).filter(Boolean))]
    .filter((k) => !String(k).replace(/^\/+/, '').startsWith(SHARED_FOLDER));
  if (!list.length) return;
  try {
    const { error } = await bucket().remove(list);
    if (error) throw error;
  } catch (err) {
    console.error('Storage remove failed:', err.message || err);
  }
};

/* Storage key from a public address (older rows saved only the address) */
const keyFromPath = (fp) => {
  const m = String(fp || '').match(/\/object\/public\/[^/]+\/(.+)$/);
  return m ? decodeURIComponent(m[1].split('?')[0]) : null;
};

/* Uploads the new files first (so nothing is saved if an upload fails).
   Returns the rows to insert, without proposal_id. On failure it removes
   whatever it already uploaded and throws.
   naming (optional) gives the files their standard AYON names (fileNames.js):
     proposal  proposal_id, proposal_type, form_no, created_at, user_id
     keep      the documents the proposal keeps (their names stay taken)
     removed   the documents being replaced or removed
     bump      true on a resubmission: a document that replaces one with the
               same label gets the next version (_v2, _v3 ...)                 */
const uploadAll = async ({ main, supporting }, userId, naming = null) => {
  const done = [];
  let names = null;
  let taken = null;
  if (naming && naming.proposal && naming.proposal.proposal_id) {
    names = await proposalNamer(naming.proposal);
    taken = new Set((naming.keep || []).map(f => String(f.file_name || '').toLowerCase()).filter(Boolean));
  }
  /* the standard name of one new file, or null (random name) */
  const targetOf = (f, kind, label) => {
    if (!names) return null;
    const prev = (naming.removed || []).filter(r => (kind === 'main' ? r.kind === 'main' : r.kind === 'supporting' && r.label === label));
    const last = prev.length ? Math.max(...prev.map(r => versionOf(r.file_name))) : 0;
    const version = naming.bump ? (prev.length ? last + 1 : 1) : Math.max(1, last);
    const ext = extOf(originalName(f)).replace(/[^a-z0-9]/g, '').slice(0, 5) || 'pdf';
    return { folder: names.folder, name: names.name(kind === 'main' ? names.mainLabel : label, ext, { version, taken }) };
  };
  try {
    if (main) done.push({ kind: 'main', label: MAIN_LABEL, uploaded_by: userId, ...(await putFile(main, 'proposals', targetOf(main, 'main', MAIN_LABEL))) });
    for (const s of supporting || []) {
      done.push({ kind: 'supporting', label: s.label, uploaded_by: userId, ...(await putFile(s.file, 'proposals', targetOf(s.file, 'supporting', s.label))) });
    }
    return done;
  } catch (err) {
    await removeKeys(done.map(d => d.storage_key));
    throw err;
  }
};

/* The documents of one proposal, main first */
const sortFiles = (rows) => [...(rows || [])].sort((a, b) =>
  (a.kind === 'main' ? 0 : 1) - (b.kind === 'main' ? 0 : 1) || Number(a.file_id) - Number(b.file_id));

/* replaced_at is missing until add-file-versions.sql is run */
const noVersions = (error) => /replaced_at|replaced_by|previous_files/i.test(String(error && error.message));

/* The current documents of one proposal (all: also the earlier versions kept on a resubmit) */
const listFiles = async (proposalId, { all = false } = {}) => {
  const base = () => supabase.from('proposal_files').select('*').eq('proposal_id', proposalId);
  let { data, error } = all ? await base() : await base().is('replaced_at', null);
  if (error && !all && noVersions(error)) ({ data, error } = await base());
  if (error) throw error;
  return sortFiles(data);
};

/* What the screens get for each document */
const publicFile = (f) => ({
  file_id:     f.file_id ?? null,
  kind:        f.kind,
  label:       f.label,
  file_name:   f.file_name || null,
  file_path:   f.file_path,
  file_size:   f.file_size ?? null,
  uploaded_at: f.uploaded_at || null,
  ...(f.versions ? { versions: f.versions } : {}),
});

/* the earlier versions of a document, newest first: the rows it replaced, and the rows they replaced */
const versionsOf = (file, old) => {
  const out = [];
  const seen = new Set();
  let wave = [file.file_id];
  while (wave.length) {
    const prev = old.filter(o => wave.includes(o.replaced_by) && !seen.has(o.file_id));
    prev.forEach(o => { seen.add(o.file_id); out.push(o); });
    wave = prev.map(o => o.file_id);
  }
  return out
    .sort((a, b) => String(b.replaced_at || '').localeCompare(String(a.replaced_at || '')) || Number(b.file_id) - Number(a.file_id))
    .map(o => ({
      file_id: o.file_id, file_name: o.file_name || null, file_path: o.file_path,
      file_size: o.file_size ?? null, uploaded_at: o.uploaded_at || null, replaced_at: o.replaced_at || null,
    }));
};

/* Adds p.files to every proposal (best effort, never throws).
   A proposal with no rows yet but an old file_path shows that file as its main document. */
const attachFiles = async (proposals) => {
  const list = proposals || [];
  const legacy = (p) => ({ file_id: null, kind: 'main', label: MAIN_LABEL, file_name: null, file_path: p.file_path, file_size: null, uploaded_at: null });
  const fallback = (p) => (p.file_path ? [legacy(p)] : []);
  if (!list.length) return list;
  try {
    const ids = list.map(p => p.proposal_id);
    const { data, error } = await supabase.from('proposal_files').select('*').in('proposal_id', ids);
    if (error) throw error;
    const by = {};
    (data || []).forEach(f => { (by[f.proposal_id] = by[f.proposal_id] || []).push(f); });
    list.forEach(p => {
      const all  = by[p.proposal_id] || [];
      const old  = all.filter(f => f.replaced_at);
      const rows = sortFiles(all.filter(f => !f.replaced_at))
        .map(f => publicFile({ ...f, versions: versionsOf(f, old) }));
      /* an older single file (file_path) with no row yet is shown as the main document */
      if (p.file_path && !rows.some(f => f.kind === 'main')) rows.unshift(legacy(p));
      p.files = rows;
    });
  } catch (err) {
    console.error('attachFiles failed:', err.message || err);
    list.forEach(p => { p.files = fallback(p); });
  }
  return list;
};

/* Applies a change of documents to a proposal:
     add      : rows from uploadAll (a new main replaces the old main)
     removeIds: ids of supporting documents to remove
   Checks the limits against what the proposal already has.
   Returns { ok, error?, files, mainPath, removedKeys }.                       */
const planChange = (current, { add = [], removeIds = [] }) => {
  const byId     = Object.fromEntries(current.map(f => [Number(f.file_id), f]));
  const bad      = removeIds.find(id => !byId[id]);
  if (bad) return { ok: false, error: 'One of the documents to remove does not belong to this proposal.' };
  if (removeIds.some(id => byId[id].kind === 'main')) {
    return { ok: false, error: 'The Main Proposal Document cannot be removed. Replace it with a new file instead.' };
  }
  const newMain   = add.find(a => a.kind === 'main');
  const oldMain   = current.find(f => f.kind === 'main');
  const replaced  = newMain && oldMain ? [oldMain] : [];
  const removed   = [...removeIds.map(id => byId[id]), ...replaced];
  const keep      = current.filter(f => !removed.includes(f));
  const supporting = keep.filter(f => f.kind === 'supporting').length + add.filter(a => a.kind === 'supporting').length;
  if (supporting > MAX_SUPPORTING) {
    return { ok: false, error: `A proposal can have at most ${MAX_SUPPORTING} supporting documents. Remove one first.` };
  }
  return { ok: true, removed, keep, newMain: newMain || null, hasMain: !!(newMain || keep.some(f => f.kind === 'main')) };
};

/* Saves the plan: inserts the new rows, keeps file_path in step.
   keepReplaced (a resubmission): a document replaced by a new one with the same label
   is kept as an earlier version (replaced_at, replaced_by) and stays in Storage.
   Everything else that is removed is deleted, rows and Storage objects (best effort). */
const applyChange = async (proposalId, plan, add, { keepReplaced = false } = {}) => {
  const now = new Date().toISOString();
  const same = (r, a) => r.kind === a.kind && (r.kind === 'main' || r.label === a.label);
  let kept = keepReplaced ? plan.removed.filter(r => add.some(a => same(r, a))) : [];

  /* marked first, so the new main document can take the "one main" place */
  const keptIds = kept.filter(r => r.file_id).map(r => r.file_id);
  if (keptIds.length) {
    const { error } = await supabase.from('proposal_files')
      .update({ replaced_at: now }).in('file_id', keptIds);
    if (error) {
      if (!noVersions(error)) throw error;
      kept = [];                                   // add-file-versions.sql not run yet: delete them as before
    }
  }
  const gone = plan.removed.filter(r => r.file_id && !kept.includes(r));
  if (gone.length) {
    const { error } = await supabase.from('proposal_files').delete()
      .in('file_id', gone.map(f => f.file_id));
    if (error) throw error;
  }
  let inserted = [];
  if (add.length) {
    const { data, error } = await supabase.from('proposal_files')
      .insert(add.map(a => ({ ...a, proposal_id: Number(proposalId) })))
      .select('file_id, kind, label');
    if (error) throw error;
    inserted = data || [];
  }
  /* each kept document points to the one that replaced it; an older single file
     (file_path only, no row yet) is saved as a row so it is kept too */
  for (const r of kept) {
    const n = inserted.find(a => same(r, a));
    if (!n) continue;
    const { error } = r.file_id
      ? await supabase.from('proposal_files').update({ replaced_by: n.file_id }).eq('file_id', r.file_id)
      : await supabase.from('proposal_files').insert({
        proposal_id: Number(proposalId), kind: 'main', label: MAIN_LABEL, file_name: r.file_name || null,
        file_path: r.file_path, replaced_at: now, replaced_by: n.file_id,
      });
    if (error) console.error('Could not link an earlier version:', error.message || error);
  }
  await removeKeys(gone.map(f => f.storage_key || keyFromPath(f.file_path)));
};

/* Deletes every document of a proposal (rows and Storage objects). Best effort. */
const removeAllFiles = async (proposalId, extraPath = null) => {
  try {
    const rows = await listFiles(proposalId, { all: true });
    const keys = rows.map(f => f.storage_key || keyFromPath(f.file_path));
    if (extraPath && !rows.some(f => f.file_path === extraPath)) keys.push(keyFromPath(extraPath));
    await supabase.from('proposal_files').delete().eq('proposal_id', proposalId);
    await removeKeys(keys);
  } catch (err) {
    console.error('removeAllFiles failed:', err.message || err);
  }
};

module.exports = {
  MAX_MB, MAX_SUPPORTING, MAX_FILES, LABEL_MAX, MAIN_LABEL, SUPPORTING_LABELS, ALLOWED_MIME, contentProblem,
  readUpload, readIds, uploadAll, listFiles, attachFiles, planChange, applyChange,
  removeKeys, removeAllFiles, publicFile, keyFromPath, putFile,
};