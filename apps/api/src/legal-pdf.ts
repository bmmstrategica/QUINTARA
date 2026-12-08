/** A contract as a Quintara document: the house head, the parties, the clauses, and the signature blocks. */
import { BRAND, quintaraDocument } from './pdf-brand.ts';

export interface ContractForPdf {
  number: string; title: string; status: string; body: string; company: string; counterparty: string;
  signatory: string; signatoryTitle: string; signedOn: string | null; signedByQuintara: string | null; signedByCounterparty: string | null;
}

const STATUS: Record<string, [string, string]> = {
  draft: ['DRAFT FOR REVIEW', '#B5651D'], in_review: ['IN REVIEW', '#B5651D'], approved: ['APPROVED', BRAND.emerald2], sent: ['SENT FOR SIGNATURE', '#3B6E8F'],
  signed: ['SIGNED', BRAND.emerald], active: ['IN FORCE', BRAND.emerald], expired: ['EXPIRED', '#6B6B6B'], terminated: ['TERMINATED', '#8A2D2D'],
};

export function contractPdf(c: ContractForPdf): Promise<Buffer> {
  const draft = c.status === 'draft' || c.status === 'in_review';
  const [label, colour] = STATUS[c.status] ?? [c.status.toUpperCase(), BRAND.emerald];
  const q = quintaraDocument({
    eyebrow: 'Legal Affairs · Agreement', title: c.title, subtitle: `Between ${c.company} and ${c.counterparty}`,
    meta: [['Reference', c.number], ['Status', label.charAt(0) + label.slice(1).toLowerCase()], ...(c.signedOn ? [['Signed', c.signedOn] as [string, string]] : [])],
    reference: c.number, classification: 'Confidential · Initials ______ / ______', watermark: draft ? 'DRAFT' : null, pill: { label, colour }, author: c.company,
  });
  const { doc, fonts, left, width } = q;
  let y = q.y;

  for (const raw of c.body.split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) { y += 5; continue; }
    if (/^\d+\.\s/.test(line) || /^Schedule [A-Z]/.test(line)) {
      // A clause heading: the number in gold, the heading in emerald display type.
      y = q.ensure(y + 6, 60);
      const m = /^(\d+\.)\s*(.*)$/.exec(line);
      if (m) {
        doc.fillColor(BRAND.gold).font(fonts.display).fontSize(12.5).text(m[1]!, left, y, { width: 26, lineBreak: false });
        doc.fillColor(BRAND.emerald).font(fonts.display).fontSize(12.5).text(m[2] || line, left + 26, y, { width: width - 26 });
      } else {
        // A schedule: its own heading, in emerald, with the letter in gold.
        const s2 = /^(Schedule [A-Z])\s*[:.\-–]?\s*(.*)$/.exec(line);
        doc.fillColor(BRAND.gold).font(fonts.display).fontSize(13).text(`${s2?.[1] ?? line}${s2?.[2] ? '  ' : ''}`, left, y, { continued: Boolean(s2?.[2]) });
        if (s2?.[2]) doc.fillColor(BRAND.emerald).text(s2[2]);
      }
      y = doc.y + 4;
    } else if (/^- /.test(line)) {
      y = q.ensure(y, 14);
      doc.fillColor(BRAND.gold).font(fonts.bodyBold).fontSize(9.4).text('·', left + 14, y, { lineBreak: false });
      doc.fillColor(BRAND.ink).font(fonts.body).fontSize(9.4).text(line.slice(2), left + 26, y, { width: width - 26, lineGap: 2 });
      y = doc.y + 2;
    } else {
      y = q.paragraph(line, y, { size: 9.4, align: 'justify', indent: 26 });
    }
  }

  // Signatures, each in an ivory panel.
  y = q.ensure(y + 16, 170);
  y = q.label('Signed', y);
  const colW = (width - 24) / 2, top = y + 4, h = 118;
  const block = (x: number, party: string, name: string | null, title: string) => {
    doc.save().roundedRect(x, top, colW, h, 8).fillAndStroke(BRAND.ivory, BRAND.rule).restore();
    doc.fillColor(BRAND.muted).font(fonts.bodyMedium).fontSize(7).text(`FOR ${party.toUpperCase()}`, x + 14, top + 12, { width: colW - 28, characterSpacing: 1 });
    doc.save().moveTo(x + 14, top + 62).lineTo(x + colW - 14, top + 62).lineWidth(0.5).stroke(BRAND.emerald).restore();
    doc.fillColor(BRAND.ink).font(fonts.display).fontSize(12).text(name ?? 'Name', x + 14, top + 68, { width: colW - 28 });
    doc.fillColor(BRAND.muted).font(fonts.body).fontSize(8).text(title || ' ', x + 14, top + 84, { width: colW - 28 });
    doc.text(`Date  ${c.signedOn ?? '____________________'}`, x + 14, top + 98, { width: colW - 28 });
  };
  block(left, c.company, c.signedByQuintara ?? (c.signatory || null), c.signatoryTitle);
  block(left + colW + 24, c.counterparty, c.signedByCounterparty, '');
  return q.finish();
}
