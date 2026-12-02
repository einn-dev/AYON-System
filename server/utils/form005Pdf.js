const path = require('path');
const PDFDocument = require('pdfkit');
const { budgetTotals, mooeGroups, PLAN_MONTHS } = require('./grantForms');

/* ─────────────────────────────────────────────────────────────
   An approved Form 005 as a PDF, laid out like the MSIRC paper form
   (MSIRC Form No. 005, v.02-2024), the same layout as AYON's Form View
   (client/src/components/OriginalForm.jsx): MSU seal and MSIRC banner on
   every page, the form number box, and the numbered boxed sections (1) to (17)
   on A4 pages that start where the paper's do: (1), (11), (14) and (15).
   It is the file the Research Repository shows for Internally Funded Research
   until the Terminal Report is accepted and replaces it.

   A Repository item can be made Public, so two things on the paper form are
   left out of this copy: the proponents' cellphone numbers and emails, and the
   image of the Project Leader's signature (section 15 says it was signed in AYON).
   The full form, with both, stays in AYON's Form View.

     form005Pdf({ title, form_data, submittedBy: { name, signed_at }, approvedAt }) → Promise<Buffer>
   ───────────────────────────────────────────────────────────── */

const ASSETS = path.join(__dirname, '..', 'assets', 'forms');
const SEAL   = path.join(ASSETS, 'msu-seal.jpg');
const BANNER = path.join(ASSETS, 'msirc-banner.png');

const BLACK = '#000000';
const GREY  = '#444444';
const RED   = '#c00000';
const BLUE  = '#1f4e9c';
const L = 48; const R = 547; const W = R - L;          // the frame, on A4 (595 x 842)
const PAD = 8;                                         // inside a section box
const IN  = L + PAD + 10;                              // where section text starts
const TW  = R - PAD - IN;                              // section text width
const TOP = 104;                                       // below the page header
const BOTTOM = 790;                                    // above the footer

/* The built-in PDF fonts only have the Windows-1252 letters: keep those,
   spell out the peso sign, and drop anything else (emoji, other scripts). */
const CP1252_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const safe = (v) => String(v ?? '')
  .replace(/₱\s?/g, 'PhP ')
  .replace(/[‐‑‒―]/g, '-')
  .replace(/[   ]/g, ' ')
  .replace(/\r\n?/g, '\n')
  .split('')
  .filter((c) => c === '\n' || (c >= ' ' && c <= 'ÿ') || CP1252_EXTRA.includes(c))
  .join('');
const num = (v) => { const n = Number(String(v ?? '').replace(/,/g, '').trim()); return Number.isFinite(n) ? n : 0; };
const peso = (v) => `PhP ${num(v).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (v) => {
  if (!v || Number.isNaN(Date.parse(v))) return '';
  return new Date(v).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' });
};
/* where a proponent is, without cellphone or email */
const placeOf = (p) => [p && p.department, p && p.college && p.college !== 'Other' ? p.college : ''].filter(Boolean).join(' / ');

const form005Pdf = ({ title, form_data: data, submittedBy, approvedAt }) => new Promise((resolve, reject) => {
  const d = data && typeof data === 'object' ? data : {};
  const doc = new PDFDocument({
    size: 'A4', autoFirstPage: false, bufferPages: true,
    margins: { top: TOP, bottom: 842 - BOTTOM, left: IN, right: 595 - (IN + TW) },
  });
  const parts = [];
  doc.on('data', (c) => parts.push(c));
  doc.on('end', () => resolve(Buffer.concat(parts)));
  doc.on('error', reject);

  /* ── one box per page around the sections on it ── */
  const frames = {};                                    // page index → { top, bottom }
  const pageNo = () => { const r = doc.bufferedPageRange(); return r.start + r.count - 1; };
  const reach = (y) => { const f = frames[pageNo()]; if (f) f.bottom = Math.max(f.bottom, y); };
  let inSection = false;

  /* every page: MSU seal, MSIRC banner, and the form number box */
  doc.on('pageAdded', () => {
    const i = pageNo();
    if (inSection && frames[i - 1]) frames[i - 1].bottom = BOTTOM;    // a section went on to this page
    /* text that carries over keeps its own font, size and colour after the header is drawn */
    const keep = { font: doc._font, size: doc._fontSize, fill: doc._fillColor };
    try { doc.image(SEAL, L, 30, { height: 54 }); } catch { /* no image: still a valid form */ }
    try { doc.image(BANNER, L + 58, 34, { height: 46 }); } catch { /* same */ }
    doc.rect(R - 104, 38, 104, 36).lineWidth(0.8).strokeColor(BLACK).stroke();
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(BLACK)
      .text('MSIRC Form No. 005', R - 104, 46, { width: 104, align: 'center', lineBreak: false })
      .text('v.02-2024', R - 104, 58, { width: 104, align: 'center', lineBreak: false });
    frames[i] = { top: TOP - 6, bottom: TOP - 6 };
    if (keep.font) { doc._font = keep.font; doc.fontSize(keep.size); }
    if (keep.fill) doc.fillColor(...keep.fill);
    doc.x = IN; doc.y = TOP;
  });
  const room = (need) => { if (doc.y + need > BOTTOM) doc.addPage(); };

  /* (n) Title, its content, then the line that closes the section */
  const section = (n, titleParts, body) => {
    room(46);
    doc.y += 2;
    titleParts.forEach((p, i) => {
      doc.font(p.light ? 'Helvetica' : 'Helvetica-Bold').fontSize(10).fillColor(p.color || BLACK)
        .text(i === 0 ? `(${n}) ${safe(p.t)}` : safe(p.t), i === 0 ? L + PAD : undefined, i === 0 ? doc.y : undefined,
          { width: W - PAD * 2, continued: i < titleParts.length - 1 });
    });
    doc.moveDown(0.25);
    inSection = true;
    body();
    inSection = false;
    const y = doc.y + 5;
    reach(y);
    doc.moveTo(L, y).lineTo(R, y).lineWidth(0.8).strokeColor(BLACK).stroke();
    doc.x = IN; doc.y = y + 4;
  };
  const para = (v) => {
    doc.font('Helvetica').fontSize(9.8).fillColor(BLACK)
      .text(safe(v).trim() || ' ', IN, doc.y, { width: TW, lineGap: 1.6 });
  };
  const labelled = (label, value) => {
    room(30);                                           // a "Label: value" line is never split by a page break
    doc.font('Helvetica-Bold').fontSize(9.8).fillColor(BLACK)
      .text(`${label} `, IN, doc.y, { width: TW, continued: true })
      .font('Helvetica').text(safe(value) || ' ');
  };

  /* a bordered table: cols = [{ h, w, align }]; a row = { cells, bold, fill, span, indent } */
  const table = (cols, rows) => {
    const total = cols.reduce((a, c) => a + c.w, 0);
    const draw = (cells, s = {}) => {
      doc.font(s.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
      const widths = s.span ? [total] : cols.map((c) => c.w);
      const shown = s.span ? [cells[0]] : cells;
      const h = Math.max(15, ...shown.map((c, i) => doc.heightOfString(safe(c), { width: widths[i] - 8 - (s.indent && i === 0 ? 10 : 0) }) + 6));
      room(h + 2);
      const y = doc.y;
      if (s.fill) doc.rect(IN, y, total, h).fillColor(s.fill).fill();
      let x = IN;
      shown.forEach((c, i) => {
        const ind = s.indent && i === 0 ? 10 : 0;
        doc.font(s.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor(BLACK)
          .text(safe(c), x + 4 + ind, y + 3, { width: widths[i] - 8 - ind, align: s.span ? 'left' : (cols[i].align || 'left') });
        x += widths[i];
      });
      doc.lineWidth(0.6).strokeColor(BLACK).rect(IN, y, total, h).stroke();
      if (!s.span) { let xx = IN; cols.slice(0, -1).forEach((c) => { xx += c.w; doc.moveTo(xx, y).lineTo(xx, y + h).stroke(); }); }
      doc.x = IN; doc.y = y + h;
    };
    room(48);                                           // the heading row never sits alone at a page bottom
    draw(cols.map((c) => c.h), { bold: true, fill: '#e8e8e8' });
    rows.forEach((r) => draw(r.cells, r));
  };

  const plan = (Array.isArray(d.workplan) ? d.workplan : []).filter((r) => r && String(r.activity || '').trim());
  const b = d.budget && typeof d.budget === 'object' ? d.budget : {};
  const rowsOf = (list) => (Array.isArray(list) ? list : []).filter((r) => r && (r.item || r.amount));
  const t = budgetTotals({ ps: rowsOf(b.ps), mooe: rowsOf(b.mooe) });
  const groups = mooeGroups(rowsOf(b.mooe));

  /* ══ page 1: (1) to (10) ══ */
  doc.addPage();
  doc.font('Helvetica-Bold').fontSize(12).fillColor(BLACK).text('APPLICATION FORM', L, TOP - 4, { width: W, align: 'center' });
  doc.fontSize(9.5).text('MSU - Main Campus Research and Development Grant', L, doc.y, { width: W, align: 'center' });
  doc.fillColor(RED).fontSize(9).text('(BOR Res. No. 221, s. 2024)', L, doc.y, { width: W, align: 'center' });
  doc.moveDown(0.5);
  frames[pageNo()] = { top: doc.y, bottom: doc.y };
  doc.y += 2;

  section(1, [{ t: 'Project Title' }], () => para(title));
  section(2, [{ t: 'Proponent(s)' }], () => {
    const people = Array.isArray(d.proponents) ? d.proponents : [];
    if (!people.length) para('');
    people.forEach((p) => { labelled('Name:', p && p.name); labelled('Contact Details:', placeOf(p)); });
  });
  section(3, [{ t: 'Executive Summary' }], () => para(d.summary));
  section(4, [{ t: 'Introduction' }], () => para(d.introduction));
  section(5, [{ t: 'Objectives' }], () => para(d.objectives));
  section(6, [{ t: 'Significance of the Study' }], () => para(d.significance));
  section(7, [{ t: 'Expected Output' }], () => para(d.output));
  section(8, [{ t: 'R&D PRIORITY AREA & PROGRAM' }], () => para([d.priority, d.program].filter(Boolean).join('\nProgram: ')));
  section(9, [{ t: 'Review or Related Literature' }], () => para(d.literature));
  section(10, [{ t: 'Methodology' }], () => {
    para(d.methodology);
    doc.moveDown(0.3).font('Helvetica-Oblique').fontSize(8.6).fillColor(GREY)
      .text('Note: Obtain review and clearance from the relevant research review committees, such as the MSU Marawi Research '
        + 'Ethics Committee (MSUM_REC), Institutional Biosafety Committee (MSUM_IBC), or Institutional Animal Care and Use '
        + 'Committee (MSUM_IACUC).', IN, doc.y, { width: TW });
    doc.moveDown(0.3);
    labelled('Clearance needed:', d.clearance || 'None');
  });

  /* ══ page 2: (11) to (13) ══ */
  doc.addPage();
  section(11, [{ t: 'References' }], () => para(d.references));
  section(12, [{ t: 'Activities or Work Plan ' }, { t: `(Implementation Schedule Duration: ${PLAN_MONTHS} months)`, light: true }], () => {
    doc.font('Helvetica').fontSize(8.8).fillColor(GREY).text('Major Activities (per month of implementation)', IN, doc.y);
    doc.moveDown(0.2);
    const mw = 34;
    table(
      [{ h: 'Monthly Activities', w: TW - mw * PLAN_MONTHS },
        ...Array.from({ length: PLAN_MONTHS }, (_, i) => ({ h: String(i + 1), w: mw, align: 'center' }))],
      (plan.length ? plan : [{}, {}, {}]).map((a) => ({
        cells: [a.activity || ' ', ...Array.from({ length: PLAN_MONTHS }, (_, m) => ((Array.isArray(a.months) ? a.months : []).map(Number).includes(m + 1) ? 'X' : ''))],
      })),
    );
  });
  section(13, [{ t: 'Estimated Budget ' }, { t: '(maximum of PhP 50,000.00)', color: BLUE }], () => {
    const ps = rowsOf(b.ps).map((r) => `     ${r.item || ''}${r.unit ? ` (${r.unit})` : ''}`).join('\n');
    const mo = groups.map((g) => `     ${g.label}: ${peso(g.total)}`).join('\n');
    table(
      [{ h: 'ITEMS', w: TW - 150 }, { h: 'AMOUNT IN PHILIPPINE PESO', w: 150, align: 'right' }],
      [
        { cells: [`Personal Services (PS)\n(Should not exceed 45% of the MOOE; No Honoraria for project leader/member; RELE only)${ps ? `\n${ps}` : ''}`, peso(t.ps)] },
        { cells: [`Maintenance and other Operating expenses (MOOE)\nTravel/per diem/food allowance; Supplies & Materials (Glass wares/chemicals/supplies)${mo ? `\n${mo}` : ''}`, peso(t.mooe)] },
        { cells: ['TOTAL', peso(t.total)], bold: true },
      ],
    );
  });

  /* ══ page 3: (14) ══ */
  doc.addPage();
  section(14, [{ t: 'Line Item Budget (Detailed Breakdown of Expenditures)' }], () => {
    const cols = [{ h: 'LINE ITEM BUDGET', w: TW - 120 - 110 }, { h: 'Unit Amount', w: 120 }, { h: 'Amount in PhP', w: 110, align: 'right' }];
    const rows = [{ cells: ['PERSONNEL SERVICES'], bold: true, span: true, fill: '#f3f3f3' }];
    rowsOf(b.ps).forEach((r) => rows.push({ cells: [r.item || '', r.unit || '', peso(r.amount)] }));
    rows.push({ cells: ['Sub-total for PS', '', peso(t.ps)], bold: true });
    rows.push({ cells: ['MOOE'], bold: true, span: true, fill: '#f3f3f3' });
    groups.forEach((g) => {
      rows.push({ cells: [g.label], span: true });
      g.rows.forEach((r) => rows.push({ cells: [r.item || '', r.unit || '', peso(r.amount)], indent: true }));
      rows.push({ cells: ['Subtotal', '', peso(g.total)] });
    });
    rows.push({ cells: ['Subtotal for MOOE', '', peso(t.mooe)], bold: true });
    rows.push({ cells: ['Summary'], bold: true, span: true, fill: '#f3f3f3' });
    rows.push({ cells: ['Sub-total for PS', '', peso(t.ps)] });
    rows.push({ cells: ['Subtotal for MOOE', '', peso(t.mooe)] });
    rows.push({ cells: ['Grand Total', '', peso(t.total)], bold: true });
    table(cols, rows);
  });

  /* ══ page 4: (15) to (17) ══ */
  doc.addPage();
  section(15, [{ t: 'Submitted by:' }], () => {
    const who = submittedBy || {};
    labelled('SIGNATURE:', 'Signed electronically in AYON');
    labelled('NAME:', String(who.name || '').toUpperCase());
    labelled('DESIGNATION:', 'Project Leader');
    labelled('DATE:', day(who.signed_at));
  });
  section(16, [{ t: 'Curriculum Vitae of Proponent(s)' }], () => {
    doc.font('Helvetica').fontSize(9).fillColor(GREY).text('Attached to the application in AYON.', IN, doc.y, { width: TW });
  });
  section(17, [{ t: 'Duties and Responsibilities of the Proponent(s)' }], () => para(d.duties));

  /* ── each page's box, and a small footer ── */
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    const f = frames[i];
    if (f && f.bottom > f.top + 2) doc.lineWidth(0.8).strokeColor(BLACK).rect(L, f.top, W, f.bottom - f.top).stroke();
    const keep = doc.page.margins.bottom; doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(7).fillColor(GREY)
      .text(`Copy from AYON of the application approved ${day(approvedAt)}. Contact numbers, emails and the signature image are kept in AYON.`,
        L, 808, { width: W - 70, lineBreak: false })
      .text(`Page ${i + 1} of ${range.count}`, R - 70, 808, { width: 70, align: 'right', lineBreak: false });
    doc.page.margins.bottom = keep;
  }
  doc.end();
});

module.exports = { form005Pdf };