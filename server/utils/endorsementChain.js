const { personName } = require('./names');
const supabase = require('../config/supabase');
const { activeHolders } = require('./roleNotify');

/* ─────────────────────────────────────────────────────────────
   College endorsement chain.
   A submitted (or resubmitted) proposal goes through these college roles,
   in this order, before it reaches the Special Assistant.
   The order follows the MSIRC forms: Step 1. Department (Chairperson),
   Step 2. College/Unit (Research Coordinator, then Dean).

   To change the order later, only change CHAIN below.
   SCOPE says how each role is matched to the researcher:
     college    → same college as the researcher
     department → same department as the researcher
   Every step is required: a role with no active account for that
   college/department is NOT skipped. The proposal waits at that step
   (the Administrator is told), and it moves on as soon as an account
   for that role and college/department is created or activated.
   ───────────────────────────────────────────────────────────── */
const CHAIN = ['chairperson', 'research_coordinator', 'college_dean'];

const SCOPE = {
  research_coordinator: 'college',
  chairperson:          'department',
  college_dean:         'college',
};

const { ROLE_LABEL } = require('./terms');

const NOTE_MIN = 10;
const NOTE_MAX = 500;

const clean = (v) => String(v ?? '').trim();

/* The researcher's college and department */
const ownerOf = async (userId) => {
  const { data, error } = await supabase
    .from('users').select('user_id, first_name, middle_name, last_name, college, department')
    .eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data || null;
};

/* Active accounts holding `role` in the researcher's college/department */
const endorsersFor = async (role, owner) => {
  const field = SCOPE[role];
  const value = clean(owner?.[field]);
  if (!field || !value) return [];

  const ids = await activeHolders(role);
  if (!ids.length) return [];

  const { data, error } = await supabase
    .from('users').select('user_id').in('user_id', ids).eq(field, value);
  if (error) throw error;
  return (data || []).map(u => u.user_id);
};

/* The next college step, starting at position `from`. Every step is required, so a step
   with nobody to act is not skipped: it is returned with vacant: true, and the proposal waits there.
   Roles in `skip` (the ones that already endorsed this round) are passed over.
   Returns { role, ids, vacant } or null when every college step is done. */
const nextStage = async (owner, from = 0, skip = []) => {
  for (let i = from; i < CHAIN.length; i += 1) {
    if (skip.includes(CHAIN[i])) continue;
    const ids = await endorsersFor(CHAIN[i], owner);
    return { role: CHAIN[i], ids, vacant: ids.length === 0 };
  }
  return null;
};

/* "College of Engineering" or "Civil Engineering Department": where a role is matched */
const placeOf = (role, owner) => clean(owner?.[SCOPE[role]]) || null;

/* A proposal (or terminal report) is waiting at a step nobody holds yet:
   tells every active Administrator, so they can create or activate the account. Never throws. */
const alertVacant = async ({ proposal_id = null, title, role, owner, what = 'submission' }) => {
  try {
    const { notifyRole } = require('./roleNotify');
    const label = ROLE_LABEL[role] || 'endorser';
    const place = placeOf(role, owner) || 'the researcher\'s college';
    const by    = personName(owner) || 'a researcher';
    return await notifyRole('admin', {
      proposal_id: proposal_id ? Number(proposal_id) : null,
      notif_type:  'general',
      title:       `Waiting for a ${label} account`,
      message:     `The ${what} "${title}" by ${by} is waiting for the ${label} of ${place}, but ${place} has no active ${label} account yet. `
        + `Create or activate one in User Accounts so it can move on.`,
    });
  } catch (err) {
    console.error('alertVacant failed:', err.message || err);
    return 0;
  }
};

/* What a researcher is told while their proposal waits at a step nobody holds yet */
const vacantText = (role, owner) => {
  const label = ROLE_LABEL[role] || 'endorser';
  const place = placeOf(role, owner) || 'your college';
  return `${place} has no ${label} account in AYON yet, so it will wait there until one is added. The Administrator has been told.`;
};

/* Someone now holds a college role (a new account, or one activated, given the role, or moved):
   tells them how many proposals and terminal reports of their college/department are waiting for them.
   user: { user_id, role_type, college, department, is_active }. Never throws. */
const notifyWaiting = async (user) => {
  try {
    const role = user?.role_type;
    const field = SCOPE[role];
    const place = field ? clean(user?.[field]) : '';
    if (!field || !place || user.is_active === false) return 0;

    const { data: inPlace, error } = await supabase.from('users').select('user_id').eq(field, place);
    if (error) throw error;
    const researchers = (inPlace || []).map(u => u.user_id).filter(id => Number(id) !== Number(user.user_id));
    if (!researchers.length) return 0;

    const { count: proposals, error: e1 } = await supabase.from('research_proposals')
      .select('proposal_id', { count: 'exact', head: true })
      .eq('status', 'for_endorsement').eq('endorsement_stage', role).in('user_id', researchers);
    if (e1) throw e1;
    let reports = 0;
    if (role === 'college_dean') {
      const { count, error: e2 } = await supabase.from('terminal_reports')
        .select('report_id', { count: 'exact', head: true })
        .eq('status', 'for_dean').in('user_id', researchers);
      if (e2) throw e2;
      reports = count || 0;
    }
    const total = (proposals || 0) + reports;
    if (!total) return 0;

    const parts = [];
    if (proposals) parts.push(`${proposals} submission${proposals === 1 ? '' : 's'}`);
    if (reports) parts.push(`${reports} terminal report${reports === 1 ? '' : 's'}`);
    await notifyIds([user.user_id], {
      notif_type: 'endorsement',
      title:      'Waiting for your endorsement',
      message:    `${parts.join(' and ')} from ${place} ${total === 1 ? 'is' : 'are'} waiting for your endorsement. `
        + `${total === 1 ? 'It was' : 'They were'} waiting until ${place} had a ${ROLE_LABEL[role]} account.`,
    });
    return total;
  } catch (err) {
    console.error('notifyWaiting failed:', err.message || err);
    return 0;
  }
};

/* College roles that already endorsed this proposal in this round */
const endorsedRoles = async (proposalId, round) => {
  const { data, error } = await supabase
    .from('endorsements').select('endorser_role, endorse_status, round')
    .eq('proposal_id', proposalId);
  if (error) throw error;
  return [...new Set((data || [])
    .filter(r => r.endorse_status === 'endorsed' && (Number(r.round) || 1) === Number(round))
    .map(r => r.endorser_role))];
};

/* Is this endorser in the same college/department as the researcher? */
const inScope = (role, me, owner) => {
  const field = SCOPE[role];
  return !!field && !!clean(me?.[field]) && clean(me?.[field]) === clean(owner?.[field]);
};

/* In-app notification to a list of people. Never throws. */
const notifyIds = async (ids, { proposal_id = null, notif_type, title, message }) => {
  try {
    const list = [...new Set((ids || []).map(Number))].filter(Boolean);
    if (!list.length) return 0;
    const { error } = await supabase.from('notifications').insert(
      list.map(user_id => ({ user_id, proposal_id, notif_type, title, message }))
    );
    if (error) throw error;
    return list.length;
  } catch (err) {
    console.error('notifyIds failed:', err.message || err);
    return 0;
  }
};

/* Current round: 1 for the first submission, +1 for every resubmission */
const roundOf = (proposal) => (Number(proposal?.revision_count) || 0) + 1;

/* ── The office part of the history ──
   The MSIRC Special Assistant, MSIRC Director and VCRED are not in the endorsements table:
     signed (validated, endorsed to VCRED, approved, final approval) -> proposal_signatures
     returned by an office (in any round)                           -> the Audit Log
     rejected (it ends the proposal, so there is only one)          -> the proposal itself
   Each item: { endorser_role, endorse_status, action_label, remarks, date, round, endorser_name, office: true }
   A return belongs to the round it happened in: 1 + the resubmissions before it. */
const OFFICE_ROLES = ['special_assistant', 'msric_director', 'ovcred'];
const ACTION_TEXT = {
  validate: 'Validated and forwarded', endorse_to_ovcred: 'Endorsed to VCRED',
  approve: 'Approved', final_approval: 'Granted final approval',
};
const officeTrail = async (list, ids, names, roles) => {
  const out = {};
  const add = (pid, item) => { (out[pid] = out[pid] || []).push({ office: true, ...item }); };

  try {
    const { data: sigs, error } = await supabase
      .from('proposal_signatures')
      .select('signature_id, proposal_id, signer_role, signer_name, action, round, signed_at')
      .in('proposal_id', ids)
      .in('signer_role', OFFICE_ROLES);
    if (error) throw error;
    (sigs || []).forEach(g => add(g.proposal_id, {
      endorsement_id: `s${g.signature_id}`, endorser_role: g.signer_role, endorse_status: 'endorsed',
      action_label: ACTION_TEXT[g.action] || 'Signed', remarks: null, date: g.signed_at,
      round: Number(g.round) || 1, endorser_name: g.signer_name || null,
    }));
  } catch (err) {
    if (!/proposal_signatures|does not exist|schema cache/i.test(String(err?.message || ''))) {
      console.error('officeTrail signatures failed:', err.message || err);
    }
  }

  const returnTimes = {};                                  // proposal_id -> times already listed
  try {
    const { data: logs, error } = await supabase
      .from('audit_logs')
      .select('audit_id, actor_name, actor_role, action, target_id, details, created_at')
      .eq('target_type', 'proposal')
      .in('target_id', ids.map(String))
      .in('action', ['proposal_returned', 'proposal_resubmitted'])
      .order('audit_id', { ascending: true });
    if (error) throw error;
    const resubmits = {};
    (logs || []).forEach(r => {
      if (r.action === 'proposal_resubmitted') (resubmits[r.target_id] = resubmits[r.target_id] || []).push(r.created_at);
    });
    (logs || []).forEach(r => {
      const d = r.details || {};
      if (r.action !== 'proposal_returned' || !OFFICE_ROLES.includes(r.actor_role)) return;
      if (d.stage || d.from === 'for_endorsement') return;          // a college return: already in the endorsements
      (returnTimes[r.target_id] = returnTimes[r.target_id] || []).push(Date.parse(r.created_at));
      const to = OFFICE_ROLES.includes(d.to) ? d.to : 'researcher';
      add(r.target_id, {
        endorsement_id: `a${r.audit_id}`, endorser_role: r.actor_role, endorse_status: 'returned',
        returned_to: to, action_label: to === 'researcher' ? null : `Returned to the ${ROLE_LABEL[to]}`,
        remarks: d.reason || null, date: r.created_at,
        round: 1 + (resubmits[r.target_id] || []).filter(t => t < r.created_at).length,
        endorser_name: r.actor_name || null,
      });
    });
  } catch (err) {
    console.error('officeTrail returns failed:', err.message || err);
  }

  list.forEach(p => {
    /* a return still waiting for the researcher that is older than the Audit Log */
    const retRole = roles[p.returned_by];
    if (p.status === 'returned' && OFFICE_ROLES.includes(retRole) && p.returned_at) {
      const t = Date.parse(p.returned_at);
      if (!(returnTimes[p.proposal_id] || []).some(x => Math.abs(x - t) < 60000)) {
        add(p.proposal_id, {
          endorsement_id: `r${p.proposal_id}`, endorser_role: retRole, endorse_status: 'returned',
          returned_to: 'researcher', action_label: null, remarks: p.return_reason || null, date: p.returned_at,
          round: p.round, endorser_name: names[p.returned_by] || null,
        });
      }
    }
    /* the rejection */
    const decRole = roles[p.decided_by];
    if (p.status === 'rejected' && OFFICE_ROLES.includes(decRole)) {
      add(p.proposal_id, {
        endorsement_id: `d${p.proposal_id}`, endorser_role: decRole, endorse_status: 'rejected',
        action_label: null, remarks: p.decision_reason || null, date: p.decided_at || null,
        round: p.round, endorser_name: names[p.decided_by] || null,
      });
    }
  });
  return out;
};

/* ── Which round the college endorsements belong to ──
   A resubmission after an MSIRC office return goes straight back to the MSIRC Special Assistant,
   so that round has no college endorsements: the college part comes from the last round the
   college acted in. A proposal still at the college (or a draft) always uses its own round. */
const COLLEGE_ROLES = ['chairperson', 'research_coordinator', 'college_dean'];
const collegeRoundOf = (p, rows) => {
  const round = roundOf(p);
  if (['draft', 'for_endorsement'].includes(p.status)) return round;
  const rounds = (rows || [])
    .filter(r => Number(r.proposal_id) === Number(p.proposal_id) && COLLEGE_ROLES.includes(r.endorser_role))
    .map(r => Number(r.round) || 1)
    .filter(r => r <= round);
  return rounds.length ? Math.max(...rounds) : round;
};

/* sent_back: { by_role, reason, at } when an office returned the proposal one level down
   (VCRED -> MSIRC Director, MSIRC Director -> MSIRC Special Assistant) and the office that has it
   now has not acted on it again yet */
const DESK_OF = { submitted: 'special_assistant', under_review: 'msric_director', endorsed: 'ovcred' };
const markSentBack = (p) => {
  const desk = DESK_OF[p.status];
  if (!desk) return;
  const round = roundOf(p);
  const office = (p.endorsements || []).filter(e => e.office && Number(e.round || 1) === round && e.date);
  const last = office.sort((a, b) => String(a.date).localeCompare(String(b.date))).pop();
  if (last && last.endorse_status === 'returned' && last.returned_to === desk) {
    p.sent_back = { by_role: last.endorser_role, by_name: last.endorser_name || null, reason: last.remarks || '', at: last.date };
  }
};

/* stage_vacant: true on a proposal waiting at a college step that nobody holds yet
   (no active account for that role in the researcher's college/department) */
const markVacant = async (list) => {
  const open = list.filter(p => p.status === 'for_endorsement' && SCOPE[p.endorsement_stage]);
  if (!open.length) return;
  const owners = {};
  const ids = [...new Set(open.map(p => p.user_id))];
  const { data: us, error } = await supabase.from('users').select('user_id, college, department').in('user_id', ids);
  if (error) throw error;
  (us || []).forEach(u => { owners[u.user_id] = u; });
  const memo = {};
  for (const p of open) {
    const owner = owners[p.user_id] || {};
    const key = `${p.endorsement_stage}|${placeOf(p.endorsement_stage, owner)}`;
    if (!(key in memo)) memo[key] = (await endorsersFor(p.endorsement_stage, owner)).length === 0;
    p.stage_vacant = memo[key];
  }
};

/* Adds to each proposal (best effort, never throws):
     endorsements     : [{ endorser_role, endorse_status, remarks, date, round, endorser_name }]
     returned_by_role : role of the person who returned it (when returned)
     decided_by_role  : role of the person who approved or rejected it
     round            : current round                                          */
const attachTrail = async (proposals) => {
  const list = proposals || [];
  list.forEach(p => { p.round = roundOf(p); p.endorsements = []; });
  if (!list.length) return list;

  try {
    const ids = list.map(p => p.proposal_id);
    const { data: rows, error } = await supabase
      .from('endorsements')
      .select('*')
      .in('proposal_id', ids)
      .order('endorsement_id', { ascending: true });
    if (error) throw error;

    const people = new Set((rows || []).map(r => r.endorser_id));
    list.forEach(p => { if (p.returned_by) people.add(p.returned_by); if (p.decided_by) people.add(p.decided_by); });

    let names = {};
    let roles = {};
    if (people.size) {
      const pid = [...people];
      const [{ data: us }, { data: rs }] = await Promise.all([
        supabase.from('users').select('user_id, first_name, middle_name, last_name').in('user_id', pid),
        supabase.from('user_roles').select('user_id, role_type').in('user_id', pid),
      ]);
      (us || []).forEach(u => { names[u.user_id] = personName(u); });
      (rs || []).forEach(r => { roles[r.user_id] = r.role_type; });
    }

    const byProposal = {};
    (rows || []).forEach(r => {
      (byProposal[r.proposal_id] = byProposal[r.proposal_id] || []).push({
        endorsement_id: r.endorsement_id,
        endorser_role:  r.endorser_role,
        endorse_status: r.endorse_status,
        remarks:        r.remarks,
        date:           r.date_endorsed || r.date_rejected || null,
        round:          Number(r.round) || 1,
        endorser_name:  names[r.endorser_id] || null,
      });
    });

    /* the office level (MSIRC Special Assistant, MSIRC Director, VCRED) is not in the endorsements
       table: its steps are signatures, returns and rejections, all written to the Audit Log */
    const office = await officeTrail(list, ids, names, roles);
    Object.entries(office).forEach(([pid, items]) => {
      (byProposal[pid] = byProposal[pid] || []).push(...items);
    });

    await markVacant(list);

    list.forEach(p => {
      p.endorsements = byProposal[p.proposal_id] || [];
      p.college_round = collegeRoundOf(p, rows);
      if (p.returned_by) p.returned_by_role = roles[p.returned_by] || null;
      if (p.decided_by) p.decided_by_role = roles[p.decided_by] || null;
      markSentBack(p);
    });
  } catch (err) {
    console.error('attachTrail failed:', err.message || err);
  }
  return list;
};

module.exports = {
  CHAIN, SCOPE, ROLE_LABEL, NOTE_MIN, NOTE_MAX,
  ownerOf, endorsersFor, nextStage, endorsedRoles, inScope, notifyIds, roundOf, attachTrail, collegeRoundOf, COLLEGE_ROLES,
  placeOf, alertVacant, vacantText, notifyWaiting,
};