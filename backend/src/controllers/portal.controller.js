const portalAuth = require('../services/portalAuth.service');
const {
  listBrandRequestsForEmail,
  emailHasIntegrationHistory,
  createBrandAmendmentRequest,
  listCatalogTemplates,
} = require('../services/brandRequest.service');
const { notifyAdminNewRequest } = require('../services/brandRequestNotification.service');
const brandStore = require('../services/brandStore.service');

function jsonError(req, res, status, error, message) {
  return res.status(status).json({
    success: false,
    error,
    message,
    requestId: req.requestId,
  });
}

async function sendPortalCode(req, res) {
  try {
    const email = portalAuth.normalizeEmail(req.body?.email);
    const eligible = emailHasIntegrationHistory(email);
    const result = await portalAuth.sendPortalLoginCode(email, { eligible });
    return res.status(200).json({
      success: true,
      requestId: req.requestId,
      ...result,
    });
  } catch (err) {
    if (err?.code === 'email_not_found') {
      return jsonError(req, res, 404, err.code, err.message);
    }
    const message = err instanceof Error ? err.message : 'Failed to send code';
    return jsonError(req, res, 400, 'validation_error', message);
  }
}

async function verifyPortalCode(req, res) {
  try {
    const email = portalAuth.normalizeEmail(req.body?.email);
    const code = req.body?.code;
    const session = await portalAuth.verifyPortalLoginCode(email, code);
    return res.status(200).json({
      success: true,
      requestId: req.requestId,
      session,
    });
  } catch (err) {
    if (err?.code === 'invalid_code') {
      return jsonError(req, res, 401, err.code, err.message);
    }
    const message = err instanceof Error ? err.message : 'Verification failed';
    return jsonError(req, res, 400, 'validation_error', message);
  }
}

async function logoutPortal(req, res) {
  const token = req.portalSessionToken;
  if (token) {
    await portalAuth.revokePortalSession(token);
  }
  return res.status(200).json({ success: true, requestId: req.requestId });
}

function listMyRequests(req, res) {
  const requests = listBrandRequestsForEmail(req.portalEmail);
  return res.status(200).json({
    success: true,
    requestId: req.requestId,
    email: req.portalEmail,
    count: requests.length,
    requests,
  });
}

async function listMyBrands(req, res) {
  const requests = listBrandRequestsForEmail(req.portalEmail);
  const brandIds = [...new Set(
    requests
      .filter((row) => row.status === 'approved')
      .map((row) => row.brandId),
  )];

  const brands = [];
  for (const brandId of brandIds) {
    const brand = await brandStore.getBrand(brandId);
    if (brand) {
      brands.push({
        brandId: brand.brandId,
        brandName: brand.brandName,
        status: brand.status,
        templates: brand.templates,
      });
    }
  }

  return res.status(200).json({
    success: true,
    requestId: req.requestId,
    brands,
  });
}

async function submitAmendment(req, res) {
  try {
    const payload = {
      ...req.body,
      email: req.portalEmail,
    };
    const request = await createBrandAmendmentRequest(payload);
    await notifyAdminNewRequest({
      ...request,
      submittedBy: {
        name: req.body?.name ?? 'Integrator',
        email: req.portalEmail,
        team: req.body?.team ?? request.brandName,
        notes: req.body?.notes ?? null,
      },
    });

    return res.status(201).json({
      success: true,
      message: 'Template change request submitted for ops approval',
      requestId: req.requestId,
      request,
    });
  } catch (err) {
    const code = err?.code;
    if (code === 'request_pending' || code === 'brand_not_found') {
      return jsonError(req, res, 409, code, err.message);
    }
    const message = err instanceof Error ? err.message : 'Invalid request';
    return jsonError(req, res, 400, 'validation_error', message);
  }
}

function getPortalCatalog(req, res) {
  const catalog = listCatalogTemplates();
  return res.status(200).json({
    success: true,
    requestId: req.requestId,
    catalog,
  });
}

module.exports = {
  sendPortalCode,
  verifyPortalCode,
  logoutPortal,
  listMyRequests,
  listMyBrands,
  submitAmendment,
  getPortalCatalog,
};