// PDF عربي: pdfkit + خط أميري (OFL) مع تشكيل OpenType جاهز في fontkit.
// النص بيتكتب بترتيب منطقي، والرسم نفسه بيتولى التشكيل واتجاه RTL، والمحاذاة لليمين.
// المسافات حوالين الأرقام واللاتيني بتتحفظ بـNBSP عشان pdfkit ما بيحطهاش لوحده.
import PDFDocument from 'pdfkit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const FONT_PATH = path.join(here, '..', '..', 'public', 'fonts', 'Amiri-Regular.ttf');

/** بيثبّت المسافة حوالين أي مقطع لاتيني أو رقم عشان ما يتلزقش في العربي. */
export function pad(text) {
  return String(text ?? '').replace(/([A-Za-z0-9][A-Za-z0-9\-_.:\/%]*)/g, '\u00A0$1\u00A0');
}

const GREEN = '#173F32';
const GOLD = '#8A5A25';
const INK = '#2B2B2B';
const MUTED = '#6C7A72';

export function reportPdf(report, { office, actorName, generatedAt }) {
  return new Promise((resolve, reject) => {
    const totalWidth = report.columns.reduce((n, c) => n + c.width, 0);
    const landscape = totalWidth > 520;
    const doc = new PDFDocument({ size: 'A4', margin: 32, layout: landscape ? 'landscape' : 'portrait', bufferPages: true });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.registerFont('ar', FONT_PATH);
    doc.font('ar');

    const left = doc.page.margins.left;
    const usable = doc.page.width - left - doc.page.margins.right;
    const scale = Math.min(1, usable / totalWidth);
    const cols = report.columns.map((c) => ({ ...c, w: c.width * scale }));
    const tableWidth = cols.reduce((n, c) => n + c.w, 0);
    const tableX = left + usable - tableWidth;
    const rowH = 19;

    const cell = (text, x, y, w, { size = 8.5, color = INK, align = 'right' } = {}) => {
      doc.fillColor(color).fontSize(size).text(pad(text), x + 2, y + 5, { width: Math.max(8, w - 4), align, lineBreak: false });
    };

    cell(office, left, left - 4, usable, { size: 13, color: GREEN });
    cell(report.title, left, left + 14, usable, { size: 11, color: GOLD });
    cell(`الفترة: ${report.period.from} إلى ${report.period.to}`, left, left + 31, usable, { size: 8, color: MUTED });
    cell(`أُنشئ بواسطة ${actorName} · ${generatedAt}`, left, left + 42, usable, { size: 8, color: MUTED });

    let y = left + 62;
    const header = () => {
      doc.rect(tableX, y, tableWidth, rowH).fill(GREEN);
      let x = tableX + tableWidth;
      for (const c of cols) {
        x -= c.w;
        cell(c.label, x, y, c.w, { size: 8, color: '#FCF8EF' });
      }
      y += rowH;
    };

    header();
    report.rows.forEach((row, i) => {
      if (y + rowH > doc.page.height - doc.page.margins.bottom - 26) {
        doc.addPage({ size: 'A4', margin: 32, layout: landscape ? 'landscape' : 'portrait' });
        y = doc.page.margins.top;
        header();
      }
      if (i % 2 === 1) doc.rect(tableX, y, tableWidth, rowH).fill('#F4EFE3');
      let x = tableX + tableWidth;
      for (const c of cols) {
        x -= c.w;
        cell(row[c.key] ?? '—', x, y, c.w, { size: 8.5, color: INK });
      }
      y += rowH;
    });

    y += 12;
    for (const s of report.summary || []) {
      cell(`${s.label}: ${s.value}`, left, y, usable, { size: 9, color: GOLD });
      y += 15;
    }

    const pages = doc.bufferedPageRange();
    for (let p = 0; p < pages.count; p += 1) {
      doc.switchToPage(pages.start + p);
      cell(`${p + 1} / ${pages.count}`, left, doc.page.height - doc.page.margins.bottom - 4, usable, { size: 7.5, color: '#9A9A9A', align: 'center' });
    }
    doc.end();
  });
}
