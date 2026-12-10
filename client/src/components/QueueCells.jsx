import React from 'react';
import { dateText } from '../utils/dates';
import { waitDays, waitingSince, amountOf, waitText, WAIT_LATE } from '../utils/queue';

/* Table cells shared by the office queues */

/* "5 days" with "since Nov 20, 2026" under it; red from 7 days */
export const WaitCell = ({ p }) => {
  const d = waitDays(p);
  const since = waitingSince(p);
  return (
    <td style={{ whiteSpace: 'nowrap' }}>
      <span className={d !== null && d >= WAIT_LATE ? 'q-late' : 'q-wait'}>{waitText(d)}</span>
      {since && <div className="q-since">since {dateText(since)}</div>}
    </td>
  );
};

const peso = (n) => `₱${Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/* the budget of an Internally Funded Research, or the amount set on an application; "—" otherwise */
export const AmountCell = ({ p }) => {
  const a = amountOf(p);
  return <td style={{ whiteSpace: 'nowrap' }}>{a === null ? <span className="q-none">—</span> : peso(a)}</td>;
};

/* a date cell ("—" when unknown) */
export const DateCell = ({ value }) => (
  <td style={{ color: '#616e80', whiteSpace: 'nowrap' }}>{value ? dateText(value) : '—'}</td>
);

/* newest first, so the latest arrival at this office is on top; anything an office returned
   to this queue (one level down) still comes before the rest */
export const newestFirst = (list) => [...list].sort((a, b) =>
  (b.sent_back ? 1 : 0) - (a.sent_back ? 1 : 0)
  || (waitingSince(b)?.getTime() || 0) - (waitingSince(a)?.getTime() || 0));
/* "Returned by the MSIRC Director": an office returned it one level down to this queue */
export const SentBackTag = ({ p }) => (p?.sent_back ? (
  <div className="q-sentback" title={p.sent_back.reason || ''}>
    Returned by the {{ msric_director: 'MSIRC Director', ovcred: 'VCRED' }[p.sent_back.by_role] || 'office'}
  </div>
) : null);