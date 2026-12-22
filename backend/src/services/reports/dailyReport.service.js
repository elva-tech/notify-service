const config = require('../../config/env');
const dailyReportRepo = require('../../repositories/dailyReport.repository');
const { sendEmail } = require('../email/email.service');
const { logSystem, logError: logErrorCategory } = require('../logging/businessLogger.service');
const { previousCalendarDayBounds, previousCalendarDateYmd } = require('../../utils/timezoneBounds');
const { buildSmsWalletMetrics } = require('./dailyReport.metrics');
const walletMonitor = require('../wallet/fast2smsWalletMonitor.service');
const walletRepo = require('../../repositories/walletMonitoring.repository');

const REPORT_TYPE = dailyReportRepo.REPORT_TYPE;

/** Ephemeral dedupe when Mongo unavailable. */
const ephemeralClaims = new Set();

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderReportHtml(metrics, walletSectionHtml) {
  return `<!DOCTYPE html>
<html><body style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#18181b;line-height:1.45;">
<h2 style="margin:0 0 8px;">ELVA Notify Daily Report</h2>
<p style="margin:0 0 16px;">Date: <strong>${escapeHtml(metrics.reportDate)}</strong>
&nbsp;·&nbsp;Timezone: ${escapeHtml(metrics.timezone)}
&nbsp;·&nbsp;Window (UTC): ${escapeHtml(metrics.window.startUtc)} → ${escapeHtml(metrics.window.endUtc)}</p>
<h3>SMS billing (internal)</h3>
<ul>
<li>Billable Fast2SMS submissions: ${metrics.sms.billableSmsCount}</li>
<li>Estimated SMS spend: ₹${(metrics.sms.estimatedSpendPaise / 100).toFixed(2)}</li>
</ul>
${walletSectionHtml}
<p style="margin-top:20px;color:#71717a;font-size:12px;">Operational report only. No API keys or message bodies are included.</p>
</body></html>`;
}

async function claimReportSlot(reportDate, timezone) {
  const key = `${REPORT_TYPE}:${reportDate}:${timezone}`;
  const claim = await dailyReportRepo.insertDailyReport({
    reportType: REPORT_TYPE,
    reportDate,
    timezone,
    status: 'pending',
  });
  if (!claim) {
    return null;
  }
  if (claim.ephemeral) {
    if (ephemeralClaims.has(key)) {
      return null;
    }
    ephemeralClaims.add(key);
  }
  return claim;
}

async function runDailyReport(options = {}) {
  try {
    if (!config.dailyReport?.enabled) {
      return { sent: false, reason: 'disabled' };
    }

    const recipient = config.dailyReport?.email || config.integrations?.adminNotifyEmail;
    if (!recipient) {
      return { sent: false, reason: 'no_recipient' };
    }

    const timeZone = config.dailyReport.timezone || 'Asia/Kolkata';
    const reportDate = options.reportDate
      || previousCalendarDateYmd(options.now || new Date(), timeZone);
    const bounds = previousCalendarDayBounds(reportDate, timeZone);

    const claim = await claimReportSlot(reportDate, timeZone);
    if (!claim) {
      return { sent: false, reason: 'duplicate', reportDate };
    }

    let smsMetrics = { billableSmsCount: 0, estimatedSpendPaise: 0 };
    try {
      smsMetrics = await buildSmsWalletMetrics(bounds);
    } catch (genErr) {
      logErrorCategory('daily_report_generate_failed', 'failed', {}, {
        reportDate,
        message: genErr instanceof Error ? genErr.message : 'unknown',
      });
      return { sent: false, reason: 'generate_failed', reportDate };
    }

    let walletSync = { wallet: { ok: false }, state: await walletRepo.getState(), stale: true };
    if (walletMonitor.isEnabled()) {
      walletSync = await walletMonitor.syncActualWallet({ resetBillableCounter: true });
    }

    const state = walletSync.state || await walletRepo.getState();
    const walletSnapshot = {
      actualBalancePaise: walletSync.stale
        ? state?.lastKnownGoodBalancePaise ?? state?.actualBalancePaise ?? null
        : walletSync.wallet.balancePaise,
      estimatedBalancePaise: state?.estimatedBalancePaise ?? null,
      billableSmsCount: smsMetrics.billableSmsCount,
      estimatedSpendPaise: smsMetrics.estimatedSpendPaise,
      alertStatus: state?.alertStatus ?? 'UNKNOWN',
      criticalModeEnabled: Boolean(state?.criticalModeEnabled),
      lastWarningMilestonePaise: state?.lastWarningMilestonePaise ?? null,
      lastSyncedAt: state?.lastSuccessfulWalletFetchAt
        ? new Date(state.lastSuccessfulWalletFetchAt).toISOString()
        : (state?.lastSyncedAt ? new Date(state.lastSyncedAt).toISOString() : null),
      providerSmsCount: walletSync.stale
        ? state?.lastKnownGoodSmsCount ?? state?.providerSmsCount ?? null
        : walletSync.wallet.smsCount,
      walletStale: walletSync.stale,
    };

    const metrics = {
      reportDate,
      timezone: timeZone,
      window: { startUtc: bounds.startUtc, endUtc: bounds.endUtc },
      sms: smsMetrics,
      wallet: walletSnapshot,
    };

    const walletSectionHtml = walletMonitor.isEnabled()
      ? walletMonitor.renderWalletOverviewForReport(walletSnapshot)
      : '<p><em>Fast2SMS wallet monitoring disabled.</em></p>';

    const html = renderReportHtml(metrics, walletSectionHtml);

    try {
      await sendEmail({
        to: recipient,
        subject: `[ELVA Notify] Daily Report — ${reportDate}`,
        html,
      });

      if (!claim.ephemeral) {
        await dailyReportRepo.updateDailyReport(claim.reportId, {
          status: 'sent',
          sentAt: new Date(),
          metrics,
        });
      }

      logSystem('daily_report_sent', 'completed', {}, { reportDate, timezone: timeZone });
      return { sent: true, reportDate, metrics };
    } catch (sendErr) {
      logErrorCategory('daily_report_send_failed', 'failed', {}, {
        reportDate,
        message: sendErr instanceof Error ? sendErr.message : 'unknown',
      });
      return { sent: false, reason: 'send_failed', reportDate, metrics };
    }
  } catch (err) {
    logSystem('daily_report_observer_error', 'failed', {}, {
      message: err instanceof Error ? err.message : 'unknown',
    });
    return { sent: false, reason: 'observer_error' };
  }
}

module.exports = {
  runDailyReport,
  renderReportHtml,
  REPORT_TYPE,
};