const brandStore = require('./brandStore.service');
const jsonBrandRegistry = require('./brandRegistry.service');
const { purgeTenantCompletely } = require('./tenantPurge.service');
const { logSystem } = require('./logging/businessLogger.service');
const auditService = require('./audit.service');

async function setBrandOperationalStatus(brandId, status, actor = 'ops') {
  if (!['active', 'suspended'].includes(status)) {
    const error = new Error('status must be active or suspended');
    error.code = 'validation_error';
    throw error;
  }

  const before = await brandStore.getBrand(brandId);
  if (!before) {
    const error = new Error(`Brand "${brandId}" is not in the registry`);
    error.code = 'not_found';
    throw error;
  }

  const updated = await brandStore.setBrandOperationalStatus(brandId, status);

  await auditService.recordAudit({
    action: status === 'active' ? 'brand.activated' : 'brand.suspended',
    brandId: updated.brandId,
    actor: { type: 'user', id: actor },
    resource: { type: 'brand', id: updated.brandId },
    before: { status: before.status },
    after: { status: updated.status },
  }).catch(() => {});

  logSystem('brand_operational_status_updated', 'completed', {}, {
    brandId: updated.brandId,
    status: updated.status,
    actor,
  });

  return updated;
}

async function purgeBrandCompletely(brandId, options = {}) {
  const actor = options.actor ?? 'ops';
  const preserveHistory = options.preserveHistory === true;
  const result = await purgeTenantCompletely(brandId, {
    deleteMessageHistory: !preserveHistory,
    actor,
  });

  await auditService.recordAudit({
    action: 'brand.purged',
    brandId,
    actor: { type: 'user', id: actor },
    resource: { type: 'brand', id: brandId },
    after: result,
  }).catch(() => {});

  return result;
}

async function getBrandAdminSummary(brandId) {
  const brand = await brandStore.getBrand(brandId);
  if (!brand) {
    return null;
  }
  return {
    brandId: brand.brandId,
    brandName: brand.brandName,
    status: brand.status,
    templates: brand.templates,
    approvedAt: brand.approvedAt ?? null,
  };
}

module.exports = {
  setBrandOperationalStatus,
  purgeBrandCompletely,
  getBrandAdminSummary,
  BRAND_STATUSES: jsonBrandRegistry.BRAND_STATUSES,
};