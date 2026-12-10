import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { FileButtons } from './ProposalFiles';
import { FaArrowUpRightFromSquare, FaCheck, FaDownload } from '../utils/icons';

/* "Do you want to submit?" — asked after the form passes its checks and before it is sent.
   The researcher can open each attached document from here:
     a file chosen from the computer  PDF opens in a new tab; a Word file downloads (a browser
                                      cannot show Word files before they are uploaded)
     a file saved in the draft        AYON's usual View / Download
   items: [{ label, value }]   docs: [{ label, file, existing }]
   onConfirm() sends it; onClose() goes back to the form unchanged */
const isWord = (name) => /\.docx?$/i.test(String(name || ''));

const LocalFile = ({ file, label }) => {
  const open = (download) => {
    const url = URL.createObjectURL(file);
    if (download) {
      const a = document.createElement('a');
      a.href = url; a.download = file.name; a.rel = 'noreferrer';
      document.body.appendChild(a); a.click(); a.remove();
    } else {
      const tab = window.open(url, '_blank');
      if (tab) tab.opener = null;
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);   // free it once the tab has loaded it
  };
  return isWord(file.name)
    ? <button type="button" className="btn btn-outline btn-sm" onClick={() => open(true)}
        aria-label={`Download ${label}`} title="Word files open in Word before they are uploaded">
        <FaDownload className="ic" />Download
      </button>
    : <button type="button" className="btn btn-outline btn-sm" onClick={() => open(false)} aria-label={`View ${label} in a new tab`}>
        View <FaArrowUpRightFromSquare className="ic-r" />
      </button>;
};

const SubmitConfirm = ({ noun = 'submission', items = [], docs = [], signNote = '', busy = false, onConfirm, onClose }) => {
  const noRef = useRef(null);
  const latest = useRef({ onClose, busy });
  latest.current = { onClose, busy };

  /* once, when it opens: Esc closes it, the page behind stops scrolling, focus on "No, Go Back" */
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !latest.current.busy) latest.current.onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    noRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, []);

  const wordHere = docs.some(d => d.file && isWord(d.file.name));
  const row = { display: 'flex', gap: 10, marginBottom: 6, flexWrap: 'wrap' };
  const head = { fontSize: '0.78rem', color: '#796b6d', minWidth: 90 };
  const val = { fontSize: '0.85rem', color: '#2d3748', fontWeight: 500, overflowWrap: 'anywhere', minWidth: 0, flex: 1 };

  return createPortal(
    <div className="modal-overlay"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="modal" style={{ maxWidth: 520 }} role="dialog" aria-modal="true" aria-labelledby="sc-title">
        <h3 id="sc-title" style={{ marginBottom: 4 }}>Do you want to submit?</h3>
        <p style={{ margin: '0 0 14px', color: '#796b6d', fontSize: '0.86rem' }}>
          Please check your {noun} before sending it.
        </p>

        <div style={{ border: '1px solid #eee5e6', background: '#faf7f7', borderRadius: 10, padding: '12px 14px' }}>
          {items.map(it => (
            <div key={it.label} style={row}>
              <span style={head}>{it.label}</span>
              <span style={val}>{it.value}</span>
            </div>
          ))}
          <div style={{ ...row, marginBottom: 0 }}>
            <span style={head}>Documents</span>
            <div style={{ ...val, fontWeight: 400 }}>
              {docs.length ? `${docs.length} attached` : 'No documents attached'}
              {docs.length > 0 && (
                <ul style={{ listStyle: 'none', margin: '6px 0 0', padding: 0, display: 'grid', gap: 6 }}>
                  {docs.map(d => {
                    const name = d.file ? d.file.name : (d.existing?.file_name || String(d.existing?.file_path || '').split('/').pop());
                    return (
                      <li key={d.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap',
                        background: '#fff', border: '1px solid #eee5e6', borderRadius: 8, padding: '7px 9px' }}>
                        <span style={{ minWidth: 0, flex: 1 }}>
                          <b style={{ display: 'block', fontWeight: 500 }}>
                            {d.label}
                            {!d.file && <span style={{ fontSize: '0.66rem', color: '#276749', background: '#e8f3ec', borderRadius: 5, padding: '1px 5px', marginLeft: 5, fontWeight: 600 }}>saved in draft</span>}
                          </b>
                          <small style={{ color: '#796b6d', fontSize: '0.72rem', overflowWrap: 'anywhere' }}>{name}</small>
                        </span>
                        {d.file
                          ? <LocalFile file={d.file} label={d.label} />
                          : <FileButtons path={d.existing?.file_path} name={d.existing?.file_name} label={d.label} />}
                      </li>
                    );
                  })}
                </ul>
              )}
              {wordHere && (
                <p style={{ fontSize: '0.72rem', color: '#796b6d', margin: '6px 0 0' }}>
                  Word files can't be shown in the browser before they are uploaded, so they open in Word instead.
                </p>
              )}
            </div>
          </div>
          {signNote && (
            <div style={{ ...row, marginTop: 6, marginBottom: 0 }}>
              <span style={head}>Signature</span>
              <span style={val}>{signNote}</span>
            </div>
          )}
        </div>

        <p style={{ margin: '12px 0 0', fontSize: '0.8rem', color: '#975a16', background: '#fffaf0',
          border: '1px solid #f0d49b', borderRadius: 9, padding: '9px 11px' }}>
          Once submitted, it goes to the offices for review. You can no longer edit it unless it is returned to you.
        </p>

        <style>{'@media (max-width: 560px) { .sc-actions .btn { flex: 1 1 100%; justify-content: center; } }'}</style>
        <div className="sc-actions" style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap-reverse', marginTop: 18 }}>
          <button ref={noRef} type="button" className="btn btn-outline" onClick={onClose} disabled={busy}>No, Go Back</button>
          <button type="button" className="btn btn-success" onClick={onConfirm} disabled={busy}>
            {busy ? 'Submitting…' : <><FaCheck className="ic" />Yes, Submit</>}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default SubmitConfirm;