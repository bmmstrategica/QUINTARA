/**
 * The Daily Brief as a document, in the Quintara house style shared with the financial statements: a full emerald
 * cover with the QÉRA mark, then numbered sections (in brief, for your decision, today, priorities, correspondence,
 * in hand, confirmed, curated for you), key figures as large numerals, decisions in ivory callouts, the next meeting's
 * briefing in an emerald panel, and ruled tables for the day. Empty sections are left out.
 */
import type { ChiefDashboard, CosLine } from '@quintara/domain';
import { BRAND, quintaraDocument } from './pdf-brand.ts';
import type { BriefExtras } from './qera-launch.ts';

const PART: Record<ChiefDashboard['daypart'], string> = { dawn: 'morning', day: 'afternoon', dusk: 'evening', night: 'evening' };
const STATUS: Record<string, string> = {
  confirmed: 'Confirmed', in_calendar: 'In calendar', bookable: 'Available', on_request: 'On request', suggestion: 'Suggested', awaiting_you: 'Your decision',
  awaiting_partner: 'With partner', monitoring: 'Watching', ready: 'Ready', found: 'Found', needs_source: 'Sourcing',
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const two = (n: number) => String(n).padStart(2, '0');

/** The briefing's word for the time of day: "morning", "afternoon" or "evening". */
export const briefingWord = (d: ChiefDashboard) => PART[d.daypart];

export async function briefingPdf(d: ChiefDashboard & Partial<BriefExtras>, who: string): Promise<{ pdf: Buffer; name: string }> {
  const word = briefingWord(d);
  const title = `${cap(word)} Briefing`;
  const plan = d.planName ?? d.plan?.name ?? 'QÉRA';
  const name = who?.trim() || 'Member';
  const first = name.split(/\s+/)[0] ?? name;
  const lead = [d.briefing, d.briefingMore].filter(Boolean).join(' ');
  const q = quintaraDocument({
    eyebrow: 'QÉRA · The Daily Brief', title: `${title} · ${d.dateLabel}`, reference: 'QÉRA', classification: 'Private and confidential', author: 'QÉRA, Quintara',
    cover: {
      mark: 'qera', kicker: `The Daily Brief  ·  ${d.dateLabel}`, title: `${cap(word)} briefing`, accent: `for ${first}.`,
      lede: d.greeting || lead.split(/(?<=\.)\s/)[0] || 'Your day, prepared.',
      strip: [['Prepared for', `${name}\n${plan}`], ['Date and city', `${d.dateLabel}\n${d.city || 'Cape Town'}  ·  issued ${d.time}`], ['Classification', 'Private and confidential, for you alone']],
    },
  });
  const { doc, fonts } = q;
  let y = q.y;

  /** Lines as a ruled table: the time, the engagement with its detail, and its state as a small tag. */
  const lines = (items: CosLine[], firstLabel = 'When') => {
    y = q.table([{ label: firstLabel, width: 0.9 }, { label: 'Engagement', width: 4.6 }, { label: 'Status', width: 1.3, align: 'right' }],
      items.map((it) => [
        { text: it.when || '—', bold: true, colour: BRAND.emerald },
        { text: it.detail ? `${it.title}\n${it.detail}` : it.title },
        STATUS[it.status] ? { text: STATUS[it.status]!, colour: it.status === 'awaiting_you' ? BRAND.gold : BRAND.muted, bold: it.status === 'awaiting_you' } : '',
      ]), y, { size: 8.6 });
  };

  // ---------- 01 In brief ----------
  y = q.heading('In brief', y, 15, `${cap(word)} briefing  ·  ${d.dateLabel}`);
  if (lead) y = q.lede(lead.replace(/^(.{0,140}?\.)/, '**$1**'), y);
  y = q.stats([
    { value: two(d.stats.awaiting), label: 'For your decision' }, { value: two(d.stats.meetings), label: d.stats.meetings === 1 ? 'Meeting today' : 'Meetings today' },
    { value: two(d.stats.active), label: 'In hand, managed by QÉRA' }, { value: two(d.stats.priorities), label: d.stats.priorities === 1 ? 'Priority' : 'Priorities' },
  ], y);

  // ---------- For your decision ----------
  if (d.attention.length) {
    y = q.heading('For your decision', y + 6, 15, 'Nothing proceeds without your approval');
    for (const a of d.attention) y = q.callout(a.eyebrow, `**${a.title}**\n${a.detail}`, y);
    y = q.paragraph('Reply in QÉRA to approve or decline.', y - 6, { size: 8, colour: BRAND.muted, italic: true }) + 8;
  }

  // ---------- Today ----------
  y = q.heading('Today', y + 6, 15, d.calendarConnected ? 'From your calendar' : 'Your day');
  if (d.meetings.length) lines(d.meetings, 'Time');
  else y = q.paragraph(d.calendarConnected ? 'Your calendar is clear. The day is yours.' : 'Connect your calendar and every meeting will arrive already briefed.', y, { italic: true, colour: BRAND.muted }) + 8;
  if (d.nextMeeting) {
    const m = d.nextMeeting;
    const bits = [
      m.attendees.length ? `You will be with **${m.attendees.slice(0, 4).join(', ')}**.` : '',
      m.recentEmails.length ? `Recent correspondence: ${m.recentEmails.slice(0, 2).join('; ')}.` : '',
      m.remembered.length ? `Worth remembering: ${m.remembered.slice(0, 2).join('; ')}.` : '',
      m.openTasks.length ? `Still open: ${m.openTasks.slice(0, 2).join('; ')}.` : '',
    ].filter(Boolean).join(' ');
    if (bits) y = q.quote(`Before ${m.title}`, bits, y);
  }
  if (d.conflicts?.length) y = q.callout('A conflict to resolve', d.conflicts.map((c) => `**${c.a}** and **${c.b}** at ${c.at}`).join('; ') + '.', y, 'warning');

  if (d.priorities.length) { y = q.heading('Priorities', y + 6, 15, 'What matters most'); lines(d.priorities, 'By'); }

  if (d.communications?.connected) {
    const c = d.communications;
    y = q.heading('Correspondence', y + 6, 15, 'Read on your behalf · nothing is sent without you');
    y = q.stats([{ value: two(c.urgent.length), label: 'Urgent' }, { value: two(c.needsReply), label: 'Awaiting your reply' }, { value: two(c.commitments.length), label: c.commitments.length === 1 ? 'Commitment to keep' : 'Commitments to keep' }], y);
    if (c.urgent.length) y = q.table([{ label: 'From', width: 1.6 }, { label: 'Subject', width: 4.4 }], c.urgent.slice(0, 6).map((u) => [{ text: u.from, bold: true }, u.subject]), y, { size: 8.4 });
    if (c.commitments.length) y = q.table([{ label: 'You promised', width: 4.6 }, { label: 'Follow up', width: 1.4, align: 'right' }], c.commitments.slice(0, 6).map((m) => [m.text, m.followUpOn ?? '—']), y, { size: 8.4 });
  }

  if (d.handling.length) { y = q.heading('In hand', y + 6, 15, 'What QÉRA is managing for you'); lines(d.handling); }
  if (d.completed.length) { y = q.heading('Confirmed', y + 6, 15, 'Arranged this week'); lines(d.completed); }

  // ---------- Curated for you: two columns of cards, a gold rule over each ----------
  if (d.opportunities.length) {
    const ops = d.opportunities.slice(0, 4);
    y = q.heading('Curated for you', y + 6, 15, 'Chosen against your tastes and your diary');
    const gap = 22, col = (q.width - gap) / 2;
    const cardH = (o: (typeof ops)[number]) => {
      doc.font(fonts.bodyBold).fontSize(12); let h = doc.heightOfString(o.title, { width: col }) + 22;
      doc.font(fonts.body).fontSize(8.4); if (o.subtitle) h += doc.heightOfString(o.subtitle, { width: col }) + 3;
      doc.font(fonts.bodyItalic).fontSize(8.4); if (o.why) h += doc.heightOfString(o.why, { width: col, lineGap: 1.6 }) + 6;
      return h + (o.price ? 18 : 6);
    };
    for (let i = 0; i < ops.length; i += 2) {
      const pair = ops.slice(i, i + 2), h = Math.max(...pair.map(cardH));
      y = q.ensure(y, h + 16);
      pair.forEach((o, j) => {
        const x = q.left + j * (col + gap);
        doc.save().moveTo(x, y).lineTo(x + col, y).lineWidth(1.3).stroke(BRAND.emerald).restore();
        doc.fillColor(BRAND.gold).font(fonts.bodyBold).fontSize(6).text([o.kind === 'experience' ? 'Experience' : o.kind, o.when ?? ''].filter(Boolean).join('  ·  ').toUpperCase(), x, y + 9, { width: col, characterSpacing: 2.2, lineBreak: false, height: 9, ellipsis: true });
        doc.fillColor(BRAND.emerald).font(fonts.bodyBold).fontSize(12).text(o.title, x, y + 22, { width: col });
        if (o.subtitle) doc.fillColor(BRAND.text).font(fonts.body).fontSize(8.4).text(o.subtitle, x, doc.y + 3, { width: col });
        if (o.why) doc.fillColor(BRAND.muted).font(fonts.bodyItalic).fontSize(8.4).text(o.why, x, doc.y + 6, { width: col, lineGap: 1.6 });
        if (o.price) doc.fillColor(BRAND.ink).font(fonts.bodyBold).fontSize(6.4).text(o.price.toUpperCase(), x, y + h - 10, { width: col, characterSpacing: 1.6, lineBreak: false });
      });
      y += h + 22;
    }
  }

  // ---------- Sign-off ----------
  y = q.quote('Yours, QÉRA  ·  Chief of Staff', `QÉRA knows. QÉRA manages. QÉRA delivers. Compiled from your calendar, your requests and what you have asked me to remember${d.communications?.connected ? ', and your correspondence' : ''}. Prices are drawn from Quintara’s own records and confirmed at booking.`, y + 6);

  const pdf = await q.finish();
  const day = new Date().toISOString().slice(0, 10);
  return { pdf, name: `QERA_${cap(word)}-briefing_${day}.pdf` };
}
