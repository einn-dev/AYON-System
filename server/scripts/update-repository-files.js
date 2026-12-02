/* ─────────────────────────────────────────────────────────────
   One-time update: give Research Repository entries that are already
   stored the right file (see utils/autoRepository.js):
     Form 005 → a PDF of the filled-in MSIRC Form 005, instead of the CV
     Form 001 → Full Manuscript, Form 003 → Presentation Article,
     Form 002 → Published Article, Form 004 → Copy of the Book or Chapter
   Entries whose Terminal Report was accepted are left alone: they already
   hold the Terminal Report. External research is not touched.

   Run it once, from the server folder, with the live .env:
     node scripts/update-repository-files.js            (shows what would change)
     node scripts/update-repository-files.js --apply    (makes the changes)
   Running it again changes nothing: entries that are already right are skipped.
   ───────────────────────────────────────────────────────────── */
require('dotenv').config();
const supabase = require('../config/supabase');
const { fileForRepository, REPOSITORY_DOC } = require('../utils/autoRepository');

const APPLY = process.argv.includes('--apply');
const CHANGES = new Set(['005', ...Object.keys(REPOSITORY_DOC)]);

(async () => {
  const { data: items, error } = await supabase
    .from('repository').select('repo_id, proposal_id, title, file_path').not('proposal_id', 'is', null);
  if (error) throw error;
  if (!items.length) { console.log('The Research Repository has no entries from submissions. Nothing to do.'); return; }

  const ids = items.map((r) => r.proposal_id);
  const { data: props, error: pErr } = await supabase
    .from('research_proposals')
    .select('proposal_id, user_id, title, file_path, form_no, form_data, submitted_at, decided_at, updated_at, status')
    .in('proposal_id', ids);
  if (pErr) throw pErr;
  const { data: done, error: tErr } = await supabase
    .from('terminal_reports').select('proposal_id').eq('status', 'accepted').in('proposal_id', ids);
  if (tErr) throw tErr;
  const byId = Object.fromEntries((props || []).map((p) => [p.proposal_id, p]));
  const completed = new Set((done || []).map((t) => t.proposal_id));

  let changed = 0;
  for (const item of items) {
    const p = byId[item.proposal_id];
    const name = `#${item.repo_id} "${item.title}"`;
    if (!p || !CHANGES.has(p.form_no)) continue;                       // Spotlight, Form 008: unchanged
    if (completed.has(item.proposal_id)) { console.log(`skip   ${name}: holds its accepted Terminal Report`); continue; }
    if (p.form_no !== '005') {
      const file = await fileForRepository(p);
      if (!file || file === item.file_path) continue;                 // already right, or the document is missing
      console.log(`${APPLY ? 'update' : 'would update'} ${name} (Form ${p.form_no}): ${REPOSITORY_DOC[p.form_no]}`);
      if (APPLY) {
        const { error: uErr } = await supabase.from('repository').update({ file_path: file }).eq('repo_id', item.repo_id);
        if (uErr) throw uErr;
      }
      changed += 1;
    } else {
      if (String(item.file_path || '').includes('/repository/')) continue;  // already has its form PDF
      console.log(`${APPLY ? 'update' : 'would update'} ${name} (Form 005): PDF of the filled-in form`);
      if (APPLY) {
        const file = await fileForRepository(p);                     // makes and stores the PDF
        if (file && file !== p.file_path) {
          const { error: uErr } = await supabase.from('repository').update({ file_path: file }).eq('repo_id', item.repo_id);
          if (uErr) throw uErr;
        } else { console.log('       could not make the PDF; left as it was'); continue; }
      }
      changed += 1;
    }
  }
  console.log(changed
    ? `\n${changed} entr${changed === 1 ? 'y' : 'ies'} ${APPLY ? 'updated' : 'would be updated'}.${APPLY ? '' : ' Run again with --apply to make the changes.'}`
    : '\nEvery entry already has the right file. Nothing to do.');
})().catch((e) => { console.error('Stopped:', e.message || e); process.exit(1); });