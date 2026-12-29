/**
 * Share the on-screen communication report via email (summary HTML + export attachment).
 */

const { randomUUID } = require('crypto');
const emailService = require('../email/email.service');
const { isValidEmail } = require('../../utils/emailList');
const { renderReportHtml } = require('./dailyReport.service');
const { buildExportArtifact } = require('./communicationReportExport');
const { OPS_BRAND } = require('./dailyReport.metrics');
const {
  buildPlatformUrl,
  PLATFORM_EMAIL_PATHS,
} = require('../email/platformEmailHtml');

/**
 * @param {object} overview from buildDashboardOverview
 * @param {object} bounds
 * @param {string} from
 * @param {string} to
 */
function metricsFromOverview(overview, bounds, from, to) {
  const reportDate = from === to ? from : `${from}_${to}`;
  return {
    reportDate,
    timezone: bounds.timeZone || overview.timeZone || 'Asia/Kolkata',
    window: overview.window,
    overall: {
      total: overview.overall.totalCommunications,
      successful: overview.overall.successful,
      failed: overview.overall.failed,
      unknown: overview.overall.unknown,
      successRatePct: overview.overall.successRatePct,
    },
    email: overview.email,
    sms: overview.sms,
    accounts: overview.accounts || [],
    failover: overview.failover || { emailTransactionsWithFallback: overview.email?.usedFallback ?? 0 },
  };
}

/**
 * @param {object} params
 * @param {string} params.to
 * @param {'csv'|'pdf'} params.format
 * @param {object} params.bounds
 * @param {string} params.from
 * @param {string} params.toDate
 * @param {object} [params.filters]
 * @param {boolean} [params.includeFailedBodies]
 */
async function sendCommunicationReportEmail(params) {
  const recipient = typeof params.to === 'string' ? params.to.trim() : '';
  if (!isValidEmail(recipient)) {
    return { sent: false, error: 'invalid_email', message: 'A valid recipient email is required' };
  }

  const format = params.format === 'pdf' ? 'pdf' : 'csv';
  const filters = params.filters || {};
  const includeFailedBodies = Boolean(params.includeFailedBodies) && format === 'csv';

  const artifact = await buildExportArtifact(format, params.bounds, filters, includeFailedBodies);
  const metrics = metricsFromOverview(
    artifact.overview,
    params.bounds,
    params.from,
    params.toDate,
  );

  const linkDate = params.from === params.toDate ? params.from : params.from;
  const shareNote = `<p style="margin:16px 0;font-size:13px;color:#52525b;">This report was shared from the ELVA Notify Communication Reports dashboard. The attachment contains the detailed transaction list for this period. Successful message bodies are never included.</p><p style="margin:0 0 8px;font-size:12px;color:#71717a;">Attachment: <strong>${artifact.filename}</strong></p>`;
  const html = renderReportHtml(metrics, shareNote);

  const subjectLabel = params.from === params.toDate
    ? params.from
    : `${params.from} to ${params.toDate}`;
  const subject = `[ELVA Notify] Communication Report — ${subjectLabel}`;

  try {
    await emailService.sendEmail({
      to: recipient,
      subject,
      html,
      transactionId: `opsreport_share_${randomUUID()}`,
      brandId: OPS_BRAND,
      templateKey: 'ops_communication_report_share',
      attachments: [{
        filename: artifact.filename,
        content: artifact.buffer,
        contentType: format === 'pdf' ? 'application/pdf' : 'text/csv',
      }],
    });
    return {
      sent: true,
      recipient,
      format,
      filename: artifact.filename,
      portalUrl: buildPlatformUrl(
        PLATFORM_EMAIL_PATHS.platformCommunicationReports(linkDate),
      ),
    };
  } catch (err) {
    return {
      sent: false,
      error: 'send_failed',
      message: err instanceof Error ? err.message : 'Email send failed',
    };
  }
}

module.exports = {
  sendCommunicationReportEmail,
  metricsFromOverview,
};