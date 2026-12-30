/**
 * Bridges pre-seeded registry brands (eNandi, CMS) with Mongo credential lifecycle.
 */

const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { allowedApps } = require('../config/allowedApps');
const { normalizeBrandId } = require('../utils/brandId');
const brandStore = require('./brandStore.service');
const { buildScopesFromRequest } = require('./approvalProvisioning.service');
const { buildRequestedChannels } = require('./brandRequest.service');
const { hashApiSecret, secretPrefix } = require('./credentialCrypto.service');
const applicationRepo = require('../repositories/application.repository');
const apiCredentialRepo = require('../repositories/apiCredential.repository');
const brandRepo = require('../repositories/brand.repository');
const templateRepo = require('../repositories/template.repository');
const { isMongoConfigured, withTransaction } = require('../db/connection');
const { logSystem } = require('./logging/businessLogger.service');
const accessRequestRepo = require('../repositories/accessRequest.repository');
const { buildRequesterFromBrand, getRegistryBrandWithContact, syncAccessRequestContactForBrand } = require('./brandContact.service');

const OTP_MAPPINGS_PATH = path.join(__dirname, '../../config/otp-mappings.json');

function loadOtpMappingAppIds() {
  if (!fs.existsSync(OTP_MAPPINGS_PATH)) {
    return [];
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(OTP_MAPPINGS_PATH, 'utf8'));
    return Object.keys(parsed ?? {});
  } catch {
    return [];
  }
}

/**
 * Resolves legacy env appId for a registry brandId (e.g. enandi → eNandi).
 * @param {string} brandId
 * @returns {string | null}
 */
function resolveLegacyEnvAppId(brandId) {
  const normalizedBrandId = normalizeBrandId(brandId);
  for (const appId of loadOtpMappingAppIds()) {
    try {
      if (normalizeBrandId(appId) === normalizedBrandId && allowedApps[appId]) {
        return appId;
      }
    } catch {
      // skip invalid mapping keys
    }
  }

  for (const appId of Object.keys(allowedApps)) {
    try {
      if (normalizeBrandId(appId) === normalizedBrandId) {
        return appId;
      }
    } catch {
      // skip
    }
  }

  return null;
}

/**
 * @param {string} brandId
 */
function getLegacyEnvCredentialView(brandId) {
  const appId = resolveLegacyEnvAppId(brandId);
  if (!appId) {
    return null;
  }

  return {
    brandId: normalizeBrandId(brandId),
    appId,
    source: 'env',
    status: 'legacy_env',
    scopes: ['otp:send', 'otp:verify', 'notify:sms', 'notify:email'],
    secretPrefix: null,
    canImportToMongo: true,
  };
}

/**
 * Imports legacy APP_CREDENTIALS_JSON secret into Mongo (same appId, hashed) for renew/lifecycle UI.
 * @param {string} brandId
 * @param {{ actor?: string }} [options]
 */
async function importLegacyBrandToMongo(brandId, options = {}) {
  if (!isMongoConfigured()) {
    const error = new Error('MongoDB is required');
    error.code = 'mongo_required';
    throw error;
  }

  const normalizedBrandId = normalizeBrandId(brandId);
  const brand = await brandStore.getBrand(normalizedBrandId);
  if (!brand) {
    const error = new Error(`Brand "${normalizedBrandId}" is not in the registry`);
    error.code = 'not_found';
    throw error;
  }

  const legacyAppId = resolveLegacyEnvAppId(normalizedBrandId);
  if (!legacyAppId || !allowedApps[legacyAppId]) {
    const error = new Error(`No legacy env credential found for brand "${normalizedBrandId}"`);
    error.code = 'legacy_not_found';
    throw error;
  }

  const existingApps = await applicationRepo.listApplications({ brandId: normalizedBrandId });
  const existingCred = await apiCredentialRepo.findByAppId(legacyAppId);
  if (existingCred && existingCred.legacyEnvCredential !== true) {
    await syncAccessRequestContactForBrand(normalizedBrandId, getRegistryBrandWithContact(normalizedBrandId) ?? brand);
    return {
      alreadyImported: true,
      appId: legacyAppId,
      applicationId: existingCred.applicationId,
      credentialId: existingCred.credentialId,
    };
  }

  const plaintext = allowedApps[legacyAppId];
  const { secretHash, salt, hashAlgorithm } = hashApiSecret(plaintext);
  const accessRequestId = `legacy_import_${normalizedBrandId}`;
  const applicationId = randomUUID();
  const credentialId = randomUUID();
  const now = new Date();
  const templates = brand.templates ?? { otp: [], notify: [], email: [] };
  const scopes = buildScopesFromRequest({ templates });

  const otpGrants = await templateRepo.resolveTemplateGrants(
    brand.businessModule ?? 'apnakart',
    templates.otp ?? [],
  );
  const notifyGrants = await templateRepo.resolveTemplateGrants(
    brand.businessModule ?? 'apnakart',
    templates.notify ?? [],
  );

  const requester = buildRequesterFromBrand(getRegistryBrandWithContact(normalizedBrandId) ?? brand);

  await withTransaction(async (session) => {
    try {
      await accessRequestRepo.insertAccessRequest({
        requestId: accessRequestId,
        status: 'approved',
        brandId: normalizedBrandId,
        brandName: brand.brandName,
        businessModuleId: brand.businessModule ?? 'apnakart',
        requester,
        requestedTemplates: templates,
        requestedChannels: buildRequestedChannels(templates),
        otpPolicy: brand.otpPolicy,
        source: 'legacy_import',
        approvedAt: now,
        reviewedBy: options.actor ?? 'ops',
      }, session);
    } catch (insertErr) {
      if (!/duplicate/i.test(insertErr?.message ?? '')) {
        throw insertErr;
      }
      await accessRequestRepo.updateAccessRequest(accessRequestId, { requester }, session);
    }

    await applicationRepo.createApplication({
      applicationId,
      brandId: normalizedBrandId,
      name: `${brand.brandName} Application`,
      description: 'Imported from legacy env credentials',
      environment: 'production',
      status: 'active',
      accessRequestId,
    }, session);

    await brandRepo.upsertBrand({
      brandId: normalizedBrandId,
      brandName: brand.brandName,
      status: brand.status ?? 'active',
      businessModuleId: brand.businessModule ?? 'apnakart',
      otpPolicy: brand.otpPolicy,
      templates,
      templateGrants: { otp: otpGrants, notify: notifyGrants },
      approvedAt: brand.approvedAt,
      notes: brand.notes,
    }, session);

    await apiCredentialRepo.insertCredential({
      credentialId,
      applicationId,
      brandId: normalizedBrandId,
      appId: legacyAppId,
      accessRequestId,
      secretHash,
      salt,
      hashAlgorithm,
      secretPrefix: secretPrefix(plaintext),
      scopes,
      status: 'active',
      legacyEnvCredential: false,
      activatedAt: now,
    }, session);
  });

  logSystem('legacy_brand_imported_to_mongo', 'completed', {}, {
    brandId: normalizedBrandId,
    appId: legacyAppId,
    actor: options.actor ?? 'ops',
  });

  return {
    alreadyImported: false,
    appId: legacyAppId,
    applicationId,
    credentialId,
  };
}

module.exports = {
  resolveLegacyEnvAppId,
  getLegacyEnvCredentialView,
  importLegacyBrandToMongo,
};