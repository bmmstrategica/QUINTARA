/**
 * The Daily Brief as a document: "Afternoon Briefing", written by QÉRA, laid out as a private editorial dossier.
 *
 * The design is deliberately spare: a near-black masthead with the QÉRA mark and the Quintara wordmark, then an
 * asymmetric grid — numbered section titles in a narrow left column, the content in a wide right column — set in
 * Cormorant Garamond and Jost, with hairline rules and a single champagne accent. No boxes, no fills inside the page.
 * Empty sections are left out, so the document only ever says what matters today.
 */
import PDFDocument from 'pdfkit';
import { QERA_MARK_PATH, WORDMARK } from '@quintara/design-tokens';
import type { ChiefDashboard, CosLine } from '@quintara/domain';
import { drawShape, registerFonts, wordmarkWidth } from './pdf-brand.ts';
import type { BriefExtras } from './qera-launch.ts';

const C = {
  night: '#0B1512', ivory: '#F4F0E6', mist: '#A9B8B1',
  ink: '#141414', soft: '#4A4A4A', muted: '#8A8780', rule: '#E2DED5',
  gold: '#A8864B', goldLight: '#C9A86A', alert: '#8A2D2D',
} as const;
const PART: Record<ChiefDashboard['daypart'], string> = { dawn: 'morning', day: 'afternoon', dusk: 'evening', night: 'evening' };
const STATUS: Record<string, string> = {
  confirmed: 'Confirmed', in_calendar: 'In calendar', bookable: 'Available', on_request: 'On request', suggestion: 'Suggested', awaiting_you: 'Your decision',
  awaiting_partner: 'With partner', monitoring: 'Watching', ready: 'Ready', found: 'Found', needs_source: 'Sourcing',
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const two = (n: number) => String(n).padStart(2, '0');
const ROMAN = ['i.', 'ii.', 'iii.', 'iv.'];

/** The briefing's word for the time of day: "morning", "afternoon" or "evening". */
export const briefingWord = (d: ChiefDashboard) => PART[d.daypart];

export async function briefingPdf(d: ChiefDashboard & Partial<BriefExtras>, who: string): Promise<{ pdf: Buffer; name: string }> {
  const word = briefingWord(d);
  const title = `${cap(word)} Briefing`;
  const NO_MARGIN = { top: 0, bottom: 0, left: 0, right: 0 };
  const doc = new PDFDocument({ size: 'A4', margins: NO_MARGIN, bufferPages: true,
    info: { Title: `QÉRA · ${title} · ${d.dateLabel}`, Author: 'QÉRA, Quintara', Subject: 'Private briefing', Creator: 'Quintara', Producer: 'Quintara' } });
  const chunks: Buffer[] = [];
  doc.on('data', (b: Buffer) => chunks.push(b));
  const ended = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  const F = registerFonts(doc);
  const W = doc.page.width, H = doc.page.height;
  const M = 58, left = M, right = W - M;
  const labelW = 112, cx = left + labelW + 22, cw = right - cx;
  const TOP = 80, BOTTOM = H - 72;
  const plan = d.planName ?? d.plan?.name ?? 'QÉRA';
  const name = who?.trim() || 'Member';

  const mark = (x: number, y: number, size: number, colour: string) => {
    doc.save().translate(x, y).scale(size / 100).path(QERA_MARK_PATH).fill(colour).restore();
  };
  const caps = (text: string, x: number, y: number, o: { w?: number; colour?: string; size?: number; align?: 'left' | 'right' | 'center'; spacing?: number; font?: string } = {}) => {
    doc.fillColor(o.colour ?? C.muted).font(o.font ?? F.bodyMedium).fontSize(o.size ?? 6.6)
      .text(text.toUpperCase(), x, y, { width: o.w ?? 200, align: o.align ?? 'left', characterSpacing: o.spacing ?? 1.6, lineBreak: false, ellipsis: true });
  };
  const hair = (x1: number, x2: number, at: number, colour: string = C.rule, w = 0.5) => { doc.save().moveTo(x1, at).lineTo(x2, at).lineWidth(w).stroke(colour).restore(); };

  // ---------- Masthead ----------
  const MH = 300;
  doc.save().rect(0, 0, W, MH).fill(C.night).restore();
  doc.save().rect(0, MH, W, 2.2).fill(C.gold).restore();
  mark(left, 40, 22, C.ivory);
  caps('QÉRA', left + 32, 46, { colour: C.ivory, size: 8, spacing: 4.2, font: F.bodyBold });
  caps('Chief of Staff', left + 32, 57, { colour: C.mist, size: 5.8, spacing: 2 });
  const wh = 8.5, ww = wordmarkWidth(wh);
  drawShape(doc, WORDMARK, right - ww, 47, wh, C.ivory);
  caps('Private & Confidential', right - 200, 61, { w: 200, align: 'right', colour: C.goldLight, size: 5.6, spacing: 2 });

  caps(`The Daily Brief  ·  ${d.dateLabel}`, left, 114, { colour: C.goldLight, size: 6.8, spacing: 2.6, w: 400 });
  doc.fillColor(C.ivory).font(F.displayLight).fontSize(60).text(cap(word), left - 3, 126, { width: W - 2 * M, lineBreak: false });
  doc.fillColor(C.goldLight).font(F.displayItalic).fontSize(60).text('Briefing.', left - 1, 180, { width: W - 2 * M, lineBreak: false });

  // The masthead's register: four facts in columns under a hairline.
  hair(left, right, 254, '#2C3D37');
  const reg: [string, string][] = [['Prepared for', name], ['Date', d.dateLabel], ['City', d.city || '—'], ['Issued', `${d.time}  ·  ${plan}`]];
  const rw = (right - left) / reg.length;
  reg.forEach(([k, v], i) => {
    const x = left + i * rw;
    caps(k, x, 264, { colour: C.mist, size: 5.6, spacing: 1.8, w: rw - 10 });
    doc.fillColor(C.ivory).font(F.body).fontSize(9).text(v, x, 275, { width: rw - 12, lineBreak: false, ellipsis: true });
  });

  // ---------- Page machinery ----------
  let y = MH + 46;
  const runningHead = () => {
    doc.save().rect(0, 0, W, 3).fill(C.night).restore();
    mark(left, 29, 13, C.night);
    caps('QÉRA', left + 20, 33.5, { colour: C.ink, size: 6.6, spacing: 3.2, font: F.bodyBold });
    caps(`${title}  ·  ${d.dateLabel}`, right - 300, 33.5, { w: 300, align: 'right', size: 6 });
    hair(left, right, 54, C.rule);
  };
  let page = 0;
  const ensure = (need: number) => { if (y + need > BOTTOM) { doc.addPage({ size: 'A4', margins: NO_MARGIN }); runningHead(); y = TOP; page += 1; } };
  let n = 0;
  /** A section: its number and title in the left column over a full-width rule, content in the right column. */
  const section = (heading: string, note?: string, firstNeed = 0) => {
    ensure(Math.max(84, firstNeed + 24));
    n += 1;
    hair(left, right, y, C.ink, 0.6);
    doc.fillColor(C.gold).font(F.body).fontSize(7.6).text(two(n), left, y + 12, { width: 30, lineBreak: false });
    doc.fillColor(C.ink).font(F.display).fontSize(15).text(heading, left, y + 24, { width: labelW });
    let ly = doc.y;
    if (note) { doc.fillColor(C.muted).font(F.bodyItalic).fontSize(7.4).text(note, left, ly + 4, { width: labelW - 6, lineGap: 1.5 }); ly = doc.y; }
    y += 14;
    const at = page;
    // The left column only holds the section open while the section stays on its first page.
    return () => { y = (page === at ? Math.max(y, ly) : y) + 28; };
  };
  const para = (text: string, o: { size?: number; colour?: string; font?: string; gap?: number } = {}) => {
    doc.font(o.font ?? F.body).fontSize(o.size ?? 9.4);
    const h = doc.heightOfString(text, { width: cw, lineGap: o.gap ?? 2.4 });
    ensure(Math.min(h, 80));
    doc.fillColor(o.colour ?? C.soft).text(text, cx, y, { width: cw, lineGap: o.gap ?? 2.4 });
    y = doc.y;
  };
  /** Lines: a time (or a short gold rule) in a narrow gutter, the title, its detail beneath, a status at the right. */
  const lines = (items: CosLine[]) => {
    const tw = 44, sw = 82, titleW = cw - tw - sw - 10, detailW = cw - tw - 10;
    items.forEach((it, i) => {
      doc.font(F.bodyMedium).fontSize(10);
      const th = doc.heightOfString(it.title, { width: titleW });
      doc.font(F.body).fontSize(8.4);
      const dh = it.detail ? doc.heightOfString(it.detail, { width: detailW, lineGap: 1.6 }) + 3 : 0;
      ensure(th + dh + 16);
      if (i > 0) hair(cx, right, y - 7);
      if (it.when) doc.fillColor(C.ink).font(F.body).fontSize(8.4).text(it.when, cx, y + 1.2, { width: tw, lineBreak: false });
      else hair(cx, cx + 12, y + 6.5, C.gold, 1);
      doc.fillColor(C.ink).font(F.bodyMedium).fontSize(10).text(it.title, cx + tw, y, { width: titleW });
      const badge = STATUS[it.status];
      if (badge) caps(badge, right - sw, y + 2.6, { w: sw, align: 'right', size: 5.6, spacing: 1.3, colour: it.status === 'awaiting_you' ? C.gold : C.muted });
      y += th;
      if (it.detail) { doc.fillColor(C.muted).font(F.body).fontSize(8.4).text(it.detail, cx + tw, y + 3, { width: detailW, lineGap: 1.6 }); y = doc.y; }
      y += 15;
    });
    y -= 9;
  };

  // ---------- In brief ----------
  {
    const end = section('In brief');
    doc.fillColor(C.ink).font(F.displayLight).fontSize(18).text(d.greeting, cx, y - 4, { width: cw });
    y = doc.y + 8;
    const text = [d.briefing, d.briefingMore].filter(Boolean).join(' ');
    if (text) para(text, { size: 10, gap: 3.2 });
    y += 24;
    // The day in figures: large lining numerals divided by hairlines; nothing boxed.
    const figs: [number, string][] = [
      [d.stats.awaiting, 'For your decision'], [d.stats.meetings, d.stats.meetings === 1 ? 'Meeting' : 'Meetings'],
      [d.stats.active, 'In hand'], [d.stats.priorities, d.stats.priorities === 1 ? 'Priority' : 'Priorities'],
    ];
    ensure(58);
    const fw = cw / figs.length;
    hair(cx, right, y);
    figs.forEach(([v, l], i) => {
      const x = cx + i * fw;
      if (i > 0) doc.save().moveTo(x, y + 12).lineTo(x, y + 52).lineWidth(0.5).stroke(C.rule).restore();
      const px = i === 0 ? x : x + 14;
      doc.fillColor(i === 0 && v > 0 ? C.gold : C.ink).font(F.body).fontSize(26).text(two(v), px, y + 10, { width: fw - 16, lineBreak: false });
      caps(l, px, y + 46, { w: fw - 18, size: 5.6, spacing: 1.3 });
    });
    y += 58;
    end();
  }

  // ---------- For your decision ----------
  if (d.attention.length) {
    const end = section('For your decision', 'Nothing proceeds without your approval.');
    d.attention.forEach((a, i) => {
      doc.font(F.display).fontSize(13);
      const th = doc.heightOfString(a.title, { width: cw - 20 });
      doc.font(F.body).fontSize(8.8);
      const dh = doc.heightOfString(a.detail, { width: cw - 20, lineGap: 1.8 });
      ensure(th + dh + 30);
      if (i > 0) hair(cx, right, y - 9);
      doc.save().rect(cx, y + 1, 1.6, th + dh + 14).fill(C.gold).restore();
      caps(a.eyebrow, cx + 14, y + 1, { w: cw - 20, colour: C.gold, size: 5.6, spacing: 1.6 });
      doc.fillColor(C.ink).font(F.display).fontSize(13).text(a.title, cx + 14, y + 10, { width: cw - 20 });
      doc.fillColor(C.soft).font(F.body).fontSize(8.8).text(a.detail, cx + 14, doc.y + 2, { width: cw - 20, lineGap: 1.8 });
      y = doc.y + 18;
    });
    y -= 6;
    para('Reply in QÉRA to approve or decline.', { size: 7.8, colour: C.muted, font: F.bodyItalic });
    end();
  }

  // ---------- Today ----------
  {
    const end = section('Today', d.calendarConnected ? 'From your calendar.' : undefined);
    if (d.meetings.length) lines(d.meetings);
    else para(d.calendarConnected ? 'Your calendar is clear. The day is yours.' : 'Connect your calendar and every meeting will arrive already briefed.', { colour: C.muted, font: F.bodyItalic });
    if (d.nextMeeting) {
      const m = d.nextMeeting;
      const bits = [
        m.attendees.length ? `You will be with ${m.attendees.slice(0, 4).join(', ')}.` : '',
        m.recentEmails.length ? `Recent correspondence: ${m.recentEmails.slice(0, 2).join('; ')}.` : '',
        m.remembered.length ? `Worth remembering: ${m.remembered.slice(0, 2).join('; ')}.` : '',
        m.openTasks.length ? `Still open: ${m.openTasks.slice(0, 2).join('; ')}.` : '',
      ].filter(Boolean).join(' ');
      if (bits) {
        y += 18; ensure(50);
        caps(`Before ${m.title}`, cx, y, { w: cw, colour: C.gold, size: 5.8, spacing: 1.6 });
        y += 12;
        para(bits, { size: 8.8 });
      }
    }
    if (d.conflicts?.length) { y += 10; para(`A conflict to resolve: ${d.conflicts.map((c) => `${c.a} and ${c.b} at ${c.at}`).join('; ')}.`, { size: 8.8, colour: C.alert }); }
    end();
  }

  if (d.priorities.length) { const end = section('Priorities'); lines(d.priorities); end(); }

  if (d.communications?.connected) {
    const c = d.communications;
    const end = section('Correspondence', 'Read on your behalf. Nothing is sent without you.');
    para(`${c.urgent.length} urgent  ·  ${c.needsReply} awaiting your reply  ·  ${c.commitments.length} ${c.commitments.length === 1 ? 'commitment' : 'commitments'} to keep`, { size: 9.4, colour: C.ink, font: F.bodyMedium });
    y += 8;
    for (const u of c.urgent.slice(0, 5)) { para(`${u.from} — ${u.subject}`, { size: 8.8 }); y += 3; }
    for (const m of c.commitments.slice(0, 5)) { para(`You promised: ${m.text}${m.followUpOn ? `. Follow up ${m.followUpOn}.` : ''}`, { size: 8.8, colour: C.muted }); y += 3; }
    end();
  }

  if (d.handling.length) { const end = section('In hand', 'What I am managing for you.'); lines(d.handling); end(); }
  if (d.completed.length) { const end = section('Confirmed', 'Arranged this week.'); lines(d.completed); end(); }

  // ---------- Curated for you: up to four experiences, two by two ----------
  if (d.opportunities.length) {
    const ops = d.opportunities.slice(0, 4);
    const gap = 24, col = (cw - gap) / 2;
    const rowH = (pair: typeof ops) => Math.max(...pair.map((o) => {
        doc.font(F.display).fontSize(13.5); let hh = doc.heightOfString(o.title, { width: col });
        doc.font(F.body).fontSize(8.2); if (o.subtitle) hh += doc.heightOfString(o.subtitle, { width: col }) + 1;
        doc.font(F.bodyItalic).fontSize(8.4); if (o.why) hh += doc.heightOfString(o.why, { width: col, lineGap: 1.6 }) + 5;
        return hh + (o.price ? 44 : 28);
      }));
    // The heading never stands alone: it moves with the first row.
    const end = section('Curated for you', 'Chosen against your tastes and your diary.', rowH(ops.slice(0, 2)));
    for (let i = 0; i < ops.length; i += 2) {
      const pair = ops.slice(i, i + 2);
      const h = rowH(pair);
      ensure(h + 10);
      pair.forEach((o, j) => {
        const x = cx + j * (col + gap);
        hair(x, x + col, y, C.ink, 0.6);
        doc.fillColor(C.gold).font(F.body).fontSize(7.4).text(ROMAN[i + j]!, x, y + 8, { width: 20, lineBreak: false });
        caps([o.kind === 'experience' ? 'Experience' : o.kind, o.when ?? ''].filter(Boolean).join('  ·  '), x + 20, y + 8.8, { w: col - 20, size: 5.6, spacing: 1.4 });
        doc.fillColor(C.ink).font(F.display).fontSize(13.5).text(o.title, x, y + 22, { width: col });
        if (o.subtitle) doc.fillColor(C.muted).font(F.body).fontSize(8.2).text(o.subtitle, x, doc.y + 1, { width: col });
        if (o.why) doc.fillColor(C.soft).font(F.bodyItalic).fontSize(8.4).text(o.why, x, doc.y + 5, { width: col, lineGap: 1.6 });
        if (o.price) caps(o.price, x, y + h - 12, { w: col, colour: C.ink, size: 6.4, spacing: 1.2, font: F.bodyBold });
      });
      y += h + 18;
    }
    y -= 12;
    end();
  }

  // ---------- Sign-off ----------
  ensure(104);
  hair(left, right, y, C.ink, 0.6);
  mark(cx, y + 22, 26, C.night);
  doc.fillColor(C.ink).font(F.displayItalic).fontSize(16).text('Yours, QÉRA', cx + 40, y + 22, { width: cw - 40, lineBreak: false });
  caps('Chief of Staff  ·  Quintara', cx + 40, y + 42, { w: cw - 40, size: 5.8, spacing: 1.8 });
  doc.fillColor(C.gold).font(F.displayItalic).fontSize(10.5).text('QÉRA knows. QÉRA manages. QÉRA delivers.', cx, y + 70, { width: cw, lineBreak: false });
  doc.fillColor(C.muted).font(F.body).fontSize(6.8).text('Compiled from your calendar, your requests and what you have asked me to remember. Prices are drawn from Quintara’s own records and confirmed at booking.', cx, y + 86, { width: cw, lineGap: 1.4 });

  // ---------- Footers ----------
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    hair(left, right, H - 46, C.rule);
    caps(`QÉRA  ·  ${title}`, left, H - 36, { w: 190, size: 5.6, spacing: 1.4 });
    caps('Powered by Quintara', W / 2 - 80, H - 36, { w: 160, align: 'center', size: 5.6, spacing: 1.8, colour: C.gold });
    caps(`${two(i - range.start + 1)} / ${two(range.count)}`, right - 100, H - 36, { w: 100, align: 'right', size: 5.6, spacing: 1.4, colour: C.ink });
  }
  doc.end();
  const pdf = await ended;
  const day = new Date().toISOString().slice(0, 10);
  return { pdf, name: `QERA_${cap(word)}-briefing_${day}.pdf` };
}
