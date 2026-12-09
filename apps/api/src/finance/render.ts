/**
 * Report files: branded PDF, Excel (.xlsx) and CSV, and ZIP packs of them. All three are drawn from the same Report,
 * so a download always shows the figures the console previewed.
 */
import { BRAND, quintaraDocument } from '../pdf-brand.ts';
import PDFDocument from 'pdfkit';
import { strToU8, zipSync } from 'fflate';
import type { Cell, Column, Format, Kpi, Report, Table } from './reports.ts';
import { CATEGORIES } from './reports.ts';

const BASIS_LABEL = { provisional: 'Provisional', reconciled: 'Reconciled', approved: 'Approved', audited: 'Audited' } as const;

/* ---------- Values ---------- */

function display(value: Cell, format: Format): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'string') return value;
  switch (format) {
    case 'money': { const s = (Math.abs(value) / 100).toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); return value < 0 ? `(${s})` : s; }
    case 'pct': return `${(value * 100).toFixed(1)}%`;
    case 'count': return Math.round(value).toLocaleString('en-ZA');
    case 'ratio': return value.toFixed(2);
    case 'months': return `${value.toFixed(1)} mo`;
    default: return String(value);
  }
}
const kpiText = (k: Kpi) => k.value === null ? (k.note ?? 'n/a') : k.format === 'money' ? `R ${display(k.value, 'money')}` : display(k.value, k.format);

/* ---------- CSV ---------- */

function csvText(s: string): string {
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}
function csvValue(value: Cell, format: Format): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return csvText(value);
  if (format === 'money') return (value / 100).toFixed(2);
  if (format === 'pct') return (value * 100).toFixed(2);
  return String(Math.round(value * 10000) / 10000);
}

export function reportCsv(r: Report): string {
  const out: string[] = [];
  out.push([csvText(`Quintara | ${r.title}`), csvText(r.entity), csvText(r.periodLabel), csvText(`Basis: ${BASIS_LABEL[r.basis]}`), csvText('Amounts in ZAR')].join(','));
  for (const k of r.kpis) out.push([csvText(k.label), csvValue(k.value, k.format)].join(','));
  for (const t of r.tables) {
    out.push('');
    if (t.title) out.push(csvText(t.title));
    out.push(t.columns.map((c) => csvText(c.format === 'pct' ? `${c.label} (%)` : c.label)).join(','));
    for (const row of t.rows) out.push(row.cells.map((v, i) => csvValue(v, t.columns[i]?.format ?? 'text')).join(','));
  }
  if (r.notes.length) { out.push(''); for (const n of r.notes) out.push(csvText(n)); }
  return out.join('\r\n') + '\r\n';
}

/* ---------- Excel (SpreadsheetML in a zip) ---------- */

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const colName = (i: number) => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
// Styles: 0 normal, 1 title, 2 money, 3 money bold, 4 percent, 5 header, 6 count, 7 decimal, 8 muted, 9 bold text, 10 percent bold, 11 subtitle
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0.00;(#,##0.00);&quot;-&quot;"/><numFmt numFmtId="165" formatCode="0.0%"/><numFmt numFmtId="166" formatCode="#,##0"/></numFmts>
<fonts count="5"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="16"/><color rgb="FF8A6D3B"/><name val="Georgia"/></font><font><b/><sz val="10"/><name val="Calibri"/></font><font><i/><sz val="9"/><color rgb="FF6B6B6B"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF17171A"/></patternFill></fill></fills>
<borders count="2"><border/><border><top style="thin"><color rgb="FF8A6D3B"/></top></border></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs>
<cellXfs count="12">
<xf/><xf fontId="1" applyFont="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="164" fontId="2" borderId="1" applyNumberFormat="1" applyFont="1" applyBorder="1"/>
<xf numFmtId="165" applyNumberFormat="1"/><xf fontId="4" fillId="2" applyFont="1" applyFill="1"/><xf numFmtId="166" applyNumberFormat="1"/><xf numFmtId="2" applyNumberFormat="1"/>
<xf fontId="3" applyFont="1"/><xf fontId="2" borderId="1" applyFont="1" applyBorder="1"/><xf numFmtId="165" fontId="2" applyNumberFormat="1" applyFont="1"/><xf fontId="2" applyFont="1"/>
</cellXfs></styleSheet>`;

type XCell = { v: string | number | null; s: number };
function sheetXml(rows: XCell[][], widths: number[]): string {
  const body = rows.map((row, r) => `<row r="${r + 1}">${row.map((c, i) => {
    const ref = `${colName(i)}${r + 1}`;
    if (c.v === null || c.v === '') return c.s ? `<c r="${ref}" s="${c.s}"/>` : '';
    return typeof c.v === 'number' ? `<c r="${ref}" s="${c.s}"><v>${c.v}</v></c>` : `<c r="${ref}" s="${c.s}" t="inlineStr"><is><t xml:space="preserve">${xml(c.v)}</t></is></c>`;
  }).join('')}</row>`).join('');
  const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews>${cols}<sheetData>${body}</sheetData></worksheet>`;
}

function reportRows(r: Report): { rows: XCell[][]; widths: number[] } {
  const rows: XCell[][] = [];
  const t = (v: string, s = 0): XCell => ({ v, s });
  rows.push([t('QUINTARA', 1)]);
  rows.push([t(r.title, 11)]);
  rows.push([t(`${r.entity} | ${r.periodLabel} | ${BASIS_LABEL[r.basis]} | Amounts in ZAR`, 8)]);
  rows.push([]);
  if (r.kpis.length) {
    rows.push(r.kpis.map((k) => t(k.label, 5)));
    rows.push(r.kpis.map((k) => k.value === null ? t(k.note ?? 'n/a', 8) : { v: k.format === 'money' ? k.value / 100 : k.value, s: k.format === 'money' ? 3 : k.format === 'pct' ? 10 : k.format === 'count' ? 6 : 7 }));
    rows.push([]);
  }
  let width = Math.max(2, r.kpis.length);
  for (const table of r.tables) {
    width = Math.max(width, table.columns.length);
    if (table.title) rows.push([t(table.title, 11)]);
    rows.push(table.columns.map((c) => t(c.label, 5)));
    for (const row of table.rows) {
      const strong = row.style === 'total' || row.style === 'grand' || row.style === 'sub' || row.style === 'head';
      rows.push(row.cells.map((v, i) => {
        const f = table.columns[i]?.format ?? 'text';
        if (v === null || v === undefined) return { v: null, s: strong && i > 0 ? 3 : 0 };
        if (typeof v === 'string') return t(i === 0 && row.indent ? `${'   '.repeat(row.indent)}${v}` : v, strong ? 9 : row.style === 'muted' ? 8 : 0);
        if (f === 'money') return { v: v / 100, s: strong ? 3 : 2 };
        if (f === 'pct') return { v, s: strong ? 10 : 4 };
        if (f === 'count') return { v, s: 6 };
        return { v, s: 7 };
      }));
    }
    rows.push([]);
  }
  for (const n of r.notes) rows.push([t(n, 8)]);
  rows.push([t(`Generated ${r.generatedAt.replace('T', ' ').slice(0, 16)} UTC from the Quintara general ledger.`, 8)]);
  return { rows, widths: [44, ...Array.from({ length: width - 1 }, () => 18)] };
}

const sheetName = (s: string, used: Set<string>) => {
  let base = s.replace(/[[\]:*?/\\]/g, ' ').slice(0, 28).trim() || 'Sheet';
  let name = base, n = 2;
  while (used.has(name.toLowerCase())) name = `${base.slice(0, 26)} ${n++}`;
  used.add(name.toLowerCase());
  return name;
};

/** One workbook: a sheet per report. */
export function reportsXlsx(reports: Report[]): Uint8Array {
  const used = new Set<string>();
  const sheets = reports.map((r) => ({ name: sheetName(r.title, used), ...reportRows(r) }));
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`),
    'docProps/core.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xml(reports.length === 1 ? reports[0]!.title : 'Quintara financial reports')}</dc:title><dc:creator>Quintara Finance Centre</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    'xl/styles.xml': strToU8(STYLES),
  };
  sheets.forEach((s, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(s.rows, s.widths)); });
  return zipSync(files, { level: 6 });
}

/* ---------- PDF ---------- */

/** Shortens text to one line of the width, ending in an ellipsis, at the current font and size. */
function fit(doc: PDFKit.PDFDocument, text: string, width: number): string {
  if (doc.widthOfString(text) <= width) return text;
  let lo = 0, hi = text.length;
  while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (doc.widthOfString(`${text.slice(0, mid)}…`) <= width) lo = mid; else hi = mid - 1; }
  return `${text.slice(0, lo).trimEnd()}…`;
}

const INK = BRAND.ink, GOLD = BRAND.gold, MUTED = BRAND.muted, RULE = BRAND.rule, PAPER = BRAND.ivory;
const STATUS_COLOUR = { provisional: '#B5651D', reconciled: '#3B6E8F', approved: '#2F6B45', audited: '#1F4D35' } as const;

function widths(t: Table, total: number): number[] {
  // Text columns take room by how much they hold; numbers a fixed share.
  const weight = t.columns.map((c, i) => {
    if (c.format !== 'text' && i > 0) return c.format === 'date' ? 1.1 : 1.15;
    const lengths = [c.label.length, ...t.rows.slice(0, 200).map((r) => String(r.cells[i] ?? '').length)].sort((a, b) => a - b);
    const typical = lengths[Math.floor(lengths.length * 0.9)] ?? 10;
    return Math.min(i === 0 ? 3.4 : 3.6, Math.max(i === 0 ? 1.3 : 0.9, typical / 12));
  });
  const sum = weight.reduce((s, n) => s + n, 0);
  return weight.map((w) => (w / sum) * total);
}

export function reportPdf(r: Report): Promise<Buffer> {
  const wide = r.tables.some((t) => t.columns.length > 5);
  const category = CATEGORIES[r.category] ?? 'Financial report';
  const generated = `${r.generatedAt.replace('T', ' ').slice(0, 16)} UTC`;
  const q = quintaraDocument({
    eyebrow: `Finance Centre · ${category}`, title: r.title, subtitle: `${r.entity}  ·  ${r.periodLabel}`,
    meta: [['Basis', BASIS_LABEL[r.basis]], ['Currency', 'South African rand (ZAR)'], ['Generated', generated]],
    reference: `${r.from} to ${r.to}`, classification: 'Confidential',
    watermark: r.basis === 'provisional' ? 'PROVISIONAL' : null, pill: { label: BASIS_LABEL[r.basis].toUpperCase(), colour: STATUS_COLOUR[r.basis] }, landscape: wide, author: 'Quintara Finance Centre',
    date: new Date(`${r.to}T12:00:00Z`),
    cover: {
      kicker: `Finance Centre  ·  ${category}`, title: r.title, accent: r.periodLabel,
      lede: `${r.entity}. Prepared from the Quintara general ledger on the ${BASIS_LABEL[r.basis].toLowerCase()} basis. Amounts in South African rand.`,
      strip: [['Entity', r.entity], ['Period', `${r.periodLabel}\n${r.from} to ${r.to}`], ['Basis', `${BASIS_LABEL[r.basis]}  ·  Confidential`]],
    },
  });
  const { doc, fonts } = q;
  const L = q.left, R = q.right, inner = q.width, bottom = q.bottom;
  const newPage = () => q.newPage();
  let y = q.heading(r.title, q.y, 15, `${category}  ·  ${r.periodLabel}`);

  if (r.basis === 'provisional') y = q.callout('Provisional', 'These figures come from a period that is **not yet closed**. They can change as transactions are reconciled and the month is locked.', y, 'warning');
  if (r.kpis.length) y = q.stats(r.kpis.map((k) => ({ value: kpiText(k), label: k.label })), y) + 6;

  const drawTable = (t: Table) => {
    const ws = widths(t, inner);
    const rowH = 16;
    const header = () => {
      doc.font(fonts.bodyBold).fontSize(5.8);
      const h = Math.max(12, ...t.columns.map((c, i) => doc.heightOfString(c.label.toUpperCase(), { width: ws[i]! - 8, characterSpacing: 1.6 }))) + 6;
      let x = L;
      t.columns.forEach((c, i) => {
        doc.fillColor(INK).font(fonts.bodyBold).fontSize(5.8).text(c.label.toUpperCase(), x + 4, y, { width: ws[i]! - 8, align: i === 0 || c.format === 'text' ? 'left' : 'right', characterSpacing: 1.6 });
        x += ws[i]!;
      });
      y += h;
      doc.save().moveTo(L, y).lineTo(R, y).lineWidth(1.3).stroke(BRAND.emerald).restore();
      y += 5;
    };
    if (y + 70 > bottom) y = newPage();
    if (t.title) y = q.subheading(t.title, y);
    header();
    t.rows.forEach((row) => {
      if (y + rowH > bottom) { y = newPage(); header(); }
      const strong = row.style === 'total' || row.style === 'grand' || row.style === 'sub';
      if (row.style === 'head') doc.save().rect(L, y - 1, inner, rowH).fill(BRAND.panel).restore();
      if (row.style === 'grand') { doc.save().moveTo(L, y - 2).lineTo(R, y - 2).lineWidth(1.3).stroke(BRAND.emerald).restore(); }
      let x = L;
      row.cells.forEach((v, i) => {
        const c = t.columns[i] ?? { label: '', format: 'text' as Format };
        const s = i === 0 && row.indent ? `${'    '.repeat(row.indent)}${display(v, c.format)}` : display(v, c.format);
        const font = strong || row.style === 'head' ? fonts.bodyBold : fonts.body;
        doc.font(font).fontSize(7.8);
        const fitted = fit(doc, s, ws[i]! - 8);
        doc.fillColor(row.style === 'muted' ? MUTED : (typeof v === 'number' && v < 0 && c.format === 'money' ? '#8A2D2D' : row.style === 'grand' ? BRAND.emerald : INK))
          .font(font).fontSize(7.8)
          .text(fitted, x + 4, y + 3, { width: ws[i]! - 8, align: i === 0 || c.format === 'text' || typeof v === 'string' ? 'left' : 'right', lineBreak: false, ellipsis: true });
        x += ws[i]!;
      });
      y += rowH;
      if (row.style === 'grand') { doc.save().moveTo(L, y).lineTo(R, y).lineWidth(0.6).stroke(GOLD).restore(); doc.save().moveTo(L, y + 2).lineTo(R, y + 2).lineWidth(0.6).stroke(GOLD).restore(); y += 3; }
      else doc.save().moveTo(L, y).lineTo(R, y).lineWidth(strong ? 0.8 : 0.4).stroke(strong ? BRAND.grey : RULE).restore();
    });
    if (t.note) { doc.fillColor(MUTED).font(fonts.bodyItalic).fontSize(7.5).text(t.note, L, y + 4, { width: inner }); y = doc.y; }
    y += 22;
  };
  for (const t of r.tables) drawTable(t);
  if (!r.tables.length) { doc.fillColor(MUTED).font(fonts.body).fontSize(9).text('Nothing to show for this period.', L, y); y += 20; }

  if (r.notes.length) y = q.callout('Notes', r.notes.join('\n\n'), y);
  q.paragraph(`Generated ${generated} from the Quintara general ledger. ${r.basis === 'audited' ? 'Audited figures.' : 'Unaudited management figures.'}`, y, { size: 7.4, colour: MUTED, italic: true });
  void PAPER;
  return q.finish();
}

/* ---------- Packs ---------- */

export const fileBase = (r: Report) => `${r.title.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '')}_${r.from}_${r.to}`;

export async function packZip(groups: { folder: string; reports: Report[] }[], extra: Record<string, Uint8Array> = {}): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  for (const g of groups) {
    for (const r of g.reports) {
      const base = `${g.folder}/${fileBase(r)}`;
      files[`${base}.pdf`] = new Uint8Array(await reportPdf(r));
      files[`${base}.csv`] = strToU8(reportCsv(r));
    }
    if (g.reports.length) files[`${g.folder}/${g.folder.replace(/^\d+ /, '')} (all reports).xlsx`] = reportsXlsx(g.reports);
  }
  Object.assign(files, extra);
  return zipSync(files, { level: 6 });
}

export { strToU8 };
