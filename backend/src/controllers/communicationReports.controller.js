const communicationReports = require('../services/reports/communicationReports.service');
const { buildExportArtifact } = require('../services/reports/communicationReportExport');
const { sendCommunicationReportEmail } = require('../services/reports/communicationReportShare.service');
const { isValidEmail } = require('../utils/emailList');
const auditService = require('../services/audit.service');
const { logSystem } = require('../services/logging/businessLogger.service');

function invalid(res, req, range) {
  return res.status(range.status).json({
    success: false,
    error: range.error,
    message: range.message,
    requestId: req.requestId,
  });
}

function getOverview(req, res) {
  const range = communicationReports.resolveReportingBounds({
    mode: req.query.to ? 'range' : 'day',
    date: req.query.date,
    from: req.query.from,
    to: req.query.to,
  });
  if (!range.ok) {
    return invalid(res, req, range);
  }

  return communicationReports.buildDashboardOverview(range.bounds)
    .then(async (overview) => {
      const dailySeries = await communicationReports.getDailyVolumeSeries(range.bounds);
      return res.json({
        success: true,
        mode: range.mode,
        from: range.from,
        to: range.to,
        timezone: range.timeZone,
        overview,
        dailySeries,
        requestId: req.requestId,
      });
    })
    .catch((err) => {
      logSystem('communication_reports_overview_failed', 'failed', { requestId: req.requestId }, {
        message: err instanceof Error ? err.message : 'unknown',
      });
      return res.status(500).json({
        success: false,
        error: 'reports_overview_failed',
        message: 'Failed to load communication report overview',
        requestId: req.requestId,
      });
    });
}

function getAccounts(req, res) {
  const range = communicationReports.resolveReportingBounds({
    mode: req.query.to ? 'range' : 'day',
    date: req.query.date,
    from: req.query.from,
    to: req.query.to,
  });
  if (!range.ok) {
    return invalid(res, req, range);
  }

  return communicationReports.aggregateByBrand(range.bounds)
    .then((accounts) => res.json({
      success: true,
      from: range.from,
      to: range.to,
      timezone: range.timeZone,
      accounts,
      requestId: req.requestId,
    }))
    .catch((err) => {
      logSystem('communication_reports_accounts_failed', 'failed', { requestId: req.requestId }, {
        message: err instanceof Error ? err.message : 'unknown',
      });
      return res.status(500).json({
        success: false,
        error: 'reports_accounts_failed',
        requestId: req.requestId,
      });
    });
}

function getCalendar(req, res) {
  const year = Number(req.query.year);
  const month = Number(req.query.month);
  return communicationReports.getCalendarActivity(year, month)
    .then((result) => {
      if (!result.ok) {
        return res.status(result.status).json({
          success: false,
          error: result.error,
          message: result.message,
          requestId: req.requestId,
        });
      }
      return res.json({
        success: true,
        year: result.year,
        month: result.month,
        timezone: result.timeZone,
        days: result.days,
        requestId: req.requestId,
      });
    })
    .catch((err) => {
      logSystem('communication_reports_calendar_failed', 'failed', { requestId: req.requestId }, {
        message: err instanceof Error ? err.message : 'unknown',
      });
      return res.status(500).json({
        success: false,
        error: 'reports_calendar_failed',
        requestId: req.requestId,
      });
    });
}

function listTransactions(req, res) {
  const range = communicationReports.resolveReportingBounds({
    mode: req.query.to ? 'range' : 'day',
    date: req.query.date,
    from: req.query.from,
    to: req.query.to,
  });
  if (!range.ok) {
    return invalid(res, req, range);
  }

  const limit = communicationReports.clampLimit(req.query.limit);
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const filters = {
    brandId: req.query.brandId,
    channel: req.query.channel,
    status: req.query.status,
    provider: req.query.provider,
    transactionId: req.query.transactionId,
    sort: req.query.sort,
  };

  return communicationReports.listTransactions(range.bounds, filters, limit, offset)
    .then((result) => res.json({
      success: true,
      from: range.from,
      to: range.to,
      timezone: range.timeZone,
      limit,
      offset,
      total: result.total,
      transactions: result.items,
      requestId: req.requestId,
    }))
    .catch((err) => {
      logSystem('communication_reports_list_failed', 'failed', { requestId: req.requestId }, {
        message: err instanceof Error ? err.message : 'unknown',
      });
      return res.status(500).json({
        success: false,
        error: 'reports_list_failed',
        requestId: req.requestId,
      });
    });
}

function getTransaction(req, res) {
  const { id } = req.params;
  const includeFailedBodies = true;

  return communicationReports.getTransactionDetail(id, { includeFailedBodies })
    .then((detail) => {
      if (!detail) {
        return res.status(404).json({
          success: false,
          error: 'not_found',
          message: 'Transaction not found',
          requestId: req.requestId,
        });
      }
      const serialized = {
        ...detail,
        timestamp: detail.timestamp instanceof Date ? detail.timestamp.toISOString() : detail.timestamp,
        createdAt: detail.createdAt instanceof Date ? detail.createdAt.toISOString() : detail.createdAt,
        completedAt: detail.completedAt instanceof Date ? detail.completedAt.toISOString() : detail.completedAt,
      };
      return res.json({
        success: true,
        transaction: serialized,
        requestId: req.requestId,
      });
    })
    .catch((err) => {
      logSystem('communication_reports_detail_failed', 'failed', { requestId: req.requestId }, {
        message: err instanceof Error ? err.message : 'unknown',
      });
      return res.status(500).json({
        success: false,
        error: 'reports_detail_failed',
        requestId: req.requestId,
      });
    });
}

function parseExportFilters(query) {
  return {
    brandId: query.brandId,
    channel: query.channel,
    status: query.status,
    provider: query.provider,
    transactionId: query.transactionId,
  };
}

function exportReport(req, res) {
  const range = communicationReports.resolveReportingBounds({
    mode: req.query.to ? 'range' : 'day',
    date: req.query.date,
    from: req.query.from,
    to: req.query.to,
  });
  if (!range.ok) {
    return invalid(res, req, range);
  }

  const format = String(req.query.format || 'csv').toLowerCase() === 'pdf' ? 'pdf' : 'csv';
  const includeFailedBodies = format === 'csv' && (
    req.query.includeFailedBodies === '1' || req.query.includeFailedBodies === 'true'
  );

  const filters = parseExportFilters(req.query);

  return buildExportArtifact(format, range.bounds, filters, includeFailedBodies)
    .then(async (artifact) => {
      await auditService.recordAudit({
        action: 'communication_report_export',
        actor: 'ops_admin',
        resourceType: 'communication_report',
        resourceId: `${range.from}_${range.to}`,
        metadata: {
          format,
          includeFailedBodies,
          filters,
        },
      });
      res.setHeader('Content-Type', artifact.contentType);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${artifact.filename}"`,
      );
      return res.send(artifact.buffer);
    })
    .catch((err) => {
      logSystem('communication_reports_export_failed', 'failed', { requestId: req.requestId }, {
        message: err instanceof Error ? err.message : 'unknown',
      });
      return res.status(500).json({
        success: false,
        error: 'reports_export_failed',
        requestId: req.requestId,
      });
    });
}

function shareReportByEmail(req, res) {
  const range = communicationReports.resolveReportingBounds({
    mode: req.body?.from && req.body?.toDate ? 'range' : 'day',
    date: req.body?.date,
    from: req.body?.from,
    to: req.body?.toDate,
  });
  if (!range.ok) {
    return invalid(res, req, range);
  }

  const to = typeof req.body?.recipient === 'string' ? req.body.recipient.trim() : '';
  if (!isValidEmail(to)) {
    return res.status(400).json({
      success: false,
      error: 'invalid_email',
      message: 'Valid recipient email is required',
      requestId: req.requestId,
    });
  }

  const format = String(req.body?.format || 'csv').toLowerCase() === 'pdf' ? 'pdf' : 'csv';
  const includeFailedBodies = format === 'csv' && Boolean(req.body?.includeFailedBodies);
  const filters = parseExportFilters(req.body || {});

  return sendCommunicationReportEmail({
    to,
    format,
    bounds: range.bounds,
    from: range.from,
    toDate: range.to,
    filters,
    includeFailedBodies,
  })
    .then(async (result) => {
      if (!result.sent) {
        return res.status(result.error === 'invalid_email' ? 400 : 502).json({
          success: false,
          error: result.error || 'send_failed',
          message: result.message || 'Failed to send report email',
          requestId: req.requestId,
        });
      }
      await auditService.recordAudit({
        action: 'communication_report_share_email',
        actor: 'ops_admin',
        resourceType: 'communication_report',
        resourceId: `${range.from}_${range.to}`,
        metadata: { to, format, filename: result.filename },
      });
      return res.json({
        success: true,
        recipient: result.recipient,
        format: result.format,
        filename: result.filename,
        requestId: req.requestId,
      });
    })
    .catch((err) => {
      logSystem('communication_reports_share_failed', 'failed', { requestId: req.requestId }, {
        message: err instanceof Error ? err.message : 'unknown',
      });
      return res.status(500).json({
        success: false,
        error: 'reports_share_failed',
        requestId: req.requestId,
      });
    });
}

module.exports = {
  getOverview,
  getAccounts,
  getCalendar,
  listTransactions,
  getTransaction,
  exportReport,
  shareReportByEmail,
};