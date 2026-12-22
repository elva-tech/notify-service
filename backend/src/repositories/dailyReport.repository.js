const { randomUUID } = require('crypto');
const { getDb } = require('../db/connection');
const { COLLECTIONS } = require('../db/collections');

const REPORT_TYPE = 'DAILY_TRANSACTION';

/**
 * @returns {Promise<object | null>} null if duplicate
 */
async function insertDailyReport(doc) {
  const db = await getDb();
  if (!db) {
    return {
      reportId: `ephemeral_${doc.reportType}:${doc.reportDate}:${doc.timezone}`,
      ephemeral: true,
      ...doc,
    };
  }

  const reportId = doc.reportId || randomUUID();
  try {
    await db.collection(COLLECTIONS.DAILY_REPORTS).insertOne({
      reportId,
      reportType: doc.reportType,
      reportDate: doc.reportDate,
      timezone: doc.timezone,
      status: doc.status || 'pending',
      createdAt: new Date(),
    });
    return {
      reportId,
      reportType: doc.reportType,
      reportDate: doc.reportDate,
      timezone: doc.timezone,
      ephemeral: false,
    };
  } catch (err) {
    if (err && (err.code === 11000 || err.codeName === 'DuplicateKey')) {
      return null;
    }
    throw err;
  }
}

async function updateDailyReport(reportId, patch) {
  const db = await getDb();
  if (!db) {
    return;
  }
  await db.collection(COLLECTIONS.DAILY_REPORTS).updateOne(
    { reportId },
    { $set: { ...patch, updatedAt: new Date() } },
  );
}

module.exports = {
  REPORT_TYPE,
  insertDailyReport,
  updateDailyReport,
};