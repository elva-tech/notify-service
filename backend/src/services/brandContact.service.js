const config = require('../config/env');
const jsonBrandRegistry = require('./brandRegistry.service');
const accessRequestRepo = require('../repositories/accessRequest.repository');
const { isMongoConfigured } = require('../db/connection');
const { logSystem } = require('./logging/businessLogger.service');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function resolveBrandContactEmail(brand) {
  const fromBrand = typeof brand?.contactEmail === 'string' ? brand.contactEmail.trim() : '';
  if (fromBrand && EMAIL_PATTERN.test(fromBrand)) {
    return fromBrand;
  }

  const admin = config.integrations?.adminNotifyEmail?.trim();
  if (admin && EMAIL_PATTERN.test(admin)) {
    return admin;
  }

  return 'platform@elvatech.in';
}

function buildRequesterFromBrand(brand) {
  const email = resolveBrandContactEmail(brand);
  const name = typeof brand?.brandName === 'string' ? brand.brandName.trim() : 'Integrator';
  return {
    name,
    email,
    team: name,
    notes: brand?.notes ?? null,
  };
}

/**
 * Ensures Mongo accessRequest used for renew emails has the registry contact email.
 * @param {string} brandId
 * @param {object} brand
 */
async function syncAccessRequestContactForBrand(brandId, brand) {
  if (!isMongoConfigured()) {
    return { updated: false };
  }

  const requester = buildRequesterFromBrand(brand);
  const requestIds = [
    `legacy_import_${brandId}`,
    `req_registry_${brandId}`,
  ];

  let updated = false;
  for (const requestId of requestIds) {
    const existing = await accessRequestRepo.findByRequestId(requestId);
    if (!existing) {
      continue;
    }
    await accessRequestRepo.updateAccessRequest(requestId, { requester });
    updated = true;
  }

  if (updated) {
    logSystem('brand_contact_synced', 'completed', {}, { brandId, email: requester.email });
  }

  return { updated, email: requester.email };
}

function getRegistryBrandWithContact(brandId) {
  const entry = jsonBrandRegistry.getBrand(brandId);
  if (!entry) {
    return null;
  }
  const raw = jsonBrandRegistry.loadBrandRegistryFile().brands?.[brandId];
  return {
    ...entry,
    contactEmail: typeof raw?.contactEmail === 'string' ? raw.contactEmail.trim() : undefined,
  };
}

module.exports = {
  resolveBrandContactEmail,
  buildRequesterFromBrand,
  syncAccessRequestContactForBrand,
  getRegistryBrandWithContact,
};