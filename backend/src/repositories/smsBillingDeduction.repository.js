const { getDb } = require('../db/connection');
const { COLLECTIONS } = require('../db/collections');

/**
 * @param {object} input
 * @param {import('mongodb').ClientSession} [session]
 * @returns {Promise<'inserted' | 'duplicate'>}
 */
async function insertDeduction(input, session = null) {
  const db = await getDb();
  if (!db) {
    throw new Error('MongoDB not available');
  }

  const doc = {
    billingReferenceId: input.billingReferenceId,
    provider: input.provider || 'fast2sms',
    route: input.route ?? null,
    requestId: input.requestId ?? null,
    providerRequestId: input.providerRequestId ?? null,
    costPerSmsPaise: input.costPerSmsPaise,
    createdAt: new Date(),
  };

  try {
    await db.collection(COLLECTIONS.SMS_BILLING_DEDUCTIONS).insertOne(doc, {
      session: session ?? undefined,
    });
    return 'inserted';
  } catch (err) {
    if (err && (err.code === 11000 || err.codeName === 'DuplicateKey')) {
      return 'duplicate';
    }
    throw err;
  }
}

/**
 * @param {{ startMs: number, endMs: number }} bounds
 */
async function countBillableInWindow(bounds) {
  const db = await getDb();
  if (!db) {
    return 0;
  }
  return db.collection(COLLECTIONS.SMS_BILLING_DEDUCTIONS).countDocuments({
    createdAt: {
      $gte: new Date(bounds.startMs),
      $lt: new Date(bounds.endMs),
    },
  });
}

/**
 * @param {{ startMs: number, endMs: number }} bounds
 */
async function sumCostInWindow(bounds) {
  const db = await getDb();
  if (!db) {
    return 0;
  }
  const rows = await db.collection(COLLECTIONS.SMS_BILLING_DEDUCTIONS).aggregate([
    {
      $match: {
        createdAt: {
          $gte: new Date(bounds.startMs),
          $lt: new Date(bounds.endMs),
        },
      },
    },
    { $group: { _id: null, total: { $sum: '$costPerSmsPaise' } } },
  ]).toArray();
  return rows[0]?.total ?? 0;
}

module.exports = {
  insertDeduction,
  countBillableInWindow,
  sumCostInWindow,
};