import React, { useState, useEffect, useCallback } from 'react';
import API from '../../services/authService';
import '../../components/Layout.css';
import './AdminModule.css';
import { errText, fmtWhen, Pager } from './adminShared';
import MessageToast from '../../components/MessageToast';

const PAGE_SIZE = 10;

const TYPE_LABELS = {
  verification:   'Verification',
  password_reset: 'Password Reset',
  notification:   'Notification',
  approval:       'Final Approval',
  rejection:      'Not Approved',
};

const EmailLogPage = () => {
  const [logs,    setLogs]    = useState([]);
  const [total,   setTotal]   = useState(0);
  const [stats,   setStats]   = useState({ sent_7d: 0, failed_7d: 0 });
  const [page,    setPage]    = useState(1);
  const [loading, setLoading] = useState(true);
  const [alert,   setAlert]   = useState(null);     // result of an action: a pop-up
  const [loadErr, setLoadErr] = useState('');       // the list did not load: stays on the page
  const [sending, setSending] = useState(null);     // email_id being resent

  const [search,     setSearch]     = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [status,     setStatus]     = useState('');
  const [type,       setType]       = useState('');

  useEffect(() => {
    const t = setTimeout(() => { setSearchTerm(search.trim()); setPage(1); }, 350);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page, page_size: PAGE_SIZE };
      if (status)     params.status = status;
      if (type)       params.type   = type;
      if (searchTerm) params.q      = searchTerm;

      const res = await API.get('/admin/email-logs', { params });
      setLoadErr('');
      setLogs(res.data.logs || []);
      setTotal(res.data.total || 0);
      if (res.data.stats) setStats(res.data.stats);
    } catch (err) {
      setLoadErr(errText(err, 'Could not load the email log.'));
    } finally {
      setLoading(false);
    }
  }, [page, status, type, searchTerm]);

  useEffect(() => { load(); }, [load]);

  const resend = async (log) => {
    setSending(log.email_id);
    setAlert(null);
    try {
      await API.post(`/admin/email-logs/${log.email_id}/resend`);
      setAlert({ type: 'success', msg: `Email sent again to ${log.recipient_email}.` });
    } catch (err) {
      setAlert({ type: 'error', msg: errText(err, 'The email could not be sent again.') });
    } finally {
      setSending(null);
      load();      // shows the new entry (sent, or failed with its error)
    }
  };

  const filtersOn = !!(status || type || searchTerm);

  return (
    <>
      <div className="page-header">
        <h1>Email Log</h1>
        <p>Every email the system tried to send, and whether the mail provider accepted it.</p>
      </div>

      <MessageToast message={alert} onClose={() => setAlert(null)} />
      {loadErr && (
        <div className="alert alert-error" role="alert" style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span style={{ flex: 1 }}>{loadErr}</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={load} disabled={loading}>Try Again</button>
        </div>
      )}

      <div className="stats-grid">
        <div className="stat-card green">
          <span className="stat-label">Sent (7 Days)</span>
          <span className="stat-value">{stats.sent_7d}</span>
        </div>
        <div className="stat-card red">
          <span className="stat-label">Failed (7 Days)</span>
          <span className="stat-value">{stats.failed_7d}</span>
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <div className="toolbar">
            <input className="search-input" placeholder="Search recipient or subject…"
              value={search} onChange={e => setSearch(e.target.value)} />
            <select className="search-input" aria-label="Filter by status" style={{ minWidth: 150 }}
              value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
              <option value="">All Statuses</option>
              <option value="sent">Sent</option>
              <option value="failed">Failed</option>
            </select>
            <select className="search-input" aria-label="Filter by type" style={{ minWidth: 150 }}
              value={type} onChange={e => { setType(e.target.value); setPage(1); }}>
              <option value="">All Types</option>
              <option value="verification">Verification</option>
              <option value="password_reset">Password Reset</option>
              <option value="notification">Notification</option>
              <option value="approval">Final Approval</option>
              <option value="rejection">Not Approved</option>
            </select>
            {filtersOn && (
              <button className="btn btn-outline btn-sm" onClick={() => {
                setSearch(''); setSearchTerm(''); setStatus(''); setType(''); setPage(1);
              }}>Clear Filters</button>
            )}
          </div>
          <button className="btn btn-outline btn-sm" onClick={load} disabled={loading}>Refresh</button>
        </div>

        <div className="am-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>When</th>
                <th>To</th>
                <th>Type</th>
                <th>Status</th>
                <th>Error</th>
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {logs.map(l => (
                <tr key={l.email_id}>
                  <td className="am-muted" style={{ whiteSpace: 'nowrap' }}>
                    {fmtWhen(l.created_at || l.sent_at)}
                  </td>
                  <td>
                    {l.recipient_email}
                    {l.subject && <span className="am-sub">{l.subject}</span>}
                  </td>
                  <td>{TYPE_LABELS[l.email_type] || l.email_type || 'Notification'}</td>
                  <td>
                    <span className={`badge ${l.status === 'sent' ? 'badge-green' : l.status === 'failed' ? 'badge-red' : 'badge-amber'}`}>
                      {l.status === 'sent' ? 'Sent' : l.status === 'failed' ? 'Failed' : 'Pending'}
                    </span>
                  </td>
                  <td className="am-muted" style={{ maxWidth: 260 }}>{l.error_message || '—'}</td>
                  <td>
                    {l.status === 'failed' && String(l.error_message || '').startsWith('Sent again on') && (
                      <span className="am-muted">Sent again</span>
                    )}
                    {l.status === 'failed' && !String(l.error_message || '').startsWith('Sent again on') && (
                      <button className="btn btn-primary btn-sm"
                        disabled={sending === l.email_id} onClick={() => resend(l)}>
                        {sending === l.email_id ? 'Sending…' : 'Resend'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!loading && logs.length === 0 && (
                <tr><td colSpan={6}>
                  <div className="empty-state">
                    <p>{filtersOn ? 'No emails match these filters.' : 'No emails have been sent yet.'}</p>
                  </div>
                </td></tr>
              )}
              {loading && logs.length === 0 && (
                <tr><td colSpan={6}><div className="empty-state loading-state" role="status"><p>Loading…</p></div></td></tr>
              )}
            </tbody>
          </table>
        </div>

        <Pager page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />

        <div className="am-legend">
          "Sent" means the mail provider accepted the email. It can't confirm the inbox, so ask the
          person to check their spam folder too.
        </div>
      </div>
    </>
  );
};

export default EmailLogPage;