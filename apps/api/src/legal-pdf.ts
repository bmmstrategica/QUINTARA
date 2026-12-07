/** A contract as a branded PDF: Quintara's header, the parties, the clauses, and the signature blocks. */
import PDFDocument from 'pdfkit';

const INK = '#17171A', GOLD = '#A8864B', MUTED = '#6B6B6B', RULE = '#D9D2C3';

export interface ContractForPdf {
  number: string; title: string; status: string; body: string; company: string; counterparty: string;
  signatory: string; signatoryTitle: string; signedOn: string | null; signedByQuintara: string | null; signedByCounterparty: string | null;
}

export function contractPdf(c: ContractForPdf): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margins: { top: 70, bottom: 70, left: 64, right: 64 }, bufferPages: true, info: { Title: `${c.number} ${c.title}`, Author: c.company, Creator: 'Quintara Legal Affairs' } });
  const chunks: Buffer[] = [];
  doc.on('data', (b: Buffer) => chunks.push(b));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  const W = doc.page.width, H = doc.page.height, L = 64, inner = W - 128;

  doc.save().rect(0, 0, W, 96).fill(INK).restore();
  doc.fillColor(GOLD).font('Times-Roman').fontSize(13).text('Q U I N T A R A', L, 30, { characterSpacing: 2, lineBreak: false });
  doc.fillColor('#C9C2B2').font('Helvetica').fontSize(8).text(`${c.number}  |  ${c.status === 'draft' || c.status === 'in_review' ? 'DRAFT FOR REVIEW' : c.status.toUpperCase()}`, L, 56, { width: inner, lineBreak: false });
  doc.fillColor(INK).font('Times-Roman').fontSize(20).text(c.title, L, 122, { width: inner });
  doc.moveDown(0.4).font('Helvetica').fontSize(9).fillColor(MUTED).text(`Between ${c.company} and ${c.counterparty}`, { width: inner });
  doc.moveDown(0.6).save().moveTo(L, doc.y).lineTo(W - L, doc.y).lineWidth(0.6).stroke(GOLD).restore();
  doc.moveDown(1);

  for (const raw of c.body.split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) { doc.moveDown(0.5); continue; }
    if (/^\d+\.\s/.test(line) || /^Schedule [A-Z]/.test(line)) {
      if (doc.y > H - 140) doc.addPage();
      doc.moveDown(0.3).font('Helvetica-Bold').fontSize(10).fillColor(INK).text(line, L, doc.y, { width: inner });
      doc.moveDown(0.2);
    } else if (/^- /.test(line)) {
      doc.font('Helvetica').fontSize(9.5).fillColor(INK).text(`•  ${line.slice(2)}`, L + 12, doc.y, { width: inner - 12, align: 'left', lineGap: 1.5 });
    } else {
      doc.font('Helvetica').fontSize(9.5).fillColor(INK).text(line, L, doc.y, { width: inner, align: 'justify', lineGap: 1.5 });
    }
  }

  if (doc.y > H - 230) doc.addPage();
  doc.moveDown(2).font('Helvetica-Bold').fontSize(10).fillColor(INK).text('Signed', L, doc.y);
  const top = doc.y + 14, colW = (inner - 30) / 2;
  const block = (x: number, party: string, name: string | null, title: string) => {
    doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(`For ${party}`, x, top, { width: colW });
    doc.save().moveTo(x, top + 54).lineTo(x + colW, top + 54).lineWidth(0.5).stroke(RULE).restore();
    doc.fillColor(INK).fontSize(9).text(name ?? 'Name', x, top + 60, { width: colW });
    doc.fillColor(MUTED).fontSize(8).text(title || ' ', x, top + 73, { width: colW });
    doc.text(`Date: ${c.signedOn ?? '________________'}`, x, top + 88, { width: colW });
  };
  block(L, c.company, c.signedByQuintara ?? (c.signatory || null), c.signatoryTitle);
  block(L + colW + 30, c.counterparty, c.signedByCounterparty, '');

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const keep = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    if (c.status === 'draft' || c.status === 'in_review') {
      doc.save().rotate(-30, { origin: [W / 2, H / 2] }).fillColor('#B5651D').opacity(0.06).font('Helvetica-Bold').fontSize(90).text('DRAFT', -W / 2, H / 2 - 45, { width: W * 2, align: 'center', lineBreak: false }).restore();
      doc.opacity(1);
    }
    doc.save().moveTo(L, H - 48).lineTo(W - L, H - 48).lineWidth(0.5).stroke(RULE).restore();
    doc.fillColor(MUTED).font('Helvetica').fontSize(7).text(`${c.number}. Confidential. Initials: ______ / ______`, L, H - 40, { width: inner - 80, lineBreak: false });
    doc.text(`Page ${i - range.start + 1} of ${range.count}`, W - L - 80, H - 40, { width: 80, align: 'right', lineBreak: false });
    doc.page.margins.bottom = keep;
  }
  doc.end();
  return done;
}
