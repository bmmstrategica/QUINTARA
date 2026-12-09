/**
 * Quintara documents: the house style every generated PDF shares, after the member's daily brief and QÉRA's documents.
 *
 *  - The emblem and the QUINTARA wordmark, drawn from the same vector outlines as the apps (design-tokens), centred at
 *    the head of the first page; a small wordmark on every page after.
 *  - Cormorant Garamond for titles and headings, Jost for text (both SIL Open Font License, in assets/fonts).
 *  - Emerald (#183C32) for titles, eyebrows and rules; champagne gold (#A8864B) as the accent; warm ivory panels.
 *  - A footer on every page: the document's reference, its classification, "Powered by Quintara" and the page count.
 *
 * If the font files are missing (an unusual deployment), the PDF still renders in the built-in Times and Helvetica.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { EMBLEM, WORDMARK } from '@quintara/design-tokens';
import type { LogoShape } from '@quintara/design-tokens';

export const BRAND = { emerald: '#183C32', emerald2: '#2F6B57', gold: '#A8864B', ink: '#161616', muted: '#5E5E5E', rule: '#E5E2DB', ivory: '#FBF9F4', panel: '#F4F0E6', critical: '#8A2D2D' } as const;

const FONT_DIR = fileURLToPath(new URL('../assets/fonts/', import.meta.url));
const FILES = {
  display: 'CormorantGaramond_600SemiBold.ttf', displayItalic: 'CormorantGaramond_600SemiBold_Italic.ttf', displayLight: 'CormorantGaramond_500Medium.ttf',
  body: 'Jost_400Regular.ttf', bodyItalic: 'Jost_400Regular_Italic.ttf', bodyMedium: 'Jost_500Medium.ttf', bodyBold: 'Jost_600SemiBold.ttf',
} as const;
const FALLBACK: Record<keyof typeof FILES, string> = { display: 'Times-Bold', displayItalic: 'Times-BoldItalic', displayLight: 'Times-Roman', body: 'Helvetica', bodyItalic: 'Helvetica-Oblique', bodyMedium: 'Helvetica', bodyBold: 'Helvetica-Bold' };
export type FontRole = keyof typeof FILES;

/** Registers the brand fonts on a document; returns the name to use for each role. */
export function registerFonts(doc: PDFKit.PDFDocument): Record<FontRole, string> {
  const out = {} as Record<FontRole, string>;
  for (const [role, file] of Object.entries(FILES) as [FontRole, string][]) {
    const path = FONT_DIR + file;
    if (existsSync(path)) { doc.registerFont(`Q-${role}`, path); out[role] = `Q-${role}`; } else out[role] = FALLBACK[role];
  }
  return out;
}

/** Draws a logo outline at (x, y), `height` points tall, in a colour. Returns its width. */
export function drawShape(doc: PDFKit.PDFDocument, shape: LogoShape, x: number, y: number, height: number, colour: string): number {
  const scale = height / shape.height;
  doc.save().translate(x, y).scale(scale).path(shape.d).fillColor(colour).fill('even-odd').restore();
  return shape.width * scale;
}
export const emblemWidth = (h: number) => (EMBLEM.width / EMBLEM.height) * h;
export const wordmarkWidth = (h: number) => (WORDMARK.width / WORDMARK.height) * h;

export interface QuintaraDocOptions {
  /** e.g. "Legal Affairs · Contract", "Finance Centre · Management accounts" */
  eyebrow: string;
  title: string;
  /** One line under the title: the parties, the period, who it was prepared for. */
  subtitle?: string;
  /** Small facts in a row under the subtitle: [label, value]. */
  meta?: [string, string][];
  /** The reference shown in the footer, e.g. "QL-2026-0014". */
  reference: string;
  /** e.g. "Confidential", "Strictly confidential", "For the member". */
  classification?: string;
  /** A diagonal mark on every page, e.g. "DRAFT", "PROVISIONAL". */
  watermark?: string | null;
  /** A status pill at the top right, e.g. { label: 'APPROVED', colour: '#2F6B45' }. */
  pill?: { label: string; colour: string } | null;
  landscape?: boolean;
  author?: string;
}

export interface QuintaraDoc {
  doc: PDFKit.PDFDocument;
  fonts: Record<FontRole, string>;
  /** Content area. */
  left: number; right: number; width: number; top: number; bottom: number;
  /** Starts a new page with the running header; returns the y to continue from. */
  newPage(): number;
  /** Makes sure `needed` points fit below y, starting a new page if not; returns the y to use. */
  ensure(y: number, needed: number): number;
  /** A section heading in the house style: emerald display type over a fine emerald rule. Returns the next y. */
  heading(text: string, y: number, size?: number): number;
  /** The small uppercase emerald label used above groups (as "TODAY" in the daily brief). Returns the next y. */
  label(text: string, y: number): number;
  /** Body text at y; returns the next y. */
  paragraph(text: string, y: number, opts?: { size?: number; colour?: string; indent?: number; align?: 'left' | 'justify'; italic?: boolean; font?: FontRole }): number;
  /** Writes the footers and watermarks on every page and returns the PDF. */
  finish(): Promise<Buffer>;
}

/** Opens a Quintara document with its first-page head drawn; content starts at the returned `y`. */
export function quintaraDocument(o: QuintaraDocOptions): QuintaraDoc & { y: number } {
  const M = o.landscape ? 44 : 56;
  const doc = new PDFDocument({ size: 'A4', layout: o.landscape ? 'landscape' : 'portrait', margins: { top: 70, bottom: 70, left: M, right: M }, bufferPages: true,
    info: { Title: o.title, Author: o.author ?? 'Quintara', Subject: o.eyebrow, Creator: 'Quintara', Producer: 'Quintara' } });
  const chunks: Buffer[] = [];
  doc.on('data', (b: Buffer) => chunks.push(b));
  const ended = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  const fonts = registerFonts(doc);
  const W = doc.page.width, H = doc.page.height;
  const left = M, right = W - M, width = right - left, bottom = H - 78;

  // The first page's head: a hairline of gold at the very top, then the emblem and wordmark centred, as in the apps.
  doc.save().rect(0, 0, W, 4).fill(BRAND.emerald).restore();
  const eh = 46, ew = emblemWidth(eh);
  drawShape(doc, EMBLEM, (W - ew) / 2, 34, eh, BRAND.emerald);
  const wh = 11, ww = wordmarkWidth(wh);
  drawShape(doc, WORDMARK, (W - ww) / 2, 34 + eh + 12, wh, BRAND.ink);
  if (o.pill) {
    doc.font(fonts.bodyBold).fontSize(7);
    const pw = doc.widthOfString(o.pill.label) + 18;
    doc.save().roundedRect(right - pw, 36, pw, 17, 8.5).fill(o.pill.colour).restore();
    doc.fillColor('#FFFFFF').text(o.pill.label, right - pw, 41, { width: pw, align: 'center', lineBreak: false, characterSpacing: 0.6 });
  }
  let y = 34 + eh + 12 + wh + 26;
  doc.fillColor(BRAND.emerald).font(fonts.bodyBold).fontSize(7.5).text(o.eyebrow.toUpperCase(), left, y, { width, align: 'center', characterSpacing: 2.2 });
  y = doc.y + 8;
  doc.fillColor(BRAND.emerald).font(fonts.display).fontSize(o.title.length > 60 ? 22 : 27).text(o.title, left + 20, y, { width: width - 40, align: 'center', lineGap: 1 });
  y = doc.y + 6;
  if (o.subtitle) { doc.fillColor(BRAND.muted).font(fonts.body).fontSize(9.5).text(o.subtitle, left + 30, y, { width: width - 60, align: 'center' }); y = doc.y + 4; }
  if (o.meta?.length) {
    const line = o.meta.map(([k, v]) => `${k.toUpperCase()}  ${v}`).join('      ');
    doc.fillColor(BRAND.muted).font(fonts.bodyMedium).fontSize(7.2).text(line, left, y + 4, { width, align: 'center', characterSpacing: 0.6 });
    y = doc.y + 4;
  }
  // The double rule under the head: emerald, and a short gold accent at its centre.
  y += 10;
  doc.save().moveTo(left, y).lineTo(right, y).lineWidth(0.6).stroke(BRAND.emerald).restore();
  doc.save().moveTo(W / 2 - 22, y).lineTo(W / 2 + 22, y).lineWidth(2).stroke(BRAND.gold).restore();
  y += 22;

  const runningHead = () => {
    doc.save().rect(0, 0, W, 3).fill(BRAND.emerald).restore();
    drawShape(doc, EMBLEM, left, 26, 16, BRAND.emerald);
    drawShape(doc, WORDMARK, left + emblemWidth(16) + 8, 30.5, 7, BRAND.ink);
    doc.fillColor(BRAND.muted).font(fonts.body).fontSize(7.5).text(o.title, left + 150, 29, { width: width - 150, align: 'right', lineBreak: false, ellipsis: true });
    doc.save().moveTo(left, 50).lineTo(right, 50).lineWidth(0.4).stroke(BRAND.rule).restore();
  };
  const api: QuintaraDoc = {
    doc, fonts, left, right, width, top: 66, bottom,
    newPage() { doc.addPage(); runningHead(); return 66; },
    ensure(at, needed) { return at + needed > bottom ? api.newPage() : at; },
    heading(text, at, size = 15) {
      at = api.ensure(at, size + 40);
      doc.fillColor(BRAND.emerald).font(fonts.display).fontSize(size).text(text, left, at, { width });
      const ny = doc.y + 3;
      doc.save().moveTo(left, ny).lineTo(right, ny).lineWidth(0.6).stroke(BRAND.emerald).restore();
      return ny + 10;
    },
    label(text, at) {
      at = api.ensure(at, 30);
      doc.fillColor(BRAND.emerald).font(fonts.bodyBold).fontSize(7).text(text.toUpperCase(), left, at, { width, characterSpacing: 1.6 });
      return doc.y + 5;
    },
    paragraph(text, at, p = {}) {
      const size = p.size ?? 9.6, indent = p.indent ?? 0;
      const font = p.font ? fonts[p.font] : p.italic ? fonts.bodyItalic : fonts.body;
      doc.font(font).fontSize(size);
      const h = doc.heightOfString(text, { width: width - indent, lineGap: 2 });
      at = api.ensure(at, Math.min(h, 60));
      doc.fillColor(p.colour ?? BRAND.ink).font(font).fontSize(size).text(text, left + indent, at, { width: width - indent, align: p.align ?? 'left', lineGap: 2 });
      return doc.y + 4;
    },
    async finish() {
      const range = doc.bufferedPageRange();
      for (let i = range.start; i < range.start + range.count; i++) {
        doc.switchToPage(i);
        const keep = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;
        if (o.watermark) {
          const size = Math.min(W, H) / (o.watermark.length > 8 ? 7.5 : 5.5);
          doc.save().rotate(-30, { origin: [W / 2, H / 2] }).fillColor(BRAND.gold).opacity(0.07).font(fonts.display).fontSize(size)
            .text(o.watermark, -W / 2, H / 2 - size / 2, { width: W * 2, align: 'center', lineBreak: false, characterSpacing: 4 }).restore();
          doc.opacity(1);
        }
        doc.save().moveTo(left, H - 52).lineTo(right, H - 52).lineWidth(0.4).stroke(BRAND.rule).restore();
        doc.fillColor(BRAND.muted).font(fonts.body).fontSize(6.8)
          .text(`${o.reference}${o.classification ? `   ·   ${o.classification}` : ''}`, left, H - 44, { width: width * 0.36, height: 9, lineBreak: false, ellipsis: true });
        doc.fillColor(BRAND.emerald).font(fonts.displayItalic).fontSize(8.5).text('Powered by Quintara', left, H - 45, { width, align: 'center', lineBreak: false });
        doc.fillColor(BRAND.muted).font(fonts.body).fontSize(6.8).text(`Page ${i - range.start + 1} of ${range.count}`, right - 120, H - 44, { width: 120, align: 'right', lineBreak: false });
        doc.page.margins.bottom = keep;
      }
      doc.end();
      return ended;
    },
  };
  return { ...api, y };
}
