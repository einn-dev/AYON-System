import { useEffect } from 'react';

/* ─────────────────────────────────────────────────────────────
   Keyboard behaviour for every pop-up in AYON, in one place.
   Mounted once in App.js. It looks after any element marked
     role="dialog" aria-modal="true"   (or role="alertdialog")
   and does what a keyboard or screen-reader user expects:
     • when a pop-up opens, focus moves into it, so the reader announces its title;
     • Tab and Shift+Tab stay inside the pop-up instead of wandering behind it;
     • Esc presses the pop-up's button marked data-dialog-close
       (only pop-ups that do not already handle Esc themselves have one);
     • when it closes, focus goes back to the button that opened it.
   A pop-up's own handlers run first: if one already used the key
   (event.defaultPrevented), this leaves it alone.
   ───────────────────────────────────────────────────────────── */

const DIALOGS = '[role="dialog"][aria-modal="true"], [role="alertdialog"]';
const FOCUSABLE = [
  'a[href]', 'area[href]', 'button:not([disabled])', 'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])', 'textarea:not([disabled])', 'iframe', 'summary',
  '[contenteditable="true"]', '[tabindex]:not([tabindex="-1"])',
].join(',');

const visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);

/* the pop-up on top: the last open one in the page */
const topDialog = () => {
  const all = [...document.querySelectorAll(DIALOGS)].filter(visible);
  return all[all.length - 1] || null;
};

const focusables = (box) => [...box.querySelectorAll(FOCUSABLE)]
  .filter((el) => visible(el) && !el.closest('[inert]'));

const openers = new WeakMap();     // pop-up → the element that had focus before it opened
let lastOutside = null;            // the last element focused outside every pop-up

const DialogFocus = () => {
  useEffect(() => {
    let known = new Set();
    const onFocusIn = (e) => { if (!e.target.closest?.(DIALOGS)) lastOutside = e.target; };

    /* a pop-up appeared or went away */
    const check = () => {
      const now = new Set([...document.querySelectorAll(DIALOGS)]);
      now.forEach((d) => {
        if (known.has(d)) return;
        /* a pop-up may already have moved focus to its own box: then use the last one outside */
        const active = document.activeElement;
        const before = active && active !== document.body && !d.contains(active) ? active : lastOutside;
        if (before && !d.contains(before)) openers.set(d, before);
        /* after the pop-up's own code had a chance to place focus itself */
        requestAnimationFrame(() => {
          if (!d.isConnected || d.contains(document.activeElement)) return;
          if (!d.hasAttribute('tabindex')) d.setAttribute('tabindex', '-1');
          d.focus({ preventScroll: true });
        });
      });
      known.forEach((d) => {
        if (now.has(d)) return;
        const back = openers.get(d);
        const top = topDialog();
        /* only if nothing else took focus meanwhile */
        const lost = !document.activeElement || document.activeElement === document.body || !document.activeElement.isConnected;
        if (back && back.isConnected && lost && (!top || top.contains(back))) back.focus({ preventScroll: true });
      });
      known = now;
    };

    const onKey = (e) => {
      if (e.defaultPrevented) return;
      const d = topDialog();
      if (!d) return;
      if (e.key === 'Escape') {
        const btn = d.querySelector('[data-dialog-close]');
        if (btn && !btn.disabled) { e.preventDefault(); btn.click(); }
        return;
      }
      if (e.key !== 'Tab') return;
      const list = focusables(d);
      if (!list.length) { e.preventDefault(); d.focus(); return; }
      const first = list[0];
      const last = list[list.length - 1];
      const at = document.activeElement;
      if (!d.contains(at)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return; }
      if (e.shiftKey && (at === first || at === d)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
    };

    const watch = new MutationObserver(check);
    watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['role', 'aria-modal'] });
    document.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocusIn);
    check();
    return () => {
      watch.disconnect();
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, []);

  return null;
};

export default DialogFocus;