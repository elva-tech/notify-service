/**
 * Manually send one daily communication summary email (ops / preview).
 * Does not replace the scheduler; uses forceSend to bypass dedupe for this run only.
 *
 * Usage:
 *   node scripts/send-daily-report-now.cjs
 *   node scripts/send-daily-report-now.cjs 2025-12-28
 */
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const reportDateArg = process.argv[2];
const { runDailyReport } = require('../src/services/reports/dailyReport.service');
const {
  previousCalendarDateYmd,
} = require('../src/utils/timezoneBounds');
const config = require('../src/config/env');

async function main() {
  const tz = config.dailyReport?.timezone || 'Asia/Kolkata';
  const reportDate = reportDateArg && /^\d{4}-\d{2}-\d{2}$/.test(reportDateArg)
    ? reportDateArg
    : previousCalendarDateYmd(new Date(), tz);

  const recipients = config.dailyReport?.emails?.length
    ? config.dailyReport.emails
    : (config.integrations?.adminNotifyEmail ? [config.integrations.adminNotifyEmail] : []);

  console.log(JSON.stringify({
    reportDate,
    timezone: tz,
    recipients,
    forceSend: true,
  }, null, 2));

  const result = await runDailyReport({ reportDate, forceSend: true });
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.sent ? 0 : 1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});