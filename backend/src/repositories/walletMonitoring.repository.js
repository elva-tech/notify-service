const { getDb } = require('../db/connection');
const { COLLECTIONS } = require('../db/collections');

const PROVIDER = 'fast2sms';

/**
 * @returns {Promise<object | null>}
 */
async function getState() {
  const db = await getDb();
  if (!db) {
    return null;
  }
  return db.collection(COLLECTIONS.WALLET_MONITORING).findOne({ provider: PROVIDER });
}

/**
 * @param {object} doc
 * @param {import('mongodb').ClientSession} [session]
 */
async function upsertState(doc, session = null) {
  const db = await getDb();
  if (!db) {
    throw new Error('MongoDB not available');
  }
  const now = new Date();
  await db.collection(COLLECTIONS.WALLET_MONITORING).updateOne(
    { provider: PROVIDER },
    {
      $set: { ...doc, provider: PROVIDER, updatedAt: now },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true, session: session ?? undefined },
  );
}

/**
 * Atomic estimated balance deduction with dedupe guard outside this method.
 * @returns {Promise<{ matched: boolean, state: object | null }>}
 */
async function deductEstimatedBalancePaise(costPerSmsPaise, session = null) {
  const db = await getDb();
  if (!db) {
    return { matched: false, state: null };
  }

  const result = await db.collection(COLLECTIONS.WALLET_MONITORING).findOneAndUpdate(
    { provider: PROVIDER, estimatedBalancePaise: { $type: 'number' } },
    {
      $inc: {
        estimatedBalancePaise: -Math.trunc(costPerSmsPaise),
        totalBillableSmsSinceSync: 1,
      },
      $set: { updatedAt: new Date() },
    },
    { returnDocument: 'after', session: session ?? undefined },
  );

  return {
    matched: Boolean(result),
    state: result ?? null,
  };
}

/**
 * @param {object} patch
 */
async function patchState(patch, session = null) {
  const db = await getDb();
  if (!db) {
    return null;
  }
  const result = await db.collection(COLLECTIONS.WALLET_MONITORING).findOneAndUpdate(
    { provider: PROVIDER },
    {
      $set: { ...patch, updatedAt: new Date() },
    },
    { returnDocument: 'after', session: session ?? undefined },
  );
  return result ?? null;
}

module.exports = {
  PROVIDER,
  getState,
  upsertState,
  deductEstimatedBalancePaise,
  patchState,
};