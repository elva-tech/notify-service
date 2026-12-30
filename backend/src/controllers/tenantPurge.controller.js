const { normalizeBrandId } = require('../utils/brandId');
const { countTenantRecords, purgeTenantCompletely } = require('../services/tenantPurge.service');

function parseBrandIdParam(req) {
  const raw = req.params?.brandId;
  if (typeof raw !== 'string' || !raw.trim()) {
    const error = new Error('brandId is required');
    error.code = 'invalid_brand_id';
    throw error;
  }
  return normalizeBrandId(raw);
}

async function getTenantPurgePreview(req, res) {
  try {
    const brandId = parseBrandIdParam(req);
    const deleteMessageHistory = req.query.preserveHistory !== 'true';
    const preview = await countTenantRecords(brandId, { deleteMessageHistory });

    return res.json({
      success: true,
      preview,
      requestId: req.requestId,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Preview failed';
    return res.status(400).json({
      success: false,
      error: err?.code || 'preview_failed',
      message,
      requestId: req.requestId,
    });
  }
}

async function postTenantPurge(req, res) {
  try {
    const brandId = parseBrandIdParam(req);
    const deleteMessageHistory = req.body?.preserveHistory !== true;
    const actor = typeof req.body?.actor === 'string' ? req.body.actor : 'ops';

    const result = await purgeTenantCompletely(brandId, { deleteMessageHistory, actor });

    return res.json({
      success: true,
      result,
      requestId: req.requestId,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Purge failed';
    return res.status(400).json({
      success: false,
      error: err?.code || 'purge_failed',
      message,
      requestId: req.requestId,
    });
  }
}

module.exports = {
  getTenantPurgePreview,
  postTenantPurge,
};