import PDFDocument from 'pdfkit';
import { escapeCsvCell } from '../utils/sanitize';

export function buildCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const headLine = headers.map(escapeCsvCell).join(',');
  const bodyLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return [headLine, ...bodyLines].join('\r\n');
}

export async function buildPdfReport(params: {
  title: string;
  subtitle: string;
  headers: string[];
  rows: Array<Array<string | number>>;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40, size: 'A4', layout: 'landscape' });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header
    doc.fillColor('#047857').fontSize(18).font('Helvetica-Bold').text('SPOT LMS — ' + params.title);
    doc.fillColor('#475569').fontSize(10).font('Helvetica').text(params.subtitle);
    doc.text(`Generated: ${new Date().toISOString()}`);
    doc.moveDown(1);

    const usableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const colWidth = usableWidth / Math.max(1, params.headers.length);
    let y = doc.y;

    const drawRow = (cells: Array<string | number>, isHeader = false) => {
      if (y > doc.page.height - 60) {
        doc.addPage();
        y = doc.page.margins.top;
      }
      if (isHeader) {
        doc.rect(doc.page.margins.left, y - 3, usableWidth, 20).fill('#047857');
        doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8.5);
      } else {
        doc.fillColor('#0f172a').font('Helvetica').fontSize(8);
      }
      cells.forEach((cell, i) => {
        doc.text(String(cell ?? ''), doc.page.margins.left + i * colWidth + 4, y + 2, {
          width: colWidth - 8,
          ellipsis: true,
          lineBreak: false,
        });
      });
      y += 20;
      if (!isHeader) {
        doc.moveTo(doc.page.margins.left, y - 2).lineTo(doc.page.margins.left + usableWidth, y - 2).strokeColor('#e2e8f0').stroke();
      }
    };

    drawRow(params.headers, true);
    for (const r of params.rows) {
      drawRow(r, false);
    }

    doc.end();
  });
}
