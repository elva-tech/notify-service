const config = require('../../config/env');
const { logSystem } = require('../logging/businessLogger.service');
const { runDailyReport } = require('./dailyReport.service');
const { previousCalendarDateYmd } = require('../../utils/timezoneBounds');

/** @type {NodeJS.Timeout | null} */
let intervalHandle = null;
/** @type {string | null} */
let lastTickKey = null;
let running = false;

function slotKey(now, timeZone, hour, minute) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = Object.fromEntries(
    fmt.formatToParts(now).filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]),
  );
  if (Number(parts.hour) !== hour || Number(parts.minute) !== minute) {
    return null;
  }
  return `${parts.year}-${parts.month}-${parts.day}:${hour}:${minute}`;
}

function stopDailyReportScheduler() {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
}

function startDailyReportScheduler() {
  stopDailyReportScheduler();
  if (!config.dailyReport?.enabled) {
    return;
  }

  const timeZone = config.dailyReport.timezone || 'Asia/Kolkata';
  const hour = config.dailyReport.hour ?? 8;
  const minute = config.dailyReport.minute ?? 0;

  intervalHandle = setInterval(() => {
    tick({ timeZone, hour, minute }).catch(() => {});
  }, 60_000);

  logSystem('daily_report_scheduler_started', 'completed', {}, {
    timezone: timeZone,
    hour,
    minute,
  });
}

async function tick(opts = {}) {
  if (!config.dailyReport?.enabled) {
    return { skipped: true };
  }
  if (running) {
    return { skipped: true, reason: 'overlap' };
  }

  const timeZone = opts.timeZone || config.dailyReport.timezone || 'Asia/Kolkata';
  const hour = opts.hour ?? config.dailyReport.hour ?? 8;
  const minute = opts.minute ?? config.dailyReport.minute ?? 0;
  const now = opts.now || new Date();
  const key = slotKey(now, timeZone, hour, minute);
  if (!key || key === lastTickKey) {
    return { skipped: true, reason: 'not_scheduled_minute' };
  }

  running = true;
  lastTickKey = key;
  try {
    const reportDate = previousCalendarDateYmd(now, timeZone);
    return await runDailyReport({ reportDate, now });
  } finally {
    running = false;
  }
}

module.exports = {
  startDailyReportScheduler,
  stopDailyReportScheduler,
  tick,
};