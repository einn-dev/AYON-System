import React, { useState, useEffect, useCallback } from 'react';
import { useLiveRefresh } from '../../utils/liveRefresh';
import API from '../../services/authService';
import '../../components/Layout.css';
import { useNavigate } from 'react-router-dom';
import { FaBell, FaCircleCheck, FaCircleXmark, FaClipboardList, FaPaperPlane, FaSignature, FaChevronRight } from '../../utils/icons';
import { useAuth } from '../../context/AuthContext';
import { notifTarget, timeAgo, fullTime } from '../../utils/notifLinks';

const TYPE_ICONS = {
  submission:  <FaPaperPlane />,
  review:      <FaClipboardList />,
  endorsement: <FaSignature />,
  approval:    <FaCircleCheck />,
  rejection:   <FaCircleXmark />,
  general:     <FaBell />,
};

/* The Notifications page of the researcher and the college roles.
   Clicking a notification marks it read and opens the proposal or application it is about. */
const NotificationsPage = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [notifs,  setNotifs]  = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter,  setFilter]  = useState('all');

  const load = useCallback(() => {
    API.get('/notifications')
      .then(res => setNotifs(res.data.notifications || []))
      .catch(() => setNotifs([]))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => { load(); }, [load]);
  useLiveRefresh(load);                    // new notifications appear while the page is open

  const markRead = async (id) => {
    try {
      await API.patch(`/notifications/${id}/read`);
      setNotifs(prev => prev.map(n =>
        n.notif_id === id ? { ...n, is_read: true } : n
      ));
    } catch {}
  };

  const markAllRead = async () => {
    const unread = notifs.filter(n => !n.is_read);
    for (const n of unread) {
      try { await API.patch(`/notifications/${n.notif_id}/read`); } catch {}
    }
    setNotifs(prev => prev.map(n => ({ ...n, is_read: true })));
  };

  const unreadCount = notifs.filter(n => !n.is_read).length;
  const filtered = filter === 'all'
    ? notifs
    : filter === 'unread'
      ? notifs.filter(n => !n.is_read)
      : notifs.filter(n => n.notif_type === filter);

  return (
    <>
      <div className="page-header">
        <h1>Notifications</h1>
        <p>Updates on proposals, applications, endorsements and approvals. Click one to open it.</p>
      </div>

      <div className="panel">
        <div className="panel-header">
          <div className="toolbar">
            <select className="search-input" aria-label="Filter notifications" style={{ minWidth: 160 }}
              value={filter} onChange={e => setFilter(e.target.value)}>
              <option value="all">All Notifications</option>
              <option value="unread">Unread Only</option>
              <option value="submission">Submissions</option>
              <option value="review">Reviews</option>
              <option value="endorsement">Endorsements</option>
              <option value="approval">Approvals</option>
              <option value="rejection">Rejections</option>
            </select>
            {unreadCount > 0 && (
              <span className="badge badge-blue">{unreadCount} unread</span>
            )}
          </div>
          {unreadCount > 0 && (
            <button className="btn btn-outline btn-sm" onClick={markAllRead}>
              Mark All as Read
            </button>
          )}
        </div>

        {loading ? (
          <div className="empty-state loading-state" role="status"><p>Loading notifications…</p></div>
        ) : filtered.length === 0 ? (
          <div className="empty-state">
            <p style={{ fontSize: '2rem', margin: '0 auto' }}><FaBell /></p>
            <p>No notifications {filter !== 'all' ? 'matching this filter' : 'yet'}.</p>
          </div>
        ) : (
          filtered.map(n => {
            const target = notifTarget(n, user?.role);
            const openIt = async () => {
              if (!n.is_read) await markRead(n.notif_id);
              if (target) navigate(target);
            };
            return (
            <div key={n.notif_id} role="button" tabIndex={0}
              onClick={openIt}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openIt(); } }}
              aria-label={`${n.title}${target ? ', open it' : ''}`}
              className="notif-row"
              style={{
                padding: '14px 20px',
                borderBottom: '1px solid #f0f4f8',
                background: n.is_read ? '#fff' : '#f0f6ff',
                display: 'flex', alignItems: 'flex-start',
                gap: 14, cursor: target || !n.is_read ? 'pointer' : 'default',
                transition: 'background 0.2s',
              }}>
              <div style={{ fontSize: '1.3rem', flexShrink: 0, lineHeight: 1.2, color: '#8d1b2d', width: 28, textAlign: 'center' }}>
                {TYPE_ICONS[n.notif_type] || <FaBell />}
              </div>
              <div style={{ flex: 1 }}>
                <p style={{ fontWeight: 600, color: '#1a3a5c',
                  margin: '0 0 3px', fontSize: '0.9rem' }}>
                  {n.title}
                </p>
                <p style={{ color: '#616e80', margin: '0 0 4px',
                  fontSize: '0.85rem', lineHeight: 1.5 }}>
                  {n.message}
                </p>
                <p style={{ color: '#646d78', margin: 0, fontSize: '0.75rem' }} title={fullTime(n.date_sent)}>
                  {timeAgo(n.date_sent)}{timeAgo(n.date_sent) !== fullTime(n.date_sent) ? ` · ${fullTime(n.date_sent)}` : ''}
                </p>
              </div>
              {!n.is_read && (
                <span className="badge badge-blue" style={{ flexShrink: 0 }}>New</span>
              )}
              {target && (
                <span style={{ flexShrink: 0, color: '#8d1b2d', fontSize: '0.8rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
                  Open <FaChevronRight aria-hidden="true" />
                </span>
              )}
            </div>
            );
          })
        )}
      </div>
    </>
  );
};

export default NotificationsPage;