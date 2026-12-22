const config = require('../../config/env');
const { sendEmail } = require('../email/email.service');
const orchestrator = require('../email/orchestrator');
const { OUTCOMES } = require('../email/providers/result');
const { logSystem } = require('../logging/businessLogger.service');
const { formatPaiseAsInr } = require('../../utils/moneyPaise');

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function emailShell(innerHtml) {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8" /></head>
<body style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.5;color:#18181b;">
${innerHtml}
</body></html>`;
}

function resolveRecipients() {
  const list = config.fast2smsWallet?.alertEmails ?? [];
  if (Array.isArray(list) && list.length > 0) {
    return list;
  }
  const admin = config.integrations?.adminNotifyEmail?.trim();
  return admin ? [admin] : [];
}

function isEmailConfigured() {
  return orchestrator.listEnabledProviders().length > 0;
}

/**
 * @param {object} params
 * @returns {Promise<{ delivered: boolean, provider: string|null, finalOutcome: string|null, transactionId: string|null, message: string|null }>}
 */
async function sendAlertEmailSafe({ to, subject, html, event, templateKey }) {
  if (!isEmailConfigured()) {
    logSystem(event, 'skipped', {}, { reason: 'email_not_configured' });
    return {
      delivered: false,
      provider: null,
      finalOutcome: null,
      transactionId: null,
      message: 'email_not_configured',
    };
  }

  try {
    const delivery = await sendEmail({
      to,
      subject,
      html,
      templateKey: templateKey ?? event,
      recipient: Array.isArray(to) ? to[0] : to,
    });
    const accepted = delivery?.finalOutcome === OUTCOMES.ACCEPTED;
    if (accepted) {
      logSystem(event, 'completed', {}, {
        toCount: Array.isArray(to) ? to.length : 1,
        provider: delivery.selectedProvider ?? delivery.provider ?? null,
        transactionId: delivery.transactionId ?? null,
      });
    } else {
      logSystem(event, 'failed', {}, {
        finalOutcome: delivery?.finalOutcome ?? 'unknown',
        provider: delivery?.selectedProvider ?? null,
      });
    }
    return {
      delivered: accepted,
      provider: delivery?.selectedProvider ?? delivery?.provider ?? null,
      finalOutcome: delivery?.finalOutcome ?? null,
      transactionId: delivery?.transactionId ?? null,
      message: delivery?.message ?? null,
    };
  } catch (err) {
    const emailDelivery = err?.emailDelivery;
    logSystem(event, 'failed', {}, {
      message: err instanceof Error ? err.message : 'email_failed',
      finalOutcome: emailDelivery?.finalOutcome ?? null,
      provider: emailDelivery?.selectedProvider ?? err?.providerFailure?.provider ?? null,
    });
    return {
      delivered: false,
      provider: emailDelivery?.selectedProvider ?? err?.providerFailure?.provider ?? null,
      finalOutcome: emailDelivery?.finalOutcome ?? OUTCOMES.UNKNOWN,
      transactionId: emailDelivery?.transactionId ?? null,
      message: err instanceof Error ? err.message : 'email_failed',
    };
  }
}

function buildWarningHtml(ctx) {
  const balanceLabel = ctx.verifiedBalancePaise != null
    ? formatPaiseAsInr(ctx.verifiedBalancePaise)
    : formatPaiseAsInr(ctx.estimatedBalancePaise);
  return emailShell(`
    <div style="border-left:6px solid #f97316;padding:12px 16px;background:#fff7ed;">
      <h2 style="margin:0 0 8px;color:#c2410c;">Fast2SMS wallet warning</h2>
      <p><strong>Current balance:</strong> ₹${escapeHtml(balanceLabel)}</p>
      <p><strong>Warning milestone:</strong> ₹${escapeHtml(formatPaiseAsInr(ctx.milestonePaise))}</p>
      <p><strong>Estimated balance:</strong> ₹${escapeHtml(formatPaiseAsInr(ctx.estimatedBalancePaise))}</p>
      <p><strong>SMS transaction reference:</strong> ${escapeHtml(ctx.transactionReference ?? '—')}</p>
      <p><strong>Billable SMS since last sync:</strong> ${escapeHtml(String(ctx.totalBillableSmsSinceSync ?? 0))}</p>
      ${ctx.smsCount != null ? `<p><strong>Remaining SMS (provider):</strong> ${escapeHtml(String(ctx.smsCount))}</p>` : ''}
      <p><strong>Verified at:</strong> ${escapeHtml(ctx.verifiedAt ?? 'n/a')}</p>
      <p>Please recharge the Fast2SMS wallet to avoid SMS disruption.</p>
    </div>
  `);
}

function buildCriticalHtml(ctx, { transactionFollowUp = false } = {}) {
  const balanceLabel = formatPaiseAsInr(ctx.verifiedBalancePaise ?? ctx.estimatedBalancePaise);
  const followUp = transactionFollowUp
    ? '<p><strong>Note:</strong> This alert was triggered by a subsequent confirmed billable SMS while the wallet remained in critical mode.</p>'
    : '<p><strong>Warning:</strong> Critical wallet balance threshold has been reached.</p>';
  return emailShell(`
    <div style="border-left:6px solid #dc2626;padding:12px 16px;background:#fef2f2;">
      <h2 style="margin:0 0 8px;color:#991b1b;">Fast2SMS wallet critical</h2>
      <p><strong>Current balance:</strong> ₹${escapeHtml(balanceLabel)}</p>
      <p><strong>Critical threshold:</strong> ₹${escapeHtml(formatPaiseAsInr(ctx.criticalThresholdPaise))}</p>
      <p><strong>SMS transaction reference:</strong> ${escapeHtml(ctx.transactionReference ?? '—')}</p>
      <p><strong>Billable SMS since last sync:</strong> ${escapeHtml(String(ctx.totalBillableSmsSinceSync ?? 0))}</p>
      ${followUp}
      <p><strong>Urgent:</strong> recharge immediately to restore SMS delivery capacity.</p>
    </div>
  `);
}

function buildRecoveryHtml(ctx) {
  return emailShell(`
    <div style="border-left:6px solid #16a34a;padding:12px 16px;background:#f0fdf4;">
      <h2 style="margin:0 0 8px;color:#166534;">Fast2SMS wallet recovered</h2>
      <p><strong>Verified balance:</strong> ₹${escapeHtml(formatPaiseAsInr(ctx.verifiedBalancePaise))}</p>
      <p><strong>Recovered at:</strong> ${escapeHtml(ctx.verifiedAt)}</p>
    </div>
  `);
}

function buildTestEmailHtml() {
  return emailShell(`
    <h2>ELVA Notify Wallet Monitoring — Test Notification</h2>
    <p>This is a <strong>test email</strong>. No actual recharge is required and production wallet alert state was not modified.</p>
    <hr />
    <h3 style="color:#c2410c;">Orange warning example (₹20 milestone)</h3>
    <p>Example subject: [ELVA Notify] WARNING – Fast2SMS Wallet Balance ₹20.00</p>
    <h3 style="color:#991b1b;">Red critical example (₹10 threshold)</h3>
    <p>Example subject: [ELVA Notify] CRITICAL – Fast2SMS Wallet Balance ₹10.00</p>
    <h3 style="color:#991b1b;">Critical per-transaction example (below ₹10)</h3>
    <p>Example: balance ₹9.75 after a confirmed billable SMS while critical mode is active.</p>
    <p><em>ELVA Notify Fast2SMS Wallet Monitoring test complete.</em></p>
  `);
}

async function sendWarningMilestoneAlert(ctx) {
  const to = resolveRecipients();
  if (to.length === 0) {
    return { delivered: false };
  }
  const balanceForSubject = ctx.verifiedBalancePaise ?? ctx.estimatedBalancePaise;
  return sendAlertEmailSafe({
    to,
    subject: `[ELVA Notify] WARNING – Fast2SMS Wallet Balance ₹${formatPaiseAsInr(balanceForSubject)}`,
    html: buildWarningHtml(ctx),
    event: 'fast2sms_wallet_warning_email',
    templateKey: 'fast2sms_wallet_warning',
  });
}

async function sendCriticalThresholdAlert(ctx) {
  const to = resolveRecipients();
  if (to.length === 0) {
    return { delivered: false };
  }
  const balanceForSubject = ctx.verifiedBalancePaise ?? ctx.estimatedBalancePaise;
  return sendAlertEmailSafe({
    to,
    subject: `[ELVA Notify] CRITICAL – Fast2SMS Wallet Balance ₹${formatPaiseAsInr(balanceForSubject)}`,
    html: buildCriticalHtml(ctx, { transactionFollowUp: false }),
    event: 'fast2sms_wallet_critical_email',
    templateKey: 'fast2sms_wallet_critical_threshold',
  });
}

async function sendCriticalTransactionAlert(ctx) {
  const to = resolveRecipients();
  if (to.length === 0) {
    return { delivered: false };
  }
  const balanceForSubject = ctx.estimatedBalancePaise;
  return sendAlertEmailSafe({
    to,
    subject: `[ELVA Notify] CRITICAL – Fast2SMS Wallet Balance ₹${formatPaiseAsInr(balanceForSubject)}`,
    html: buildCriticalHtml(ctx, { transactionFollowUp: true }),
    event: 'fast2sms_wallet_critical_txn_email',
    templateKey: 'fast2sms_wallet_critical_transaction',
  });
}

async function sendRecoveryAlert(ctx) {
  if (!config.fast2smsWallet?.recoveryEmailEnabled) {
    return { delivered: false };
  }
  const to = resolveRecipients();
  if (to.length === 0) {
    return { delivered: false };
  }
  return sendAlertEmailSafe({
    to,
    subject: '[ELVA Notify] Fast2SMS Wallet Recharged',
    html: buildRecoveryHtml(ctx),
    event: 'fast2sms_wallet_recovery_email',
    templateKey: 'fast2sms_wallet_recovery',
  });
}

/**
 * Live verification email (does not alter wallet monitoring state).
 * @param {string} to
 */
async function sendWalletMonitoringTestEmail(to) {
  if (!isEmailConfigured()) {
    return { sent: false, reason: 'email_not_configured', provider: null };
  }
  const recipient = typeof to === 'string' ? to.trim() : '';
  if (!recipient) {
    return { sent: false, reason: 'invalid_recipient', provider: null };
  }
  const result = await sendAlertEmailSafe({
    to: [recipient],
    subject: '[ELVA Notify] TEST – Fast2SMS Wallet Monitoring Alerts',
    html: buildTestEmailHtml(),
    event: 'fast2sms_wallet_test_email',
    templateKey: 'fast2sms_wallet_test',
  });
  if (result.delivered) {
    return {
      sent: true,
      reason: 'submitted_to_provider',
      provider: result.provider,
      transactionId: result.transactionId,
    };
  }
  return {
    sent: false,
    reason: result.finalOutcome === OUTCOMES.UNKNOWN
      ? 'provider_outcome_unknown'
      : 'provider_send_failed',
    provider: result.provider,
    message: result.message,
  };
}

module.exports = {
  sendWarningMilestoneAlert,
  sendCriticalThresholdAlert,
  sendCriticalTransactionAlert,
  sendRecoveryAlert,
  sendWalletMonitoringTestEmail,
  sendAlertEmailSafe,
  isEmailConfigured,
};