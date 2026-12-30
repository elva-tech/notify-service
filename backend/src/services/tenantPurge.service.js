/**
 * Complete tenant removal: JSON onboarding files + Mongo provisioning (+ optional message history).
 */

const { COLLECTIONS } = require('../db/collections');
const { getDb, isMongoConfigured } = require('../db/connection');
const { normalizeBrandId } = require('../utils/brandId');
const { removeBrandFromRegistry } = require('./brandRegistry.service');
const { removeBrandRequestsByBrandId } = require('./brandRequest.service');
const { logSystem } = require('./logging/businessLogger.service');

/**
 * @param {string} brandId
 * @param {{ deleteMessageHistory?: boolean }} [options]
 */
async function countTenantRecords(brandId, options = {}) {
  const normalizedBrandId = normalizeBrandId(brandId);
  const deleteMessageHistory = options.deleteMessageHistory !== false;

  const summary = {
    brandId: normalizedBrandId,
    config: {
      brandRequestsRemoved: 0,
      registryBrandRemoved: false,
    },
    mongo: {},
  };

  const requestPurge = removeBrandRequestsByBrandId(normalizedBrandId, { dryRun: true });
  summary.config.brandRequestsRemoved = requestPurge.removedCount;

  const registryPurge = removeBrandFromRegistry(normalizedBrandId, { dryRun: true });
  summary.config.registryBrandRemoved = registryPurge.removed;

  if (!isMongoConfigured()) {
    return summary;
  }

  const db = await getDb();
  if (!db) {
    return summary;
  }

  const mongoCounts = {
    brands: await db.collection(COLLECTIONS.BRANDS).countDocuments({ brandId: normalizedBrandId }),
    applications: await db.collection(COLLECTIONS.APPLICATIONS).countDocuments({ brandId: normalizedBrandId }),
    apiCredentials: await db.collection(COLLECTIONS.API_CREDENTIALS).countDocuments({ brandId: normalizedBrandId }),
    accessRequests: await db.collection(COLLECTIONS.ACCESS_REQUESTS).countDocuments({ brandId: normalizedBrandId }),
    businessModules: await db.collection(COLLECTIONS.BUSINESS_MODULES).countDocuments({ brandId: normalizedBrandId }),
  };

  if (deleteMessageHistory) {
    mongoCounts.messages = await db.collection(COLLECTIONS.MESSAGES).countDocuments({ brandId: normalizedBrandId });
    mongoCounts.emailTransactions = await db.collection(COLLECTIONS.EMAIL_TRANSACTIONS).countDocuments({
      brandId: normalizedBrandId,
    });
    mongoCounts.deliveryEvents = await db.collection(COLLECTIONS.DELIVERY_EVENTS).countDocuments({
      brandId: normalizedBrandId,
    });
    mongoCounts.otpAuditEvents = await db.collection(COLLECTIONS.OTP_AUDIT_EVENTS).countDocuments({
      brandId: normalizedBrandId,
    });
    mongoCounts.usageCounters = await db.collection(COLLECTIONS.USAGE_COUNTERS).countDocuments({
      brandId: normalizedBrandId,
    });
  }

  summary.mongo = mongoCounts;
  return summary;
}

/**
 * @param {string} brandId
 * @param {{ deleteMessageHistory?: boolean, actor?: string }} [options]
 */
async function purgeTenantCompletely(brandId, options = {}) {
  const normalizedBrandId = normalizeBrandId(brandId);
  const deleteMessageHistory = options.deleteMessageHistory !== false;
  const actor = typeof options.actor === 'string' && options.actor.trim() ? options.actor.trim() : 'ops';

  const before = await countTenantRecords(normalizedBrandId, { deleteMessageHistory });

  const requestPurge = removeBrandRequestsByBrandId(normalizedBrandId);
  const registryPurge = removeBrandFromRegistry(normalizedBrandId);

  const mongoDeleted = {};

  if (isMongoConfigured()) {
    const db = await getDb();
    if (db) {
      mongoDeleted.apiCredentials = (
        await db.collection(COLLECTIONS.API_CREDENTIALS).deleteMany({ brandId: normalizedBrandId })
      ).deletedCount;
      mongoDeleted.applications = (
        await db.collection(COLLECTIONS.APPLICATIONS).deleteMany({ brandId: normalizedBrandId })
      ).deletedCount;
      mongoDeleted.brands = (
        await db.collection(COLLECTIONS.BRANDS).deleteMany({ brandId: normalizedBrandId })
      ).deletedCount;
      mongoDeleted.accessRequests = (
        await db.collection(COLLECTIONS.ACCESS_REQUESTS).deleteMany({ brandId: normalizedBrandId })
      ).deletedCount;
      mongoDeleted.businessModules = (
        await db.collection(COLLECTIONS.BUSINESS_MODULES).deleteMany({ brandId: normalizedBrandId })
      ).deletedCount;

      if (deleteMessageHistory) {
        mongoDeleted.messages = (
          await db.collection(COLLECTIONS.MESSAGES).deleteMany({ brandId: normalizedBrandId })
        ).deletedCount;
        mongoDeleted.emailTransactions = (
          await db.collection(COLLECTIONS.EMAIL_TRANSACTIONS).deleteMany({ brandId: normalizedBrandId })
        ).deletedCount;
        mongoDeleted.deliveryEvents = (
          await db.collection(COLLECTIONS.DELIVERY_EVENTS).deleteMany({ brandId: normalizedBrandId })
        ).deletedCount;
        mongoDeleted.otpAuditEvents = (
          await db.collection(COLLECTIONS.OTP_AUDIT_EVENTS).deleteMany({ brandId: normalizedBrandId })
        ).deletedCount;
        mongoDeleted.usageCounters = (
          await db.collection(COLLECTIONS.USAGE_COUNTERS).deleteMany({ brandId: normalizedBrandId })
        ).deletedCount;
      }
    }
  }

  const result = {
    brandId: normalizedBrandId,
    actor,
    deleteMessageHistory,
    before,
    config: {
      brandRequestsRemoved: requestPurge.removedCount,
      removedRequestIds: requestPurge.removedRequestIds,
      registryBrandRemoved: registryPurge.removed,
    },
    mongo: mongoDeleted,
  };

  logSystem('tenant_purge_completed', 'completed', {}, result);

  return result;
}

module.exports = {
  countTenantRecords,
  purgeTenantCompletely,
};