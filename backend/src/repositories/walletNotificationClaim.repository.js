const { getDb } = require('../db/connection');
const { COLLECTIONS } = require('../db/collections');

/**
 * Idempotent alert delivery guard (unique notificationKey).
 * @param {string} notificationKey
 * @param {object} [meta]
 * @returns {Promise<boolean>} true if this caller won the claim
 */
async function claimNotification(notificationKey, meta = {}) {
  const db = await getDb();
  if (!db) {
    return false;
  }

  try {
    await db.collection(COLLECTIONS.WALLET_NOTIFICATION_CLAIMS).insertOne({
      notificationKey,
      ...meta,
      createdAt: new Date(),
    });
    return true;
  } catch (err) {
    if (err && (err.code === 11000 || err.codeName === 'DuplicateKey')) {
      return false;
    }
    throw err;
  }
}

/**
 * Remove a claim when provider delivery did not succeed (allows safe retry).
 * @param {string} notificationKey
 * @returns {Promise<boolean>}
 */
async function releaseNotificationClaim(notificationKey) {
  const db = await getDb();
  if (!db) {
    return false;
  }
  const result = await db.collection(COLLECTIONS.WALLET_NOTIFICATION_CLAIMS).deleteOne({
    notificationKey,
  });
  return result.deletedCount === 1;
}

module.exports = {
  claimNotification,
  releaseNotificationClaim,
};