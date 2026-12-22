const { getDb } = require('./connection');
const { COLLECTIONS } = require('./collections');
const { logSystem } = require('../services/logging/businessLogger.service');

async function ensureIndexes() {
  const db = await getDb();
  if (!db) {
    return;
  }

  const created = [];

  await db.collection(COLLECTIONS.WALLET_MONITORING).createIndex(
    { provider: 1 },
    { unique: true, name: 'provider_unique' },
  );
  created.push('walletMonitoring.provider_unique');

  await db.collection(COLLECTIONS.SMS_BILLING_DEDUCTIONS).createIndex(
    { billingReferenceId: 1 },
    { unique: true, name: 'billingReferenceId_unique' },
  );
  created.push('smsBillingDeductions.billingReferenceId_unique');

  await db.collection(COLLECTIONS.SMS_BILLING_DEDUCTIONS).createIndex(
    { createdAt: -1 },
    { name: 'createdAt_desc' },
  );

  await db.collection(COLLECTIONS.DAILY_REPORTS).createIndex(
    { reportType: 1, reportDate: 1, timezone: 1 },
    { unique: true, name: 'reportType_date_tz_unique' },
  );
  created.push('dailyReports.reportType_date_tz_unique');

  await db.collection(COLLECTIONS.WALLET_NOTIFICATION_CLAIMS).createIndex(
    { notificationKey: 1 },
    { unique: true, name: 'notificationKey_unique' },
  );
  created.push('walletNotificationClaims.notificationKey_unique');

  await db.collection(COLLECTIONS.EMAIL_TRANSACTIONS).createIndex(
    { transactionId: 1 },
    { unique: true, name: 'transactionId_unique' },
  );
  created.push('emailTransactions.transactionId_unique');

  logSystem('mongodb_indexes_ensured', 'completed', {}, { indexCount: created.length });
}

module.exports = { ensureIndexes };