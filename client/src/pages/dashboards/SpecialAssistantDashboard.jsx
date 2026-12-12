import React, { useState, useEffect, useCallback } from 'react';
import { OfficeExternalPage } from './ExternalShared';
import RepositoryBrowser from '../../components/RepositoryBrowser';
import { TerminalReportsPage } from '../../components/TerminalReport';
import { FaFlagCheckered } from '../../utils/icons';
import { Routes, Route, Navigate } from 'react-router-dom';
import { WaitCell, AmountCell, DateCell, newestFirst, SentBackTag } from '../../components/QueueCells';
import { actedOn } from '../../utils/queue';
import NotFoundPanel from '../../components/NotFoundPanel';
import Layout from '../../components/Layout';
import { useLiveRefresh } from '../../utils/liveRefresh';
import ProposalStats from '../../components/ProposalStats';
import API    from '../../services/authService';
import '../../components/Layout.css';
import ReturnReasonModal, { REASON_MIN } from '../../components/ReturnReasonModal';
import OfficeNotifications from '../../components/OfficeNotifications';
import { useOpenHighlight, OpenNotice } from '../../components/OpenHighlight';
import { FaArrowLeft, FaBell, FaBoxArchive, FaChartColumn, FaCheck, FaClipboardCheck, FaGlobe, FaInbox, FaPaperPlane, FaRotateLeft, FaTableCellsLarge } from '../../utils/icons';
import ReportsPage from './ReportsPage';
import { STATUS_LABEL, STATUS_ORDER, statusLabel, statusBadge, TYPE_LABEL, wordFor } from '../../utils/terms';
import ProposalTracker from '../../components/ProposalTracker';
import RecordDetails from '../../components/RecordDetails';
import { SignConfirm, ProposalSignatures } from '../../components/Signature';
import { ProposalFiles } from '../../components/ProposalFiles';
import { personName } from '../../utils/names';
import { FormChecklist, EMPTY_CHECK } from '../../components/GrantForms';
import { stepOf, stepProblem } from '../../utils/grantForms';
import StatCard from '../../components/StatCard';
import WelcomeBanner from '../../components/WelcomeBanner';
import MessageToast from '../../components/MessageToast';
import { dateText } from '../../utils/dates';
import { usePaged } from '../../components/Pager';

/* Files are stored as full web addresses; older records may hold a server path */

const PROPOSAL_TYPES = TYPE_LABEL;

const NAV_ITEMS = [
  { path: '/special-assistant/dashboard',     label: 'Dashboard',           icon: <FaTableCellsLarge /> },
  { path: '/special-assistant/validate',      label: 'For Validation',      icon: <FaClipboardCheck />, section: 'Review' },
  { path: '/special-assistant/forwarded',     label: 'Validated', icon: <FaPaperPlane />, section: 'Review' },
  { path: '/special-assistant/submissions',   label: 'All Submissions',       icon: <FaInbox />, section: 'Review' },
  { path: '/special-assistant/terminal-reports', label: 'Terminal Reports', icon: <FaFlagCheckered />, section: 'Review' },
  { path: '/special-assistant/external',   label: 'External Research', icon: <FaGlobe />, section: 'Library' },
  { path: '/special-assistant/repository', label: 'Research Repository', icon: <FaBoxArchive />, section: 'Library' },
  { path: '/special-assistant/reports',    label: 'Reports',             icon: <FaChartColumn />, section: 'Monitoring' },
  { path: '/special-assistant/notifications', label: 'Notifications',       icon: <FaBell />, section: 'Account' },
];

const REQUIREMENTS = [
  'Accomplished Proposal Form',
  'Research Proposal Document',
  'Curriculum Vitae of Researcher',
  'Endorsement Letter from Department',
  'Ethics Clearance (if applicable)',
  'Budget Proposal',
  'Institutional Approval',
];

/* ─────────── Overview ─────────── */
const Overview = ({ proposals }) => {
  const pending   = proposals.filter(p => p.status === 'submitted').length;
  const reviewing = proposals.filter(p => p.status === 'under_review').length;
  const forwarded = proposals.filter(p =>
    ['endorsed','approved','rejected'].includes(p.status)).length;
  const returned  = proposals.filter(p => p.status === 'returned').length;

  return (
    <>
      <WelcomeBanner text="Validate proposals and applications and forward complete documents to the MSIRC Director." />

      <div className="stats-grid">
        <StatCard color="blue" label={STATUS_LABEL.submitted} value={pending} to="/special-assistant/validate" />
        <StatCard color="amber" label={STATUS_LABEL.under_review} value={reviewing} to="/special-assistant/submissions?status=under_review" />
        <StatCard color="green" label="Validated" value={forwarded} to="/special-assistant/forwarded" />
        <StatCard color="red" label={STATUS_LABEL.returned} value={returned} to="/special-assistant/submissions?status=returned" />
      </div>

      {/* Pending Submissions */}
      <div className="panel">
        <div className="panel-header">
          <h2>Waiting for Validation</h2>
          <span className="badge badge-blue">{pending} new</span>
        </div>
        <table className="data-table">
          <thead>
            <tr>
              <th>Researcher</th>
              <th>Title</th>
              <th>Type</th>
              <th>Date Submitted</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {proposals
              .filter(p => p.status === 'submitted')
              .slice(0, 6)
              .map(p => (
                <tr key={p.proposal_id}>
                  <td>
                    <strong>{personName(p)}</strong>
                    <div style={{ fontSize: '0.78rem', color: '#616e80' }}>{p.email}</div>
                  </td>
                  <td>{p.title}</td>
                  <td style={{ fontSize: '0.82rem', color: '#616e80' }}>
                    {PROPOSAL_TYPES[p.proposal_type] || p.proposal_type}
                  </td>
                  <td style={{ color: '#616e80' }}>
                    {p.submitted_at ? dateText(p.submitted_at) : '—'}
                  </td>
                  <td>
                    <span className={`badge ${statusBadge(p.status)}`}>
                      {statusLabel(p.status)}
                    </span>
                  </td>
                </tr>
              ))}
            {pending === 0 && (
              <tr><td colSpan={5}>
                <div className="empty-state"><p>No proposals are waiting for validation.</p></div>
              </td></tr>
            )}
          </tbody>
        </table>
      </div>
      <ProposalStats proposals={proposals} groupBy="college" externalFrom="/external" />
    </>
  );
};

/* ─────────── All Submissions ─────────── */
const Submissions = ({ proposals, onRefresh }) => {
  const [search,  setSearch]  = useState('');
  /* a dashboard card can open this list already filtered (?status=returned) */
  const [filter,  setFilter]  = useState(() => new URLSearchParams(window.location.search).get('status') || 'submitted');
  const [alert,   setAlert]   = useState(null);
  const [returning, setReturning] = useState(null);   // { id, title, name } while the reason box is open
  const [openId, setOpenId] = useState(null);         // the record opened in the read-only window

  const filtered = proposals.filter(p => {
    const matchStatus = filter === 'all' || p.status === filter;
    const matchSearch =
      `${personName(p)} ${p.title}`
        .toLowerCase().includes(search.toLowerCase());
    return matchStatus && matchSearch;
  });
  const pager = usePaged(filtered);   // 10 rows a page, Previous / Next under the table

  /* the reason box calls this; it throws on failure so the box stays open with the message */
  const confirmReturn = async (reason) => {
    await API.patch(`/proposals/${returning.id}/status`, { status: 'returned', reason });
    setReturning(null);
    setAlert({ type: 'success', msg: 'The proposal was returned to the researcher with your reason. When they resubmit, it comes straight back to you.' });
    onRefresh();
  };

  return (
    <>
      <div className="page-header">
        <h1>All Submissions</h1>
        <p>Every research proposal submitted to MSIRC.</p>
      </div>

      <MessageToast message={alert} onClose={() => setAlert(null)} />

      <div className="panel">
        <div className="panel-header">
          <div className="toolbar">
            <input className="search-input"
              placeholder="Search by name or title…"
              value={search} onChange={e => setSearch(e.target.value)} />
            <select className="search-input" aria-label="Filter by status" style={{ minWidth: 160 }}
              value={filter} onChange={e => setFilter(e.target.value)}>
              <option value="all">All Statuses</option>
              {STATUS_ORDER.map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </div>
        </div>

        <table className="data-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Researcher</th>
              <th>Title</th>
              <th>Type</th>
              <th>Status</th>
              <th>Date Submitted</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {pager.rows.map((p, i) => (
              <tr key={p.proposal_id}>
                <td style={{ color: '#646d78' }}>{pager.offset + i + 1}</td>
                <td>
                  <strong>{personName(p)}</strong>
                  <div style={{ fontSize: '0.75rem', color: '#616e80' }}>{p.college || '—'}</div>
                </td>
                <td style={{ maxWidth: 200 }}>{p.title}</td>
                <td style={{ fontSize: '0.8rem', color: '#616e80' }}>
                  {PROPOSAL_TYPES[p.proposal_type] || p.proposal_type}
                </td>
                <td>
                  <span className={`badge ${statusBadge(p.status)}`}>
                    {statusLabel(p.status)}
                  </span>
                </td>
                <td style={{ color: '#616e80' }}>
                  {p.submitted_at ? dateText(p.submitted_at) : '—'}
                </td>
                <td>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {p.status === 'submitted' && (
                      <button className="btn btn-warning btn-sm"
                        onClick={() => setReturning({
                          id: p.proposal_id, title: p.title,
                          name: personName(p),
                        })}>
                        Return to Researcher
                      </button>
                    )}
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setOpenId(p.proposal_id)}>View Details</button>
                  </div>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr><td colSpan={7}>
                <div className="empty-state"><p>Nothing found.</p></div>
              </td></tr>
            )}
          </tbody>
        </table>
        {pager.bar}
      </div>

      {returning && (
        <ReturnReasonModal title={returning.title} researcher={returning.name}
          onConfirm={confirmReturn} onClose={() => setReturning(null)} />
      )}
      <RecordDetails proposalId={openId} onClose={() => setOpenId(null)} />
    </>
  );
};

/* ─────────── Validate Documents ─────────── */
const ValidateDocuments = ({ proposals, onRefresh }) => {
  const [selected,   setSelected]   = useState(null);
  const [checklist,  setChecklist]  = useState({});
  const [remarks,    setRemarks]    = useState('');
  const [alert,      setAlert]      = useState(null);
  const [saving,     setSaving]     = useState(false);
  const [signReady,  setSignReady]  = useState(false);   // signature saved and the box ticked
  const [formCheck,  setFormCheck]  = useState(EMPTY_CHECK);   // the MSIRC Special Assistant's step on an MSIRC form

  const pending = newestFirst(proposals.filter(p => p.status === 'submitted'));   // latest arrival first
  const pager = usePaged(pending);   // 10 rows a page, Previous / Next under the table
  /* opened from a notification: its validation screen when it is waiting, otherwise read-only */
  const [viewId, setViewId] = useState(null);
  const hl = useOpenHighlight(proposals.length > 0 && !selected, {
    open: (id) => { const p = pending.find(x => String(x.proposal_id) === String(id)); if (!p) return false; openValidation(p); return true; },
    fallback: (id) => setViewId(Number(id)),
  });

  const openValidation = (proposal) => {
    setSelected(proposal);
    setFormCheck(EMPTY_CHECK);
    setRemarks('');
    const initial = {};
    REQUIREMENTS.forEach(r => { initial[r] = 'missing'; });
    setChecklist(initial);
    setAlert(null);
  };

  const toggleCheck = (req) => {
    setChecklist(prev => ({
      ...prev,
      [req]: prev[req] === 'complete' ? 'missing' : 'complete',
    }));
  };

  /* an application whose MSIRC form has a MSIRC Special Assistant step uses that checklist
     instead of the general one (Form 005 has none, so it keeps the general one) */
  const hasForm = !!stepOf(selected, 'special_assistant');
  const formProblem = hasForm ? stepProblem(stepOf(selected, 'special_assistant'), formCheck) : '';
  const allComplete = hasForm ? !formProblem : Object.values(checklist).every(v => v === 'complete');

  const handleForward = async () => {
    if (!allComplete) {
      return setAlert({ type: 'error', msg: formProblem || 'Please mark all requirements as complete before forwarding.' });
    }
    if (!signReady) {
      return setAlert({ type: 'error', msg: 'Please tick the box to confirm your signature before forwarding.' });
    }
    setSaving(true);
    try {
      await API.patch(`/proposals/${selected.proposal_id}/status`, {
        status: 'under_review',
        attest: true,
        ...(hasForm ? { form_check: formCheck } : {}),
      });
      if (!hasForm) {
        await API.post(`/proposals/${selected.proposal_id}/checklist`, {
          requirements: checklist,
          remarks,
        });
      }
      setAlert({ type: 'success', msg: 'Documents validated, signed and forwarded to the MSIRC Director.' });
      setSelected(null);
      onRefresh();
    } catch (err) {
      setAlert({ type: 'error', msg: err.response?.data?.message || 'The proposal could not be forwarded. Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  const handleReturn = async () => {
    if (remarks.trim().length < REASON_MIN) {
      return setAlert({
        type: 'error',
        msg: `Write what the researcher must fix in the Remarks box first (at least ${REASON_MIN} characters). They will read it word for word.`,
      });
    }
    setSaving(true);
    try {
      await API.patch(`/proposals/${selected.proposal_id}/status`, {
        status: 'returned',
        reason: remarks.trim(),
      });
      setAlert({ type: 'success', msg: 'The proposal was returned to the researcher with your remarks as the reason. When they resubmit, it comes straight back to you.' });
      setSelected(null);
      onRefresh();
    } catch (err) {
      setAlert({ type: 'error', msg: err.response?.data?.message || 'The proposal could not be returned. Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  const complete  = Object.values(checklist).filter(v => v === 'complete').length;
  const total     = REQUIREMENTS.length;
  const pct       = Math.round((complete / total) * 100);

  return (
    <>
      <div className="page-header">
        <h1>For Validation</h1>
        <p>Check document completeness before forwarding to the MSIRC Director.</p>
      </div>

      {!selected && <OpenNotice state={hl} where="the validation queue" />}
      <RecordDetails proposalId={viewId} onClose={() => setViewId(null)} />

      <MessageToast message={alert} onClose={() => setAlert(null)} />

      {!selected ? (
        <div className="panel">
          <div className="panel-header">
            <h2>Proposals Waiting for Validation</h2>
            <span className="badge badge-blue">{pending.length}</span>
          </div>
          <table className="data-table">
            <thead>
              <tr>
                <th>Researcher</th>
                <th>Title</th>
                <th>Type</th>
                <th>Amount</th>
                <th>Waiting</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {pager.rows.map(p => (
                <tr key={p.proposal_id} data-pid={p.proposal_id}>
                  <td>
                    <strong>{personName(p)}</strong>
                    <div style={{ fontSize: '0.75rem', color: '#616e80' }}>{p.department || '—'}</div>
                  </td>
                  <td>{p.title}<SentBackTag p={p} /></td>
                  <td style={{ fontSize: '0.8rem', color: '#616e80' }}>
                    {PROPOSAL_TYPES[p.proposal_type] || p.proposal_type}
                  </td>
                  <AmountCell p={p} />
                  <WaitCell p={p} />
                  <td>
                    <button className="btn btn-primary btn-sm"
                      onClick={() => openValidation(p)}>
                      Review
                    </button>
                  </td>
                </tr>
              ))}
              {pending.length === 0 && (
                <tr><td colSpan={6}>
                  <div className="empty-state"><p>No proposals are waiting for validation.</p></div>
                </td></tr>
              )}
            </tbody>
          </table>
          {pager.bar}
        </div>
      ) : (
        /* Validation Panel */
        <div>
          <button className="btn btn-outline btn-sm"
            style={{ marginBottom: 16 }}
            onClick={() => setSelected(null)}>
            <FaArrowLeft className="ic" />Back to List
          </button>

          <div className="detail-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 340px', gap: 20, alignItems: 'start' }}>

            {/* Left: the record (same layout as the other offices) */}
            <div className="panel" style={{ minWidth: 0 }}>
              <div className="panel-header">
                <h2>{wordFor(selected).P} Details</h2>
                <span className={`badge ${statusBadge(selected.status)}`}>{statusLabel(selected.status)}</span>
              </div>
              <div className="panel-body">
                <ProposalTracker proposal={selected} />
                <div style={{ marginBottom: 20 }}>
                  <p style={{ fontSize: '0.72rem', color: '#616e80', textTransform: 'uppercase', letterSpacing: '0.5px', margin: '0 0 6px' }}>Title</p>
                  <p style={{ fontWeight: 600, color: '#1a3a5c', margin: 0, fontSize: '1.05rem', lineHeight: 1.5 }}>{selected.title}</p>
                </div>

                <ProposalFiles proposal={selected} />

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px 28px', marginBottom: 20 }}>
                  {[
                    { label: 'Researcher', value: personName(selected) },
                    { label: 'Email',      value: selected.email || '—' },
                    { label: 'College',    value: selected.college || '—' },
                    { label: 'Department', value: selected.department || '—' },
                    { label: 'Type', value: PROPOSAL_TYPES[selected.proposal_type] || selected.proposal_type },
                    { label: 'Date Submitted', value: selected.submitted_at ? dateText(selected.submitted_at) : '—' },
                  ].map(item => (
                    <div key={item.label}>
                      <p style={{ fontSize: '0.72rem', color: '#616e80', textTransform: 'uppercase', letterSpacing: '0.5px', margin: '0 0 3px' }}>{item.label}</p>
                      <p style={{ fontWeight: 600, color: '#1a3a5c', margin: 0, overflowWrap: 'anywhere' }}>{item.value}</p>
                    </div>
                  ))}
                </div>

                <ProposalSignatures proposal={selected} />
              </div>
            </div>

            {/* Right: the checklist, remarks and actions */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
              <div className="panel">
                <div className="panel-header">
                  <h2>Document Checklist</h2>
                  {!hasForm && <span className="badge badge-blue">{complete}/{total} complete</span>}
                </div>
                <div className="panel-body">
                {hasForm ? (
                  <FormChecklist proposal={selected} role="special_assistant" value={formCheck} disabled={saving}
                    onChange={(v) => { setFormCheck(v); setAlert(null); }} />
                ) : (
                  <>
                {/* Progress bar */}
                <div style={{ marginBottom: 20 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: '0.82rem', color: '#616e80' }}>
                    <span>Completeness</span>
                    <span>{pct}%</span>
                  </div>
                  <div style={{ background: '#e8edf2', borderRadius: 4, height: 8 }}>
                    <div style={{
                      width: `${pct}%`, height: '100%', borderRadius: 4,
                      background: pct === 100 ? '#276749' : '#2e6da4',
                      transition: 'width 0.3s'
                    }} />
                  </div>
                </div>

                {REQUIREMENTS.map(req => (
                  <div key={req}
                    onClick={() => toggleCheck(req)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 12,
                      padding: '12px 14px', borderRadius: 8, cursor: 'pointer',
                      marginBottom: 6, border: '1px solid',
                      borderColor: checklist[req] === 'complete' ? '#9ae6b4' : '#e8edf2',
                      background: checklist[req] === 'complete' ? '#f0fff4' : '#fff',
                      transition: 'all 0.15s',
                    }}>
                    <div style={{
                      width: 22, height: 22, borderRadius: 6, flexShrink: 0,
                      border: `2px solid ${checklist[req] === 'complete' ? '#276749' : '#d1d9e0'}`,
                      background: checklist[req] === 'complete' ? '#276749' : '#fff',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      color: '#fff', fontSize: '0.75rem', fontWeight: 700,
                      transition: 'all 0.15s',
                    }}>
                      {checklist[req] === 'complete' ? <FaCheck /> : ''}
                    </div>
                    <span style={{
                      fontSize: '0.875rem',
                      color: checklist[req] === 'complete' ? '#276749' : '#2d3748',
                      fontWeight: checklist[req] === 'complete' ? 600 : 400,
                    }}>{req}</span>
                  </div>
                ))}
                  </>
                )}

                <div className="form-group" style={{ marginTop: 16 }}>
                  <label htmlFor="sa-remarks">Remarks</label>
                  <textarea id="sa-remarks" rows={3} value={remarks}
                    onChange={e => setRemarks(e.target.value)}
                    placeholder={`Add remarks for this ${wordFor(selected).p}…`}
                    style={{ resize: 'vertical' }} />
                  <span style={{ fontSize: '0.78rem', color: '#796b6d' }}>
                    If you return this {wordFor(selected).p}, these remarks are sent to the researcher as the reason.
                  </span>
                </div>
                </div>
              </div>

              <div className="panel">
                <div className="panel-header"><h2>Actions</h2></div>
                <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <SignConfirm key={selected.proposal_id} onReady={setSignReady} verb="validate and forward" noun={wordFor(selected).p} disabled={saving} />
                  <button
                    className="btn btn-success"
                    onClick={handleForward}
                    disabled={saving || !allComplete || !signReady}
                    style={{ opacity: allComplete && signReady ? 1 : 0.5 }}>
                    {saving ? 'Forwarding…' : <><FaPaperPlane className="ic" />Validate and Forward</>}
                  </button>
                  {(!allComplete || !signReady) && (
                    <p style={{ fontSize: '0.75rem', color: '#616e80', textAlign: 'center', margin: 0 }}>
                      {!allComplete ? (hasForm ? 'Complete the checklist' : 'Check all requirements') : 'Tick the box under your signature'} to enable forwarding.
                    </p>
                  )}
                  <button
                    className="btn btn-danger"
                    onClick={handleReturn}
                    disabled={saving}>
                    <FaRotateLeft className="ic" />Return to Researcher
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

/* ─────────── Forwarded Submissions ─────────── */
const Forwarded = ({ proposals }) => {
  const [openId, setOpenId] = useState(null);         // the record opened in the read-only window
  const forwarded = proposals.filter(p =>
    ['under_review','endorsed','approved','rejected'].includes(p.status)
  );
  const pager = usePaged(forwarded);   // 10 rows a page, Previous / Next under the table

  return (
    <>
      <div className="page-header">
        <h1>Validated</h1>
        <p>Proposals and applications you validated and forwarded to the MSIRC Director.</p>
      </div>

      <div className="panel">
        <table className="data-table">
          <thead>
            <tr>
              <th>Researcher</th>
              <th>Title</th>
              <th>Type</th>
              <th>Current Status</th>
              <th>Date Validated</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {pager.rows.map(p => (
              <tr key={p.proposal_id}>
                <td>
                  <strong>{personName(p)}</strong>
                  <div style={{ fontSize: '0.75rem', color: '#616e80' }}>{p.college || '—'}</div>
                </td>
                <td>{p.title}</td>
                <td style={{ fontSize: '0.8rem', color: '#616e80' }}>
                  {PROPOSAL_TYPES[p.proposal_type] || p.proposal_type}
                </td>
                <td>
                  <span className={`badge ${statusBadge(p.status)}`}>
                    {statusLabel(p.status)}
                  </span>
                </td>
                <DateCell value={actedOn(p, 'special_assistant')} />
                <td><button type="button" className="btn btn-outline btn-sm" onClick={() => setOpenId(p.proposal_id)}>View Details</button></td>
              </tr>
            ))}
            {forwarded.length === 0 && (
              <tr><td colSpan={6}>
                <div className="empty-state"><p>Nothing validated yet.</p></div>
              </td></tr>
            )}
          </tbody>
        </table>
        {pager.bar}
      </div>
      <RecordDetails proposalId={openId} onClose={() => setOpenId(null)} />
    </>
  );
};

/* ─────────── Main MSIRC Special Assistant Dashboard ─────────── */
const SpecialAssistantDashboard = () => {
  const [proposals, setProposals] = useState([]);
  const [loading,   setLoading]   = useState(true);

  const fetchProposals = useCallback(async () => {
    try {
      const res = await API.get('/proposals');
      setProposals(res.data.proposals || []);
    } catch (err) {
      console.error('Failed to fetch proposals:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchProposals(); }, [fetchProposals]);
  useLiveRefresh(fetchProposals);          // reloads by itself when something new happens

  if (loading) return <div className="loading">Loading…</div>;

  return (
    <Layout navItems={NAV_ITEMS} role="MSIRC Special Assistant">
      <Routes>
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard"    element={<Overview proposals={proposals} />} />
        <Route path="submissions"  element={<Submissions proposals={proposals} onRefresh={fetchProposals} />} />
        <Route path="validate"     element={<ValidateDocuments proposals={proposals} onRefresh={fetchProposals} />} />
        <Route path="forwarded"    element={<Forwarded proposals={proposals} />} />
        <Route path="terminal-reports" element={<TerminalReportsPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="external" element={<OfficeExternalPage />} />
        <Route path="repository" element={<RepositoryBrowser endpoint="/repository" />} />
        <Route path="notifications" element={
          <OfficeNotifications queuePath="/special-assistant/validate"
            intro="New and resubmitted proposals waiting for you to validate, and reminders from the MSIRC Administrator." />} />
        <Route path="*" element={<NotFoundPanel base="/special-assistant" />} />
      </Routes>
    </Layout>
  );
};

export default SpecialAssistantDashboard;