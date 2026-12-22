const config = require('../../config/env');
const { isMongoConfigured, withTransaction } = require('../../db/connection');
const walletRepo = require('../../repositories/walletMonitoring.repository');
const deductionRepo = require('../../repositories/smsBillingDeduction.repository');
const notificationClaimRepo = require('../../repositories/walletNotificationClaim.repository');
const { fetchWalletBalance } = require('../sms/providers/fast2smsWallet');
const { isBillableFast2SmsOutcome } = require('../sms/smsBillingClassification');
const walletAlerts = require('./walletAlertNotification.service');
const {
  WARNING_MILESTONES_PAISE,
  listCrossedWarningMilestones,
  isVerifiedAtOrBelowMilestone,
  isVerifiedCritical,
  isRecoveredAboveWarning,
} = require('./walletMilestones');
const { logSystem } = require('../logging/businessLogger.service');
const { comparePaise, formatPaiseAsInr } = require('../../utils/moneyPaise');

const ALERT_STATUS = Object.freeze({
  NORMAL: 'NORMAL',
  WARNING: 'WARNING',
  CRITICAL: 'CRITICAL',
  RECOVERED: 'RECOVERED',
});

function isEnabled() {
  return config.fast2smsWallet?.enabled === true && isMongoConfigured();
}

function getThresholds() {
  return {
    warningThresholdPaise: config.fast2smsWallet.warningThresholdPaise,
    criticalThresholdPaise: config.fast2smsWallet.criticalThresholdPaise,
    costPerSmsPaise: config.fast2smsWallet.costPerSmsPaise,
  };
}

function defaultAlertTrackingFields() {
  return {
    alertCycleId: 1,
    criticalModeEnabled: false,
    lastWarningMilestonePaise: null,
    lastCriticalMilestonePaise: null,
    lastCriticalTransactionReference: null,
    lastVerifiedBalancePaise: null,
    pendingVerification: false,
    pendingVerificationLevel: null,
  };
}

function buildBillingReferenceId({ route, phone, logContext, providerBody }) {
  const providerRequestId = providerBody?.request_id != null
    ? String(providerBody.request_id)
    : null;
  if (providerRequestId) {
    return `fast2sms:${providerRequestId}`;
  }
  const requestId = logContext?.requestId ?? 'no-request';
  return `fast2sms:${requestId}:${route}:${phone}`;
}

function notificationKeyForWarningMilestone(cycleId, milestonePaise) {
  return `warn:${milestonePaise}:cycle:${cycleId}`;
}

function notificationKeyForCriticalEntry(cycleId) {
  return `critical:entry:cycle:${cycleId}`;
}

function notificationKeyForCriticalTxn(billingReferenceId) {
  return `critical:txn:${billingReferenceId}`;
}

async function ensureInitialState() {
  const existing = await walletRepo.getState();
  if (existing?.estimatedBalancePaise != null) {
    return existing;
  }

  const thresholds = getThresholds();
  const wallet = await fetchWalletBalance();
  if (!wallet.ok || wallet.balancePaise == null) {
    throw new Error('initial_wallet_sync_failed');
  }

  const now = new Date();
  const state = {
    actualBalancePaise: wallet.balancePaise,
    estimatedBalancePaise: wallet.balancePaise,
    lastKnownGoodBalancePaise: wallet.balancePaise,
    lastKnownGoodSmsCount: wallet.smsCount,
    providerSmsCount: wallet.smsCount,
    costPerSmsPaise: thresholds.costPerSmsPaise,
    warningThresholdPaise: thresholds.warningThresholdPaise,
    criticalThresholdPaise: thresholds.criticalThresholdPaise,
    alertStatus: ALERT_STATUS.NORMAL,
    totalBillableSmsSinceSync: 0,
    lastSyncedAt: now,
    lastSuccessfulWalletFetchAt: now,
    lastWarningAlertAt: null,
    lastCriticalAlertAt: null,
    lastRecoveryAlertAt: null,
    lastAlertAt: null,
    ...defaultAlertTrackingFields(),
  };
  await walletRepo.upsertState(state);
  return state;
}

async function applyRecoveryFromVerifiedWallet(state, wallet) {
  const verified = wallet.balancePaise;
  if (!isRecoveredAboveWarning(verified)) {
    return false;
  }

  const wasAlerted = state.criticalModeEnabled
    || state.alertStatus === ALERT_STATUS.WARNING
    || state.alertStatus === ALERT_STATUS.CRITICAL;

  const now = new Date();
  const nextCycleId = (state.alertCycleId ?? 1) + 1;

  await walletRepo.patchState({
    actualBalancePaise: verified,
    estimatedBalancePaise: verified,
    lastKnownGoodBalancePaise: verified,
    lastVerifiedBalancePaise: verified,
    providerSmsCount: wallet.smsCount,
    lastKnownGoodSmsCount: wallet.smsCount,
    lastSyncedAt: now,
    lastSuccessfulWalletFetchAt: now,
    alertStatus: ALERT_STATUS.NORMAL,
    criticalModeEnabled: false,
    lastWarningMilestonePaise: null,
    lastCriticalMilestonePaise: null,
    lastCriticalTransactionReference: null,
    pendingVerification: false,
    pendingVerificationLevel: null,
    alertCycleId: nextCycleId,
    totalBillableSmsSinceSync: 0,
  });

  if (wasAlerted) {
    await walletAlerts.sendRecoveryAlert({
      verifiedBalancePaise: verified,
      verifiedAt: now.toISOString(),
    });
    await walletRepo.patchState({
      lastRecoveryAlertAt: now,
      lastAlertAt: now,
    });
  }

  return true;
}

/**
 * @returns {Promise<{ wallet: object, state: object | null, stale: boolean }>}
 */
async function syncActualWallet({ resetBillableCounter = false } = {}) {
  if (!isEnabled()) {
    return { wallet: { ok: false }, state: null, stale: true };
  }

  let state = await walletRepo.getState();
  if (!state) {
    try {
      state = await ensureInitialState();
    } catch {
      return { wallet: { ok: false }, state: null, stale: true };
    }
  }

  const wallet = await fetchWalletBalance();
  if (!wallet.ok || wallet.balancePaise == null) {
    logSystem('fast2sms_wallet_sync_stale', 'completed', {}, {
      reason: wallet.message ?? 'fetch_failed',
    });
    return { wallet, state, stale: true };
  }

  if (await applyRecoveryFromVerifiedWallet(state, wallet)) {
    const refreshed = await walletRepo.getState();
    return { wallet, state: refreshed, stale: false };
  }

  const now = new Date();
  const patch = {
    actualBalancePaise: wallet.balancePaise,
    estimatedBalancePaise: wallet.balancePaise,
    lastKnownGoodBalancePaise: wallet.balancePaise,
    lastKnownGoodSmsCount: wallet.smsCount,
    providerSmsCount: wallet.smsCount,
    lastVerifiedBalancePaise: wallet.balancePaise,
    lastSyncedAt: now,
    lastSuccessfulWalletFetchAt: now,
    pendingVerification: false,
    pendingVerificationLevel: null,
  };
  if (resetBillableCounter) {
    patch.totalBillableSmsSinceSync = 0;
  }

  const updated = await walletRepo.patchState(patch);
  return { wallet, state: updated ?? { ...state, ...patch }, stale: false };
}

async function reconcileFromWalletFetch(wallet) {
  const now = new Date();
  return walletRepo.patchState({
    actualBalancePaise: wallet.balancePaise,
    estimatedBalancePaise: wallet.balancePaise,
    lastKnownGoodBalancePaise: wallet.balancePaise,
    lastVerifiedBalancePaise: wallet.balancePaise,
    providerSmsCount: wallet.smsCount,
    lastKnownGoodSmsCount: wallet.smsCount,
    lastSyncedAt: now,
    lastSuccessfulWalletFetchAt: now,
    pendingVerification: false,
    pendingVerificationLevel: null,
  });
}

async function verifyAndNotifyWarningMilestone(milestonePaise, context) {
  const wallet = await fetchWalletBalance();
  if (!wallet.ok || wallet.balancePaise == null) {
    await walletRepo.patchState({
      pendingVerification: true,
      pendingVerificationLevel: `WARN:${milestonePaise}`,
    });
    logSystem('fast2sms_wallet_verify_deferred', 'completed', {}, { milestonePaise });
    return;
  }

  await reconcileFromWalletFetch(wallet);

  if (!isVerifiedAtOrBelowMilestone(wallet.balancePaise, milestonePaise)) {
    return;
  }

  const state = await walletRepo.getState();
  const cycleId = state?.alertCycleId ?? 1;
  const claimKey = notificationKeyForWarningMilestone(cycleId, milestonePaise);
  const claimed = await notificationClaimRepo.claimNotification(claimKey, {
    type: 'warning_milestone',
    milestonePaise,
  });
  if (!claimed) {
    return;
  }

  const refreshed = await walletRepo.getState();
  const verifiedAt = new Date().toISOString();
  const emailResult = await walletAlerts.sendWarningMilestoneAlert({
    milestonePaise,
    verifiedBalancePaise: wallet.balancePaise,
    estimatedBalancePaise: refreshed?.estimatedBalancePaise,
    smsCount: wallet.smsCount,
    verifiedAt,
    transactionReference: context.billingReferenceId ?? null,
    totalBillableSmsSinceSync: refreshed?.totalBillableSmsSinceSync ?? 0,
  });

  if (!emailResult?.delivered) {
    await notificationClaimRepo.releaseNotificationClaim(claimKey);
    await walletRepo.patchState({
      pendingVerification: true,
      pendingVerificationLevel: `WARN:${milestonePaise}`,
    });
    return;
  }

  const now = new Date();
  await walletRepo.patchState({
    alertStatus: ALERT_STATUS.WARNING,
    lastWarningMilestonePaise: milestonePaise,
    lastVerifiedBalancePaise: wallet.balancePaise,
    lastWarningAlertAt: now,
    lastAlertAt: now,
    pendingVerification: false,
    pendingVerificationLevel: null,
  });
}

async function verifyAndNotifyCriticalEntry(context) {
  const { criticalThresholdPaise } = getThresholds();
  const wallet = await fetchWalletBalance();
  if (!wallet.ok || wallet.balancePaise == null) {
    await walletRepo.patchState({
      pendingVerification: true,
      pendingVerificationLevel: 'CRIT:ENTRY',
    });
    return;
  }

  await reconcileFromWalletFetch(wallet);
  if (!isVerifiedCritical(wallet.balancePaise, criticalThresholdPaise)) {
    return;
  }

  const state = await walletRepo.getState();
  const cycleId = state?.alertCycleId ?? 1;
  const claimKey = notificationKeyForCriticalEntry(cycleId);
  const claimed = await notificationClaimRepo.claimNotification(claimKey, { type: 'critical_entry' });
  if (!claimed) {
    return;
  }

  const refreshed = await walletRepo.getState();
  const verifiedAt = new Date().toISOString();
  const emailResult = await walletAlerts.sendCriticalThresholdAlert({
    verifiedBalancePaise: wallet.balancePaise,
    estimatedBalancePaise: refreshed?.estimatedBalancePaise,
    criticalThresholdPaise,
    transactionReference: context.billingReferenceId ?? null,
    totalBillableSmsSinceSync: refreshed?.totalBillableSmsSinceSync ?? 0,
    verifiedAt,
  });

  if (!emailResult?.delivered) {
    await notificationClaimRepo.releaseNotificationClaim(claimKey);
    await walletRepo.patchState({
      pendingVerification: true,
      pendingVerificationLevel: 'CRIT:ENTRY',
    });
    return;
  }

  const now = new Date();
  await walletRepo.patchState({
    alertStatus: ALERT_STATUS.CRITICAL,
    criticalModeEnabled: true,
    lastCriticalMilestonePaise: criticalThresholdPaise,
    lastVerifiedBalancePaise: wallet.balancePaise,
    lastCriticalAlertAt: now,
    lastAlertAt: now,
    pendingVerification: false,
    pendingVerificationLevel: null,
  });
}

async function notifyCriticalTransactionIfNeeded(billingReferenceId, state) {
  const { criticalThresholdPaise } = getThresholds();
  if (!state?.criticalModeEnabled) {
    return;
  }
  if (comparePaise(state.estimatedBalancePaise, criticalThresholdPaise) > 0) {
    return;
  }

  const claimKey = notificationKeyForCriticalTxn(billingReferenceId);
  const claimed = await notificationClaimRepo.claimNotification(claimKey, {
    type: 'critical_transaction',
    billingReferenceId,
  });
  if (!claimed) {
    return;
  }

  const emailResult = await walletAlerts.sendCriticalTransactionAlert({
    estimatedBalancePaise: state.estimatedBalancePaise,
    verifiedBalancePaise: state.lastVerifiedBalancePaise,
    criticalThresholdPaise,
    transactionReference: billingReferenceId,
    totalBillableSmsSinceSync: state.totalBillableSmsSinceSync ?? 0,
    verifiedAt: new Date().toISOString(),
  });

  if (!emailResult?.delivered) {
    await notificationClaimRepo.releaseNotificationClaim(claimKey);
    return;
  }

  await walletRepo.patchState({
    lastCriticalTransactionReference: billingReferenceId,
    alertStatus: ALERT_STATUS.CRITICAL,
    lastCriticalAlertAt: new Date(),
    lastAlertAt: new Date(),
  });
}

async function handleAlertsAfterDeduction({
  previousEstimate,
  newState,
  billingReferenceId,
}) {
  if (!newState || previousEstimate == null) {
    return;
  }

  const thresholds = getThresholds();
  const estimate = newState.estimatedBalancePaise;
  const context = { billingReferenceId };

  if (newState.criticalModeEnabled) {
    await notifyCriticalTransactionIfNeeded(billingReferenceId, newState);
    return;
  }

  const crossedCritical = previousEstimate > thresholds.criticalThresholdPaise
    && estimate <= thresholds.criticalThresholdPaise;

  const crossedWarnings = listCrossedWarningMilestones(previousEstimate, estimate);

  for (const milestone of crossedWarnings) {
    await verifyAndNotifyWarningMilestone(milestone, context);
  }

  if (crossedCritical) {
    await verifyAndNotifyCriticalEntry(context);
  }
}

async function scheduleThresholdVerification(level) {
  if (!isEnabled()) {
    return;
  }
  if (String(level).startsWith('WARN:')) {
    const milestone = parseInt(String(level).split(':')[1], 10);
    await verifyAndNotifyWarningMilestone(milestone, {});
    return;
  }
  if (level === 'CRIT:ENTRY' || level === 'CRITICAL') {
    await verifyAndNotifyCriticalEntry({});
  }
}

async function processPendingVerifications() {
  if (!isEnabled()) {
    return;
  }
  const state = await walletRepo.getState();
  if (!state?.pendingVerification || !state.pendingVerificationLevel) {
    return;
  }
  await scheduleThresholdVerification(state.pendingVerificationLevel);
}

async function recordBillableSmsIfApplicable({
  route,
  phone,
  logContext,
  providerBody,
  httpOk,
}) {
  if (!isEnabled()) {
    return;
  }
  if (!isBillableFast2SmsOutcome({ httpOk, body: providerBody })) {
    return;
  }

  try {
    await ensureInitialState();
    const thresholds = getThresholds();
    const billingReferenceId = buildBillingReferenceId({
      route,
      phone,
      logContext,
      providerBody,
    });

    let previousEstimate;
    let newState;
    let inserted = false;

    await withTransaction(async (session) => {
      const insertResult = await deductionRepo.insertDeduction({
        billingReferenceId,
        route,
        requestId: logContext?.requestId ?? null,
        providerRequestId: providerBody?.request_id != null ? String(providerBody.request_id) : null,
        costPerSmsPaise: thresholds.costPerSmsPaise,
      }, session);

      if (insertResult === 'duplicate') {
        return;
      }
      inserted = true;

      const before = await walletRepo.getState();
      previousEstimate = before?.estimatedBalancePaise;

      const deducted = await walletRepo.deductEstimatedBalancePaise(
        thresholds.costPerSmsPaise,
        session,
      );
      newState = deducted.state;
    });

    if (!inserted) {
      return;
    }

    await handleAlertsAfterDeduction({
      previousEstimate,
      newState,
      billingReferenceId,
    });
  } catch (err) {
    logSystem('fast2sms_wallet_deduction_failed', 'failed', {}, {
      message: err instanceof Error ? err.message : 'unknown',
    });
  }
}

function renderWalletOverviewForReport(snapshot) {
  const thresholds = getThresholds();
  const staleNote = snapshot.walletStale
    ? '<p><em>Wallet API unavailable — showing last known good balance.</em></p>'
    : '';

  return `
<h3>FAST2SMS WALLET OVERVIEW</h3>
${staleNote}
<ul>
<li><strong>Actual wallet balance:</strong> ₹${formatPaiseAsInr(snapshot.actualBalancePaise)}${snapshot.walletStale ? ' (stale)' : ''}</li>
<li><strong>Estimated wallet balance:</strong> ₹${formatPaiseAsInr(snapshot.estimatedBalancePaise)}</li>
<li><strong>Current alert state:</strong> ${snapshot.alertStatus ?? 'UNKNOWN'}</li>
<li><strong>Critical mode:</strong> ${snapshot.criticalModeEnabled ? 'enabled' : 'disabled'}</li>
<li><strong>Last notified warning milestone:</strong> ${snapshot.lastWarningMilestonePaise != null ? `₹${formatPaiseAsInr(snapshot.lastWarningMilestonePaise)}` : '—'}</li>
<li><strong>Billable SMS (report period):</strong> ${snapshot.billableSmsCount}</li>
<li><strong>Estimated SMS expenditure (period):</strong> ₹${formatPaiseAsInr(snapshot.estimatedSpendPaise)}</li>
<li><strong>SMS cost configuration:</strong> ₹${formatPaiseAsInr(thresholds.costPerSmsPaise)} per billable SMS</li>
<li><strong>Warning entry threshold:</strong> ₹${formatPaiseAsInr(WARNING_MILESTONES_PAISE[0])}</li>
<li><strong>Critical threshold:</strong> ₹${formatPaiseAsInr(thresholds.criticalThresholdPaise)}</li>
<li><strong>Last successful wallet sync:</strong> ${snapshot.lastSyncedAt ?? 'never'}</li>
<li><strong>Provider SMS count:</strong> ${snapshot.providerSmsCount ?? '—'}</li>
</ul>`;
}

/** @deprecated use applyRecoveryFromVerifiedWallet via sync */
async function evaluateVerifiedAlerts(state, wallet) {
  await applyRecoveryFromVerifiedWallet(state, wallet);
}

module.exports = {
  ALERT_STATUS,
  isEnabled,
  ensureInitialState,
  syncActualWallet,
  recordBillableSmsIfApplicable,
  processPendingVerifications,
  scheduleThresholdVerification,
  handleAlertsAfterDeduction,
  verifyAndNotifyWarningMilestone,
  verifyAndNotifyCriticalEntry,
  notifyCriticalTransactionIfNeeded,
  applyRecoveryFromVerifiedWallet,
  evaluateVerifiedAlerts,
  renderWalletOverviewForReport,
  buildBillingReferenceId,
  listCrossedWarningMilestones,
  notificationKeyForWarningMilestone,
  notificationKeyForCriticalEntry,
  notificationKeyForCriticalTxn,
};