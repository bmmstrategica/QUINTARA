/**
 * Quintara documents: the house style every generated PDF shares (financial statements, the valuation report, HR and
 * legal documents, Social Studio reports and QÉRA's daily brief).
 *
 *  - A full-bleed emerald cover: the emblem and wordmark, a spaced-capitals kicker, a large title whose second line is
 *    in champagne, a two-tone rule, a short lede, fine concentric arcs with a single gold arc, and a white information
 *    strip (what it is, who it is for, its classification) above the web address.
 *  - Inside: the emblem and wordmark at the top left with a running title at the right; numbered sections ("01") in
 *    large grey numerals beside an emerald title, over a gold-and-grey rule; key figures in a row of large numerals;
 *    ivory callouts and emerald quotation panels; tables with spaced-capital headers over a heavy emerald rule.
 *  - Jost for titles and text, Cormorant Garamond for accents (both SIL Open Font License, in assets/fonts).
 *  - A footer on every inside page: the reference, the classification, the month, the web address and the page.
 *
 * If the font files are missing (an unusual deployment), the PDF still renders in the built-in Times and Helvetica.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { EMBLEM, QERA_MARK_PATH, WORDMARK } from '@quintara/design-tokens';
import type { LogoShape } from '@quintara/design-tokens';

export const BRAND = { emerald: '#183C32', emerald2: '#2F6B57', deep: '#0C2019', gold: '#A8864B', champagne: '#C9A86A', grey: '#BDB8AE', ink: '#161616', text: '#2B2B2B', muted: '#6B6A66', rule: '#E2DED5', ivory: '#FBF9F4', panel: '#F3EFE6', mist: '#A9B8B1', critical: '#8A2D2D' } as const;

export const WEB_ADDRESS = 'www.quintaraapp.com';
const MONTH = (d: Date) => d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Africa/Johannesburg' });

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

export interface CoverOptions {
  /** Spaced capitals above the title (defaults to the eyebrow). */
  kicker?: string;
  /** The title on the cover (defaults to the document title); `accent` is a second line set in champagne. */
  title?: string;
  accent?: string;
  /** A sentence or two under the title. */
  lede?: string;
  /** Up to three facts in the white strip at the foot of the cover: [label, value]. */
  strip?: [string, string][];
  /** Which mark leads the cover: the Quintara emblem (default) or QÉRA's. */
  mark?: 'quintara' | 'qera';
}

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
  /** A full cover page, for reports and statements. Without it the first page opens with a compact head. */
  cover?: CoverOptions | null;
  /** The date the document speaks for (the month in the footer). Defaults to now. */
  date?: Date;
}

export interface TableColumn { label: string; width: number; align?: 'left' | 'right' | 'center' }
export type TableCell = string | { text: string; bold?: boolean; colour?: string; italic?: boolean; badge?: string };

export interface QuintaraDoc {
  doc: PDFKit.PDFDocument;
  fonts: Record<FontRole, string>;
  /** Content area. */
  left: number; right: number; width: number; top: number; bottom: number;
  /** Starts a new page with the running header; returns the y to continue from. */
  newPage(): number;
  /** Makes sure `needed` points fit below y, starting a new page if not; returns the y to use. */
  ensure(y: number, needed: number): number;
  /** A numbered section: "01" in large grey numerals, the title in emerald, a gold-and-grey rule. Returns the next y. */
  heading(text: string, y: number, size?: number, kicker?: string): number;
  /** A heading inside a section. Returns the next y. */
  subheading(text: string, y: number): number;
  /** The spaced-capitals label used above groups. Returns the next y. */
  label(text: string, y: number, colour?: string): number;
  /** Body text at y; **double asterisks** set words in bold. Returns the next y. */
  paragraph(text: string, y: number, opts?: { size?: number; colour?: string; indent?: number; align?: 'left' | 'justify'; italic?: boolean; font?: FontRole; width?: number }): number;
  /** A larger opening paragraph; **bold** allowed. */
  lede(text: string, y: number): number;
  /** Key figures in a row of large numerals divided by hairlines. */
  stats(items: { value: string; label: string }[], y: number): number;
  /** An ivory panel with a spaced-capitals label. */
  callout(label: string, text: string, y: number, tone?: 'ivory' | 'warning'): number;
  /** An emerald panel with ivory text, for a quotation or the one thing to remember. */
  quote(label: string, text: string, y: number): number;
  /** A table: spaced-capital headers over a heavy emerald rule, fine rules between rows; repeats its header across pages. */
  table(columns: TableColumn[], rows: TableCell[][], y: number, opts?: { size?: number; firstBold?: boolean }): number;
  /** A small filled tag, as "TIER 1". Returns its width. */
  badge(text: string, x: number, y: number, fill?: string): number;
  /** Writes the footers and watermarks on every page and returns the PDF. */
  finish(): Promise<Buffer>;
}

/** Opens a Quintara document; content starts at the returned `y` (on the page after the cover when there is one). */
export function quintaraDocument(o: QuintaraDocOptions): QuintaraDoc & { y: number } {
  const M = o.landscape ? 48 : 60;
  const doc = new PDFDocument({ size: 'A4', layout: o.landscape ? 'landscape' : 'portrait', margins: { top: 70, bottom: 70, left: M, right: M }, bufferPages: true,
    info: { Title: o.title, Author: o.author ?? 'Quintara', Subject: o.eyebrow, Creator: 'Quintara', Producer: 'Quintara' } });
  const chunks: Buffer[] = [];
  doc.on('data', (b: Buffer) => chunks.push(b));
  const ended = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  const fonts = registerFonts(doc);
  const W = doc.page.width, H = doc.page.height;
  const left = M, right = W - M, width = right - left, bottom = H - 80, top = 84;
  const month = MONTH(o.date ?? new Date());
  const caps = (text: string, x: number, at: number, p: { w?: number; colour?: string; size?: number; align?: 'left' | 'right' | 'center'; spacing?: number; font?: string } = {}) => {
    doc.fillColor(p.colour ?? BRAND.gold).font(p.font ?? fonts.bodyBold).fontSize(p.size ?? 6.8)
      .text(text.toUpperCase(), x, at, { width: p.w ?? width, height: (p.size ?? 6.8) * 1.5, align: p.align ?? 'left', characterSpacing: p.spacing ?? 2.6, lineBreak: false, ellipsis: true });
  };
  const hair = (x1: number, x2: number, at: number, colour: string = BRAND.rule, w = 0.5) => { doc.save().moveTo(x1, at).lineTo(x2, at).lineWidth(w).stroke(colour).restore(); };
  const twoTone = (x: number, at: number, long = 46, h = 3.2) => {
    doc.save().rect(x, at, long, h).fill(BRAND.gold).restore();
    doc.save().rect(x + long + 4, at, 16, h).fill(BRAND.grey).restore();
  };
  const qeraMark = (x: number, at: number, size: number, colour: string) => { doc.save().translate(x, at).scale(size / 100).path(QERA_MARK_PATH).fill(colour).restore(); };
  /** Text with **bold** runs, wrapped in `w`. */
  const rich = (text: string, x: number, at: number, w: number, p: { size: number; colour: string; bold?: string; font?: string; gap?: number; align?: 'left' | 'justify' }) => {
    const parts = text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
    doc.fillColor(p.colour).fontSize(p.size);
    if (parts.length <= 1) { doc.font(p.font ?? fonts.body).text(text.replace(/\*\*/g, ''), x, at, { width: w, lineGap: p.gap ?? 2.4, align: p.align ?? 'left' }); return; }
    parts.forEach((part, i) => {
      const bold = part.startsWith('**');
      doc.font(bold ? (p.bold ?? fonts.bodyBold) : (p.font ?? fonts.body));
      const more = i < parts.length - 1, t = bold ? part.slice(2, -2) : part;
      if (i === 0) doc.text(t, x, at, { width: w, lineGap: p.gap ?? 2.4, continued: more, align: p.align ?? 'left' });
      else doc.text(t, { continued: more });
    });
  };
  const richHeight = (text: string, w: number, size: number, gap = 2.4, font = fonts.body) => doc.font(font).fontSize(size).heightOfString(text.replace(/\*\*/g, ''), { width: w, lineGap: gap });

  const brandMark = (x: number, at: number, h: number, colour: string, word: string) => {
    const ew = drawShape(doc, EMBLEM, x, at, h, colour);
    drawShape(doc, WORDMARK, x + ew + h * 0.32, at + h * 0.34, h * 0.32, word);
  };

  // ---------- The cover ----------
  const cover = o.cover ?? null;
  if (cover) {
    const keepBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const CH = Math.round(H * 0.785);
    const grad = doc.linearGradient(0, 0, W, CH);
    grad.stop(0, BRAND.deep).stop(0.55, BRAND.emerald).stop(1, '#1F4A3C');
    doc.save().rect(0, 0, W, CH).fill(grad).restore();
    // Fine concentric arcs from beyond the lower right, a gold arc and an ivory one across them.
    doc.save().rect(0, 0, W, CH).clip();
    const cx = W * 1.02, cy = CH * 1.08;
    for (let r = 120; r < 1100; r += 46) doc.circle(cx, cy, r).lineWidth(0.4).strokeOpacity(0.13).stroke('#F4F0E6');
    doc.strokeOpacity(1);
    doc.circle(cx, cy, W * 0.56).lineWidth(9).stroke(BRAND.gold);
    doc.circle(cx, cy, W * 0.56 + 13).lineWidth(0.8).strokeOpacity(0.55).stroke('#F4F0E6');
    doc.restore();
    doc.strokeOpacity(1).fillOpacity(1);

    // The marks and the running line at the top.
    if (cover.mark === 'qera') {
      qeraMark(left, 54, 34, '#F4F0E6');
      caps('QÉRA', left + 46, 58, { colour: '#F4F0E6', size: 13, spacing: 5, w: 200 });
      caps('Chief of Staff  ·  Quintara', left + 46, 76, { colour: BRAND.mist, size: 6.4, spacing: 2.2, w: 200, font: fonts.bodyMedium });
    } else {
      const eh = 46, ew = drawShape(doc, EMBLEM, left, 50, eh, '#F4F0E6');
      drawShape(doc, WORDMARK, left + ew + 14, 50 + eh / 2 - 6, 12, '#F4F0E6');
    }
    caps(`${o.eyebrow.split('·').pop()!.trim()}  ·  ${month}`, left + 170, 70, { w: width - 170, align: 'right', colour: '#D9D3C4', size: 6.2, spacing: 2.4, font: fonts.bodyMedium });

    // The title block, set low on the page.
    let cy2 = H * 0.36;
    caps(cover.kicker ?? o.eyebrow, left, cy2, { colour: BRAND.champagne, size: 7.4, spacing: 3.4 });
    cy2 += 22;
    const tw = width * 0.82, tsize = (cover.title ?? o.title).length > 48 ? 30 : 36;
    doc.fillColor('#FFFFFF').font(fonts.bodyBold).fontSize(tsize).text(cover.title ?? o.title, left - 1, cy2, { width: tw, lineGap: -2 });
    cy2 = doc.y;
    if (cover.accent) { doc.fillColor(BRAND.champagne).font(fonts.bodyBold).fontSize(tsize).text(cover.accent, left - 1, cy2, { width: tw, lineGap: -2 }); cy2 = doc.y; }
    cy2 += 16;
    twoTone(left, cy2);
    cy2 += 20;
    const lede = cover.lede ?? o.subtitle;
    if (lede) doc.fillColor('#E4E0D6').font(fonts.body).fontSize(11.5).text(lede, left, cy2, { width: width * 0.62, lineGap: 3.5 });

    // The strip: a gold-and-grey line across the page, then the facts in columns with hairlines between them.
    doc.save().rect(0, CH, W * 0.62, 4).fill(BRAND.gold).restore();
    doc.save().rect(W * 0.62 + 3, CH + 1, W, 2.5).fill(BRAND.grey).restore();
    const strip = (cover.strip ?? [['Prepared by', 'Quintara'], ['Date', month], ['Classification', o.classification ?? 'Confidential']]).slice(0, 3);
    const sw = width / strip.length, sy = CH + 40;
    strip.forEach(([k, v], i) => {
      const x = left + i * sw + (i ? 14 : 0);
      if (i) doc.save().moveTo(left + i * sw, sy - 2).lineTo(left + i * sw, sy + 40).lineWidth(0.6).stroke(BRAND.rule).restore();
      caps(k, x, sy, { w: sw - 20, size: 6.2, spacing: 2.2 });
      doc.fillColor(BRAND.ink).font(fonts.body).fontSize(9).text(v, x, sy + 14, { width: sw - 24, lineGap: 1.5, height: 36, ellipsis: true });
    });
    caps(WEB_ADDRESS, left, H - 58, { w: width, align: 'right', colour: BRAND.emerald, size: 7.6, spacing: 2.4 });
    doc.page.margins.bottom = keepBottom;
    doc.addPage();
  }

  const runningHead = () => {
    const eh = 20, ew = drawShape(doc, EMBLEM, left, 30, eh, BRAND.emerald);
    drawShape(doc, WORDMARK, left + ew + 7, 30 + eh / 2 - 3.3, 6.6, BRAND.emerald);
    doc.fillColor(BRAND.muted).font(fonts.body).fontSize(7.4).text(`${o.eyebrow.split('·').pop()!.trim()}  ·  ${o.title}`, left + 170, 37, { width: width - 170, align: 'right', lineBreak: false, ellipsis: true });
    hair(left, right, 60, BRAND.rule, 0.6);
  };

  let y: number;
  if (cover) { runningHead(); y = top + 8; }
  else {
    // The compact head: the marks at the top left, the eyebrow and month at the right, then the title block.
    const eh = 34, ew = drawShape(doc, EMBLEM, left, 34, eh, BRAND.emerald);
    drawShape(doc, WORDMARK, left + ew + 10, 34 + eh / 2 - 4.5, 9, BRAND.emerald);
    if (o.pill) {
      doc.font(fonts.bodyBold).fontSize(6.6);
      const pw = doc.widthOfString(o.pill.label) + 22;
      doc.save().rect(right - pw, 36, pw, 15).fill(o.pill.colour).restore();
      doc.fillColor('#FFFFFF').text(o.pill.label, right - pw, 40.5, { width: pw, align: 'center', lineBreak: false, characterSpacing: 1.6 });
      caps(month, right - 200, 58, { w: 200, align: 'right', colour: BRAND.muted, size: 6.2, spacing: 2.2, font: fonts.bodyMedium });
    } else caps(month, right - 220, 46, { w: 220, align: 'right', colour: BRAND.muted, size: 6.4, spacing: 2.4, font: fonts.bodyMedium });
    hair(left, right, 84, BRAND.rule, 0.6);
    y = 104;
    caps(o.eyebrow, left, y, { size: 6.8, spacing: 3 });
    y += 16;
    doc.fillColor(BRAND.emerald).font(fonts.bodyBold).fontSize(o.title.length > 60 ? 18 : 23).text(o.title, left, y, { width: width * 0.9, lineGap: -1 });
    y = doc.y + 10;
    twoTone(left, y);
    y += 14;
    if (o.subtitle) { doc.fillColor(BRAND.text).font(fonts.body).fontSize(10.5).text(o.subtitle, left, y, { width: width * 0.9, lineGap: 2 }); y = doc.y + 4; }
    if (o.meta?.length) {
      y += 8;
      const cols = o.meta.slice(0, 4), mw = width / cols.length;
      hair(left, right, y, BRAND.rule);
      cols.forEach(([k, v], i) => {
        const x = left + i * mw + (i ? 12 : 0);
        if (i) doc.save().moveTo(left + i * mw, y + 8).lineTo(left + i * mw, y + 38).lineWidth(0.5).stroke(BRAND.rule).restore();
        caps(k, x, y + 10, { w: mw - 18, size: 5.8, spacing: 2.2 });
        doc.fillColor(BRAND.ink).font(fonts.body).fontSize(8.6).text(v, x, y + 22, { width: mw - 20, lineBreak: false, ellipsis: true });
      });
      y += 44;
      hair(left, right, y, BRAND.rule);
    }
    y += 22;
  }

  let section = 0;
  const api: QuintaraDoc = {
    doc, fonts, left, right, width, top, bottom,
    newPage() { doc.addPage(); runningHead(); return top; },
    ensure(at, needed) { return at + needed > bottom ? api.newPage() : at; },
    heading(text, at, size = 15, kicker) {
      const ts = size + 4;
      at = api.ensure(at, ts * 2 + 70);
      if (kicker) { caps(kicker, left, at, { size: 6.6, spacing: 3 }); at += 16; }
      section += 1;
      const num = String(section).padStart(2, '0');
      doc.fillColor(BRAND.grey).font(fonts.bodyBold).fontSize(ts * 1.7).text(num, left - 1, at - ts * 0.22, { lineBreak: false });
      const nw = doc.widthOfString(num) + 12;
      doc.fillColor(BRAND.emerald).font(fonts.bodyBold).fontSize(ts).text(text, left + nw, at + ts * 0.28, { width: width - nw, lineGap: -1 });
      const ny = Math.max(doc.y, at + ts * 1.55) + 8;
      twoTone(left, ny);
      return ny + 22;
    },
    subheading(text, at) {
      at = api.ensure(at, 50);
      doc.fillColor(BRAND.emerald).font(fonts.bodyBold).fontSize(12.5).text(text, left, at, { width });
      return doc.y + 6;
    },
    label(text, at, colour) {
      at = api.ensure(at, 30);
      caps(text, left, at, { colour: colour ?? BRAND.gold, size: 6.6, spacing: 2.6 });
      return at + 14;
    },
    paragraph(text, at, p = {}) {
      const size = p.size ?? 9.6, indent = p.indent ?? 0, w = (p.width ?? width) - indent;
      const font = p.font ? fonts[p.font] : p.italic ? fonts.bodyItalic : fonts.body;
      const h = richHeight(text, w, size, 2.4, font);
      at = api.ensure(at, Math.min(h, 60));
      rich(text, left + indent, at, w, { size, colour: p.colour ?? BRAND.text, font, align: p.align });
      return doc.y + 5;
    },
    lede(text, at) {
      const h = richHeight(text, width, 12.5, 4.5);
      at = api.ensure(at, Math.min(h, 80));
      rich(text, left, at, width, { size: 12.5, colour: '#1E2B27', gap: 4.5 });
      return doc.y + 16;
    },
    stats(items, at) {
      at = api.ensure(at, 64);
      const per = Math.min(items.length, 4), w = width / per;
      items.forEach((it, i) => {
        const row = Math.floor(i / per), col = i % per, x = left + col * w + (col ? 16 : 0), yy = at + row * 64;
        if (col) doc.save().moveTo(left + col * w, yy + 2).lineTo(left + col * w, yy + 50).lineWidth(0.6).stroke(BRAND.rule).restore();
        let fs = 24;
        doc.font(fonts.bodyBold);
        while (fs > 11 && doc.fontSize(fs).widthOfString(it.value) > w - 22) fs -= 1;
        doc.fillColor(BRAND.emerald2).font(fonts.bodyBold).fontSize(fs).text(it.value, x, yy + (24 - fs) * 0.6, { width: w - 22, lineBreak: false, ellipsis: true });
        doc.fillColor(BRAND.muted).font(fonts.body).fontSize(7.6).text(it.label, x, yy + 32, { width: w - 22, lineGap: 1, height: 28, ellipsis: true });
      });
      return at + Math.ceil(items.length / per) * 64 + 10;
    },
    callout(label, text, at, tone = 'ivory') {
      const pad = 18, w = width - pad * 2;
      const h = richHeight(text, w, 9.6, 2.6) + pad * 2 + 16;
      at = api.ensure(at, h + 6);
      doc.save().rect(left, at, width, h).fill(tone === 'warning' ? '#FBF1E4' : BRAND.panel).restore();
      if (tone === 'warning') doc.save().rect(left, at, 3, h).fill('#B5651D').restore();
      caps(label, left + pad, at + pad - 2, { w, size: 6.2, spacing: 2.8, colour: tone === 'warning' ? '#9A5418' : BRAND.gold });
      rich(text, left + pad, at + pad + 14, w, { size: 9.6, colour: BRAND.ink, gap: 2.6 });
      return at + h + 18;
    },
    quote(label, text, at) {
      const pad = 22, w = width - pad * 2;
      const h = richHeight(text, w, 10.5, 3.4) + pad * 2 + 16;
      at = api.ensure(at, h + 6);
      doc.save().rect(left, at, width, h).fill(BRAND.emerald).restore();
      caps(label, left + pad, at + pad - 3, { w, size: 6.2, spacing: 2.8, colour: BRAND.mist });
      rich(text, left + pad, at + pad + 13, w, { size: 10.5, colour: '#F4F0E6', gap: 3.4 });
      return at + h + 18;
    },
    badge(text, x, at, fill = BRAND.emerald) {
      doc.font(fonts.bodyBold).fontSize(5.6);
      const bw = doc.widthOfString(text.toUpperCase(), { characterSpacing: 1.4 }) + 10;
      doc.save().rect(x, at, bw, 10).fill(fill).restore();
      doc.fillColor('#FFFFFF').font(fonts.bodyBold).fontSize(5.6).text(text.toUpperCase(), x + 5, at + 2.6, { lineBreak: false, characterSpacing: 1.4 });
      return bw;
    },
    table(columns, rows, at, opts = {}) {
      const size = opts.size ?? 8.4;
      const total = columns.reduce((s, c) => s + c.width, 0);
      const ws = columns.map((c) => (c.width / total) * width);
      const cellText = (c: TableCell) => (typeof c === 'string' ? c : c.text);
      const header = () => {
        doc.font(fonts.bodyBold).fontSize(6);
        const hh = Math.max(...columns.map((c, i) => doc.heightOfString(c.label.toUpperCase(), { width: ws[i]! - 10, characterSpacing: 2 }))) + 8;
        let x = left;
        columns.forEach((c, i) => {
          doc.fillColor(BRAND.ink).font(fonts.bodyBold).fontSize(6).text(c.label.toUpperCase(), x, at, { width: ws[i]! - 10, align: c.align ?? 'left', characterSpacing: 2 });
          x += ws[i]!;
        });
        at += hh;
        hair(left, right, at, BRAND.emerald, 1.3);
        at += 7;
      };
      at = api.ensure(at, 60);
      header();
      rows.forEach((row) => {
        const hs = row.map((c, i) => {
          const bold = typeof c !== 'string' && c.bold || (opts.firstBold && i === 0);
          return doc.font(bold ? fonts.bodyBold : fonts.body).fontSize(size).heightOfString(cellText(c), { width: ws[i]! - 10, lineGap: 1.4 });
        });
        const rh = Math.max(12, ...hs);
        if (at + rh + 8 > bottom) { at = api.newPage(); header(); }
        let x = left;
        row.forEach((c, i) => {
          const o2: Exclude<TableCell, string> = typeof c === 'string' ? { text: c } : c;
          const bold = o2.bold || (opts.firstBold && i === 0);
          if (o2.badge) api.badge(o2.badge, x, at + 1, o2.colour ?? BRAND.emerald);
          else doc.fillColor(o2.colour ?? (bold ? BRAND.ink : BRAND.text)).font(o2.italic ? fonts.bodyItalic : bold ? fonts.bodyBold : fonts.body).fontSize(size)
            .text(cellText(c), x, at, { width: ws[i]! - 10, align: columns[i]?.align ?? 'left', lineGap: 1.4 });
          x += ws[i]!;
        });
        at += rh + 6;
        hair(left, right, at, BRAND.rule, 0.6);
        at += 7;
      });
      return at + 8;
    },
    async finish() {
      const range = doc.bufferedPageRange();
      for (let i = range.start; i < range.start + range.count; i++) {
        doc.switchToPage(i);
        const isCover = cover && i === range.start;
        const keep = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;
        if (o.watermark && !isCover) {
          const size = Math.min(W, H) / (o.watermark.length > 8 ? 7.5 : 5.5);
          doc.save().rotate(-30, { origin: [W / 2, H / 2] }).fillColor(BRAND.gold).opacity(0.07).font(fonts.bodyBold).fontSize(size)
            .text(o.watermark, -W / 2, H / 2 - size / 2, { width: W * 2, align: 'center', lineBreak: false, characterSpacing: 6 }).restore();
          doc.opacity(1);
        }
        if (!isCover) {
          hair(left, right, H - 54, BRAND.rule, 0.6);
          let lead = [o.reference, (o.classification ?? 'Confidential').split('·')[0]!.trim(), month].filter(Boolean).join('   ·   ').toUpperCase();
          doc.font(fonts.bodyMedium).fontSize(6.2);
          const room = width * 0.7;
          while (lead.length > 10 && doc.widthOfString(lead, { characterSpacing: 1.8 }) > room) lead = `${lead.slice(0, -2).trimEnd()}…`.replace(/……$/, '…');
          const lw = doc.widthOfString(lead, { characterSpacing: 1.8 });
          doc.fillColor(BRAND.muted).text(lead, left, H - 42, { lineBreak: false, characterSpacing: 1.8 });
          doc.fillColor(BRAND.emerald).font(fonts.bodyBold).fontSize(6.2).text(`   ·   ${WEB_ADDRESS}`, left + lw, H - 42, { lineBreak: false, characterSpacing: 1.6 });
          doc.fillColor(BRAND.ink).font(fonts.bodyBold).fontSize(8).text(String(i - range.start + 1), right - 60, H - 43, { width: 60, align: 'right', lineBreak: false });
        }
        doc.page.margins.bottom = keep;
      }
      doc.end();
      return ended;
    },
  };
  return { ...api, y };
}
