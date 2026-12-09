/**
 * The Daily Brief as a document: "Your afternoon briefing", in QÉRA's own words, laid out in the Quintara house style
 * with QÉRA's identity (the ring and its orbit, white on deep green). What needs the member's yes, the agenda,
 * priorities, what QÉRA is handling, what is arranged, communications and the opportunities, on one or two pages.
 */
import { QERA_MARK_PATH } from '@quintara/design-tokens';
import type { ChiefDashboard, CosLine } from '@quintara/domain';
import { BRAND, quintaraDocument } from './pdf-brand.ts';
import type { BriefExtras } from './qera-launch.ts';

const QERA = { deep: '#03352A', deep2: '#0E4A38', ivory: '#F4F0E6', mist: '#CFE0D7' } as const;
const PART: Record<ChiefDashboard['daypart'], string> = { dawn: 'morning', day: 'afternoon', dusk: 'evening', night: 'evening' };
const STATUS: Record<string, string> = {
  confirmed: 'Confirmed', in_calendar: 'In your calendar', bookable: 'Seats open', on_request: 'On request', suggestion: 'Suggestion', awaiting_you: 'Awaiting you',
  awaiting_partner: 'With the partner', monitoring: 'Monitoring', ready: 'Ready', found: 'Found', needs_source: 'Needs a source',
};

/** The briefing's word for the time of day: "morning", "afternoon" or "evening". */
export const briefingWord = (d: ChiefDashboard) => PART[d.daypart];

export async function briefingPdf(d: ChiefDashboard & Partial<BriefExtras>, who: string): Promise<{ pdf: Buffer; name: string }> {
  const word = briefingWord(d);
  const title = `Your ${word} briefing`;
  const q = quintaraDocument({
    eyebrow: 'QÉRA · Your Chief of Staff', title, subtitle: [d.dateLabel, d.city, d.time].filter(Boolean).join(' · '),
    meta: [['Prepared for', who || 'You'], ['Plan', d.planName ?? d.plan?.name ?? 'QÉRA']],
    reference: `QÉRA · ${d.dateLabel}`, classification: 'Private · for you alone', author: 'QÉRA, for Quintara',
  });
  const { doc, fonts, left, right, width } = q;
  let y = q.y;

  // QÉRA's panel: the mark in its disc, the name, and the briefing in its own words.
  doc.font(fonts.display).fontSize(14);
  const text = [d.briefing, d.briefingMore].filter(Boolean).join(' ');
  doc.font(fonts.body).fontSize(10.5);
  const textH = doc.heightOfString(text, { width: width - 118, lineGap: 3 });
  const panelH = Math.max(112, textH + 76);
  doc.save().roundedRect(left, y, width, panelH, 10).fill(QERA.deep).restore();
  doc.save().circle(left + 50, y + 50, 30).fill(QERA.deep2).restore();
  doc.save().translate(left + 50 - 19, y + 50 - 19).scale(0.38).path(QERA_MARK_PATH).fill('#FFFFFF').restore();
  doc.fillColor('#C9A25F').font(fonts.bodyBold).fontSize(7).text('QÉRA  ·  YOUR CHIEF OF STAFF', left + 98, y + 22, { width: width - 118, characterSpacing: 1.8 });
  doc.fillColor(QERA.ivory).font(fonts.display).fontSize(17).text(d.greeting, left + 98, y + 34, { width: width - 118 });
  doc.fillColor(QERA.mist).font(fonts.body).fontSize(10.5).text(text, left + 98, doc.y + 4, { width: width - 118, lineGap: 3 });
  y += panelH + 18;

  // Today in numbers.
  const stats: [number, string][] = [[d.stats.awaiting, 'awaiting your yes'], [d.stats.meetings, d.stats.meetings === 1 ? 'meeting today' : 'meetings today'], [d.stats.active, d.stats.active === 1 ? 'thing in hand' : 'things in hand'], [d.stats.priorities, d.stats.priorities === 1 ? 'priority' : 'priorities']];
  const cw = (width - 3 * 10) / 4;
  stats.forEach(([n, l], i) => {
    const x = left + i * (cw + 10);
    doc.save().roundedRect(x, y, cw, 54, 6).fill(BRAND.panel).restore();
    doc.fillColor(BRAND.emerald).font(fonts.body).fontSize(20).text(String(n), x + 12, y + 9, { width: cw - 24 });
    doc.fillColor(BRAND.muted).font(fonts.bodyMedium).fontSize(7.2).text(l.toUpperCase(), x + 12, y + 36, { width: cw - 24, characterSpacing: 0.8 });
  });
  y += 54 + 20;

  const lines = (heading: string, items: CosLine[], empty: string) => {
    y = q.heading(heading, y, 14);
    if (!items.length) { y = q.paragraph(empty, y, { colour: BRAND.muted, italic: true }); y += 6; return; }
    for (const it of items) {
      y = q.ensure(y, 30);
      const badge = STATUS[it.status] ?? '';
      if (it.when) doc.fillColor(BRAND.gold).font(fonts.bodyBold).fontSize(7.5).text(it.when, left, y + 1.5, { width: 46 });
      else doc.save().rect(left + 2, y + 4.5, 5, 5).fill(BRAND.gold).restore();
      doc.fillColor(BRAND.ink).font(fonts.bodyMedium).fontSize(10).text(it.title, left + 50, y, { width: width - 50 - 110 });
      const after = doc.y;
      if (badge) doc.fillColor(BRAND.emerald).font(fonts.bodyBold).fontSize(6.8).text(badge.toUpperCase(), right - 110, y + 2, { width: 110, align: 'right', characterSpacing: 0.8 });
      y = after;
      if (it.detail) { doc.fillColor(BRAND.muted).font(fonts.body).fontSize(8.8).text(it.detail, left + 50, y + 1, { width: width - 50 }); y = doc.y; }
      y += 6;
      doc.save().moveTo(left + 50, y - 2).lineTo(right, y - 2).lineWidth(0.3).stroke(BRAND.rule).restore();
      y += 4;
    }
    y += 6;
  };

  // What needs a yes.
  if (d.attention.length) {
    y = q.heading('Something requires your attention', y, 14);
    for (const a of d.attention) {
      doc.font(fonts.body).fontSize(9);
      const h = 34 + doc.heightOfString(a.detail, { width: width - 28 });
      y = q.ensure(y, h + 8);
      doc.save().roundedRect(left, y, width, h, 6).lineWidth(0.8).stroke(BRAND.gold).restore();
      doc.fillColor(BRAND.gold).font(fonts.bodyBold).fontSize(6.8).text(a.eyebrow.toUpperCase(), left + 14, y + 10, { width: width - 28, characterSpacing: 1.1 });
      doc.fillColor(BRAND.ink).font(fonts.bodyMedium).fontSize(10.5).text(a.title, left + 14, doc.y + 2, { width: width - 28 });
      doc.fillColor(BRAND.muted).font(fonts.body).fontSize(9).text(a.detail, left + 14, doc.y + 1, { width: width - 28 });
      y += h + 8;
    }
    y = q.paragraph('Nothing is booked, paid or sent without your yes. Open QÉRA to approve or decline.', y, { colour: BRAND.muted, italic: true, size: 8.8 }) + 6;
  }

  lines('Today’s agenda', d.meetings, d.calendarConnected ? 'Your calendar is clear today.' : 'Connect your calendar and QÉRA will brief you on every meeting.');
  if (d.nextMeeting) {
    const n = d.nextMeeting;
    y = q.label(`Before “${n.title}”`, y);
    const bits = [n.attendees.length ? `With ${n.attendees.slice(0, 4).join(', ')}.` : '', n.recentEmails.length ? `Recent: ${n.recentEmails.slice(0, 2).join('; ')}.` : '', n.remembered.length ? `Remembered: ${n.remembered.slice(0, 2).join('; ')}.` : '', n.openTasks.length ? `Open: ${n.openTasks.slice(0, 2).join('; ')}.` : ''].filter(Boolean).join(' ');
    if (bits) y = q.paragraph(bits, y, { size: 9 }) + 6;
  }
  if (d.conflicts?.length) y = q.paragraph(`Conflicts: ${d.conflicts.map((c) => `${c.a} and ${c.b} at ${c.at}`).join('; ')}.`, y, { colour: BRAND.critical, size: 9 }) + 6;
  lines('Your priorities', d.priorities, 'A clear desk: nothing is due.');
  if (d.communications?.connected) {
    const c = d.communications;
    y = q.heading('Communications', y, 14);
    y = q.paragraph(`${c.urgent.length} urgent · ${c.needsReply} awaiting a reply · ${c.commitments.length} commitments to keep.`, y, { font: 'bodyMedium' }) + 2;
    for (const u of c.urgent.slice(0, 5)) y = q.paragraph(`${u.from}: ${u.subject}`, y, { size: 9, indent: 12 });
    for (const m of c.commitments.slice(0, 5)) y = q.paragraph(`Promised: ${m.text}${m.followUpOn ? ` (follow up ${m.followUpOn})` : ''}`, y, { size: 9, indent: 12, colour: BRAND.muted });
    y += 8;
  }
  lines('What I’m handling for you', d.handling, 'Nothing in hand yet. Delegate a responsibility, or ask me to keep watch.');
  lines('Arranged', d.completed, 'Nothing confirmed this week.');

  // The opportunities, up to four, with the reason.
  if (d.opportunities.length) {
    y = q.heading('I’ve identified a few opportunities for you', y, 14);
    const ops = d.opportunities.slice(0, 4);
    const col = (width - 12) / 2;
    for (let i = 0; i < ops.length; i += 2) {
      const pair = ops.slice(i, i + 2);
      const hs = pair.map((o) => { doc.font(fonts.body).fontSize(8.6); return 62 + doc.heightOfString([o.why, o.price].filter(Boolean).join(' · '), { width: col - 24 }); });
      const h = Math.max(...hs);
      y = q.ensure(y, h + 10);
      pair.forEach((o, j) => {
        const x = left + j * (col + 12);
        doc.save().roundedRect(x, y, col, h, 6).fill(BRAND.ivory).restore();
        doc.save().rect(x, y, 3, h).fill(BRAND.gold).restore();
        doc.fillColor(BRAND.emerald).font(fonts.bodyBold).fontSize(6.6).text([o.kind === 'experience' ? 'EXPERIENCE' : o.kind.toUpperCase(), o.when ?? ''].filter(Boolean).join('  ·  '), x + 14, y + 10, { width: col - 24, characterSpacing: 0.9 });
        doc.fillColor(BRAND.ink).font(fonts.display).fontSize(13).text(o.title, x + 14, doc.y + 3, { width: col - 24 });
        if (o.subtitle) doc.fillColor(BRAND.muted).font(fonts.body).fontSize(8.4).text(o.subtitle, x + 14, doc.y + 1, { width: col - 24 });
        doc.fillColor(BRAND.ink).font(fonts.bodyItalic).fontSize(8.6).text([o.why, o.price].filter(Boolean).join(' · '), x + 14, doc.y + 4, { width: col - 24 });
      });
      y += h + 10;
    }
  }

  // The close: QÉRA's pillars.
  y = q.ensure(y + 8, 40);
  doc.save().moveTo(left, y).lineTo(right, y).lineWidth(0.5).stroke(BRAND.emerald).restore();
  doc.fillColor(BRAND.emerald).font(fonts.displayItalic).fontSize(11).text('QÉRA knows. QÉRA manages. QÉRA delivers.', left, y + 10, { width, align: 'center' });
  doc.fillColor(BRAND.muted).font(fonts.body).fontSize(7.6).text('Prepared by QÉRA from your calendar, your requests and what you asked it to remember. Prices come from Quintara’s own records.', left, doc.y + 4, { width, align: 'center' });

  const pdf = await q.finish();
  const day = new Date().toISOString().slice(0, 10);
  return { pdf, name: `QERA_${word.charAt(0).toUpperCase()}${word.slice(1)}-briefing_${day}.pdf` };
}
