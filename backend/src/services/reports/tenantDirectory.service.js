/**
 * Resolve tenant display names from durable brand + application records.
 */

const { COLLECTIONS } = require('../../db/collections');
const { getDb, isMongoConfigured } = require('../../db/connection');

const UNATTRIBUTED_ID = 'UNATTRIBUTED';

/**
 * @returns {Promise<{ brands: Map<string, object>, applications: Map<string, object>, appIdByApplicationId: Map<string, string> }>}
 */
async function loadTenantDirectory() {
  const empty = {
    brands: new Map(),
    applications: new Map(),
    appIdByApplicationId: new Map(),
  };
  if (!isMongoConfigured()) {
    return empty;
  }
  const db = await getDb();
  if (!db) {
    return empty;
  }

  const [brandDocs, appDocs] = await Promise.all([
    db.collection(COLLECTIONS.BRANDS).find({}, {
      projection: { brandId: 1, brandName: 1, status: 1 },
    }).toArray(),
    db.collection(COLLECTIONS.APPLICATIONS).find({}, {
      projection: {
        applicationId: 1,
        applicationName: 1,
        brandId: 1,
        appId: 1,
        status: 1,
      },
    }).toArray(),
  ]);

  const brands = new Map();
  for (const b of brandDocs) {
    if (b.brandId) {
      brands.set(String(b.brandId), b);
    }
  }

  const applications = new Map();
  const appIdByApplicationId = new Map();
  for (const a of appDocs) {
    if (a.applicationId) {
      applications.set(String(a.applicationId), a);
      if (a.appId) {
        appIdByApplicationId.set(String(a.applicationId), String(a.appId));
      }
    }
  }

  return { brands, applications, appIdByApplicationId };
}

/**
 * @param {string|null|undefined} brandId
 * @param {string|null|undefined} applicationId
 * @param {object} directory
 */
function resolveTenant(brandId, applicationId, directory) {
  const rawBrand = brandId == null || brandId === '' ? null : String(brandId);
  if (!rawBrand || rawBrand === 'unknown') {
    return {
      tenantId: UNATTRIBUTED_ID,
      accountName: 'Unknown / Unattributed',
      brandId: null,
      applicationId: applicationId ?? null,
      appId: null,
    };
  }

  const brand = directory.brands.get(rawBrand);
  const app = applicationId ? directory.applications.get(String(applicationId)) : null;
  const accountName = (app?.applicationName && String(app.applicationName).trim())
    || (brand?.brandName && String(brand.brandName).trim())
    || rawBrand;

  return {
    tenantId: rawBrand,
    accountName,
    brandId: rawBrand,
    applicationId: applicationId ?? app?.applicationId ?? null,
    appId: app?.appId ?? null,
  };
}

/**
 * @param {string|null|undefined} credentialId
 */
function safeCredentialRef(credentialId) {
  if (!credentialId || typeof credentialId !== 'string') {
    return null;
  }
  const id = credentialId.trim();
  if (id.length <= 8) {
    return 'cred_…';
  }
  return `cred_…${id.slice(-8)}`;
}

module.exports = {
  UNATTRIBUTED_ID,
  loadTenantDirectory,
  resolveTenant,
  safeCredentialRef,
};