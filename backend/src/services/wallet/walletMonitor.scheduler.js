const config = require('../../config/env');
const { logSystem } = require('../logging/businessLogger.service');
const walletMonitor = require('./fast2smsWalletMonitor.service');

/** @type {NodeJS.Timeout | null} */
let intervalHandle = null;
let running = false;

function stopWalletMonitorScheduler() {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
}

function startWalletMonitorScheduler() {
  stopWalletMonitorScheduler();
  if (!walletMonitor.isEnabled()) {
    return;
  }

  const minutes = config.fast2smsWallet?.checkIntervalMinutes ?? 60;
  const ms = Math.max(1, minutes) * 60_000;

  intervalHandle = setInterval(() => {
    tick().catch(() => {});
  }, ms);

  logSystem('fast2sms_wallet_scheduler_started', 'completed', {}, {
    intervalMinutes: minutes,
  });
}

async function tick() {
  if (!walletMonitor.isEnabled()) {
    return { skipped: true };
  }
  if (running) {
    return { skipped: true, reason: 'overlap' };
  }
  running = true;
  try {
    await walletMonitor.processPendingVerifications();
    return { ok: true };
  } catch (err) {
    logSystem('fast2sms_wallet_scheduler_tick_failed', 'failed', {}, {
      message: err instanceof Error ? err.message : 'unknown',
    });
    return { ok: false };
  } finally {
    running = false;
  }
}

module.exports = {
  startWalletMonitorScheduler,
  stopWalletMonitorScheduler,
  tick,
};