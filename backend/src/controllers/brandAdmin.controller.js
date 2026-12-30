const brandAdmin = require('../services/brandAdmin.service');

function jsonError(req, res, status, error, message) {
  return res.status(status).json({
    success: false,
    error,
    message,
    requestId: req.requestId,
  });
}

async function getBrandSummary(req, res) {
  try {
    const summary = await brandAdmin.getBrandAdminSummary(req.params.brandId);
    if (!summary) {
      return jsonError(req, res, 404, 'not_found', 'Brand not found');
    }
    return res.status(200).json({
      success: true,
      requestId: req.requestId,
      brand: summary,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lookup failed';
    return jsonError(req, res, 400, 'lookup_failed', message);
  }
}

async function setBrandStatus(req, res) {
  try {
    const status = req.body?.status;
    const actor = typeof req.body?.actor === 'string' ? req.body.actor : 'ops';
    const brand = await brandAdmin.setBrandOperationalStatus(req.params.brandId, status, actor);
    return res.status(200).json({
      success: true,
      requestId: req.requestId,
      brand,
    });
  } catch (err) {
    if (err?.code === 'not_found') {
      return jsonError(req, res, 404, err.code, err.message);
    }
    if (err?.code === 'validation_error') {
      return jsonError(req, res, 400, err.code, err.message);
    }
    const message = err instanceof Error ? err.message : 'Update failed';
    return jsonError(req, res, 400, 'update_failed', message);
  }
}

async function purgeBrand(req, res) {
  try {
    const preserveHistory = req.body?.preserveHistory === true;
    const actor = typeof req.body?.actor === 'string' ? req.body.actor : 'ops';
    const result = await brandAdmin.purgeBrandCompletely(req.params.brandId, {
      preserveHistory,
      actor,
    });
    return res.status(200).json({
      success: true,
      requestId: req.requestId,
      result,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Purge failed';
    return jsonError(req, res, 400, 'purge_failed', message);
  }
}

async function previewPurge(req, res) {
  try {
    const { countTenantRecords } = require('../services/tenantPurge.service');
    const preserveHistory = req.query.preserveHistory === 'true';
    const preview = await countTenantRecords(req.params.brandId, {
      deleteMessageHistory: !preserveHistory,
    });
    return res.status(200).json({
      success: true,
      requestId: req.requestId,
      preview,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Preview failed';
    return jsonError(req, res, 400, 'preview_failed', message);
  }
}

async function importLegacyBrand(req, res) {
  try {
    const { importLegacyBrandToMongo } = require('../services/legacyBrandProvision.service');
    const actor = typeof req.body?.actor === 'string' ? req.body.actor : 'ops';
    const result = await importLegacyBrandToMongo(req.params.brandId, { actor });
    return res.status(200).json({
      success: true,
      requestId: req.requestId,
      result,
      message: result.alreadyImported
        ? 'Brand already has a Mongo-managed credential'
        : 'Legacy credential imported to Mongo — renew and lifecycle actions are now available',
    });
  } catch (err) {
    const code = err?.code;
    if (code === 'not_found' || code === 'legacy_not_found') {
      return jsonError(req, res, 404, code, err.message);
    }
    if (code === 'mongo_required') {
      return jsonError(req, res, 503, code, err.message);
    }
    const message = err instanceof Error ? err.message : 'Import failed';
    return jsonError(req, res, 400, 'import_failed', message);
  }
}

module.exports = {
  getBrandSummary,
  setBrandStatus,
  purgeBrand,
  previewPurge,
  importLegacyBrand,
};