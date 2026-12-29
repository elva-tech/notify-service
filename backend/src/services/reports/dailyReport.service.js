/**
 * Phase 4 — Daily operational transaction report (observer only).
 */

const { randomUUID } = require('crypto');
const config = require('../../config/env');
const { isMongoConfigured } = require('../../db/connection');
const dailyReportRepo = require('../../repositories/dailyReport.repository');
const emailService = require('../email/email.service');
const { logSystem, logError: logErrorCategory } = require('../logging/businessLogger.service');
const {
  previousCalendarDayBounds,
  previousCalendarDateYmd,
} = require('../../utils/timezoneBounds');
const {
  buildDailyMetrics,
  buildSmsWalletMetrics,
  OPS_BRAND,
} = require('./dailyReport.metrics');
const walletMonitor = require('../wallet/fast2smsWalletMonitor.service');
const walletRepo = require('../../repositories/walletMonitoring.repository');
const {
  buildPlatformUrl,
  emailLink,
  PLATFORM_EMAIL_PATHS,
} = require('../email/platformEmailHtml');

const REPORT_TYPE = dailyReportRepo.REPORT_TYPE;

/** Ephemeral dedupe when Mongo unavailable (single process). */
const ephemeralClaims = new Set();

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatMap(map) {
  const entries = Object.entries(map || {});
  if (entries.length === 0) {
    return '<li>none</li>';
  }
  return entries
    .map(([k, v]) => `<li>${escapeHtml(k)}: ${escapeHtml(String(v))}</li>`)
    .join('');
}

function kpiCard(label, value, accent = '#2563eb') {
  return `<td style="padding:8px;vertical-align:top;width:25%;">
  <div style="border:1px solid #e4e4e7;border-radius:8px;padding:12px 14px;background:#fafafa;">
  <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:#71717a;">${escapeHtml(label)}</div>
  <div style="font-size:22px;font-weight:600;color:${accent};margin-top:6px;">${escapeHtml(String(value))}</div>
  </div></td>`;
}

function renderAccountTable(accounts) {
  const rows = (accounts || []).slice(0, 40);
  if (!rows.length) {
    return '<p style="color:#71717a;">No account activity recorded.</p>';
  }
  const tr = rows.map((a) => `<tr>
  <td style="padding:8px 10px;border-bottom:1px solid #e4e4e7;">${escapeHtml(a.accountName)}</td>
  <td style="padding:8px 10px;border-bottom:1px solid #e4e4e7;text-align:right;">${a.sms}</td>
  <td style="padding:8px 10px;border-bottom:1px solid #e4e4e7;text-align:right;">${a.email}</td>
  <td style="padding:8px 10px;border-bottom:1px solid #e4e4e7;text-align:right;">${a.total}</td>
  <td style="padding:8px 10px;border-bottom:1px solid #e4e4e7;text-align:right;">${a.failed}</td>
  </tr>`).join('');
  return `<table style="width:100%;border-collapse:collapse;font-size:13px;">
  <thead><tr style="background:#f4f4f5;">
  <th style="text-align:left;padding:8px 10px;">Account</th>
  <th style="text-align:right;padding:8px 10px;">SMS</th>
  <th style="text-align:right;padding:8px 10px;">Email</th>
  <th style="text-align:right;padding:8px 10px;">Total</th>
  <th style="text-align:right;padding:8px 10px;">Failed</th>
  </tr></thead><tbody>${tr}</tbody></table>`;
}

/**
 * @param {object} metrics
 */
function renderReportHtml(metrics, walletSectionHtml = '') {
  const o = metrics.overall;
  const e = metrics.email;
  const s = metrics.sms;
  const empty = o.total === 0;
  const reportUrl = buildPlatformUrl(
    PLATFORM_EMAIL_PATHS.platformCommunicationReports(metrics.reportDate),
  );

  const providerLines = formatMap({
    ...(e.providerUsage || {}),
    ...Object.fromEntries(
      Object.entries(s.providerUsage || {}).map(([k, v]) => [`sms:${k}`, v]),
    ),
  });

  return `<!DOCTYPE html>
<html><body style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#18181b;line-height:1.5;margin:0;padding:0;background:#f8fafc;">
<div style="max-width:640px;margin:0 auto;padding:24px 16px;">
<div style="background:#fff;border:1px solid #e4e4e7;border-radius:12px;padding:20px 22px;">
<h1 style="margin:0 0 4px;font-size:20px;">ELVA Notify – Daily Communication Summary</h1>
<p style="margin:0 0 20px;color:#52525b;font-size:13px;">
Reporting date: <strong>${escapeHtml(metrics.reportDate)}</strong>
&nbsp;·&nbsp;Timezone: ${escapeHtml(metrics.timezone)}</p>
${empty ? '<p><em>No communications recorded for this period.</em></p>' : ''}
<table style="width:100%;border-collapse:collapse;margin-bottom:20px;"><tr>
${kpiCard('Total', o.total)}
${kpiCard('SMS', s.total, '#0d9488')}
${kpiCard('Email', e.total, '#7c3aed')}
${kpiCard('Success rate', `${o.successRatePct}%`, '#16a34a')}
</tr><tr>
${kpiCard('Successful', o.successful, '#16a34a')}
${kpiCard('Failed', o.failed, '#dc2626')}
${kpiCard('Unknown', o.unknown, '#ca8a04')}
${kpiCard('Fallback emails', e.usedFallback, '#2563eb')}
</tr></table>
<h2 style="font-size:15px;margin:20px 0 8px;">Account activity</h2>
${renderAccountTable(metrics.accounts)}
<h2 style="font-size:15px;margin:20px 0 8px;">Provider summary</h2>
<ul style="margin:0 0 16px;padding-left:20px;">${providerLines}</ul>
<p style="margin:0 0 8px;font-size:12px;color:#71717a;">Email failover transactions: ${e.usedFallback}. Provider attempts are not separate transactions.</p>
${walletSectionHtml || ''}
<div style="margin-top:24px;text-align:center;">
<a href="${escapeHtml(reportUrl)}" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:600;">View Detailed Communication Report</a>
</div>
<p style="margin-top:20px;color:#71717a;font-size:11px;">Executive summary only — no customer message bodies. Sign in to the admin portal to open the full audit dashboard.</p>
</div></div>
</body></html>`;
}

/**
 * @param {string} reportDate
 * @param {string} timezone
 */
async function claimReportSlot(reportDate, timezone) {
  const key = `${REPORT_TYPE}:${reportDate}:${timezone}`;

  if (!isMongoConfigured()) {
    if (ephemeralClaims.has(key)) {
      return null;
    }
    ephemeralClaims.add(key);
    return {
      reportId: `ephemeral_${key}`,
      reportDate,
      timezone,
      ephemeral: true,
    };
  }

  try {
    return await dailyReportRepo.insertDailyReport({
      reportId: randomUUID(),
      reportType: REPORT_TYPE,
      reportDate,
      timezone,
      status: 'pending',
    });
  } catch (err) {
    if (err && (err.code === 11000 || err.codeName === 'DuplicateKey')) {
      return null;
    }
    logSystem('daily_report_claim_failed', 'failed', {}, {
      reportDate,
      timezone,
      message: err instanceof Error ? err.message : 'unknown',
    });
    return null;
  }
}

/**
 * Generate + send previous calendar day's report (or explicit reportDate).
 * Never throws to callers — returns a result object.
 * @param {{ reportDate?: string, now?: Date, forceSend?: boolean }} [options]
 */
async function runDailyReport(options = {}) {
  try {
    if (!config.dailyReport?.enabled) {
      return { sent: false, reason: 'disabled' };
    }

    const recipients = Array.isArray(config.dailyReport?.emails) && config.dailyReport.emails.length > 0
      ? config.dailyReport.emails
      : [];
    const adminFallback = config.integrations?.adminNotifyEmail;
    const resolvedRecipients = recipients.length > 0
      ? recipients
      : (adminFallback ? [adminFallback] : []);
    if (resolvedRecipients.length === 0) {
      return { sent: false, reason: 'no_recipient' };
    }

    const timeZone = config.dailyReport.timezone || 'Asia/Kolkata';
    const reportDate = options.reportDate
      || previousCalendarDateYmd(options.now || new Date(), timeZone);
    const bounds = previousCalendarDayBounds(reportDate, timeZone);

    let claim;
    if (options.forceSend) {
      claim = {
        reportId: `manual_${randomUUID()}`,
        reportDate,
        timezone: timeZone,
        ephemeral: true,
      };
    } else {
      claim = await claimReportSlot(reportDate, timeZone);
      if (!claim) {
        return { sent: false, reason: 'duplicate', reportDate };
      }
    }

    let metrics;
    try {
      metrics = await buildDailyMetrics(bounds);
      const { aggregateByBrand } = require('./communicationReports.service');
      metrics.accounts = await aggregateByBrand(bounds);
    } catch (genErr) {
      logErrorCategory('daily_report_generate_failed', 'failed', {}, {
        reportDate,
        message: genErr instanceof Error ? genErr.message : 'unknown',
      });
      if (!claim.ephemeral) {
        await dailyReportRepo.updateDailyReport(claim.reportId, {
          status: 'failed',
          failureReason: 'generate_failed',
        });
      }
      return { sent: false, reason: 'generate_failed', reportDate };
    }

    let walletSectionHtml = '';
    if (walletMonitor.isEnabled()) {
      try {
        const smsWallet = await buildSmsWalletMetrics(bounds);
        const walletSync = await walletMonitor.syncActualWallet({ resetBillableCounter: true });
        const state = walletSync.state || await walletRepo.getState();
        const walletSnapshot = {
          actualBalancePaise: walletSync.stale
            ? state?.lastKnownGoodBalancePaise ?? state?.actualBalancePaise ?? null
            : walletSync.wallet.balancePaise,
          estimatedBalancePaise: state?.estimatedBalancePaise ?? null,
          billableSmsCount: smsWallet.billableSmsCount,
          estimatedSpendPaise: smsWallet.estimatedSpendPaise,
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
        walletSectionHtml = walletMonitor.renderWalletOverviewForReport(walletSnapshot);
      } catch (walletErr) {
        logErrorCategory('daily_report_wallet_section_failed', 'failed', {}, {
          reportDate,
          message: walletErr instanceof Error ? walletErr.message : 'unknown',
        });
      }
    }

    if (!claim.ephemeral) {
      await dailyReportRepo.updateDailyReport(claim.reportId, {
        status: 'generated',
        metrics,
        generatedAt: new Date(),
      });
    }

    try {
      let delivery = null;
      for (const to of resolvedRecipients) {
        // eslint-disable-next-line no-await-in-loop
        delivery = await emailService.sendEmail({
          to,
          subject: `[ELVA Notify] Daily Communication Summary — ${reportDate}`,
          html: renderReportHtml(metrics, walletSectionHtml),
          transactionId: `opsreport_${reportDate.replace(/-/g, '')}_${to.replace(/[@.]/g, '_').slice(0, 24)}`,
          brandId: OPS_BRAND,
          templateKey: 'ops_daily_report',
        });
      }

      if (!claim.ephemeral) {
        await dailyReportRepo.updateDailyReport(claim.reportId, {
          status: 'sent',
          sentAt: new Date(),
          provider: delivery?.provider ?? null,
          messageId: delivery?.providerMessageId ?? null,
        });
      }

      logSystem('daily_report_sent', 'completed', {}, {
        reportDate,
        timezone: timeZone,
        total: metrics.overall.total,
        alertId: claim.reportId,
      });

      return { sent: true, reportDate, metrics, reportId: claim.reportId };
    } catch (sendErr) {
      // Do NOT trigger customer DELIVERY_FAILURE alerts for report send failure.
      logErrorCategory('daily_report_send_failed', 'failed', {}, {
        reportDate,
        message: sendErr instanceof Error ? sendErr.message : 'unknown',
      });
      if (!claim.ephemeral) {
        await dailyReportRepo.updateDailyReport(claim.reportId, {
          status: 'send_failed',
          failureReason: sendErr instanceof Error
            ? sendErr.message.slice(0, 200)
            : 'send_failed',
        });
      }
      return { sent: false, reason: 'send_failed', reportDate, metrics };
    }
  } catch (err) {
    logSystem('daily_report_observer_error', 'failed', {}, {
      message: err instanceof Error ? err.message : 'unknown',
    });
    return { sent: false, reason: 'observer_error' };
  }
}

function _resetEphemeralClaimsForTests() {
  ephemeralClaims.clear();
}

module.exports = {
  runDailyReport,
  renderReportHtml,
  claimReportSlot,
  _resetEphemeralClaimsForTests,
  REPORT_TYPE,
};
