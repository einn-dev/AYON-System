import React, { useState, useEffect, useCallback } from 'react';
import { OfficeExternalPage } from './ExternalShared';
import { TerminalReportsPage } from '../../components/TerminalReport';
import { FaFlagCheckered } from '../../utils/icons';
import { Routes, Route, Navigate } from 'react-router-dom';
import { WaitCell, AmountCell, DateCell, newestFirst, SentBackTag } from '../../components/QueueCells';
import { decisionAt } from '../../utils/queue';
import NotFoundPanel from '../../components/NotFoundPanel';
import Layout from '../../components/Layout';
import { useLiveRefresh } from '../../utils/liveRefresh';
import ProposalStats from '../../components/ProposalStats';
import API    from '../../services/authService';
import '../../components/Layout.css';
import OfficeNotifications from '../../components/OfficeNotifications';
import { useOpenHighlight, OpenNotice } from '../../components/OpenHighlight';
import RecordDetails from '../../components/RecordDetails';
import ReturnReasonModal from '../../components/ReturnReasonModal';
import ProposalTracker from '../../components/ProposalTracker';
import { SignConfirm, ProposalSignatures } from '../../components/Signature';
import { ProposalFiles } from '../../components/ProposalFiles';
import ReportsPage from './ReportsPage';
import RepositoryBrowser from '../../components/RepositoryBrowser';
import { FaArrowLeft, FaBell, FaBoxArchive, FaChartColumn, FaCircleCheck, FaCircleXmark, FaClipboardList, FaGlobe, FaPaperPlane, FaRotateLeft, FaTableCellsLarge, FaXmark } from '../../utils/icons';
import { statusLabel, statusBadge, TYPE_LABEL, wordFor } from '../../utils/terms';
import { personName } from '../../utils/names';
import { FormChecklist, EMPTY_CHECK } from '../../components/GrantForms';
import { formOf, stepOf, stepProblem } from '../../utils/grantForms';
import StatCard from '../../components/StatCard';
import WelcomeBanner from '../../components/WelcomeBanner';
import MessageToast from '../../components/MessageToast';
import { dateText } from '../../utils/dates';
import { usePaged } from '../../components/Pager';


const PROPOSAL_TYPES = TYPE_LABEL;

const NAV_ITEMS = [
  { path: '/director/dashboard',     label: 'Dashboard',          icon: <FaTableCellsLarge /> },
  { path: '/director/for-review',    label: 'For Review',         icon: <FaClipboardList />, section: 'Review' },
  { path: '/director/endorsed',      label: 'Endorsed to VCRED', icon: <FaPaperPlane />, section: 'Review' },
  { path: '/director/approved',      label: 'Approved', icon: <FaCircleCheck />, section: 'Review' },
  { path: '/director/rejected',      label: 'Rejected', icon: <FaCircleXmark />, section: 'Review' },
  { path: '/director/terminal-reports', label: 'Terminal Reports', icon: <FaFlagCheckered />, section: 'Review' },
  { path: '/director/external',   label: 'External Research', icon: <FaGlobe />, section: 'Library' },
  { path: '/director/repository',    label: 'Research Repository', icon: <FaBoxArchive />, section: 'Library' },
  { path: '/director/reports',       label: 'Reports',            icon: <FaChartColumn />, section: 'Monitoring' },
  { path: '/director/notifications', label: 'Notifications',      icon: <FaBell />, section: 'Account' },
];

/* ─────────── Overview ─────────── */
const Overview = ({ proposals }) => {
  const forReview = proposals.filter(p => p.status === 'under_review').length;
  const approved  = proposals.filter(p => p.status === 'approved').length;
  const rejected  = proposals.filter(p => p.status === 'rejected').length;
  const endorsed  = proposals.filter(p => p.status === 'endorsed').length;

  return (
    <>
      <WelcomeBanner text="Review validated proposals and applications, then endorse them to VCRED, return or reject them." />

      <div className="stats-grid">
        <StatCard color="amber" label="For Review" value={forReview} to="/director/for-review" />
        <StatCard color="green" label="Approved" value={approved} to="/director/approved" />
        <StatCard color="red" label="Rejected" value={rejected} to="/director/rejected" />
        <StatCard color="blue" label="Endorsed to VCRED" value={endorsed} to="/director/endorsed" />
      </div>

      {/* Proposals needing action */}
      <div className="panel">
        <div className="panel-header">
          <h2>Proposals Awaiting Your Decision</h2>
          <span className="badge badge-amber">{forReview} pending</span>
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
              .filter(p => p.status === 'under_review')
              .slice(0, 6)
              .map(p => (
                <tr key={p.proposal_id}>
                  <td>
                    <strong>{personName(p)}</strong>
                    <div style={{ fontSize: '0.78rem', color: '#616e80' }}>{p.college || '—'}</div>
                  </td>
                  <td style={{ maxWidth: 220 }}>{p.title}</td>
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
            {forReview === 0 && (
              <tr><td colSpan={5}>
                <div className="empty-state"><p>No proposals are waiting for your review.</p></div>
              </td></tr>
            )}
          </tbody>
        </table>
      </div>

      <ProposalStats proposals={proposals} groupBy="college" externalFrom="/external" />
    </>
  );
};

/* ─────────── Review Panel (shared for review/approved/rejected/endorsed) ─────────── */
const ProposalTable = ({ proposals, statusFilter, onRefresh }) => {
  const [selected, setSelected] = useState(null);
  const [remarks,  setRemarks]  = useState('');
  const [alert,    setAlert]    = useState(null);
  const [saving,   setSaving]   = useState(false);
  const [returning, setReturning] = useState(null);   // the proposal being returned to the MSIRC Special Assistant
  const [signReady, setSignReady] = useState(false);  // signature saved and the box ticked
  const [formCheck, setFormCheck] = useState(EMPTY_CHECK);   // the MSIRC Director's step on an MSIRC form
  const inQueue  = statusFilter === 'under_review';            // waiting for the Director
  const filtered = inQueue ? newestFirst(proposals.filter(p => p.status === statusFilter))
    : proposals.filter(p => p.status === statusFilter);
  const dateHead = { approved: 'Date Approved', rejected: 'Date Rejected', endorsed: 'Date Endorsed' }[statusFilter] || 'Date';
  const pager = usePaged(filtered);   // 10 rows a page, Previous / Next under the table
  /* opened from a notification: its review screen when it waits for you, otherwise read-only */
  const [viewId, setViewId] = useState(null);
  const hl = useOpenHighlight(proposals.length > 0, {
    open: (id) => {
      const p = filtered.find(x => String(x.proposal_id) === String(id) && x.status === 'under_review');
      if (!p) return false;
      setSelected(p); setFormCheck(EMPTY_CHECK); setRemarks(''); setAlert(null);
      return true;
    },
    fallback: (id) => setViewId(Number(id)),
  });

  /* send it back one level down (MSIRC Special Assistant) */
  const handleReturn = async (reason) => {
    const w = wordFor(returning);
    await API.patch(`/proposals/${returning.proposal_id}/status`, { status: 'returned', reason });
    try {
      await API.post(`/proposals/${returning.proposal_id}/review`, { decision: 'return', remarks: reason });
    } catch { /* the return itself went through; the review record is extra */ }
    setReturning(null);
    setSelected(null);
    setRemarks('');
    setAlert({ type: 'success', msg: `${w.P} returned to the MSIRC Special Assistant. They can validate it again or return it to the researcher.` });
    onRefresh();
  };

  const handleDecision = async (proposalId, decision) => {
    if (decision === 'rejected' && remarks.trim().length < 10) {
      return setAlert({ type: 'error', msg: 'Please write why it is rejected (at least 10 characters). The researcher will see it.' });
    }
    const signs = decision === 'approved' || decision === 'endorsed';   // rejecting never signs
    if (signs) {
      const problem = stepProblem(stepOf(selected, 'msric_director'), formCheck);
      if (problem) return setAlert({ type: 'error', msg: problem });
    }
    if (signs && !signReady) {
      return setAlert({ type: 'error', msg: 'Please tick the box to confirm your signature first.' });
    }
    setSaving(true);
    try {
      await API.patch(`/proposals/${proposalId}/status`, signs ? { status: decision, attest: true, ...(formOf(selected) ? { form_check: formCheck } : {}) }
        : { status: decision, ...(decision === 'rejected' ? { reason: remarks.trim() } : {}) });

      if (decision === 'approved' || decision === 'endorsed') {
        /* the review record only knows approve / reject / return: endorsing to VCRED is an approval */
        await API.post(`/proposals/${proposalId}/review`, {
          decision: 'approve',
          remarks: remarks || (decision === 'endorsed'
            ? 'Approved and endorsed to VCRED by the MSIRC Director.'
            : `${wordFor(selected).P} approved by the MSIRC Director.`),
        });
      } else if (decision === 'rejected') {
        await API.post(`/proposals/${proposalId}/review`, {
          decision: 'reject',
          remarks,
        });
      }

      const W = wordFor(selected).P;
      setAlert({ type: 'success', msg: { endorsed: `${W} signed and endorsed to VCRED.`, approved: `${W} signed and approved.`, rejected: `${W} rejected.` }[decision] || 'Decision saved.' });
      setSelected(null);
      setRemarks('');
      onRefresh();
    } catch (err) {
      setAlert({ type: 'error', msg: err.response?.data?.message || 'The decision could not be saved. Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  const pageTitle = {
    under_review: 'For Review',
    approved:     'Approved',
    rejected:     'Rejected',
    endorsed:     'Endorsed to VCRED',
  }[statusFilter] || 'Proposals';

  return (
    <>
      <OpenNotice state={hl} where="your review queue" />
      <RecordDetails proposalId={viewId} onClose={() => setViewId(null)} />
      <div className="page-header">
        <h1>{pageTitle}</h1>
        <p>
          {statusFilter === 'under_review'
            ? 'Review validated proposals and applications forwarded by the MSIRC Special Assistant.'
            : `All proposals with the status "${statusLabel(statusFilter)}".`}
        </p>
      </div>

      <MessageToast message={alert} onClose={() => setAlert(null)} />

      {!selected ? (
        <div className="panel">
          <div className="panel-header">
            <h2>{pageTitle}</h2>
            <span className="badge badge-amber">{filtered.length}</span>
          </div>
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Researcher</th>
                <th>Title</th>
                <th>Type</th>
                <th>Amount</th>
                <th>{inQueue ? 'Waiting' : dateHead}</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {pager.rows.map((p, i) => (
                <tr key={p.proposal_id} data-pid={p.proposal_id}>
                  <td style={{ color: '#646d78' }}>{pager.offset + i + 1}</td>
                  <td>
                    <strong>{personName(p)}</strong>
                    <div style={{ fontSize: '0.75rem', color: '#616e80' }}>{p.college || '—'}</div>
                  </td>
                  <td style={{ maxWidth: 200 }}>{p.title}<SentBackTag p={p} /></td>
                  <td style={{ fontSize: '0.8rem', color: '#616e80' }}>
                    {PROPOSAL_TYPES[p.proposal_type] || p.proposal_type}
                  </td>
                  <AmountCell p={p} />
                  {inQueue ? <WaitCell p={p} /> : <DateCell value={decisionAt(p)} />}
                  <td>
                    <button className="btn btn-primary btn-sm"
                      onClick={() => { setSelected(p); setFormCheck(EMPTY_CHECK); setRemarks(''); setAlert(null); }}>
                      {statusFilter === 'under_review' ? 'Review' : 'View Details'}
                    </button>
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
      ) : (
        /* ── Detail / Decision Panel ── */
        <div>
          <button className="btn btn-outline btn-sm"
            style={{ marginBottom: 16 }}
            onClick={() => { setSelected(null); setAlert(null); }}>
            <FaArrowLeft className="ic" />Back to List
          </button>

          <div className="detail-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 320px', gap: 20, alignItems: 'start' }}>

            {/* Left — Proposal Details */}
            <div className="panel">
              <div className="panel-header">
                <h2>{wordFor(selected).P} Details</h2>
                <span className={`badge ${statusBadge(selected.status)}`}>
                  {statusLabel(selected.status)}
                </span>
              </div>
              <div className="panel-body">
                <ProposalTracker proposal={selected} />
                <div style={{ marginBottom: 20 }}>
                  <p style={{ fontSize: '0.72rem', color: '#616e80',
                    textTransform: 'uppercase', letterSpacing: '0.5px', margin: '0 0 6px' }}>
                    Title
                  </p>
                  <p style={{ fontWeight: 700, color: '#1a3a5c',
                    fontSize: '1rem', lineHeight: 1.5, margin: 0 }}>
                    {selected.title}
                  </p>
                </div>

                {selected.description && (
                  <div style={{ marginBottom: 20 }}>
                    <p style={{ fontSize: '0.72rem', color: '#616e80',
                      textTransform: 'uppercase', letterSpacing: '0.5px', margin: '0 0 6px' }}>
                      Abstract
                    </p>
                    <p style={{ color: '#2d3748', lineHeight: 1.7,
                      margin: 0, fontSize: '0.9rem',
                      background: '#f8fafc', padding: 14,
                      borderRadius: 8, border: '1px solid #e8edf2' }}>
                      {selected.description}
                    </p>
                  </div>
                )}

                <ProposalFiles proposal={selected} />

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px 28px', marginBottom: 20 }}>
                  {[
                    { label: 'Researcher',   value: personName(selected) },
                    { label: 'Email',        value: selected.email },
                    { label: 'College',      value: selected.college || '—' },
                    { label: 'Department',   value: selected.department || '—' },
                    { label: 'Type',value: PROPOSAL_TYPES[selected.proposal_type] || selected.proposal_type },
                    { label: 'Date Submitted',value: selected.submitted_at ? dateText(selected.submitted_at) : '—' },
                  ].map(item => (
                    <div key={item.label}>
                      <p style={{ fontSize: '0.72rem', color: '#616e80',
                        textTransform: 'uppercase', letterSpacing: '0.5px', margin: '0 0 3px' }}>
                        {item.label}
                      </p>
                      <p style={{ fontWeight: 600, color: '#1a3a5c', margin: 0, fontSize: '0.875rem' }}>
                        {item.value}
                      </p>
                    </div>
                  ))}
                </div>

                <ProposalSignatures proposal={selected} />
              </div>
            </div>

            {/* Right — Decision Panel */}
            {statusFilter === 'under_review' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div className="panel">
                  <div className="panel-header"><h2>MSIRC Director's Decision</h2></div>
                  <div className="panel-body">
                    <FormChecklist proposal={selected} role="msric_director" value={formCheck} disabled={saving}
                      onChange={(v) => { setFormCheck(v); setAlert(null); }} />
                    <div className="form-group">
                      <label htmlFor="dir-remarks-reason-for-rejecting">Remarks / Reason for Rejecting</label>
                      <textarea id="dir-remarks-reason-for-rejecting" rows={5} value={remarks} maxLength={500}
                        onChange={e => setRemarks(e.target.value)}
                        placeholder={`Add your remarks about this ${wordFor(selected).p}. To reject, tell the researcher why.`}
                        style={{ resize: 'vertical' }} />
                      <p className="field-hint" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: '#616e80', margin: '4px 0 0' }}>
                        <span>Required to reject, at least 10 characters. If you reject, the researcher sees this as the reason.</span>
                        <span>{remarks.trim().length}/500</span>
                      </p>
                    </div>

                    <SignConfirm key={selected.proposal_id} onReady={setSignReady} verb="endorse" noun={wordFor(selected).p} disabled={saving} />

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
                      {/* Approve + Endorse to VCRED (signs) */}
                      <button className="btn btn-success"
                        disabled={saving || !signReady}
                        onClick={() => handleDecision(selected.proposal_id, 'endorsed')}>
                        {saving ? 'Processing…' : <><FaPaperPlane className="ic" />Endorse to VCRED</>}
                      </button>

                      {/* Return one level down, to the MSIRC Special Assistant (a reason is required) */}
                      <button className="btn btn-warning"
                        disabled={saving}
                        onClick={() => setReturning(selected)}>
                        <FaRotateLeft className="ic" />Return to Special Assistant
                      </button>

                      {/* Reject */}
                      <button className="btn btn-danger"
                        disabled={saving}
                        onClick={() => handleDecision(selected.proposal_id, 'rejected')}>
                        {saving ? 'Processing…' : <><FaXmark className="ic" />Reject</>}
                      </button>
                    </div>

                    <div style={{ marginTop: 12, padding: 12,
                      background: '#fffbeb', borderRadius: 8,
                      border: '1px solid #fcd34d', fontSize: '0.8rem', color: '#92400e' }}>
                      <strong>Note:</strong> "Endorse to VCRED" forwards the {wordFor(selected).p} to VCRED
                      for final approval and places your signature on it. Only VCRED gives the final approval.
                      "Return to Special Assistant" sends it back one level down, to the MSIRC Special
                      Assistant, who checks it again or returns it to the researcher. Returning or rejecting does not sign.
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* View-only right panel for non-review statuses */}
            {statusFilter !== 'under_review' && (
              <div className="panel">
                <div className="panel-header"><h2>Decision</h2></div>
                <div className="panel-body">
                  <div style={{ marginBottom: 12 }}>
                    <p style={{ fontSize: '0.72rem', color: '#616e80',
                      textTransform: 'uppercase', letterSpacing: '0.5px', margin: '0 0 4px' }}>
                      Status
                    </p>
                    <span className={`badge ${statusBadge(selected.status)}`}
                      style={{ fontSize: '0.9rem', padding: '6px 14px' }}>
                      {statusLabel(selected.status)}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {returning && (
        <ReturnReasonModal
          title={returning.title}
          researcher={personName(returning)}
          to="special_assistant"
          onConfirm={handleReturn}
          onClose={() => setReturning(null)} />
      )}
    </>
  );
};

/* ─────────── Main MSIRC Director Dashboard ─────────── */
const DirectorDashboard = () => {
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
    <Layout navItems={NAV_ITEMS} role="MSIRC Director">
      <Routes>
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard"
          element={<Overview proposals={proposals} />} />
        <Route path="for-review"
          element={<ProposalTable proposals={proposals} statusFilter="under_review" onRefresh={fetchProposals} />} />
        <Route path="approved"
          element={<ProposalTable proposals={proposals} statusFilter="approved" onRefresh={fetchProposals} />} />
        <Route path="rejected"
          element={<ProposalTable proposals={proposals} statusFilter="rejected" onRefresh={fetchProposals} />} />
        <Route path="endorsed"
          element={<ProposalTable proposals={proposals} statusFilter="endorsed" onRefresh={fetchProposals} />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="terminal-reports" element={<TerminalReportsPage />} />
        <Route path="external" element={<OfficeExternalPage />} />
        <Route path="repository" element={<RepositoryBrowser endpoint="/repository" />} />
        <Route path="notifications"
          element={<OfficeNotifications queuePath="/director/for-review"
            intro="Proposals the MSIRC Special Assistant forwarded to you, and reminders from the MSIRC Administrator." />} />
        <Route path="*" element={<NotFoundPanel base="/director" />} />
      </Routes>
    </Layout>
  );
};

export default DirectorDashboard;