/**
 * Detailed communication report exports (CSV / PDF) for ops sharing.
 */

const PDFDocument = require('pdfkit');
const {
  listTransactions,
  buildDashboardOverview,
  MAX_LIST_LIMIT,
} = require('./communicationReports.service');

const EXPORT_ROW_LIMIT = 500;

/**
 * @param {object} bounds
 * @param {object} filters
 */
async function fetchExportRows(bounds, filters) {
  const { items } = await listTransactions(bounds, filters, EXPORT_ROW_LIMIT, 0);
  return items;
}

/**
 * @param {object[]} items
 * @param {boolean} includeFailedBodies
 */
function rowsToCsv(items, includeFailedBodies = false) {
  const header = [
    'timestamp',
    'account',
    'transactionId',
    'type',
    'provider',
    'recipient',
    'status',
    'attempts',
    'failureReason',
  ];
  if (includeFailedBodies) {
    header.push('messageBody');
  }
  const lines = [header.join(',')];
  for (const row of items) {
    const fields = [
      row.timestamp || '',
      row.accountName || '',
      row.transactionId || row.messageId || '',
      row.communicationType || '',
      row.provider || '',
      row.recipientMasked || '',
      row.status || '',
      String(row.attemptCount ?? ''),
      (row.failureReason || '').replace(/"/g, '""'),
    ];
    if (includeFailedBodies && row.messageBody) {
      fields.push(String(row.messageBody).replace(/"/g, '""'));
    } else if (includeFailedBodies) {
      fields.push('');
    }
    lines.push(fields.map((f) => `"${String(f)}"`).join(','));
  }
  return lines.join('\n');
}

/**
 * @param {object} meta
 * @param {object[]} items
 * @returns {Promise<Buffer>}
 */
function rowsToPdf(meta, items) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 48, size: 'A4' });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(16).text('ELVA Notify — Communication Report', { underline: true });
    doc.moveDown(0.5);
    doc.fontSize(10).fillColor('#444');
    doc.text(`Period: ${meta.reportLabel}`);
    doc.text(`Timezone: ${meta.timezone}`);
    doc.text(`Generated: ${new Date().toISOString()}`);
    doc.moveDown();

    const o = meta.summary;
    doc.fillColor('#000').fontSize(11).text('Summary', { underline: true });
    doc.fontSize(10).fillColor('#333');
    doc.text(`Total: ${o.totalCommunications}  SMS: ${o.smsTransactions}  Email: ${o.emailTransactions}`);
    doc.text(`Successful: ${o.successful}  Failed: ${o.failed}  Unknown: ${o.unknown}`);
    doc.text(`Success rate: ${o.successRatePct}%`);
    doc.moveDown();

    doc.fontSize(11).fillColor('#000').text('Transactions (metadata only)', { underline: true });
    doc.fontSize(8).fillColor('#222');
    const col = [70, 100, 70, 55, 55, 55, 80];
    let y = doc.y + 4;
    const headers = ['Time', 'Account', 'Type', 'Status', 'Provider', 'Tx ID'];
    let x = doc.page.margins.left;
    headers.forEach((h, i) => {
      doc.text(h, x, y, { width: col[i], continued: false });
      x += col[i];
    });
    y += 14;

    for (const row of items.slice(0, 80)) {
      if (y > doc.page.height - 72) {
        doc.addPage();
        y = doc.page.margins.top;
      }
      const cells = [
        (row.timestamp || '').slice(0, 16),
        (row.accountName || '').slice(0, 18),
        row.communicationType || '',
        row.status || '',
        (row.provider || '').slice(0, 12),
        (row.transactionId || row.messageId || '').slice(0, 14),
      ];
      x = doc.page.margins.left;
      cells.forEach((cell, i) => {
        doc.text(String(cell), x, y, { width: col[i], continued: false });
        x += col[i];
      });
      y += 12;
    }

    if (items.length > 80) {
      doc.moveDown();
      doc.text(`… and ${items.length - 80} more rows (see CSV for full export).`);
    }

    doc.end();
  });
}

/**
 * @param {'csv'|'pdf'} format
 * @param {object} bounds
 * @param {object} filters
 * @param {boolean} includeFailedBodies
 */
async function buildExportArtifact(format, bounds, filters, includeFailedBodies = false) {
  const [overview, items] = await Promise.all([
    buildDashboardOverview(bounds),
    fetchExportRows(bounds, filters),
  ]);

  const reportLabel = bounds.reportDate?.includes('_')
    ? bounds.reportDate.replace('_', ' → ')
    : bounds.reportDate;

  const meta = {
    reportLabel,
    timezone: bounds.timeZone || overview.timeZone,
    summary: overview.overall,
    accounts: overview.accounts,
  };

  if (format === 'pdf') {
    const buffer = await rowsToPdf(meta, items);
    return {
      buffer,
      contentType: 'application/pdf',
      filename: `elva-communication-report-${bounds.reportDate}.pdf`,
      overview,
    };
  }

  const csv = rowsToCsv(items, includeFailedBodies);
  return {
    buffer: Buffer.from(csv, 'utf8'),
    contentType: 'text/csv; charset=utf-8',
    filename: `elva-communication-report-${bounds.reportDate}.csv`,
    overview,
  };
}

module.exports = {
  EXPORT_ROW_LIMIT,
  buildExportArtifact,
  rowsToCsv,
};